// @ts-check
// The wardrobe: the avatar items people win instead of choosing, and who owns
// which. The items are declared once, with their drawings, in public/won.js;
// the server decides who owns them and never takes the page's word for it.
//
// Things are owned by an OWNER: the person, for a browser that came in with a
// personal link that counts (lib/people.js), and the visitor otherwise, as
// 'p:<person id>' or 'v:<visitor id>'. A browser that found items as a plain
// visitor and later comes in with a link brings them to its person: nobody
// loses what they found. Only the owners who hold something are kept, OWNERS_MAX
// at most: past that, the one not seen for the longest goes.
//
// A won item is worn like any choice of its list, by its number (from 300
// on, or one of the first numbers, of a choice that was open to all before):
// lib/room.js passes that number on for its owners only (cleanAvatar), and
// anyone else is drawn with the first choice of the list.
//
// Those who wore a choice that was open to all keep it: the first look an
// owner sends gives them, once and silently, the items it shows of those
// (keepWorn), until KEEP_WORN_UNTIL.
//
// Whoever has found everything there is to find (foundAll) gets the cape,
// CAPE, once, with its own line in the journal: right after the item that
// completes the set, whatever handed it out, or at their next request when
// the set was completed otherwise (two browsers of a person that meet, a
// snapshot that comes back).
//
// What a hidden thing of the page uses, from its own route:
// - finderOf(request) tells who asks, as the other routes do: { visitorId,
//   personId, owner, admin, guest, cookie };
// - award(finder, itemId) hands an item out, writes it in the journal for the
//   room, and makes every page ask again: its owner sees it in the editor.
//   Its id is the one of public/won.js, such as 'extra-hat' for a former
//   open choice, or the id of an item made to be won. The journal says « X a
//   déniché : … », or what its option `says` puts in place of « a déniché »;
// - mayTry(owner, eggId, everyMs) keeps someone from trying too often, in
//   memory; markOf(owner, key) and setMark(owner, key, number) keep a number
//   per owner with the snapshot, for what must outlive a restart: a count
//   that builds up over days, the day something was last done;
// - draw(chances, random) picks an outcome on the server.
// There is no route that gives an item: only the server's own code does.
//
// Who owns what is a snapshot of the store (dumpWardrobe, restoreWardrobe),
// key sr:wardrobe. Until it is back, what is handed out is kept in memory,
// merged with the snapshot once it comes, and written then.

import { CHOICES, OPEN, WON, WON_ITEMS, WON_SPAN } from '../public/won.js';
import { getConfig } from './config.js';
import { adminOf, identify, linkOf, vipOf } from './guard.js';
import { bind, DIRECTORY, inviteOnly } from './people.js';
import { act, HOST_EXTRA, note } from './room.js';
import { CATALOGUE } from './secret-shop.js';
import { changed, status } from './store.js';

export const LISTS = ['style', 'color', 'body', 'extra'];
// Owners kept at most: past that, the one not seen for the longest goes.
export const OWNERS_MAX = 2000;
// When owners were last seen is written this often at most, when nothing else changes.
const SAVE_SEEN_MS = 5 * 60_000;
// The waits of mayTry kept at most, before those that have run out are dropped.
const TRIES_MAX = 5000;
// The marks one owner keeps at most, and what their keys look like.
const MARKS_MAX = 16;
const MARK_KEY = /^[a-z][a-z0-9-]{0,31}$/;
// The item for whoever has found everything else (foundAll).
export const CAPE = 'extra-cape';
// The visitors last seen for each owner kept at most, for the journal's line of the cape.
const VOICES_MAX = 5000;

let items = new Map(); // item id -> { id, list, n, name, rare }
let bonuses = new Set(); // ids of the items marked `bonus` in public/won.js
const owners = new Map(); // owner -> { seen, items: Map(item id -> when found), marks?: Map(key -> number) }, the least recently seen first
const tries = new Map(); // '<owner> <egg id>' -> when the next try is allowed
const kept = new Map(); // owner -> when keepWorn looked at their look, the earliest first
const voices = new Map(); // owner -> the visitor id that last came for them, the latest last
let used = false; // whether anything was ever owned here: until then, no snapshot is written
let settled = false; // whether the snapshot is back, or there is none to wait for
let unsaved = false; // something changed before the snapshot was back
let askedSave = 0;

// --- The registry ----------------------------------------------------------------

/**
 * Whether `n` may be the number of an item of `list`: from WON on, or among
 * the first CHOICES past those open to all, the host's crown apart.
 */
