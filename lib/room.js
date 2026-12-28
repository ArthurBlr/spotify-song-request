// @ts-check
// Who has the page open right now, the avatar each of them chose, what their
// avatars do, the sounds they play for the room, their votes to skip the
// track that is playing or to send someone to jail, the high fives they give
// each other, the journal of who did what, and the chat where they write to
// each other.
//
// All of it lives in the memory of one server: nothing to install. When a
// Redis is set, the store keeps a snapshot of what is worth keeping across a
// restart (dumpRoom, restoreRoom): the journal, the chat, the jail and the
// votes. Who is here, their avatars and what they do come back on their own:
// each browser sends its avatar again at its next poll.

import { createHash } from 'node:crypto';

import { CHOICES, OPEN } from '../public/won.js';
import { isBoardSound } from './board.js';
import { stir } from './events.js';
import { shownMishap } from './mishaps.js';
import { changed } from './store.js';

// Pages poll every 15 s: a browser that missed two polls in a row has left.
const PRESENT_MS = 40_000;
// Every person is drawn on the page: beyond this many, the most recent are shown.
const SHOWN = 30;
const NAME_MAX = 16;
// The first numbers of each list are open to all, as many as public/won.js
// OPEN says; the others of the first CHOICES are items won now (lib/wardrobe.js).
// From this number on, CHOICES of them are reserved to those who hold a code.
const RESERVED = 100;
// And from this one on, to the admin only: the code holders do not get them.
const ADMIN_ONLY = 200;
// From 300 on, a choice is an item won (lib/wardrobe.js): for its owners only.
// The accessory « Couronne », among the first numbers, is the host's alone: the
// owner of the page (lib/guard.js adminOf). The same number in public/avatars.js.
export const HOST_EXTRA = 4;

// What an avatar can do for the others to see, by kind. The page builds its
// buttons from the first four lists; the last one is what the server reports
// by itself when someone does something to the music or to someone else.
export const REACTIONS = ['🔥', '❤️', '😂', '👏', '💃', '🤘', '😴', '👎'];
export const SAYINGS = ['Encore !', 'Banger !', 'Bof…', 'Monte le son !', 'Moins fort !', 'Merci DJ !'];
export const GIFTS = ['👏', '❤️'];
export const MOVES = ['spin', 'jump', 'wave'];
// What the server reports by itself when two people high-five: see offerFive.
const FIVES = ['clap'];
// The sounds of the soundboard, in the order the page shows them: anyone
// present plays one for everyone to hear, with `playSound` below.
export const SOUNDBOARD = [
  'applause', 'tada', 'airhorn', 'drumroll',
  'ding', 'buzzer', 'rimshot', 'crickets',
  'trombone', 'boing', 'laser', 'scratch',
  'register', 'gong', 'whistle', 'siren',
];

/** Whether `name` is a sound anyone may play: one of the page's, or one the admin added (lib/board.js). */
export function isSound(name) {
  return SOUNDBOARD.includes(name) || isBoardSound(name);
}
const DEEDS = ['skip', 'add', 'bump', 'remove', 'pause', 'play', 'jail', 'jailed', 'pass', 'clear', 'freed', 'travel', 'found'];
const KINDS = { emoji: REACTIONS, say: SAYINGS, gift: GIFTS, move: MOVES, did: DEEDS, sound: SOUNDBOARD, five: FIVES };
// What an avatar did is handed out for longer than a page waits between two
// polls, so that every page gets it once; each page then plays it.
const ACT_MS = 20_000;
const ACTS_KEPT = 5;

// Someone who played a sound waits this long before the next one: as long as
// a sound is handed out, so that each person has one on its way at a time.
// Those who hold a code do not wait.
const SOUND_WAIT_MS = ACT_MS;
// The whole room hears this many sounds at most within this time: a few in a
// row for a laugh, then the music again.
const ROOM_SOUNDS = 4;
const ROOM_SOUNDS_MS = 30_000;

// A high five offered stays open this long for the other to take it.
export const FIVE_MS = 20_000;
// And whoever offered one waits this long, from the offer, before offering
// another to the same person: nobody is pestered.
export const FIVE_REST_MS = 45_000;

// Someone the others voted out stays in jail this long: they see the page, and do nothing on it.
export const JAIL_MS = 10 * 60_000;
// A vote to send someone to jail counts for this long.
const JAIL_VOTE_MS = 5 * 60_000;

const JOURNAL_KEPT = 30;

// The chat keeps the latest messages only, each one line this long at most.
export const CHAT_MAX = 200;
const CHAT_KEPT = 50;

