// Who has the page open right now, the avatar each of them chose, what their
// avatars do, their votes to skip the track that is playing or to send
// someone to jail, and the journal of who did what.
//
// All of it lives in the memory of one server instance: nothing to install, and
// it starts empty again after a restart. `npm start` is a single instance; a
// hosted deployment that spreads visitors over several instances under-counts.

import { createHash } from 'node:crypto';

// Pages poll every 15 s: a browser that missed two polls in a row has left.
const PRESENT_MS = 40_000;
// Right after a skip Spotify may still report the old track: no new vote on it.
const SETTLE_MS = 10_000;

// Every person is drawn on the page: beyond this many, the most recent are shown.
const SHOWN = 30;
const NAME_MAX = 16;
// More than the page offers: it picks a colour or a shape with a modulo.
const CHOICES = 32;
// From this number on, a choice is reserved to those who hold a code.
const RESERVED = 100;

// What an avatar can do for the others to see, by kind. The page builds its
// buttons from the first four lists; the last one is what the server reports
// by itself when someone does something to the music or to someone else.
export const REACTIONS = ['🔥', '❤️', '😂', '👏', '💃', '🤘', '😴', '👎'];
export const SAYINGS = ['Encore !', 'Banger !', 'Bof…', 'Monte le son !', 'Moins fort !', 'Merci DJ !'];
export const GIFTS = ['👏', '❤️'];
export const MOVES = ['spin', 'jump', 'wave'];
// The sounds of the mixing desk: only those who hold a code can play them, for everyone to hear.
export const SOUNDBOARD = ['airhorn', 'siren', 'applause', 'trombone', 'rimshot', 'tada', 'laser', 'scratch'];
const DEEDS = ['skip', 'add', 'bump', 'remove', 'quieter', 'louder', 'pause', 'play', 'jail', 'jailed'];
const KINDS = { emoji: REACTIONS, say: SAYINGS, gift: GIFTS, move: MOVES, did: DEEDS, sound: SOUNDBOARD };
// What an avatar did is handed out for longer than a page waits between two
// polls, so that every page gets it once; each page then plays it.
const ACT_MS = 20_000;
const ACTS_KEPT = 5;

// Someone the others voted out stays in jail this long: they see the page, and do nothing on it.
export const JAIL_MS = 10 * 60_000;
// A vote to send someone to jail counts for this long.
const JAIL_VOTE_MS = 5 * 60_000;

const JOURNAL_KEPT = 30;

const lastSeen = new Map(); // visitor id -> time of its last poll, oldest first
const avatars = new Map(); // visitor id -> the avatar that browser chose
const crowned = new Set(); // visitor ids that hold a code: their avatar wears a crown
const acts = new Map(); // visitor id -> [{ at, kind, value, to }]: what their avatar did lately
const jails = new Map(); // visitor id -> time they get out
const wanted = new Map(); // visitor id -> Map(voter id -> time of the vote): votes to jail them
const journal = []; // [{ at, id, avatar, text }]: who did what, oldest first
const listeners = new Set();
let ballot = { uri: null, voters: new Set() };
let skipped = { uri: null, at: 0 };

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
    crowned.delete(id);
    acts.delete(id);
  }
  return lastSeen.size;
}

/**
 * What a browser sent as its avatar, made safe to hand to the others:
 * { name, style, color, body, extra }, or null when it is not an avatar at
 * all. The reserved choices are kept for a visitor who is `vip`, and fall
 * back to the first choice for anyone else.
 */
export function cleanAvatar(value, vip = false) {
  if (!value || typeof value !== 'object') return null;
  const open = (n) => n >= 0 && n < CHOICES;
  const reserved = (n) => vip && n >= RESERVED && n < RESERVED + CHOICES;
  const pick = (n) => (Number.isInteger(n) && (open(n) || reserved(n)) ? n : 0);
  const typed = typeof value.name === 'string' ? value.name : '';
  // One line of plain text: no control characters, nothing that reverses the reading order.
  const plain = typed
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .replace(/[\p{Cc}‪-‮⁦-⁩]/gu, '')
    .trim();
  return {
    name: [...plain].slice(0, NAME_MAX).join('').trim(),
    style: pick(value.style),
    color: pick(value.color),
    body: pick(value.body),
    extra: pick(value.extra),
  };
}

/** Remembers the avatar of a visitor for as long as they stay, and whether they hold a code. */
export function wear(id, avatar, vip = false) {
  if (id && lastSeen.has(id)) {
    if (vip) crowned.add(id);
    else crowned.delete(id);
  }
  if (id && avatar && lastSeen.has(id)) avatars.set(id, avatar);
}

