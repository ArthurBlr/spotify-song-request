// @ts-check
// The copies of the room kept away from Redis: once a day, everything the
// store keeps there (lib/snapshots.js) and the history of the admin go, as
// one compressed file, to a bucket of an S3-compatible storage (lib/s3.js).
// Redis keeps the room from one restart to the next; a copy brings it back
// the day Redis itself is lost, emptied or broken.
//
// Nothing happens without BACKUP_BUCKET (lib/config.js). With it:
//
// - A copy is made when the last one is a day old, looked at every ten
//   minutes: the first one a minute after the first start, then at about the
//   same hour every day, whatever restarts in between. The last BACKUP_KEEP
//   copies are kept, the older ones deleted.
// - Nothing is copied while Redis is set but not read back: the room in
//   memory may then be an empty one, and would pass for the latest.
// - BACKUP_RESTORE names a copy to put back when the server starts, in place
//   of what Redis holds. It is put back once: Redis remembers which one was,
//   so that leaving the setting there does not take the room back to that day
//   at every restart.
//
// A copy holds what the room holds: who has a link, what each one owns, the
// playlists, the sounds of the admin. It is as private as Redis is.

import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';

import { backupSettings } from './config.js';
import { dumpActivity, restoreActivity, syncActivity } from './people.js';
import { bucket as openBucket } from './s3.js';
import { changed, getJson, setJson, status as storeStatus } from './store.js';

const PREFIX = 'salle/';
const NAME = /^salle\/(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})Z\.json\.gz$/;
const EVERY_MS = 24 * 3600_000;
const LOOK_MS = 10 * 60_000;
const FIRST_LOOK_MS = 60_000;
// Two days without a copy is late: one was missed, and the next did not make up for it.
const LATE_MS = 2 * EVERY_MS;
/** Where Redis remembers the copy that was put back: { name, at }. */
export const RESTORED_KEY = 'sr:restored';

const zip = promisify(gzip);
const unzip = promisify(gunzip);

/**
 * @typedef {object} Copies
 * @property {NonNullable<ReturnType<typeof backupSettings>>} settings
 * @property {ReturnType<typeof openBucket>} files
 * @property {Record<string, { dump: Function, restore: Function }>} modules
 * @property {(line: string, trouble?: boolean) => void} log
 * @property {() => number} now
 * @property {number | null | undefined} last undefined until the bucket was read.
 * @property {number} since
 * @property {boolean} failing
 * @property {string | null} told
 * @property {boolean} running
 * @property {NodeJS.Timeout | null} timer
 * @property {NodeJS.Timeout} [first]
 */

/** @type {Copies | null} */
let copies = null;

/** The name of the copy made at `at`: salle/2026-12-14T03-00-00Z.json.gz. */
export function copyName(at) {
  return `${PREFIX}${new Date(at).toISOString().slice(0, 19).replace(/:/g, '-')}Z.json.gz`;
}

/** When the copy called `name` was made, or null when it is not the name of a copy. */
export function copyTime(name) {
  const found = String(name).match(NAME);
  return found ? Date.parse(`${found[1]}T${found[2]}:${found[3]}:${found[4]}Z`) : null;
}

function logLine(line, trouble) {
  if (trouble) console.error(line);
  else console.log(line);
}

/** Says `line` once: the same trouble every ten minutes is one line in the log. */
function tell(line, trouble = false) {
  const kept = /** @type {Copies} */ (copies);
  if (kept.told === line) return;
  kept.told = line;
  kept.log(`Copie de secours : ${line}`, trouble);
}