const lastSeen = new Map(); // visitor id -> time of its last poll, oldest first
const avatars = new Map(); // visitor id -> the avatar that browser chose
const holders = new Set(); // visitor ids that hold a code
const admins = new Set(); // visitor ids the server knows as the admin: nobody sends them to jail
const hosts = new Set(); // visitor ids of the host, the owner of the page: only their avatar wears the crown
const acts = new Map(); // visitor id -> [{ at, kind, value, to }]: what their avatar did lately
const apart = new Map(); // visitor id -> { room, at }: the room apart they are in, and when they last said so
const lastSound = new Map(); // visitor id -> time of the last sound they played
const roomSounds = []; // times of the sounds the room heard lately, oldest first
const offers = new Map(); // visitor id -> { to, at }: the high five they offer someone, while it may be open
const offered = new Map(); // '<visitor id> <visitor id>' -> time of the last high five the first offered the second
const jails = new Map(); // visitor id -> time they get out
const wanted = new Map(); // visitor id -> Map(voter id -> time of the vote): votes to jail them
const journal = []; // [{ at, id, avatar, text }]: who did what, oldest first
const chat = []; // [{ id, at, by, avatar, text, admin }]: what people wrote for the room, oldest first
let lastMessage = 0; // the id of the latest message
const listeners = new Set();
let ballot = { uri: null, voters: new Set() };

/** Records that this visitor has the page open. */
export function markPresent(id, now = Date.now()) {
  if (!id) return;
  lastSeen.delete(id);
  lastSeen.set(id, now);
}

/** How many browsers have the page open. */
export function presentCount(now = Date.now()) {
  for (const [id, at] of lastSeen) {
    if (now - at < PRESENT_MS) break;
    lastSeen.delete(id);
    avatars.delete(id);
    holders.delete(id);
    admins.delete(id);
    hosts.delete(id);
    acts.delete(id);
    apart.delete(id);
    dropOffers(id);
    // Gone for longer than the wait between two sounds: it is over.
    lastSound.delete(id);
  }
  return lastSeen.size;
}

/** One line of plain text: no line break, no control character, nothing that reverses the reading order. */
function oneLine(text) {
  return text
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .replace(/[\p{Cc}‪-‮⁦-⁩]/gu, '')
    .trim();
}

/**
 * What a browser sent as its avatar, made safe to hand to the others:
 * { name, style, color, body, extra }, or null when it is not an avatar at
 * all. The choices open to all are kept for anyone, the reserved ones for a
 * visitor who is `vip`, those of the admin for the `admin` only, the
 * accessory « Couronne » for the `host` only, and an item won, from 300 on
 * or among the first numbers, for its owner only: `won` lists the numbers
 * they hold, per list, as lib/wardrobe.js wonNumbers gives them. Any other
 * choice falls back to the first one.
 */
export function cleanAvatar(value, { vip = false, admin = false, host = false, won = {} } = {}) {
  if (!value || typeof value !== 'object') return null;
  const open = (field, n) => n >= 0 && n < OPEN[field];
  const crowned = (field, n) => host && field === 'extra' && n === HOST_EXTRA;
  const reserved = (n) => (vip || admin) && n >= RESERVED && n < RESERVED + CHOICES;
  const bossOnly = (n) => admin && n >= ADMIN_ONLY && n < ADMIN_ONLY + CHOICES;
  const owned = (field, n) => Array.isArray(won[field]) && won[field].includes(n);
  const pick = (field) => {
    const n = value[field];
    return Number.isInteger(n) && (open(field, n) || crowned(field, n) || reserved(n) || bossOnly(n) || owned(field, n)) ? n : 0;
  };
  const typed = typeof value.name === 'string' ? value.name : '';
  const plain = oneLine(typed);
  return {
    name: [...plain].slice(0, NAME_MAX).join('').trim(),
    style: pick('style'),
    color: pick('color'),
    body: pick('body'),
    extra: pick('extra'),
  };
}

/**
 * Remembers the avatar of a visitor for as long as they stay, whether they
 * hold a code, and whether they are the admin. The admin holds every code,
 * and cannot be in jail: becoming the admin lets them out.
 */
export function wear(id, avatar, vip = false, admin = false) {
  if (id && lastSeen.has(id)) {
    if (vip || admin) holders.add(id);
    else holders.delete(id);
    if (admin) {
      admins.add(id);
      const freed = jails.delete(id);
      const cleared = wanted.delete(id);
      if (freed || cleared) changed('room');
    } else {
      admins.delete(id);
    }
  }
  if (id && avatar && lastSeen.has(id)) avatars.set(id, avatar);
}