function wonNumber(list, n) {
  if (!Number.isInteger(n)) return false;
  if (n >= WON) return n < WON + WON_SPAN;
  return n >= OPEN[list] && n < CHOICES && !(list === 'extra' && n === HOST_EXTRA);
}

/**
 * Why `list` of items cannot be the registry, or null when it can: each one
 * needs an id, a list, a number of its own in that list that is not open to
 * all (wonNumber), and a name.
 */
export function registryProblem(list) {
  if (!Array.isArray(list)) return 'not a list';
  const ids = new Set();
  const numbers = new Set();
  for (const item of list) {
    const where = JSON.stringify(item?.id ?? null);
    if (!item || typeof item.id !== 'string' || !/^[a-z0-9-]{1,40}$/.test(item.id)) return `bad id ${where}`;
    if (ids.has(item.id)) return `id ${where} twice`;
    if (!LISTS.includes(item.list)) return `bad list for ${where}`;
    if (!wonNumber(item.list, item.n)) return `bad number for ${where}`;
    if (numbers.has(`${item.list}:${item.n}`)) return `number ${item.n} of ${item.list} twice`;
    if (typeof item.name !== 'string' || !item.name.trim()) return `no name for ${where}`;
    ids.add(item.id);
    numbers.add(`${item.list}:${item.n}`);
  }
  return null;
}

/** Makes `list` the registry: what the server knows of each item, without its drawings. */
function useRegistry(list) {
  const problem = registryProblem(list);
  if (problem) throw new Error(`The items won (public/won.js) are not right: ${problem}.`);
  items = new Map(list.map(({ id, list: field, n, name, rare }) => [id, { id, list: field, n, name, rare: Boolean(rare) }]));
  bonuses = new Set(list.filter((item) => item.bonus).map((item) => item.id));
}

useRegistry(WON_ITEMS);

/** The item `id`, { id, list, n, name, rare }, or undefined when there is no such item. */
export function itemOf(id) {
  return typeof id === 'string' ? items.get(id) : undefined;
}

/** How many items there are to find. */
export function itemCount() {
  return items.size;
}

// --- Owners ---------------------------------------------------------------------------

/** Whether the snapshot is back, or there is no Redis to wait for. */
function settledNow() {
  if (!settled) {
    const { state } = status();
    if (state === 'off' || state === 'active') settled = true;
  }
  return settled;
}

/** Asks the store to write who owns what; not before the snapshot is back, which it would replace. */
function save() {
  used = true;
  if (settledNow()) {
    unsaved = false;
    changed('wardrobe');
  } else {
    unsaved = true;
  }
}

/** The owner of what a browser finds: its person when it came in with a link that counts, itself otherwise. */
export function ownerOf(visitorId, personId = null) {
  if (personId) return `p:${personId}`;
  return visitorId ? `v:${visitorId}` : null;
}

/** Owner `owner` was seen now: they go to the end of the line of those dropped first. */
function touch(owner, now) {
  const held = owners.get(owner);
  if (!held) return;
  owners.delete(owner);
  held.seen = now;
  owners.set(owner, held);
  if (now - askedSave >= SAVE_SEEN_MS) {
    askedSave = now;
    save();
  }
}

/** The things `owner` holds, made when they have none yet: the one seen the longest ago goes when there are too many. */
function holdingsOf(owner, now) {
  let held = owners.get(owner);
  if (!held) {
    held = { seen: now, items: new Map() };
    owners.set(owner, held);
    while (owners.size > OWNERS_MAX) owners.delete(owners.keys().next().value);
  }
  return held;
}

/**
 * The owner for a browser, visitor `visitorId`, that came in with the link of
 * person `personId` or without one; null without a visitor. What the browser
 * found as a plain visitor moves to its person. The pages ask at every poll.
 */
export function settleOwner(visitorId, personId = null, now = Date.now()) {
  const owner = ownerOf(visitorId, personId);
  if (!owner) return null;
  voices.delete(owner);
  voices.set(owner, visitorId);
  while (voices.size > VOICES_MAX) voices.delete(voices.keys().next().value);
  const alone = personId ? owners.get(ownerOf(visitorId)) : null;
  if (alone) {
    const held = holdingsOf(owner, now);
    for (const [id, at] of alone.items) if (!held.items.has(id)) held.items.set(id, at);
    mergeMarks(held, alone.marks);
    owners.delete(ownerOf(visitorId));
    save();
  }
  touch(owner, now);
  if (unsaved && settledNow()) save();
  giveCape(owner, now);
  return owner;
}

/** Gives item `itemId` to `owner`, and nothing more: true when it is theirs now and was not before. */
function give(owner, itemId, now) {
  if (!owner || !items.has(itemId)) return false;
  if (owners.get(owner)?.items.has(itemId)) return false;
  holdingsOf(owner, now).items.set(itemId, now);
  touch(owner, now);
  save();
  return true;
}