const when = (at) => new Date(at).toLocaleString('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'short', timeStyle: 'short' });

/**
 * The copies in the bucket, oldest first: [{ file, size, at }].
 * @returns {Promise<Array<{ file: string, size: number, at: number }>>}
 */
async function listed(files) {
  return (await files.list(PREFIX)).map((one) => ({ ...one, at: copyTime(one.file) })).filter((one) => one.at !== null);
}

/**
 * Makes a copy now, and deletes the ones past BACKUP_KEEP. Resolves to its
 * name; throws what the storage throws.
 */
export async function copyNow() {
  // The copies may be stopped while this one is on its way: it ends with what it began with.
  const mine = /** @type {Copies} */ (copies);
  const { files, modules, settings } = mine;
  const at = mine.now();
  const room = {};
  for (const [name, { dump }] of Object.entries(modules)) {
    const data = dump(at);
    if (data !== null && data !== undefined) room[name] = data;
  }
  const name = copyName(at);
  await files.put(name, await zip(JSON.stringify({ v: 1, at, room, activity: dumpActivity() })), 'application/gzip');
  mine.last = copyTime(name);
  for (const old of (await listed(files)).slice(0, -settings.keep)) await files.remove(old.file);
  return name;
}

/** Makes the copy of the day when it is due. Never throws: what fails is said, and tried again at the next look. */
async function look() {
  if (!copies || copies.running) return;
  const mine = copies;
  mine.running = true;
  try {
    if (mine.last === undefined) mine.last = (await listed(mine.files)).at(-1)?.at ?? null;
    // Stopped while the bucket was read.
    if (copies !== mine) return;
    if (mine.last !== null && mine.now() - mine.last < EVERY_MS) {
      mine.failing = false;
      return;
    }
    // A Redis that is set and not read back: the room in memory is not the one to keep.
    if (storeStatus().state === 'waiting') {
      tell('en attente de Redis, pour ne pas copier une salle qui n’est pas encore revenue.', true);
      return;
    }
    const name = await copyNow();
    mine.failing = false;
    if (copies === mine) tell(`${name} faite, les ${mine.settings.keep} dernières sont gardées.`);
  } catch (err) {
    mine.failing = true;
    if (copies === mine) tell(`pas faite, ${err.message}. Nouvel essai dans dix minutes.`, true);
  } finally {
    mine.running = false;
  }
}

/**
 * Starts making copies of what `modules` hold ({ name: { dump, restore } },
 * as the store takes them). Resolves once the bucket was looked at, to
 * whether copies are made. Says one line, and makes none, when the settings
 * cannot be used. The options are for the tests.
 */
export async function startCopies(modules, options = {}) {
  stopCopies();
  const log = options.log ?? logLine;
  let settings;
  try {
    settings = options.settings === undefined ? backupSettings() : options.settings;
  } catch (err) {
    log(`Copie de secours désactivée : ${err.message}`, true);
    return false;
  }
  if (!settings) return false;
  const now = options.now ?? Date.now;
  copies = {
    settings,
    modules,
    log,
    now,
    files: openBucket(settings, { fetch: options.fetch, now: () => new Date(now()) }),
    last: undefined,
    since: now(),
    failing: false,
    told: null,
    running: false,
    timer: null,
  };
  const mine = copies;
  /** @type {Error | null} */
  let trouble = null;
  try {
    mine.last = (await listed(mine.files)).at(-1)?.at ?? null;
  } catch (err) {
    mine.failing = true;
    trouble = err;
  }
  // Stopped, or started again, while the bucket was read: these ones say and do nothing more.
  if (copies !== mine) return false;
  if (trouble) tell(`le bucket ne se lit pas, ${trouble.message}. Nouvel essai dans dix minutes.`, true);
  else tell(mine.last === null ? 'aucune encore, la première part dans une minute.' : `la dernière est du ${when(mine.last)} (${copyName(mine.last)}).`);
  const first = setTimeout(look, options.firstLookMs ?? FIRST_LOOK_MS);
  first.unref();
  mine.timer = setInterval(look, options.lookMs ?? LOOK_MS);
  mine.timer.unref();
  mine.first = first;
  return true;
}

export function stopCopies() {
  if (!copies) return;
  clearTimeout(copies.first);
  clearInterval(copies.timer);
  copies = null;
}

/**
 * Where the copies stand: { state, last }. `state` is 'off' when none is
 * made, 'late' when the last one is two days old or more, 'failing' when the
 * storage refused or did not answer the last time, 'on' otherwise; `last` is
 * when the last one was made, null when there is none yet, or none is known.
 */
export function copyStatus() {
  if (!copies) return { state: 'off', last: null };
  const last = copies.last ?? null;
  const late = copies.now() - (last ?? copies.since) >= LATE_MS;
  return { state: late ? 'late' : copies.failing ? 'failing' : 'on', last };
}

/**
 * Puts back the copy BACKUP_RESTORE names, in place of what the modules
 * hold: call it once the store has read Redis, and before anyone is
 * answered. Resolves to whether it was put back; never throws, and says in
 * the log what it did, or why it did not.
 */
export async function restoreCopy(modules, options = {}) {
  const log = (line, trouble = false) => (options.log ?? logLine)(`Copie de secours : ${line}`, trouble);
  let settings;
  try {
    settings = options.settings === undefined ? backupSettings() : options.settings;
  } catch {
    // startCopies says what is wrong with the settings.
    return false;
  }
  const name = settings?.restore;
  if (!name) return false;
  if (copyTime(name) === null) {
    log('BACKUP_RESTORE doit être le nom d’une copie, comme salle/2026-01-31T03-00-00Z.json.gz : rien n’est remis.', true);
    return false;
  }
  const now = options.now ?? Date.now;
  const store = storeStatus().state;
  try {
    // Without Redis to remember, a copy would come back at every restart, over what happened since.
    if (store === 'waiting') {
      log(`${name} n’est pas remise tant que Redis ne répond pas : elle le sera au prochain démarrage.`, true);
      return false;
    }
    if (store === 'active') {
      const done = await getJson(RESTORED_KEY);
      if (done?.name === name) {
        log(`${name} a déjà été remise le ${when(done.at)} : rien n’est remis. Retire BACKUP_RESTORE.`);
        return false;
      }
    }

    const bytes = await openBucket(settings, { fetch: options.fetch, now: () => new Date(now()) }).get(name);
    if (!bytes) {
      log(`${name} n’est pas dans le bucket : rien n’est remis.`, true);
      return false;
    }
    const copy = JSON.parse((await unzip(bytes)).toString('utf8'));
    if (copy?.v !== 1 || !copy.room || typeof copy.room !== 'object') {
      log(`${name} n’est pas une copie que cette version sait lire : rien n’est remis.`, true);
      return false;
    }

    const back = [];
    const left = [];
    for (const [part, data] of Object.entries(copy.room)) {
      if (modules[part]?.restore(data, now())) {
        back.push(part);
        // What came back is newer than what Redis holds: it is written there.
        changed(part);
      } else left.push(part);
    }
    // The history comes back only where there is none: the one Redis has is read first.
    await syncActivity();
    const lines = restoreActivity(copy.activity) ? copy.activity.length : 0;
    // What is back stays back, noted or not.
    const noted = store !== 'active' || (await setJson(RESTORED_KEY, { name, at: now() }).then(() => true, () => false));
    log(
      `${name} remise (${back.join(', ') || 'rien'}${lines ? `, ${lines} ligne${lines > 1 ? 's' : ''} d’historique` : ''})` +
        `${left.length ? ` ; ${left.join(', ')} laissé(s) de côté, que cette version ne sait pas lire` : ''}. ` +
        (noted ? 'Retire BACKUP_RESTORE.' : 'Redis n’a pas pu le noter : retire BACKUP_RESTORE avant le prochain redémarrage, ou elle reviendra.'),
      !noted,
    );
    return back.length > 0;
  } catch (err) {
    log(`${name} n’a pas pu être remise, ${err.message}.`, true);
    return false;
  }
}