/** Remembers whether visitor `id`, present, is the host: the owner of the page, who wears the crown. */
export function crown(id, host) {
  if (id && lastSeen.has(id) && host) hosts.add(id);
  else hosts.delete(id);
}

/**
 * A visitor who is no longer one of the room, such as a guest who only
 * watches (lib/people.js): they are not drawn, not counted, and their votes
 * stop counting. Their jail, if any, is left as it is.
 */
export function leave(id) {
  if (!id || !lastSeen.has(id)) return;
  lastSeen.delete(id);
  avatars.delete(id);
  holders.delete(id);
  admins.delete(id);
  hosts.delete(id);
  acts.delete(id);
  apart.delete(id);
  dropOffers(id);
}

// --- Rooms apart -------------------------------------------------------------------
// The page may take a browser to a room apart from the main one. Whatever part
// of the server lets it in says so here, and keeps saying so while the browser
// stays (stayApart): it is back in the main room when told (comeBack), or once
// nothing was said for APART_MS. People are drawn for a browser only when they
// are in the same room as it: those of a room apart see each other and nobody
// else, and the main room does not see them. The rest is shared: the music,
// the queue, the chat, the journal, and the count of who listens.

// A browser in a room apart says so every 20 seconds; a tab in the background may be slower.
export const APART_MS = 90_000;

/** The room apart visitor `id` is in, null in the main room. */
export function roomOf(id, now = Date.now()) {
  const there = apart.get(id);
  if (!there) return null;
  if (now - there.at < APART_MS) return there.room;
  apart.delete(id);
  return null;
}

/** Visitor `id` is in the room apart `room`, a short name: false for someone who does not have the page open. */
export function stayApart(id, room, now = Date.now()) {
  if (!id || !lastSeen.has(id) || typeof room !== 'string' || !room) return false;
  const moved = roomOf(id, now) !== room;
  apart.set(id, { room, at: now });
  // The other pages draw the people again at once, instead of at their next poll.
  if (moved) stir(now);
  return true;
}

/** Visitor `id` is back in the main room. */
export function comeBack(id, now = Date.now()) {
  if (roomOf(id, now) === null) return;
  apart.delete(id);
  stir(now);
}

/** The visitors who have the page open: [{ id, admin, vip }]. For the admin's view of who has a link. */
export function presentVisitors(now = Date.now()) {
  presentCount(now);
  return [...lastSeen.keys()].map((id) => ({ id, admin: admins.has(id), vip: holders.has(id) }));
}

/** Tells people apart from one poll to the next, without giving their id away. */
export function keyOf(id) {
  return createHash('sha256').update(id).digest('base64url').slice(0, 10);
}

function describe(id, selfId, avatar) {
  return { key: keyOf(id), name: avatar?.name ?? '', you: id === selfId, avatar: avatar ?? null };
}

/**
 * Someone as visitor `selfId` gets them: { key, name, you, avatar }. Their
 * avatar is the one they wear now, or `avatar` once they have left.
 */
export function personOf(id, selfId, avatar = null) {
  return describe(id, selfId, avatars.get(id) ?? avatar);
}

/**
 * Makes the avatar of a visitor do something for all to see: `kind` and
 * `value` are an entry of KINDS, and a gift or a high five goes `to` the key
 * of someone else present. False when that is not something an avatar does, or when the
 * visitor does not have the page open.
 */
export function act(id, kind, value, /** @type {{ to?: string, now?: number }} */ { to, now = Date.now() } = {}) {
  if (!lastSeen.has(id) || !Object.hasOwn(KINDS, kind) || !(kind === 'sound' ? isSound(value) : KINDS[kind].includes(value))) return false;
  // A gift, or a high five, goes to someone they can see: present, and in the same room.
  const here = roomOf(id, now);
  const toSomeone = kind === 'gift' || kind === 'five';
  if (toSomeone && ![...lastSeen.keys()].some((other) => other !== id && keyOf(other) === to && roomOf(other, now) === here)) return false;
  const recent = (acts.get(id) ?? []).filter((done) => now - done.at < ACT_MS);
  // `at` tells one from the next, so it never repeats for the same visitor.
  const at = Math.max(now, (recent.at(-1)?.at ?? 0) + 1);
  recent.push(toSomeone ? { at, kind, value, to } : { at, kind, value });
  acts.set(id, recent.slice(-ACTS_KEPT));
  // The other pages ask for it at once, instead of at their next poll.
  stir(now);
  return true;
}