/**
 * Gives item `itemId` to `owner`: true when it is theirs now and was not
 * before. When it completes what there is to find, the cape follows.
 */
export function grant(owner, itemId, now = Date.now()) {
  if (!give(owner, itemId, now)) return false;
  giveCape(owner, now);
  return true;
}

/**
 * Whether `owner` holds every item there is to find: all those of the
 * registry but the cape itself, those of CATALOGUE (lib/secret-shop.js), and
 * the bonus ones (public/won.js). Never for an empty set.
 */
export function foundAll(owner) {
  const held = owners.get(owner)?.items;
  if (!held) return false;
  const apart = new Set([CAPE, ...bonuses, ...CATALOGUE.map((entry) => entry.id)]);
  const wanted = [...items.keys()].filter((id) => !apart.has(id));
  return wanted.length > 0 && wanted.every((id) => held.has(id));
}

/**
 * Gives `owner` the cape once they have found everything (foundAll), with
 * its line in the journal under the visitor who last came for them, and the
 * admin's mark when `admin`: true when it is given now, never twice.
 */
function giveCape(owner, now, admin = false) {
  const cape = items.get(CAPE);
  if (!cape || !owner || owners.get(owner)?.items.has(CAPE) || !foundAll(owner)) return false;
  give(owner, CAPE, now);
  const visitorId = voices.get(owner) ?? (owner.startsWith('v:') ? owner.slice(2) : null);
  if (visitorId) act(visitorId, 'did', 'found', { now });
  note(visitorId, `a tout déniché et repart avec la ${cape.name.toLowerCase()}${cape.rare ? ' (rare)' : ''}`, now, admin);
  return true;
}

/** Adds the marks `more` to those of `held`: for a key both have, the larger number stays. */
function mergeMarks(held, more) {
  if (!more?.size) return;
  held.marks ??= new Map();
  for (const [key, value] of more) {
    if (held.marks.has(key)) held.marks.set(key, Math.max(held.marks.get(key), value));
    else if (held.marks.size < MARKS_MAX) held.marks.set(key, value);
  }
}

/** The number `owner` keeps under `key`, null when they keep none. */
export function markOf(owner, key) {
  return owners.get(owner)?.marks?.get(key) ?? null;
}

/**
 * Keeps the number `value` for `owner` under `key` (lower-case letters, digits
 * and dashes), with the snapshot: a count, a day, a time. Marks are made to
 * grow: when two copies of an owner meet (a visitor who takes a link, a
 * snapshot that comes back late), the larger number stays. Returns whether it
 * was kept: not for an owner who has MARKS_MAX others.
 */
export function setMark(owner, key, value, now = Date.now()) {
  if (!owner || !MARK_KEY.test(String(key)) || !Number.isFinite(value)) return false;
  const held = holdingsOf(owner, now);
  held.marks ??= new Map();
  if (!held.marks.has(key) && held.marks.size >= MARKS_MAX) return false;
  if (held.marks.get(key) === value) return true;
  held.marks.set(key, value);
  touch(owner, now);
  save();
  return true;
}

/** Whether `owner` holds item `itemId`, an item there is. */
export function has(owner, itemId) {
  return items.has(itemId) && Boolean(owners.get(owner)?.items.has(itemId));
}

/** The ids of the items `owner` holds, in the order of their lists and numbers. */
export function owns(owner) {
  const held = owners.get(owner)?.items;
  if (!held) return [];
  return [...items.values()]
    .filter((item) => held.has(item.id))
    .sort((a, b) => LISTS.indexOf(a.list) - LISTS.indexOf(b.list) || a.n - b.n)
    .map((item) => item.id);
}

/** The numbers `owner` may wear, per list: { style, color, body, extra }, for lib/room.js cleanAvatar. */
export function wonNumbers(owner) {
  /** @type {Record<string, number[]>} */
  const numbers = Object.fromEntries(LISTS.map((list) => [list, []]));
  for (const id of owns(owner)) numbers[items.get(id).list].push(items.get(id).n);
  return numbers;
}

// --- What was open to all --------------------------------------------------------------
// Most of the choices were open to all before they were to be won (public/won.js
// OPEN). Nobody loses what they wore then: the first look the server gets from
// an owner gives them those choices it shows, as items, silently: no line in
// the journal, nothing for the room to see. Once per owner, and only until
// KEEP_WORN_UNTIL, by when everyone who comes has come. A forged look gives one
// colour, one body and one accessory at most. After that date, this part, the
// `kept` of the snapshot and the calls in api/queue.js can go, with their tests.