/** Tells people apart from one poll to the next, without giving their id away. */
function keyOf(id) {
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
 * `value` are an entry of KINDS, and a gift goes `to` the key of someone else
 * present. False when that is not something an avatar does, or when the
 * visitor does not have the page open.
 */
export function act(id, kind, value, { to, now = Date.now() } = {}) {
  if (!lastSeen.has(id) || !Object.hasOwn(KINDS, kind) || !KINDS[kind].includes(value)) return false;
  if (kind === 'gift' && ![...lastSeen.keys()].some((other) => other !== id && keyOf(other) === to)) return false;
  const recent = (acts.get(id) ?? []).filter((done) => now - done.at < ACT_MS);
  // `at` tells one from the next, so it never repeats for the same visitor.
  const at = Math.max(now, (recent.at(-1)?.at ?? 0) + 1);
  recent.push(kind === 'gift' ? { at, kind, value, to } : { at, kind, value });
  acts.set(id, recent.slice(-ACTS_KEPT));
  return true;
}

/**
 * The people to draw, as visitor `selfId` gets them:
 * { key, you, avatar, vip, acts, jailed, jail }. `key` tells them apart from
 * one poll to the next without giving their id away; `avatar` is null for
 * someone who has not chosen one; `vip` is whether they hold a code, and so
 * wear a crown; `acts` is what their avatar did lately, oldest
 * first: [{ at, kind, value, to }]; `jailed` is the seconds they still have
 * to spend in jail, 0 when free; `jail` is where the vote to send them there
 * stands, null when nobody voted.
 */
export function presentPeople(selfId, now = Date.now()) {
  presentCount(now);
  for (const [id, done] of acts) {
    const recent = done.filter((one) => now - one.at < ACT_MS);
    if (recent.length) acts.set(id, recent);
    else acts.delete(id);
  }
  return [...lastSeen.keys()].slice(-SHOWN).map((id) => {
    const tally = jailTally(id, selfId, now);
    return {
      key: keyOf(id),
      you: id === selfId,
      avatar: avatars.get(id) ?? null,
      vip: crowned.has(id),
      acts: acts.get(id) ?? [],
      jailed: jailedFor(id, now),
      jail: tally.votes > 0 ? tally : null,
    };
  });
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
  if (!uri || (skipped.uri === uri && now - skipped.at < SETTLE_MS)) return null;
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
  return skipTally(uri, id, now);
}

/** Call right before asking Spotify to skip `uri`, so that it is skipped only once. */
export function closeVote(uri, now = Date.now()) {
  skipped = { uri, at: now };
  ballot = { uri: null, voters: new Set() };
}

/** Spotify did not skip after all: the track can be voted on again. */
export function reopenVote() {
  skipped = { uri: null, at: 0 };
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

/**
 * Visitor `voterId` votes to send the person whose key is `key` to jail.
 * Returns { outcome, id, tally }: `outcome` is 'unknown' when nobody here has
 * that key, 'self', 'jailed' when they already are, 'counted', or 'sent'
 * when this vote sent them there; `id` is theirs.
 */
export function voteToJail(voterId, key, now = Date.now()) {
  presentCount(now);
  const id = [...lastSeen.keys()].find((one) => keyOf(one) === key);
  if (!id || !lastSeen.has(voterId)) return { outcome: 'unknown' };
  if (id === voterId) return { outcome: 'self', id };
  if (jailedFor(id, now)) return { outcome: 'jailed', id };
  const votes = wanted.get(id) ?? new Map();
  votes.set(voterId, now);
  wanted.set(id, votes);
  const tally = jailTally(id, voterId, now);
  if (tally.votes < tally.needed) return { outcome: 'counted', id, tally };

  jails.set(id, now + JAIL_MS);
  wanted.delete(id);
  // What they voted for no longer counts.
  ballot.voters.delete(id);
  for (const others of wanted.values()) others.delete(id);
  return { outcome: 'sent', id, tally };
}

// --- Journal ---------------------------------------------------------------------

/**
 * Writes down that visitor `id` did something: `text` follows their name,
 * as in "a monté le volume à 40 %". With no `id`, it is a whole sentence.
 */
export function note(id, text, now = Date.now()) {
  const avatar = id ? (avatars.get(id) ?? null) : null;
  journal.push({ at: now, id, avatar, text });
  if (journal.length > JOURNAL_KEPT) journal.shift();
  for (const listener of listeners) {
    listener({ at: now, key: id ? keyOf(id) : '', name: avatar?.name ?? '', text });
  }
}

/** Calls `listener({ at, key, name, text })` for each new line of the journal. */
export function onNote(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * The journal as visitor `selfId` gets it, the latest first:
 * [{ at, who, text }]. `who` is { key, name, you, avatar } as they were at
 * the time, or null for what nobody in particular did.
 */
export function journalOf(selfId) {
  return journal
    .map(({ at, id, avatar, text }) => ({ at, who: id ? describe(id, selfId, avatar) : null, text }))
    .reverse();
}

/** Empties the room. Tests start from here. */
export function resetRoom() {
  lastSeen.clear();
  avatars.clear();
  crowned.clear();
  acts.clear();
  jails.clear();
  wanted.clear();
  journal.length = 0;
  listeners.clear();
  reopenVote();
  ballot = { uri: null, voters: new Set() };
}