/**
 * The people to draw, as visitor `selfId` gets them: those in the same room
 * as them (roomOf), the main one or a room apart. Each is
 * { key, you, avatar, vip, admin, host, acts, jailed, jail }. `key` tells them
 * apart from one poll to the next without giving their id away; `avatar` is
 * null for someone who has not chosen one; `vip` is whether they hold a code;
 * `admin` whether they run the page; `host` whether they are its owner, and
 * so wear the crown; `acts` is what their avatar did lately, oldest
 * first: [{ at, kind, value, to }]; `jailed` is the seconds they still have
 * to spend in jail, 0 when free; `jail` is where the vote to send them there
 * stands, null when nobody voted. `mishap` is there while they are under one
 * (lib/mishaps.js): { kind, left, at }. `five` is there while they offer a
 * high five: { to, at, left }, `to` the key of whom they offer it, `left` the
 * seconds it stays open.
 */
export function presentPeople(selfId, now = Date.now()) {
  presentCount(now);
  for (const [id, done] of acts) {
    const recent = done.filter((one) => now - one.at < ACT_MS);
    if (recent.length) acts.set(id, recent);
    else acts.delete(id);
  }
  const here = roomOf(selfId, now);
  const together = [...lastSeen.keys()].filter((id) => roomOf(id, now) === here);
  return together.slice(-SHOWN).map((id) => {
    const tally = jailTally(id, selfId, now);
    const mishap = shownMishap(id, now);
    const offer = openOffer(id, now);
    return {
      key: keyOf(id),
      you: id === selfId,
      avatar: avatars.get(id) ?? null,
      vip: holders.has(id),
      // Only on the admin: for everyone else, a person reads as it always did.
      ...(admins.has(id) && { admin: true }),
      // Only on the host, the one person with a crown.
      ...(hosts.has(id) && { host: true }),
      acts: acts.get(id) ?? [],
      jailed: jailedFor(id, now),
      jail: tally.votes > 0 ? tally : null,
      // Only while it lasts: for everyone else, a person reads as it always did.
      ...(mishap && { mishap }),
      // Only while it is open, the same.
      ...(offer && { five: { to: keyOf(offer.to), at: offer.at, left: Math.ceil((offer.at + FIVE_MS - now) / 1000) } }),
    };
  });
}

// --- The soundboard --------------------------------------------------------------

/**
 * How long visitor `id` has to wait before playing a sound: { seconds, why },
 * `why` being 'mine' for their own wait between two sounds, or 'room' when
 * the room has heard its fill lately; null when they may play one now. A
 * visitor who holds a code (`vip`) has no wait of their own.
 */
export function soundWait(id, vip = false, now = Date.now()) {
  while (roomSounds.length && now - roomSounds[0] >= ROOM_SOUNDS_MS) roomSounds.shift();
  const mine = vip ? 0 : (lastSound.get(id) ?? -Infinity) + SOUND_WAIT_MS - now;
  const room = roomSounds.length >= ROOM_SOUNDS ? roomSounds.at(-ROOM_SOUNDS) + ROOM_SOUNDS_MS - now : 0;
  const ms = Math.max(mine, room);
  if (ms <= 0) return null;
  return { seconds: Math.ceil(ms / 1000), why: mine >= room ? 'mine' : 'room' };
}

/**
 * Visitor `id` plays `name`, a sound of the soundboard, for everyone to
 * hear: their avatar does it, and every page plays it. Returns { outcome, wait }:
 * `outcome` is 'played', 'unknown' when there is no such sound or the visitor
 * does not have the page open, or 'wait' when they have to wait; `wait` is
 * what they have to wait before the next one, as `soundWait` says.
 * @param {string} id
 * @param {string} name
 * @param {{ vip?: boolean, now?: number }} [options]
 * @returns {{ outcome: 'unknown', wait: null } | { outcome: 'wait', wait: NonNullable<ReturnType<typeof soundWait>> } | { outcome: 'played', wait: ReturnType<typeof soundWait> }}
 */
export function playSound(id, name, { vip = false, now = Date.now() } = {}) {
  if (!isSound(name) || !lastSeen.has(id)) return { outcome: 'unknown', wait: null };
  const wait = soundWait(id, vip, now);
  if (wait) return { outcome: 'wait', wait };
  act(id, 'sound', name, { now });
  lastSound.set(id, now);
  roomSounds.push(now);
  return { outcome: 'played', wait: soundWait(id, vip, now) };
}

// --- High fives -------------------------------------------------------------------
// Someone offers a high five to someone else in the same room; the other takes
// it while it is open, and the two clap. The server pairs the offer with its
// answer, and hands the clap out as one act of whoever offered it, `to` the
// other: every page plays the same thing. Two who offer one to each other
// clap at once. One offer at a time per person, a rest between two to the
// same person, and nothing to refuse: an offer nobody takes lapses.