export const KEEP_WORN_UNTIL = Date.parse('2027-01-09T00:00:00Z');
// Owners whose look was looked at, kept at most: past that, the earliest go.
const KEPT_MAX = 20_000;

/** Remembers that the look of `owner` was looked at: never again. */
function markKept(owner, now) {
  kept.set(owner, now);
  while (kept.size > KEPT_MAX) kept.delete(kept.keys().next().value);
}

/**
 * Gives `owner`, the first time the server gets a look from them, the items
 * of the choices that were open to all that `look` shows, as the browser sent
 * it: nothing after that, nor after KEEP_WORN_UNTIL. Returns the ids given.
 */
export function keepWorn(owner, look, now = Date.now()) {
  if (!owner || now >= KEEP_WORN_UNTIL || kept.has(owner)) return [];
  const wearable = [...items.values()].filter((item) => item.n < WON);
  // Nothing of the kind in the registry (the tests of the eggs): nothing to keep, nor to write.
  if (!wearable.length || !look || typeof look !== 'object') return [];
  markKept(owner, now);
  const given = wearable.filter((item) => look[item.list] === item.n && grant(owner, item.id, now));
  save();
  return given.map((item) => item.id);
}

// --- Handing out --------------------------------------------------------------------------

/**
 * Who asks, for a route that may hand an item out: { visitorId, personId,
 * owner, admin, guest, cookie }, as the other routes tell it, from the
 * cookies only. `cookie` is the visitor's own, to send back when it is new.
 * `guest` is a browser that only watches, in the mode « sur invitation »:
 * nothing is handed to it.
 */
export function finderOf(request, cfg = getConfig()) {
  const visitor = identify(request, cfg);
  const link = linkOf(request, cfg, visitor.id, null, DIRECTORY);
  if (link.person) bind(visitor.id, link.person);
  const admin = adminOf(request, cfg, visitor.id).admin;
  const guest = !admin && !link.person && inviteOnly() && !vipOf(request, cfg, visitor.id).vip;
  const personId = link.person?.id ?? null;
  return {
    visitorId: visitor.id,
    personId,
    owner: visitor.id ? settleOwner(visitor.id, personId) : null,
    admin,
    guest,
    cookie: visitor.cookie,
  };
}

/**
 * Hands item `itemId` to the browser `finder` stands for (finderOf, or at
 * least { visitorId, personId }). Returns { outcome, item }: 'found' when it
 * is theirs from now on, 'already' when it was, 'unknown' when there is no
 * such item, 'nobody' for a request without a visitor or from a guest. A find
 * goes in the journal, without a word of how, its finder's avatar shows it,
 * and every page asks again at once. `says` is the verb of the journal's line,
 * « a déniché » unless told otherwise.
 */
export function award(finder, itemId, now = Date.now(), { says = 'a déniché' } = {}) {
  const item = itemOf(itemId);
  if (!item) return { outcome: 'unknown' };
  const { visitorId = null, personId = null, admin = false, guest = false } = finder ?? {};
  if (!visitorId || guest) return { outcome: 'nobody', item };
  const owner = settleOwner(visitorId, personId, now);
  if (!give(owner, item.id, now)) return { outcome: 'already', item };
  act(visitorId, 'did', 'found', { now });
  // note() makes every page ask again: the finder's editor offers the item at once.
  note(visitorId, `${says} : ${item.name}${item.rare ? ' (rare)' : ''}`, now, Boolean(admin));
  // After its line, the cape's, when this item completes the set.
  giveCape(owner, now, Boolean(admin));
  return { outcome: 'found', item };
}

/**
 * Whether `owner` may try egg `eggId` now, once every `everyMs`: true starts
 * the wait for the next try, false changes nothing. Kept in memory only.
 */
export function mayTry(owner, eggId, everyMs, now = Date.now()) {
  if (!owner) return false;
  const key = `${owner} ${eggId}`;
  if ((tries.get(key) ?? -Infinity) > now) return false;
  if (tries.size >= TRIES_MAX) for (const [one, until] of tries) if (until <= now) tries.delete(one);
  tries.delete(key);
  tries.set(key, now + everyMs);
  // Still too many with every wait running: the oldest go.
  while (tries.size > TRIES_MAX) tries.delete(tries.keys().next().value);
  return true;
}

/**
 * One outcome drawn from `chances`, { outcome: probability }: with { hat:
 * 0.1, boots: 0.01 }, 'hat' one time in ten, 'boots' one in a hundred, and
 * null the rest of the time. Chances that add up to more than 1 count as
 * weights. `random` gives a number in [0, 1), as Math.random does.
 */
