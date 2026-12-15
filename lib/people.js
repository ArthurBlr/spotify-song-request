// @ts-check
// The people the admin gave a personal link to, the mode of the room, and
// what was done in it: for the admin to know who comes and what they do.
//
// A person is { id, name, seal, links, created, revoked, lastSeen }: `name` is
// the first name the admin gave them, `links` their personal links, LINKS_MAX
// at most, each { hash, created }, `hash` being the SHA-256 of its code. A code
// is drawn here, handed to the admin once, and written nowhere. A browser that
// opens one of the links is bound to its person by a signed cookie (lib/guard.js,
// linkOf), whichever link it was; a person may have several browsers. The
// cookie is signed with the `seal` of the person, which changes only when the
// admin replaces all their links: one more link leaves the browsers in, and
// replacing them sends every browser of theirs out.
//
// The mode: 'open', the default, where anyone with the address does
// everything, as before; or 'invite', where only the browsers bound to a
// person, those that hold a VIP code (lib/guard.js, vipOf: a code counts as
// an invitation), and the admin, do anything: the others are guests, who
// watch and listen.
//
// What was done: a history of { at, person, kind, detail, … }, capped, kept in
// memory and in Redis through the store's door (pushCapped), and per person
// and per day, counts of what is not worth a line: messages, reactions,
// sounds, time online. The content of a message is never kept here.
//
// The people, the mode, the bindings and the counts are a snapshot of the
// store (dumpPeople, restorePeople). Until the snapshot is back, nothing here
// changes for good: a code is not checked, the admin changes nothing, and the
// room is open, as it is without this feature.

import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

import { stir } from './events.js';
import { keyOf } from './room.js';
import { changed, pushCapped, range, ready, status } from './store.js';

// Codes are read aloud and pasted: no 0, o, 1, i nor l to mistake for another.
export const CODE_ALPHABET = '23456789abcdefghjkmnpqrstuvwxyz';
// 5 groups of 4 of 31 characters: about 99 bits.
const CODE_GROUPS = 5;
const CODE_GROUP = 4;
export const NAME_MAX = 40;
const PEOPLE_MAX = 300;
// The links a person holds at once: one per device, and a few lost messages.
export const LINKS_MAX = 10;

// The history: this many entries at most, and nothing older than this when read.
export const HISTORY_MAX = 5000;
export const HISTORY_DAYS = 30;
export const ACTIVITY_KEY = 'sr:activity';
// What the admin's view shows of it at once.
const SHOWN = 200;
const DAY_MS = 24 * 3600_000;
// A browser that polled within this long is on the page: as in lib/room.js.
const ONLINE_MS = 40_000;
// Someone whose page was away for longer than this comes in again.
const SESSION_GAP_MS = 15 * 60_000;
// A trip down to the back room counts once in this long.
const BACKROOM_GAP_MS = 30 * 60_000;
// When people were last seen, and how long they stayed, is written this often at most.
const SAVE_SEEN_MS = 5 * 60_000;
// As long as the cookie of a link lasts (lib/guard.js).
const BOUND_MS = 180 * DAY_MS;