/** Whatever visitor `id` offers, and whatever is offered to them, is off. */
function dropOffers(id) {
  offers.delete(id);
  for (const [from, offer] of offers) if (offer.to === id) offers.delete(from);
}

/** The high five visitor `id` offers, { to, at }, while it is open: to someone still here, in the same room. */
function openOffer(id, now) {
  const offer = offers.get(id);
  if (!offer) return null;
  if (now - offer.at < FIVE_MS && lastSeen.has(id) && lastSeen.has(offer.to) && roomOf(id, now) === roomOf(offer.to, now)) return offer;
  offers.delete(id);
  return null;
}

/** Visitors `from`, who offered, and `to`, who took it, clap: neither offers anything any more. */
function clap(from, to, now) {
  offers.delete(from);
  offers.delete(to);
  act(from, 'five', 'clap', { to: keyOf(to), now });
}

/**
 * Visitor `id` offers a high five to the person whose key is `key`, for
 * FIVE_MS; when that person offers one to them already, it is taken, and the
 * two clap. Returns { outcome, id, to, wait }: `outcome` is 'unknown' when the
 * visitor does not have the page open or nobody in their room has that key,
 * 'self', 'jailed' when either of them is in jail, 'busy' while the visitor's
 * own offer is open (`to` is whom it is for), 'wait' when they offered one to
 * the same person less than FIVE_REST_MS ago (`wait` is the seconds left),
 * 'offered', or 'clapped'. `id` is the other's.
 * @returns {{ outcome: 'unknown', id?: undefined }
 *   | { outcome: 'self' | 'jailed' | 'offered' | 'clapped', id: string }
 *   | { outcome: 'busy', id: string, to: string }
 *   | { outcome: 'wait', id: string, wait: number }}
 */
export function offerFive(id, key, now = Date.now()) {
  const other = presentWithKey(key, now);
  if (!other || !lastSeen.has(id) || roomOf(id, now) !== roomOf(other, now)) return { outcome: 'unknown' };
  if (other === id) return { outcome: 'self', id: other };
  if (jailedFor(id, now) || jailedFor(other, now)) return { outcome: 'jailed', id: other };
  if (openOffer(other, now)?.to === id) {
    clap(other, id, now);
    return { outcome: 'clapped', id: other };
  }
  const mine = openOffer(id, now);
  if (mine) return { outcome: 'busy', id: other, to: mine.to };
  for (const [pair, at] of offered) if (now - at >= FIVE_REST_MS) offered.delete(pair);
  const since = offered.get(`${id} ${other}`);
  if (since !== undefined) return { outcome: 'wait', id: other, wait: Math.ceil((since + FIVE_REST_MS - now) / 1000) };
  offers.set(id, { to: other, at: now });
  offered.set(`${id} ${other}`, now);
  // The other pages ask for it at once, instead of at their next poll.
  stir(now);
  return { outcome: 'offered', id: other };
}

/**
 * Visitor `id` takes the high five that the person whose key is `key` offers
 * them: the two clap. Returns { outcome, id }: 'unknown', 'self' and 'jailed'
 * as for an offer, 'lapsed' when that person offers them none, or no longer,
 * or 'clapped'.
 * @returns {{ outcome: 'unknown', id?: undefined } | { outcome: 'self' | 'jailed' | 'lapsed' | 'clapped', id: string }}
 */
export function takeFive(id, key, now = Date.now()) {
  const other = presentWithKey(key, now);
  if (!other || !lastSeen.has(id) || roomOf(id, now) !== roomOf(other, now)) return { outcome: 'unknown' };
  if (other === id) return { outcome: 'self', id: other };
  if (jailedFor(id, now) || jailedFor(other, now)) return { outcome: 'jailed', id: other };
  if (openOffer(other, now)?.to !== id) return { outcome: 'lapsed', id: other };
  clap(other, id, now);
  return { outcome: 'clapped', id: other };
}

/** The people present who may vote: everyone but those in jail. */
function voters(now) {
  presentCount(now);
  return new Set([...lastSeen.keys()].filter((id) => !jailedFor(id, now)));
}

/** More than half of the people who may vote. */
function majority(count) {
  return Math.floor(count / 2) + 1;
}

// --- Skipping the track that is playing ------------------------------------------

/**
 * Where the vote to skip `uri` stands, seen by visitor `id`: { votes, needed, voted }.
 * Null when there is nothing to vote on. A track is skipped once more than half
 * of the people present have voted; the vote of someone who left stops
 * counting, and so does the vote of someone in jail.
 */