export function draw(chances, random = Math.random) {
  const entries = Object.entries(chances ?? {}).map(([outcome, chance]) => [outcome, Number.isFinite(chance) && chance > 0 ? chance : 0]);
  const total = entries.reduce((sum, [, chance]) => sum + chance, 0);
  if (!total) return null;
  let left = random() * Math.max(1, total);
  for (const [outcome, chance] of entries) {
    if (left < chance) return outcome;
    left -= chance;
  }
  return null;
}

// --- Snapshot ----------------------------------------------------------------------------
// What the store keeps (lib/store.js): every owner with what they found and
// when, and when they were last seen; and the owners keepWorn has seen, with
// when; and the marks of the owners who keep some, apart, so that a server
// from before the marks still reads the rest. Nothing until something was
// found, kept or marked here.
// Ids of items the registry no longer has are kept: they count again if the
// item comes back, and nobody wears them meanwhile.

const isOwner = (value) => typeof value === 'string' && /^[pv]:[\w-]{1,64}$/.test(value);
const isFind = (pair) => Array.isArray(pair) && pair.length === 2 && typeof pair[0] === 'string' && pair[0].length <= 64 && Number.isFinite(pair[1]);
const isHolding = (entry) =>
  Array.isArray(entry) && entry.length === 3 && isOwner(entry[0]) && Number.isFinite(entry[1]) && Array.isArray(entry[2]) && entry[2].every(isFind);
const isKept = (pair) => Array.isArray(pair) && pair.length === 2 && isOwner(pair[0]) && Number.isFinite(pair[1]);
const isMark = (pair) => Array.isArray(pair) && pair.length === 2 && MARK_KEY.test(String(pair[0])) && Number.isFinite(pair[1]);
const isMarked = (entry) => Array.isArray(entry) && entry.length === 2 && isOwner(entry[0]) && Array.isArray(entry[1]) && entry[1].every(isMark);

/** Who owns what, as plain data; null while nothing was ever found here. */
export function dumpWardrobe() {
  if (!used && !owners.size) return null;
  return {
    v: 1,
    owners: [...owners].map(([owner, held]) => [owner, held.seen, [...held.items]]),
    kept: [...kept],
    marks: [...owners].filter(([, held]) => held.marks?.size).map(([owner, held]) => [owner, [...held.marks]]),
  };
}

/**
 * Puts back what `dumpWardrobe` gave, with what was found here before it came
 * back. Returns false, and changes nothing, when `data` is not a snapshot of
 * this version.
 */
export function restoreWardrobe(data) {
  const valid =
    data?.v === 1 &&
    Array.isArray(data.owners) &&
    data.owners.every(isHolding) &&
    (data.kept === undefined || (Array.isArray(data.kept) && data.kept.every(isKept))) &&
    (data.marks === undefined || (Array.isArray(data.marks) && data.marks.every(isMarked)));
  if (!valid) return false;
  const here = [...owners];
  owners.clear();
  const marked = new Map((data.marks ?? []).map(([owner, marks]) => [owner, new Map(marks)]));
  const merged = [...data.owners.map(([owner, seen, finds]) => [owner, { seen, items: new Map(finds), marks: marked.get(owner) }]), ...here];
  // The least recently seen first, as they are dropped.
  merged.sort((a, b) => a[1].seen - b[1].seen);
  for (const [owner, held] of merged) {
    const known = owners.get(owner);
    if (!known) {
      const fresh = { seen: held.seen, items: new Map(held.items) };
      mergeMarks(fresh, held.marks);
      owners.set(owner, fresh);
      continue;
    }
    for (const [id, at] of held.items) if (!known.items.has(id) || known.items.get(id) > at) known.items.set(id, at);
    mergeMarks(known, held.marks);
    owners.delete(owner);
    owners.set(owner, { ...known, seen: Math.max(known.seen, held.seen) });
  }
  while (owners.size > OWNERS_MAX) owners.delete(owners.keys().next().value);
  const seen = [...(data.kept ?? []), ...kept].sort((a, b) => a[1] - b[1]);
  kept.clear();
  for (const [owner, at] of seen) if (!kept.has(owner)) markKept(owner, at);
  used = true;
  return true;
}

/**
 * Forgets who owns what and every wait. Tests start from here; `list` makes
 * other items the registry, as the eggs' tests do, and none puts the real
 * ones back.
 */
export function resetWardrobe(list = WON_ITEMS) {
  useRegistry(list);
  owners.clear();
  tries.clear();
  kept.clear();
  voices.clear();
  used = false;
  settled = false;
  unsaved = false;
  askedSave = 0;
}
