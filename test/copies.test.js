// The copies of the room kept in a bucket, and how one is put back: `npm test`.
// The bucket is a fake one, in memory; the signature of the requests is tried in s3.test.js.

import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { gunzipSync, gzipSync } from 'node:zlib';

import { backupSettings } from '../lib/config.js';
import { copyName, copyNow, copyStatus, copyTime, RESTORED_KEY, restoreCopy, startCopies, stopCopies } from '../lib/copies.js';
import { enqueue, queued, resetLineup } from '../lib/lineup.js';
import { activityOf, addPerson, record, resetPeople, syncActivity } from '../lib/people.js';
import { keep, playlists, resetPlaylists } from '../lib/playlists.js';
import { resetRoom } from '../lib/room.js';
import { SNAPSHOTS } from '../lib/snapshots.js';
import { flushStore, startStore, status, stopStore } from '../lib/store.js';
import { fakeRedis } from './fake-redis.js';

const DAY = 24 * 3600_000;
const T0 = Date.parse('2026-12-14T03:00:00Z');
const SETTINGS = { endpoint: 'https://s3.example.org', bucket: 'salle', keyId: 'KEYID', secret: 'never in a log', region: 'auto', keep: 30, restore: null };
const uri = (n) => `youtube:${String(n).padStart(11, '0')}`;