export function skipTally(uri, id, now = Date.now()) {
  if (!uri) return null;
  // Another track is playing: the previous votes were not about it.
  if (ballot.uri !== uri) ballot = { uri, voters: new Set() };
  const eligible = voters(now);
  let votes = 0;
  for (const voter of ballot.voters) if (eligible.has(voter)) votes += 1;
  return { votes, needed: majority(eligible.size), voted: ballot.voters.has(id) };
}

/** Adds this visitor's vote (one per track) and returns the new tally. */
export function voteToSkip(uri, id, now = Date.now()) {
  if (!skipTally(uri, id, now)) return null;
  ballot.voters.add(id);
  changed('room');
  return skipTally(uri, id, now);
}

/** The track has just been skipped: the votes were for it, the next one starts from none. */
export function closeVote() {
  ballot = { uri: null, voters: new Set() };
  changed('room');
}

// --- Jail ------------------------------------------------------------------------

/** The seconds visitor `id` still has to spend in jail: 0 when free. */
export function jailedFor(id, now = Date.now()) {
  const until = jails.get(id);
  if (!until) return 0;
  if (until > now) return Math.ceil((until - now) / 1000);
  jails.delete(id);
  return 0;
}

/**
 * Where the vote to send visitor `id` to jail stands, seen by visitor
 * `selfId`: { votes, needed, voted }. It takes more than half of the people
 * who may vote, them included, and never less than two votes: nobody goes
 * to jail on the word of a single person.
 */
function jailTally(id, selfId, now) {
  const votes = wanted.get(id) ?? new Map();
  for (const [voter, at] of votes) if (now - at >= JAIL_VOTE_MS) votes.delete(voter);
  if (!votes.size) wanted.delete(id);
  const eligible = voters(now);
  let counted = 0;
  for (const voter of votes.keys()) if (eligible.has(voter)) counted += 1;
  return { votes: counted, needed: Math.max(2, majority(eligible.size)), voted: votes.has(selfId) };
}

/** The id of the person present whose key is `key`, or undefined. */
function presentWithKey(key, now) {
  presentCount(now);
  return [...lastSeen.keys()].find((one) => keyOf(one) === key);
}

/**
 * The id of the person present whose key is `key`, in the same room as
 * visitor `id`, who is present too: undefined when there is no such person.
 * For what someone does to someone they can see, such as a challenge to a game.
 */
export function presentBeside(id, key, now = Date.now()) {
  const other = presentWithKey(key, now);
  return other && lastSeen.has(id) && roomOf(id, now) === roomOf(other, now) ? other : undefined;
}

/** Whether visitor `id` has the page open. */
export function isHere(id, now = Date.now()) {
  presentCount(now);
  return lastSeen.has(id);
}

/** Whether visitors `one` and `two` both have the page open, in the same room. */
export function together(one, two, now = Date.now()) {
  return isHere(one, now) && isHere(two, now) && roomOf(one, now) === roomOf(two, now);
}

/** Locks visitor `id` up: what they voted for no longer counts, and no high five is offered to them or by them. */
function lock(id, now) {
  jails.set(id, now + JAIL_MS);
  dropOffers(id);
  wanted.delete(id);
  ballot.voters.delete(id);
  for (const others of wanted.values()) others.delete(id);
  changed('room');
}

/**
 * Visitor `voterId` votes to send the person whose key is `key` to jail.
 * Returns { outcome, id, tally }: `outcome` is 'unknown' when nobody here has
 * that key, 'self', 'admin' when it is the admin, whom nobody sends there,
 * 'jailed' when they already are, 'counted', or 'sent' when this vote sent
 * them there; `id` is theirs.
 * @returns {{ outcome: 'unknown', id?: undefined, tally?: undefined }
 *   | { outcome: 'self', id: string, tally?: undefined }
 *   | { outcome: 'admin', id: string, tally?: undefined }
 *   | { outcome: 'jailed', id: string, tally?: undefined }
 *   | { outcome: 'counted' | 'sent', id: string, tally: ReturnType<typeof jailTally> }}
 */
export function voteToJail(voterId, key, now = Date.now()) {
  const id = presentWithKey(key, now);
  if (!id || !lastSeen.has(voterId)) return { outcome: 'unknown' };
  if (id === voterId) return { outcome: 'self', id };
  if (admins.has(id)) return { outcome: 'admin', id };
  if (jailedFor(id, now)) return { outcome: 'jailed', id };
  const votes = wanted.get(id) ?? new Map();
  votes.set(voterId, now);
  wanted.set(id, votes);
  changed('room');
  const tally = jailTally(id, voterId, now);
  if (tally.votes < tally.needed) return { outcome: 'counted', id, tally };

  lock(id, now);
  return { outcome: 'sent', id, tally };
}