// The days of the counts are those of the office.
const TIME_ZONE = 'Europe/Paris';
const DAYS = (() => {
  try {
    return new Intl.DateTimeFormat('en-GB', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
  } catch {
    return null;
  }
})();

const COUNTS = ['asked', 'skips', 'messages', 'sounds', 'reactions', 'online'];

let mode = 'open';
const people = new Map(); // id -> { id, name, seal, links: [{ hash, created }], created, revoked, lastSeen }
const bound = new Map(); // visitor id -> { person, at, code, key }: the browsers that came in with a link
const tallies = new Map(); // person id -> Map(day -> { asked, skips, messages, sounds, reactions, online })
const polls = new Map(); // 'p:<person>' or 'v:<visitor>' -> time of their last visible poll
const guests = new Map(); // visitor id -> time of their last visible poll, as a guest
const backroom = new Map(); // person or visitor -> time of their last trip down
const activity = []; // the history, oldest first
let pending = []; // what is not in Redis yet
let loaded = false; // whether the history in Redis was read back
let syncing = false;
let used = false; // whether this server ever had a person or a mode: until then, it keeps no snapshot
let settled = false; // whether the snapshot is back, or there is none to wait for
let askedSave = 0;

/** Whether the snapshot is back, or there is no Redis to wait for: until then, nothing here changes for good. */
export function settledNow() {
  if (!settled) {
    const { state } = status();
    if (state === 'off' || state === 'active') settled = true;
  }
  return settled;
}

/** Asks the store to write the snapshot. Not before it is back: it would replace it. */
function save() {
  if (!settledNow()) return;
  changed('people');
}

/** The same, for what moves at every poll: once in a while. */
function saveSoon(now) {
  if (now - askedSave < SAVE_SEEN_MS) return;
  askedSave = now;
  save();
}

// --- Codes --------------------------------------------------------------------------

/** A new code: random, 5 groups of 4 characters, such as k7pm-3xqa-9fhd-2wtc-mnb4. */
export function newCode() {
  const groups = [];
  for (let g = 0; g < CODE_GROUPS; g += 1) {
    let group = '';
    for (let c = 0; c < CODE_GROUP; c += 1) group += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
    groups.push(group);
  }
  return groups.join('-');
}

/** The SHA-256 of a code, in hex, whatever its case and its dashes or spaces. */
export function hashCode(code) {
  const plain = String(code ?? '')
    .toLowerCase()
    .replace(/[^0-9a-z]/g, '');
  return createHash('sha256').update(plain).digest('hex');
}

/** The person one of whose links has a code of SHA-256 `hash`, compared in constant time; undefined when none. */
export function byHash(hash) {
  const shown = Buffer.from(String(hash), 'hex');
  let found;
  for (const person of people.values()) {
    for (const link of person.links) {
      const known = Buffer.from(link.hash, 'hex');
      if (known.length === shown.length && timingSafeEqual(known, shown) && !found) found = person;
    }
  }
  return found;
}

/** A new seal: what the cookies of a person's browsers are signed with, until their links are replaced. */
function newSeal() {
  return randomBytes(32).toString('hex');
}

/** The person `id`, or undefined. */
export function byId(id) {
  return typeof id === 'string' ? people.get(id) : undefined;
}

/** What lib/guard.js needs to check a link: linkOf(request, cfg, visitorId, code, DIRECTORY). */
export const DIRECTORY = { byId, byHash, hashCode, settled: () => settledNow() };

// --- The mode ---------------------------------------------------------------------------

// What a guest is told when they try something, and what the page says to them all along.
export const GUEST_MESSAGE = 'Tu regardes en invité : demande ton lien personnel à l’admin pour participer.';

/** 'open' or 'invite'. */
export function currentMode() {
  return mode;
}

/** Whether only those with a link, and the admin, may do anything. */
export function inviteOnly() {
  return mode === 'invite';
}

// --- The people, as the admin makes them ------------------------------------------------

/** A first name as the admin types it: one line, plain, NAME_MAX characters at most. */
export function cleanName(text) {
  const plain = String(text ?? '')
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .replace(/[\p{Cc}‪-‮⁦-⁩]/gu, '')
    .trim();
  return [...plain].slice(0, NAME_MAX).join('').trim();
}

function nameTaken(name, except = null) {
  const folded = name.toLocaleLowerCase('fr');
  return [...people.values()].some((one) => one.id !== except && one.name.toLocaleLowerCase('fr') === folded);
}

/** Why the admin cannot change the people now: 'later' until the snapshot is back, or null. */
function notNow() {
  return settledNow() ? null : 'later';
}

/**
 * A new person called `name`: { outcome, person, code }. `outcome` is 'added',
 * 'later' while the snapshot is not back, 'name' when nothing is left of the
 * name, 'taken' when someone already has it, or 'full'. `code` is theirs, for
 * the admin to hand on: it is not kept.
 */
export function addPerson(name, now = Date.now()) {
  const later = notNow();
  if (later) return { outcome: later };
  const clean = cleanName(name);
  if (!clean) return { outcome: 'name' };
  if (nameTaken(clean)) return { outcome: 'taken' };
  if (people.size >= PEOPLE_MAX) return { outcome: 'full' };
  const code = newCode();
  let id;
  do id = randomBytes(6).toString('base64url');
  while (people.has(id));
  const person = { id, name: clean, seal: newSeal(), links: [{ hash: hashCode(code), created: now }], created: now, revoked: null, lastSeen: null };
  people.set(id, person);
  used = true;
  save();
  return { outcome: 'added', person, code };
}

/** What a change of the admin's gives: { outcome, person } where outcome is 'done', 'later' or 'unknown'. */
function change(id, run) {
  const later = notNow();
  if (later) return { outcome: later };
  const person = byId(id);
  if (!person) return { outcome: 'unknown' };
  const outcome = run(person) ?? 'done';
  if (outcome === 'done') {
    save();
    stir();
  }
  return { outcome, person };
}

/**
 * One more link for person `id`, for another device or a lost message: their
 * other links go on working, and so do their browsers. { outcome, person,
 * code }, outcome 'links' when they hold LINKS_MAX already.
 */
export function addLink(id, now = Date.now()) {
  /** @type {string | null} */
  let code = null;
  const result = change(id, (person) => {
    if (person.links.length >= LINKS_MAX) return 'links';
    code = newCode();
    person.links.push({ hash: hashCode(code), created: now });
    return 'done';
  });
  return { ...result, code };
}

/**
 * Replaces every link of person `id` with a new one, for a link that went
 * round: the old ones stop working, and every browser of theirs has to open
 * the new one. { outcome, person, code }.
 */
export function replaceLinks(id, now = Date.now()) {
  /** @type {string | null} */
  let code = null;
  const result = change(id, (person) => {
    code = newCode();
    person.seal = newSeal();
    person.links = [{ hash: hashCode(code), created: now }];
  });
  return { ...result, code };
}

/** Gives person `id` another first name. outcome 'name' or 'taken' when it cannot be that one. */
export function renamePerson(id, name) {
  return change(id, (person) => {
    const clean = cleanName(name);
    if (!clean) return 'name';
    if (nameTaken(clean, person.id)) return 'taken';
    person.name = clean;
    return 'done';
  });
}

/** Takes their access away from person `id`, at their next request; or gives it back. */
export function revokePerson(id, revoked = true, now = Date.now()) {
  return change(id, (person) => {
    person.revoked = revoked ? (person.revoked ?? now) : null;
  });
}

/** Forgets person `id`: their link, their browsers and their counts. Their lines of history lose their name. */
export function deletePerson(id) {
  return change(id, (person) => {
    people.delete(person.id);
    tallies.delete(person.id);
    for (const [visitor, binding] of bound) if (binding.person === person.id) bound.delete(visitor);
  });
}

/** Sets the mode: 'open' or 'invite'. { outcome }: 'done', 'same', 'later' or 'bad'. */
export function setMode(next) {
  if (next !== 'open' && next !== 'invite') return { outcome: 'bad' };
  const later = notNow();
  if (later) return { outcome: later };
  if (next === mode) return { outcome: 'same' };
  mode = next;
  used = true;
  save();
  // Every page asks again at once: the guests see it, and so do the others.
  stir();
  return { outcome: 'done' };
}

// --- Browsers and visits ----------------------------------------------------------------------

/** The short mark of the seal of the person a browser came in for: replacing their links makes it stale. */
function codeMark(person) {
  return person.seal.slice(0, 12);
}

/** Whether visitor `id` came in with a link of a person that still counts, who still has access: that person, or null. */
function linkedPerson(visitorId) {
  const binding = bound.get(visitorId);
  const person = binding && people.get(binding.person);
  return person && !person.revoked && binding.code === codeMark(person) ? person : null;
}

/** Visitor `visitorId` came with the link, or the cookie, of `person`. */
export function bind(visitorId, person, now = Date.now()) {
  if (!visitorId || !person) return;
  const known = bound.get(visitorId);
  const code = codeMark(person);
  if (known?.person === person.id && known.code === code) {
    known.at = now;
    return;
  }
  bound.set(visitorId, { person: person.id, at: now, code, key: keyOf(visitorId) });
  save();
}

function tallyOf(personId, now) {
  const day = dayOf(now);
  let days = tallies.get(personId);
  if (!days) {
    days = new Map();
    tallies.set(personId, days);
  }
  let counts = days.get(day);
  if (!counts) {
    counts = Object.fromEntries(COUNTS.map((name) => [name, 0]));
    days.set(day, counts);
  }
  return counts;
}

/** Adds one to `what` ('asked', 'skips', 'messages', 'sounds' or 'reactions') for person `personId`, today. */
export function count(personId, what, now = Date.now()) {
  if (!personId || !people.has(personId) || !COUNTS.includes(what)) return;
  tallyOf(personId, now)[what] += 1;
  people.get(personId).lastSeen = now;
  saveSoon(now);
}

/**
 * A poll from visitor `visitorId`: `person` is the person their link is for,
 * or null; `admin` whether they run the page; `guest` whether they only
 * watch; `away` whether the page is off screen; `name` their pseudo. Notes
 * when someone comes in, how long a person stays, and who watches as a guest.
 */
export function visit(visitorId, /** @type {{ person?: any, admin?: boolean, guest?: boolean, away?: boolean, name?: string, now?: number }} */ { person = null, admin = false, guest = false, away = false, name = '', now = Date.now() } = {}) {
  if (!visitorId) return;
  if (person) {
    person.lastSeen = now;
    saveSoon(now);
  }
  if (away) return;
  if (guest) guests.set(visitorId, now);
  else guests.delete(visitorId);
  const who = person ? `p:${person.id}` : `v:${visitorId}`;
  const last = polls.get(who);
  if (person && last !== undefined && now - last < ONLINE_MS) tallyOf(person.id, now).online += now - last;
  if (last === undefined || now - last >= SESSION_GAP_MS) {
    record('in', { person: person?.id ?? null, admin, guest, name, now });
  }
  polls.set(who, now);
  if (polls.size > 5000) {
    for (const [key, at] of polls) if (now - at >= SESSION_GAP_MS) polls.delete(key);
  }
}

/** How many guests have the page on screen. */
export function guestCount(now = Date.now()) {
  for (const [id, at] of guests) if (now - at >= ONLINE_MS) guests.delete(id);
  return guests.size;
}

/** The person bound to visitor `visitorId` with a link that still counts: their id, or null. */
export function personIdOf(visitorId) {
  return linkedPerson(visitorId)?.id ?? null;
}

/** The first names of the people behind the keys of the room (lib/room.js keyOf): key -> name. For the admin only. */
export function realNames() {
  const names = new Map();
  for (const binding of bound.values()) {
    const person = people.get(binding.person);
    if (person) names.set(binding.key, person.name);
  }
  return names;
}

// --- The history ---------------------------------------------------------------------------

/**
 * Writes down that someone did something: `kind` is what, `detail` the few
 * words that go with it (a title, a place), `person` the person it was, null
 * for someone without a link, `name` their pseudo then. `admin` and `guest`
 * are there only when true.
 */
export function record(kind, /** @type {{ person?: string | null, admin?: boolean, guest?: boolean, name?: string, detail?: object | null, now?: number }} */ { person = null, admin = false, guest = false, name = '', detail = null, now = Date.now() } = {}) {
  // Nothing is written down where nobody was ever given a link: the room is as it always was.
  if (!people.size) return;
  const entry = { at: now, person, kind };
  if (admin) entry.admin = true;
  if (guest) entry.guest = true;
  if (name) entry.name = name;
  if (detail) entry.detail = detail;
  activity.push(entry);
  if (activity.length > HISTORY_MAX) activity.splice(0, activity.length - HISTORY_MAX);
  pending.push(entry);
  if (pending.length > HISTORY_MAX) pending.splice(0, pending.length - HISTORY_MAX);
  if (person && people.has(person)) {
    people.get(person).lastSeen = now;
    saveSoon(now);
  }
  void syncActivity();
}

/**
 * A trip down to the back room, by person `person` or visitor `visitorId`:
 * written once in a while, not at each visit of the cook.
 */
export function wentDown({ person = null, visitorId = null, admin = false, name = '', now = Date.now() } = {}) {
  const who = person ? `p:${person}` : `v:${visitorId}`;
  const last = backroom.get(who);
  if (last !== undefined && now - last < BACKROOM_GAP_MS) return;
  backroom.set(who, now);
  if (backroom.size > 2000) for (const [key, at] of backroom) if (now - at >= BACKROOM_GAP_MS) backroom.delete(key);
  record('backroom', { person, admin, name, now });
}

const isEntry = (entry) =>
  Boolean(entry) && typeof entry === 'object' && Number.isFinite(entry.at) && typeof entry.kind === 'string' && (entry.person === null || typeof entry.person === 'string');

/** The whole history, oldest first, for a copy of the room (lib/copies.js). */
export function dumpActivity() {
  return [...activity];
}

/**
 * Puts back the history a copy of the room held, where there is none: one
 * that has lines already keeps them, and false comes back. With a Redis, call
 * it once its own history was read (syncActivity).
 */
export function restoreActivity(entries) {
  if (activity.length || !Array.isArray(entries)) return false;
  const back = entries.filter(isEntry).slice(-HISTORY_MAX);
  activity.push(...back);
  pending.push(...back);
  return back.length > 0;
}

/**
 * Keeps Redis in step with the history: reads it back once, then adds what
 * it lacks. Never waits on anyone, never throws: what fails is tried again at
 * the next line, or the next look of the admin.
 */
export async function syncActivity() {
  if (syncing || !ready()) return;
  syncing = true;
  try {
    if (!loaded) {
      const back = (await range(ACTIVITY_KEY, -HISTORY_MAX, -1)).filter(isEntry);
      // What was written since the start comes after what Redis had.
      const since = activity.splice(0);
      activity.push(...back, ...since);
      if (activity.length > HISTORY_MAX) activity.splice(0, activity.length - HISTORY_MAX);
      loaded = true;
    }
    while (pending.length) {
      await pushCapped(ACTIVITY_KEY, pending[0], HISTORY_MAX);
      pending.shift();
    }
  } catch (err) {
    // A history that cannot be read is left as it is: what comes next is still written.
    if (err instanceof SyntaxError) loaded = true;
    // Otherwise Redis went, or refused: the next line tries again.
  } finally {
    syncing = false;
  }
}

/**
 * The history, the latest first, from the last HISTORY_DAYS days:
 * `person` keeps only theirs, 'anon' only what was done without a link.
 */
export function activityOf(/** @type {{ person?: string | null, limit?: number, now?: number }} */ { person = null, limit = SHOWN, now = Date.now() } = {}) {
  const since = now - HISTORY_DAYS * DAY_MS;
  const shown = [];
  for (let i = activity.length - 1; i >= 0 && shown.length < limit; i -= 1) {
    const entry = activity[i];
    if (entry.at < since) break;
    if (person === 'anon' ? entry.person !== null : person && entry.person !== person) continue;
    shown.push(entry);
  }
  return shown;
}

// --- What the admin sees -----------------------------------------------------------------------

/** The day of moment `at` in the office, as 2026-12-08. */
export function dayOf(at) {
  if (!DAYS) return new Date(at).toISOString().slice(0, 10);
  const parts = Object.fromEntries(DAYS.formatToParts(at).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/** The counts of person `id` over the `days` days that end today. */
function sumOf(id, days, now) {
  const total = Object.fromEntries(COUNTS.map((name) => [name, 0]));
  const kept = tallies.get(id);
  if (!kept) return total;
  const wanted = new Set(Array.from({ length: days }, (_, i) => dayOf(now - i * DAY_MS)));
  for (const [day, counts] of kept) {
    if (!wanted.has(day)) continue;
    for (const name of COUNTS) total[name] += counts[name] ?? 0;
  }
  total.online = Math.round(total.online / 60_000);
  return total;
}

/**
 * Who has a link and how the room stands, for the admin: `present` lists the
 * visitors on the page, [{ id, admin, vip }] (lib/room.js). Those without a
 * link are counted, the admin apart, and among them those who hold a VIP code.
 */
export function peopleView(present = [], /** @type {{ person?: string | null, now?: number }} */ { person: filter = null, now = Date.now() } = {}) {
  void syncActivity();
  let linked = 0;
  let unlinked = 0;
  let vips = 0;
  for (const one of present) {
    if (linkedPerson(one.id)) linked += 1;
    else if (!one.admin) {
      unlinked += 1;
      if (one.vip) vips += 1;
    }
  }
  const browsers = new Map();
  for (const [visitorId, binding] of bound) {
    if (linkedPerson(visitorId)?.id === binding.person) browsers.set(binding.person, (browsers.get(binding.person) ?? 0) + 1);
  }
  const list = [...people.values()]
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'))
    .map((person) => ({
      id: person.id,
      name: person.name,
      created: person.created,
      revoked: person.revoked,
      lastSeen: person.lastSeen,
      links: person.links.length,
      online: !person.revoked && now - (polls.get(`p:${person.id}`) ?? -Infinity) < ONLINE_MS,
      browsers: browsers.get(person.id) ?? 0,
      today: sumOf(person.id, 1, now),
      week: sumOf(person.id, 7, now),
      tracks: activityOf({ person: person.id, limit: HISTORY_MAX, now })
        .filter((entry) => entry.kind === 'add' && entry.detail?.title)
        .slice(0, 5)
        .map(({ at, detail }) => ({ at, title: detail.title, artist: detail.artist ?? '' })),
    }));
  return {
    mode,
    linksMax: LINKS_MAX,
    people: list,
    present: { total: present.length, linked, unlinked, vips, guests: guestCount(now) },
    activity: activityOf({ person: filter, now }),
  };
}

// --- Snapshot ------------------------------------------------------------------------------------
// What the store keeps (lib/store.js): the people, the mode, the browsers
// that came in with a link, and the counts of the last HISTORY_DAYS days.
// Nothing at all until this server had a person or a mode: a room that never
// used it writes nothing new.
//
// Version 1 gave each person one code, its hash in `hash`, and signed their
// cookies with it. It comes back as a person with that one link and that hash
// for seal: their browsers stay in, and their link goes on working.

const isRecord = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const isTime = (value) => value === null || Number.isFinite(value);
const isHex = (value) => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
const isLink = (link) => isRecord(link) && isHex(link.hash) && Number.isFinite(link.created);
const isPerson = (one, v) =>
  isRecord(one) &&
  typeof one.id === 'string' &&
  typeof one.name === 'string' &&
  (v === 1 ? isHex(one.hash) : isHex(one.seal) && Array.isArray(one.links) && one.links.every(isLink)) &&
  Number.isFinite(one.created) &&
  isTime(one.revoked) &&
  isTime(one.lastSeen);
const isBinding = (pair) =>
  Array.isArray(pair) && typeof pair[0] === 'string' && isRecord(pair[1]) && typeof pair[1].person === 'string' && Number.isFinite(pair[1].at) && typeof pair[1].code === 'string';
const isTally = (pair) =>
  Array.isArray(pair) &&
  typeof pair[0] === 'string' &&
  Array.isArray(pair[1]) &&
  pair[1].every((day) => Array.isArray(day) && typeof day[0] === 'string' && isRecord(day[1]));

/** The people, the mode, the browsers and the counts, as plain data; null while there is nothing to keep. */
export function dumpPeople(now = Date.now()) {
  if (!used) return null;
  const oldest = dayOf(now - HISTORY_DAYS * DAY_MS);
  for (const days of tallies.values()) for (const day of days.keys()) if (day < oldest) days.delete(day);
  // A browser not seen for as long as its cookie lasts is gone.
  for (const [visitor, binding] of bound) if (now - binding.at > BOUND_MS) bound.delete(visitor);
  return {
    v: 2,
    mode,
    people: [...people.values()].map(({ id, name, seal, links, created, revoked, lastSeen }) => ({
      id,
      name,
      seal,
      links: links.map(({ hash, created: at }) => ({ hash, created: at })),
      created,
      revoked,
      lastSeen,
    })),
    bound: [...bound].map(([visitor, { person, at, code }]) => [visitor, { person, at, code }]),
    tallies: [...tallies].map(([person, days]) => [person, [...days]]),
  };
}

/**
 * Puts back what `dumpPeople` gave, or a snapshot of version 1. Returns false,
 * and changes nothing, when `data` is not a snapshot of either.
 */
export function restorePeople(data) {
  const v = data?.v;
  const valid =
    (v === 1 || v === 2) &&
    (data.mode === 'open' || data.mode === 'invite') &&
    Array.isArray(data.people) &&
    data.people.every((one) => isPerson(one, v)) &&
    Array.isArray(data.bound) &&
    data.bound.every(isBinding) &&
    Array.isArray(data.tallies) &&
    data.tallies.every(isTally);
  if (!valid) return false;

  mode = data.mode;
  people.clear();
  for (const one of data.people) {
    const [seal, links] =
      v === 1 ? [one.hash, [{ hash: one.hash, created: one.created }]] : [one.seal, one.links.map(({ hash, created }) => ({ hash, created }))];
    people.set(one.id, { id: one.id, name: one.name, seal, links, created: one.created, revoked: one.revoked, lastSeen: one.lastSeen });
  }
  bound.clear();
  for (const [visitor, { person, at, code }] of data.bound) {
    if (people.has(person)) bound.set(visitor, { person, at, code, key: keyOf(visitor) });
  }
  tallies.clear();
  for (const [person, days] of data.tallies) {
    if (!people.has(person)) continue;
    const kept = new Map();
    for (const [day, counts] of days) kept.set(day, Object.fromEntries(COUNTS.map((name) => [name, Number(counts[name]) || 0])));
    tallies.set(person, kept);
  }
  used = true;
  return true;
}

/** Forgets everyone, and goes back to the open mode. Tests start from here. */
export function resetPeople() {
  mode = 'open';
  people.clear();
  bound.clear();
  tallies.clear();
  polls.clear();
  guests.clear();
  backroom.clear();
  activity.length = 0;
  pending = [];
  loaded = false;
  syncing = false;
  used = false;
  settled = false;
  askedSave = 0;
}