/** A bucket in memory, as fetch reaches it: `files` is what it holds, `calls` what was asked, `down` makes it fail. */
function fakeBucket() {
  const state = { files: new Map(), calls: [], down: null };
  state.fetch = async (address, init) => {
    const url = new URL(address);
    const file = decodeURIComponent(url.pathname.replace(/^\/salle\/?/, ''));
    state.calls.push(`${init.method} ${file}${url.search}`);
    assert.match(init.headers.authorization, /^AWS4-HMAC-SHA256 Credential=KEYID\//);
    if (state.down) return state.down();
    if (init.method === 'PUT') state.files.set(file, Buffer.from(init.body));
    else if (init.method === 'DELETE') state.files.delete(file);
    else if (!file) {
      const names = [...state.files.keys()].filter((name) => name.startsWith(url.searchParams.get('prefix')));
      return new Response(`<ListBucketResult>${names.map((name) => `<Contents><Key>${name}</Key><Size>${state.files.get(name).length}</Size></Contents>`).join('')}</ListBucketResult>`);
    } else if (!state.files.has(file)) return new Response('<Error><Code>NoSuchKey</Code></Error>', { status: 404 });
    else return new Response(state.files.get(file));
    return new Response(null, { status: init.method === 'DELETE' ? 204 : 200 });
  };
  state.puts = () => state.calls.filter((call) => call.startsWith('PUT'));
  state.read = (name) => JSON.parse(gunzipSync(state.files.get(name)).toString('utf8'));
  return state;
}

async function until(check, ms = 3000) {
  const deadline = Date.now() + ms;
  while (!(await check())) {
    assert.ok(Date.now() < deadline, 'waited too long');
    await new Promise((done) => setTimeout(done, 5));
  }
}

function logbook() {
  const lines = [];
  return { lines, log: (line, trouble) => lines.push(`${trouble ? '! ' : ''}${line}`) };
}

/** Two parts of a room, as the store takes them. */
function parts(room) {
  return {
    one: { dump: () => room.one, restore: (data) => typeof data?.v === 'number' && ((room.one = data), true) },
    two: { dump: () => room.two, restore: (data) => typeof data?.v === 'number' && ((room.two = data), true) },
  };
}

function resetAll() {
  stopCopies();
  stopStore();
  resetLineup();
  resetPlaylists();
  resetPeople();
  resetRoom();
}

beforeEach(resetAll);
afterEach(resetAll);

test('the settings of the bucket: none without BACKUP_BUCKET, and a word for each one that cannot be used', () => {
  assert.equal(backupSettings({}), null);
  assert.equal(backupSettings({ BACKUP_ENDPOINT: 'https://s3.example.org', BACKUP_KEY_ID: 'a', BACKUP_SECRET: 'b' }), null);
  const env = { BACKUP_ENDPOINT: ' https://s3.example.org/ ', BACKUP_BUCKET: 'ma-salle', BACKUP_KEY_ID: 'KEYID', BACKUP_SECRET: 'shh' };
  assert.deepEqual(backupSettings(env), { endpoint: 'https://s3.example.org', bucket: 'ma-salle', keyId: 'KEYID', secret: 'shh', region: 'auto', keep: 30, restore: null });
  assert.deepEqual(
    (({ region, keep, restore }) => ({ region, keep, restore }))(backupSettings({ ...env, BACKUP_REGION: 'eu-west-3', BACKUP_KEEP: '7', BACKUP_RESTORE: copyName(T0) })),
    { region: 'eu-west-3', keep: 7, restore: 'salle/2026-12-14T03-00-00Z.json.gz' },
  );
  const refused = {
    BACKUP_ENDPOINT: [{ ...env, BACKUP_ENDPOINT: '' }, { ...env, BACKUP_ENDPOINT: 's3.example.org' }, { ...env, BACKUP_ENDPOINT: 'https://s3.example.org/ma-salle' }],
    BACKUP_BUCKET: [{ ...env, BACKUP_BUCKET: 'Ma Salle' }],
    BACKUP_KEY_ID: [{ ...env, BACKUP_KEY_ID: '' }],
    BACKUP_SECRET: [{ ...env, BACKUP_SECRET: ' ' }],
    BACKUP_KEEP: [{ ...env, BACKUP_KEEP: '0' }, { ...env, BACKUP_KEEP: 'beaucoup' }],
  };
  for (const [name, cases] of Object.entries(refused)) {
    for (const one of cases) {
      assert.throws(() => backupSettings(one), (err) => err.message.includes(name) && !err.message.includes('shh'), JSON.stringify(one));
    }
  }
});

test('the name of a copy says when it was made', () => {
  assert.equal(copyName(T0 + 59_999), 'salle/2026-12-14T03-00-59Z.json.gz');
  assert.equal(copyTime('salle/2026-12-14T03-00-59Z.json.gz'), T0 + 59_000);
  for (const name of ['', 'salle/', 'salle/2026-12-14.json.gz', 'autre/2026-12-14T03-00-59Z.json.gz', 'salle/2026-12-14T03-00-59Z.json.gz/x']) assert.equal(copyTime(name), null, name);
});

test('without settings no copy is made, and settings that cannot be used say one line', async () => {
  const { lines, log } = logbook();
  assert.equal(await startCopies(parts({}), { settings: null, log }), false);
  assert.deepEqual(copyStatus(), { state: 'off', last: null });
  process.env.BACKUP_BUCKET = 'ma-salle';
  try {
    assert.equal(await startCopies(parts({}), { log }), false);
    assert.equal(await restoreCopy(parts({}), { log }), false);
  } finally {
    delete process.env.BACKUP_BUCKET;
  }
  assert.deepEqual(lines, ['! Copie de secours désactivée : BACKUP_ENDPOINT doit être l’adresse du stockage, comme https://s3.example.org.']);
  assert.deepEqual(copyStatus(), { state: 'off', last: null });
});

test('the first copy goes soon after the start, then one a day: everything the room holds, compressed', async () => {
  const storage = fakeBucket();
  const { lines, log } = logbook();
  const clock = { at: T0 };
  const room = { one: { v: 1, text: 'un' }, two: null };
  addPerson('Alice', T0);
  record('asked', { name: 'Alice', detail: 'Un titre', now: T0 });

  assert.equal(await startCopies(parts(room), { settings: SETTINGS, fetch: storage.fetch, log, now: () => clock.at, firstLookMs: 5, lookMs: 10 }), true);
  assert.deepEqual(copyStatus(), { state: 'on', last: null });
  await until(() => storage.puts().length === 1);
  const first = 'salle/2026-12-14T03-00-00Z.json.gz';
  assert.deepEqual([...storage.files.keys()], [first]);
  // A part with nothing to keep is left out, as the store leaves it out.
  assert.deepEqual(storage.read(first), { v: 1, at: T0, room: { one: { v: 1, text: 'un' } }, activity: [{ at: T0, person: null, kind: 'asked', name: 'Alice', detail: 'Un titre' }] });
  await until(() => lines.length === 2);
  assert.deepEqual(lines, [
    'Copie de secours : aucune encore, la première part dans une minute.',
    `Copie de secours : ${first} faite, les 30 dernières sont gardées.`,
  ]);
  assert.deepEqual(copyStatus(), { state: 'on', last: T0 });

  // Looked at again and again, nothing more goes before a day has passed.
  clock.at = T0 + DAY - 1000;
  await new Promise((done) => setTimeout(done, 60));
  assert.equal(storage.puts().length, 1);
  room.one = { v: 1, text: 'deux' };
  clock.at = T0 + DAY;
  await until(() => storage.puts().length === 2);
  assert.deepEqual(storage.read('salle/2026-12-15T03-00-00Z.json.gz').room, { one: { v: 1, text: 'deux' } });
});

test('a server that starts again takes up where the copies are, and keeps the last ones only', async () => {
  const storage = fakeBucket();
  for (const days of [3, 2, 1]) storage.files.set(copyName(T0 - days * DAY), gzipSync('{}'));
  storage.files.set('salle/notes.txt', Buffer.from('not a copy'));
  storage.files.set('autre/2026-12-13T03-00-00Z.json.gz', Buffer.from('not ours'));
  const { lines, log } = logbook();
  const clock = { at: T0 - 3600_000 };

  await startCopies(parts({ one: { v: 1 } }), { settings: { ...SETTINGS, keep: 2 }, fetch: storage.fetch, log, now: () => clock.at, firstLookMs: 5, lookMs: 10 });
  assert.deepEqual(copyStatus(), { state: 'on', last: T0 - DAY });
  assert.match(lines[0], /^Copie de secours : la dernière est du 13\/12\/2026 04:00 \(salle\/2026-12-13T03-00-00Z\.json\.gz\)\.$/);
  // The last one is 23 hours old: not yet.
  await new Promise((done) => setTimeout(done, 60));
  assert.equal(storage.puts().length, 0);

  clock.at = T0;
  await until(() => storage.calls.filter((call) => call.startsWith('DELETE')).length === 2);
  assert.deepEqual([...storage.files.keys()].sort(), ['autre/2026-12-13T03-00-00Z.json.gz', 'salle/2026-12-13T03-00-00Z.json.gz', 'salle/2026-12-14T03-00-00Z.json.gz', 'salle/notes.txt']);
});

test('a storage that fails says it once, is tried again, and two days without a copy is late', async () => {
  const storage = fakeBucket();
  storage.files.set(copyName(T0 - DAY), gzipSync('{}'));
  const { lines, log } = logbook();
  const clock = { at: T0 };
  await startCopies(parts({ one: { v: 1 } }), { settings: SETTINGS, fetch: storage.fetch, log, now: () => clock.at, firstLookMs: 5, lookMs: 10 });
  storage.down = () => new Response('<Error><Code>AccessDenied</Code></Error>', { status: 403 });
  await until(() => lines.length === 2);
  await new Promise((done) => setTimeout(done, 60));
  assert.deepEqual(lines.slice(1), ['! Copie de secours : pas faite, le stockage refuse (HTTP 403, AccessDenied). Nouvel essai dans dix minutes.']);
  assert.ok(storage.puts().length > 1);
  assert.deepEqual(copyStatus(), { state: 'failing', last: T0 - DAY });
  clock.at = T0 + DAY;
  assert.deepEqual(copyStatus(), { state: 'late', last: T0 - DAY });

  // A try that began before the clock moved may still be on its way, and bears the name of the day before.
  const tried = storage.puts().length;
  await until(() => storage.puts().length >= tried + 2);
  storage.down = null;
  await until(() => copyStatus().state === 'on');
  assert.deepEqual(copyStatus(), { state: 'on', last: T0 + DAY });
  assert.equal(lines.every((line) => !line.includes('never in a log') && !line.includes('KEYID')), true);
});

test('copies stopped while the storage is being asked say nothing more, and nothing breaks', async () => {
  const storage = fakeBucket();
  const { lines, log } = logbook();
  // The storage holds its answer while `held`, until `answer()`.
  let held = true;
  let answer = null;
  const fetch = (address, init) => (held ? new Promise((resolve) => (answer = () => resolve(storage.fetch(address, init)))) : storage.fetch(address, init));
  const starting = { settings: SETTINGS, fetch, log, now: () => T0, firstLookMs: 60_000 };

  // While the bucket is read for the first time, whether it then answers or refuses.
  for (const down of [null, () => new Response('<Error><Code>AccessDenied</Code></Error>', { status: 403 })]) {
    answer = null;
    const started = startCopies(parts({ one: { v: 1 } }), starting);
    await until(() => answer);
    stopCopies();
    storage.down = down;
    answer();
    assert.equal(await started, false);
    assert.deepEqual(lines, []);
    assert.deepEqual(copyStatus(), { state: 'off', last: null });
  }
  storage.down = null;

  // While a copy is on its way: it ends, and is in the bucket.
  held = false;
  assert.equal(await startCopies(parts({ one: { v: 1 } }), starting), true);
  held = true;
  answer = null;
  const copying = copyNow();
  await until(() => answer);
  stopCopies();
  held = false;
  answer();
  assert.equal(await copying, copyName(T0));
  assert.deepEqual([...storage.files.keys()], [copyName(T0)]);
  assert.deepEqual(copyStatus(), { state: 'off', last: null });
});

test('no copy is made of a room that Redis has not given back yet', async (t) => {
  const redis = await fakeRedis({ password: 'pw' });
  t.after(() => redis.close());
  await redis.stop();
  await startStore(SNAPSHOTS, { settings: redis.settings, log: () => {}, restoreMs: 100, gatherMs: 10 });
  assert.equal(status().state, 'waiting');
  const storage = fakeBucket();
  const { lines, log } = logbook();
  await startCopies(SNAPSHOTS, { settings: SETTINGS, fetch: storage.fetch, log, now: () => T0, firstLookMs: 5, lookMs: 10 });
  await until(() => lines.length === 2);
  assert.equal(lines[1], '! Copie de secours : en attente de Redis, pour ne pas copier une salle qui n’est pas encore revenue.');
  assert.equal(storage.puts().length, 0);

  await redis.start();
  await until(() => storage.puts().length === 1, 8000);
});

test('a copy named in BACKUP_RESTORE is put back in place of what Redis holds, once', async (t) => {
  const redis = await fakeRedis({ password: 'pw' });
  t.after(() => redis.close());
  const storage = fakeBucket();
  const starting = (log, restore = null) => ({ settings: { ...SETTINGS, restore }, fetch: storage.fetch, log, now: () => T0 + 3600_000, firstLookMs: 60_000 });

  // The room of the day of the copy: a request, a playlist, someone with a link, a line of history.
  enqueue({ uri: uri(1), track: { name: 'Du jour de la copie', durationMs: 1000 }, by: 'a', avatar: null });
  keep({ key: 'youtube:playlist:PL1', source: 'youtube', name: 'Soirée', image: null, tracks: [{ uri: uri(2), name: 'Deux', artists: '', durationMs: 1000 }] });
  addPerson('Alice', T0);
  record('asked', { name: 'Alice', detail: 'Du jour de la copie', now: T0 });
  await startCopies(SNAPSHOTS, { settings: SETTINGS, fetch: storage.fetch, log: () => {}, now: () => T0, firstLookMs: 60_000 });
  const name = await copyNow();
  assert.equal(name, 'salle/2026-12-14T03-00-00Z.json.gz');

  // Later, Redis holds another room: a new server starts with it.
  resetAll();
  enqueue({ uri: uri(9), track: { name: 'Autre chose', durationMs: 1000 }, by: 'b', avatar: null });
  await startStore(SNAPSHOTS, { settings: redis.settings, log: () => {}, restoreMs: 500, gatherMs: 10 });
  await flushStore();
  resetAll();
  await startStore(SNAPSHOTS, { settings: redis.settings, log: () => {}, restoreMs: 500, gatherMs: 10 });
  assert.deepEqual(queued().map((one) => one.track.name), ['Autre chose']);

  const { lines, log } = logbook();
  assert.equal(await restoreCopy(SNAPSHOTS, starting(log, name)), true);
  assert.deepEqual(queued().map((one) => one.track.name), ['Du jour de la copie']);
  assert.deepEqual(playlists().map((one) => one.name), ['Soirée']);
  assert.deepEqual(activityOf({ now: T0 }).map((entry) => entry.detail), ['Du jour de la copie']);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^Copie de secours : salle\/2026-12-14T03-00-00Z\.json\.gz remise \(playlists, lineup, room, secret, people, 1 ligne d’historique\)\. Retire BACKUP_RESTORE\.$/);
  // Redis takes what came back, and remembers which copy it was.
  await flushStore();
  assert.ok(redis.data.get('sr:lineup').includes('Du jour de la copie') && !redis.data.get('sr:lineup').includes('Autre chose'));
  assert.deepEqual(JSON.parse(redis.data.get(RESTORED_KEY)), { name, at: T0 + 3600_000 });
  await syncActivity();
  await until(() => redis.data.has('sr:activity'));

  // The setting was left there: the next server starts from Redis, with what happened since.
  enqueue({ uri: uri(3), track: { name: 'Depuis', durationMs: 1000 }, by: 'a', avatar: null });
  await flushStore();
  resetAll();
  await startStore(SNAPSHOTS, { settings: redis.settings, log: () => {}, restoreMs: 500, gatherMs: 10 });
  assert.equal(await restoreCopy(SNAPSHOTS, starting(log, name)), false);
  assert.deepEqual(queued().map((one) => one.track.name), ['Du jour de la copie', 'Depuis']);
  assert.match(lines[1], /^Copie de secours : salle\/2026-12-14T03-00-00Z\.json\.gz a déjà été remise le 14\/12\/2026 05:00 : rien n’est remis\. Retire BACKUP_RESTORE\.$/);
});