/**
 * The admin, visitor `adminId`, sends the person whose key is `key` to jail
 * at once, without a vote. Returns { outcome, id }: 'unknown', 'self',
 * 'admin', 'jailed' as for a vote, or 'sent'.
 */
export function sendToJail(adminId, key, now = Date.now()) {
  const id = presentWithKey(key, now);
  if (!id) return { outcome: 'unknown' };
  if (id === adminId) return { outcome: 'self', id };
  if (admins.has(id)) return { outcome: 'admin', id };
  if (jailedFor(id, now)) return { outcome: 'jailed', id };
  lock(id, now);
  return { outcome: 'sent', id };
}

/**
 * Lets the person whose key is `key` out of jail before their time. Returns
 * { outcome, id }: 'unknown' when nobody here has that key, 'free' when they
 * are not in jail, or 'freed'.
 */
export function setFree(key, now = Date.now()) {
  const id = presentWithKey(key, now);
  if (!id) return { outcome: 'unknown' };
  if (!jailedFor(id, now)) return { outcome: 'free', id };
  jails.delete(id);
  changed('room');
  return { outcome: 'freed', id };
}

// --- Journal ---------------------------------------------------------------------

/**
 * Writes down that visitor `id` did something: `text` follows their name,
 * as in "a mis la musique en pause". With no `id`, it is a whole sentence.
 * `admin` marks what the admin did, for everyone to see it was them.
 */
export function note(id, text, now = Date.now(), admin = false) {
  const avatar = id ? (avatars.get(id) ?? null) : null;
  journal.push({ at: now, id, avatar, text, admin });
  if (journal.length > JOURNAL_KEPT) journal.shift();
  changed('room');
  stir(now);
  for (const listener of listeners) {
    listener({ at: now, key: id ? keyOf(id) : '', name: avatar?.name ?? '', text, admin });
  }
}