test('a copy is not put back when it cannot be: no such copy, not a name, not readable, Redis away', async (t) => {
  const storage = fakeBucket();
  const room = { one: { v: 1, text: 'là' }, two: { v: 1, text: 'là aussi' } };
  const { lines, log } = logbook();
  const put = (restore) => restoreCopy(parts(room), { settings: { ...SETTINGS, restore }, fetch: storage.fetch, log, now: () => T0 });
  const name = copyName(T0 - DAY);

  assert.equal(await put(null), false);
  assert.equal(await put('latest'), false);
  assert.equal(await put(name), false);
  storage.files.set(name, Buffer.from('not gzip'));
  assert.equal(await put(name), false);
  storage.files.set(name, gzipSync(JSON.stringify({ v: 2, room: {} })));
  assert.equal(await put(name), false);
  storage.down = () => new Response('<Error><Code>AccessDenied</Code></Error>', { status: 403 });
  assert.equal(await put(name), false);
  assert.deepEqual(lines, [
    '! Copie de secours : BACKUP_RESTORE doit être le nom d’une copie, comme salle/2026-01-31T03-00-00Z.json.gz : rien n’est remis.',
    `! Copie de secours : ${name} n’est pas dans le bucket : rien n’est remis.`,
    `! Copie de secours : ${name} n’a pas pu être remise, incorrect header check.`,
    `! Copie de secours : ${name} n’est pas une copie que cette version sait lire : rien n’est remis.`,
    `! Copie de secours : ${name} n’a pas pu être remise, le stockage refuse (HTTP 403, AccessDenied).`,
  ]);
  assert.deepEqual(room, { one: { v: 1, text: 'là' }, two: { v: 1, text: 'là aussi' } });

  // A part this version cannot read is left as it is, and the others come back; without Redis nothing remembers.
  storage.down = null;
  storage.files.set(name, gzipSync(JSON.stringify({ v: 1, at: T0 - DAY, room: { one: { v: 1, text: 'revenu' }, two: 'illisible', three: { v: 1 } }, activity: 'rien' })));
  lines.length = 0;
  assert.equal(await put(name), true);
  assert.deepEqual(room, { one: { v: 1, text: 'revenu' }, two: { v: 1, text: 'là aussi' } });
  assert.deepEqual(lines, [`Copie de secours : ${name} remise (one) ; two, three laissé(s) de côté, que cette version ne sait pas lire. Retire BACKUP_RESTORE.`]);
  room.one = { v: 1, text: 'depuis' };
  assert.equal(await put(name), true);
  assert.equal(room.one.text, 'revenu');

  // Redis is set and away: nothing would remember, so nothing comes back.
  const redis = await fakeRedis({ password: 'pw' });
  t.after(() => redis.close());
  await redis.stop();
  await startStore(SNAPSHOTS, { settings: redis.settings, log: () => {}, restoreMs: 100, gatherMs: 10 });
  lines.length = 0;
  room.one = { v: 1, text: 'depuis' };
  assert.equal(await put(name), false);
  assert.equal(room.one.text, 'depuis');
  assert.deepEqual(lines, [`! Copie de secours : ${name} n’est pas remise tant que Redis ne répond pas : elle le sera au prochain démarrage.`]);
});