/** Calls `listener({ at, key, name, text, admin })` for each new line of the journal. */
export function onNote(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * The journal as visitor `selfId` gets it, the latest first:
 * [{ at, who, text, admin? }]. `who` is { key, name, you, avatar } as they
 * were at the time, or null for what nobody in particular did; `admin` is
 * there, true, on what the admin did.
 */
export function journalOf(selfId) {
  return journal
    .map(({ at, id, avatar, text, admin }) => ({
      at,
      who: id ? describe(id, selfId, avatar) : null,
      text,
      ...(admin && { admin: true }),
    }))
    .reverse();
}

// --- Chat ------------------------------------------------------------------------

/**
 * What visitor `id` wrote for the room, cleaned: one line of plain text, as
 * a name is. '' when nothing is left of it.
 */
export function cleanMessage(text) {
  return typeof text === 'string' ? oneLine(text) : '';
}

/**
 * Visitor `id` writes `text` in the chat, for everyone to read. Returns
 * { outcome, message }: `outcome` is 'posted', 'unknown' when they do not
 * have the page open, 'noname' when their avatar has no name yet (the others
 * must know who speaks), 'empty' when nothing is left of the text once
 * cleaned, or 'long' when it is longer than CHAT_MAX characters. `admin` marks
 * what the admin wrote, for everyone to see it was them.
 * @param {string} id
 * @param {string} text
 * @param {{ admin?: boolean, now?: number }} [options]
 * @returns {{ outcome: 'unknown' | 'noname' | 'empty' | 'long', message?: undefined }
 *   | { outcome: 'posted', message: { id: number, at: number, by: string, avatar: any, text: string, admin: boolean } }}
 */
export function postMessage(id, text, { admin = false, now = Date.now() } = {}) {
  if (!id || !lastSeen.has(id)) return { outcome: 'unknown' };
  const avatar = avatars.get(id) ?? null;
  if (!avatar?.name) return { outcome: 'noname' };
  const clean = cleanMessage(text);
  if (!clean) return { outcome: 'empty' };
  if ([...clean].length > CHAT_MAX) return { outcome: 'long' };
  // The id tells one message from the next and only goes up, a restart of the
  // server included: it is a time, at least one more than the one before.
  lastMessage = Math.max(now, lastMessage + 1);
  const message = { id: lastMessage, at: now, by: id, avatar, text: clean, admin: Boolean(admin) };
  chat.push(message);
  if (chat.length > CHAT_KEPT) chat.shift();
  changed('room');
  // The other pages ask for it at once, instead of at their next poll.
  stir(now);
  return { outcome: 'posted', message };
}

/**
 * The chat as visitor `selfId` gets it: { messages, ids }. `messages` are
 * those written after the message whose id is `since`, oldest first:
 * [{ id, at, who, text, admin? }], `who` being { key, name, you, avatar } as
 * they were when they wrote it, and `admin` there, true, on what the admin
 * wrote. `ids` are the ids of every message kept: the page drops those it
 * shows and that are no longer there.
 */
export function chatOf(selfId, since = 0) {
  return {
    messages: chat
      .filter((message) => message.id > since)
      .map(({ id, at, by, avatar, text, admin }) => ({
        id,
        at,
        who: describe(by, selfId, avatar),
        text,
        ...(admin && { admin: true }),
      })),
    ids: chat.map((message) => message.id),
  };
}

/** Takes a message out of the chat, for everyone: the one taken out, or null when it is not there. */
export function eraseMessage(messageId, now = Date.now()) {
  const index = chat.findIndex((message) => message.id === messageId);
  if (index < 0) return null;
  const [message] = chat.splice(index, 1);
  changed('room');
  stir(now);
  return message;
}

// --- Snapshot ----------------------------------------------------------------------
// What the store keeps (lib/store.js). Times are those of the clock, so that
// they still mean the same after a restart: what has run out by then goes.

const isRecord = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const isText = (value) => typeof value === 'string';
const isId = (value) => value === null || isText(value);
const isLook = (value) => value === null || isRecord(value);
const isPair = (check) => (pair) => Array.isArray(pair) && pair.length === 2 && isText(pair[0]) && check(pair[1]);

function isLine(line) {
  return isRecord(line) && Number.isFinite(line.at) && isId(line.id) && isLook(line.avatar) && isText(line.text);
}

function isMessage(message) {
  return (
    isRecord(message) &&
    Number.isSafeInteger(message.id) &&
    Number.isFinite(message.at) &&
    isText(message.by) &&
    isLook(message.avatar) &&
    isText(message.text)
  );
}

/** The journal, the chat, the jail and the votes, as plain data. */
export function dumpRoom(now = Date.now()) {
  return {
    v: 1,
    journal,
    chat,
    lastMessage,
    jails: [...jails].filter(([, until]) => until > now),
    wanted: [...wanted].map(([id, votes]) => [id, [...votes]]),
    ballot: { uri: ballot.uri, voters: [...ballot.voters] },
  };
}

/**
 * Puts back what `dumpRoom` gave, leaving who is here as it is: a sentence of
 * jail or a vote that has run out by `now` stays out. Returns false, and
 * changes nothing, when `data` is not a snapshot of this version.
 */
export function restoreRoom(data, now = Date.now()) {
  const valid =
    data?.v === 1 &&
    Array.isArray(data.journal) &&
    data.journal.every(isLine) &&
    Array.isArray(data.chat) &&
    data.chat.every(isMessage) &&
    Number.isSafeInteger(data.lastMessage) &&
    Array.isArray(data.jails) &&
    data.jails.every(isPair(Number.isFinite)) &&
    Array.isArray(data.wanted) &&
    data.wanted.every(isPair((votes) => Array.isArray(votes) && votes.every(isPair(Number.isFinite)))) &&
    isRecord(data.ballot) &&
    isId(data.ballot.uri) &&
    Array.isArray(data.ballot.voters) &&
    data.ballot.voters.every(isText);
  if (!valid) return false;

  journal.splice(0, journal.length, ...data.journal.slice(-JOURNAL_KEPT).map((line) => ({ ...line, admin: Boolean(line.admin) })));
  chat.splice(0, chat.length, ...data.chat.slice(-CHAT_KEPT).map((message) => ({ ...message, admin: Boolean(message.admin) })));
  // The ids of the chat only go up.
  lastMessage = Math.max(lastMessage, data.lastMessage, ...chat.map((message) => message.id));
  jails.clear();
  for (const [id, until] of data.jails) if (until > now) jails.set(id, until);
  wanted.clear();
  for (const [id, votes] of data.wanted) {
    const standing = votes.filter(([, at]) => now - at < JAIL_VOTE_MS);
    if (standing.length) wanted.set(id, new Map(standing));
  }
  ballot = { uri: data.ballot.uri, voters: new Set(data.ballot.voters) };
  return true;
}

/** Empties the room. Tests start from here. */
export function resetRoom() {
  lastSeen.clear();
  avatars.clear();
  holders.clear();
  admins.clear();
  hosts.clear();
  acts.clear();
  apart.clear();
  lastSound.clear();
  roomSounds.length = 0;
  offers.clear();
  offered.clear();
  jails.clear();
  wanted.clear();
  journal.length = 0;
  chat.length = 0;
  lastMessage = 0;
  listeners.clear();
  ballot = { uri: null, voters: new Set() };
}
