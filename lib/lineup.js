// @ts-check
// The queue of the page and the track that is playing. The server is the
// player everyone follows: it knows which track is on and how far into it
// the music is, and every browser on the page plays that, at that point.
// Nothing here makes a sound: the browsers do.
//
// The tracks people asked for wait in the order they will play. Until its
// turn, anyone can take a request out, and asking for it again moves it to
// the head. The admin can also move any of them to the head, or empty the
// queue at once.
//
// A playlist that plays in the background (lib/playlists.js) lines its tracks
// up here too, marked with `playlist`: they wait behind every request,
// whenever it was made.
//
// Like the room, it lives in the memory of one server. When a Redis is set,
// the store keeps a snapshot of it (dumpLineup, restoreLineup): after a
// restart, the queue is back, and the track that was on goes on from where it
// was once its sound is here again.

import { changed } from './store.js';

const MAX_WAITING = 50;
// A track starts this long after it is put on, so that the browsers that
// follow hear it from its first note.
export const LEAD_IN_MS = 2000;

/**
 * A request, as it waits: the track the page shows, the visitor who asked
 * (null for a playlist) and the look they had.
 * @typedef {object} Queued
 * @property {string} uri
 * @property {any} track { name, artists, durationMs, ... }
 * @property {string | null} by
 * @property {any} avatar
 * @property {number} [at]
 * @property {{ id: string, name: string }} [playlist]
 */

/** @type {Queued[]} */
let waiting = []; // [{ uri, track, by, avatar, at, playlist? }]: the requests, in the order they will play
// The request whose track is on: { ...request, startsAt, pausedAt }. `startsAt`
// is the moment its first note plays, or would have without the pauses;
// `pausedAt` is how far into it the music stopped, null while it plays.
/** @type {(Queued & { startsAt: number, pausedAt: number | null }) | null} */
let current = null;
// The track that was on when the server last stopped, back from a snapshot:
// { ...request, resume: { ms, paused } }. It plays before anything that waits,
// from `ms`, as soon as its sound is here again.
/** @type {(Queued & { resume: { ms: number, paused: boolean } }) | null} */
let resuming = null;
let turn = 0; // how many tracks have started after the first one
let started = false; // whether a track has ever been put on
// Where the map has taken the room: how many places it moved it on, past
// where the tracks had taken it, how many trips it made and when the last one left.
let shift = 0;
let trips = 0;
/** @type {number | null} */
let tripAt = null;

/**
 * Takes a request, { uri, track, by, avatar }: `track` is what the page shows,
 * `by` the visitor who asked and `avatar` the look they had. Returns what
 * became of it: 'added' at the end, 'moved' to the head because it was
 * already waiting, or refused as 'playing' or 'full'.
 *
 * With `playlist`, { id, name }, it is a track that playlist plays in the
 * background, which nobody asked for: 'added' behind everything, or refused
 * as 'playing' or 'waiting' when the track is here already, or as 'full'.
 */
export function enqueue(request, now = Date.now()) {
  if (current?.uri === request.uri || resuming?.uri === request.uri) return 'playing';
  const index = waiting.findIndex((one) => one.uri === request.uri);
  if (index >= 0 && request.playlist) return 'waiting';
  if (index >= 0 && !waiting[index].playlist) {
    waiting.unshift(...waiting.splice(index, 1));
    changed('lineup');
    return 'moved';
  }
  // Someone asks for the track a playlist had lined up: it is their request now.
  if (index >= 0) waiting.splice(index, 1);
  // The requests are counted apart from what a playlist lines up, which never keeps one out.
  const alike = waiting.filter((one) => Boolean(one.playlist) === Boolean(request.playlist));
  if (alike.length >= MAX_WAITING) return 'full';
  const behind = request.playlist ? -1 : waiting.findIndex((one) => one.playlist);
  waiting.splice(behind < 0 ? waiting.length : behind, 0, { ...request, at: now });
  changed('lineup');
  return 'added';
}

/**
 * Takes out what the playlists had lined up, or only the one of this `id`:
 * what plays in the background changes. Returns it.
 * @param {string | null} [id]
 */
export function withdrawBackground(id = null) {
  const leaves = (one) => Boolean(one.playlist) && (id === null || one.playlist.id === id);
  const gone = waiting.filter(leaves);
  waiting = waiting.filter((one) => !leaves(one));
  changed('lineup');
  return gone;
}

/** Takes every request out of the queue, and leaves what a playlist lined up. Returns them. */
export function withdrawRequests() {
  const gone = waiting.filter((one) => !one.playlist);
  waiting = waiting.filter((one) => one.playlist);
  changed('lineup');
  return gone;
}

/**
 * Moves what waits for `uri` to the head of the queue, as the admin may.
 * A track a playlist had lined up becomes a request of `claim`, { by,
 * avatar }, as if they had asked for it: requests play first, and it is now
 * one. Returns what waited, as it was, or null when nothing waits for `uri`.
 */
export function promote(uri, claim) {
  // The track that goes on again after a restart is ahead of everything already.
  if (resuming?.uri === uri) return resuming;
  const index = waiting.findIndex((one) => one.uri === uri);
  if (index < 0) return null;
  const [request] = waiting.splice(index, 1);
  const { playlist, ...asked } = request;
  waiting.unshift(playlist ? { ...asked, ...claim } : request);
  changed('lineup');
  return request;
}

/** Takes a request out of the queue. Returns it, or null when it is not queued. */
export function withdraw(uri) {
  if (resuming?.uri === uri) {
    const gone = resuming;
    resuming = null;
    changed('lineup');
    return gone;
  }
  const index = waiting.findIndex((one) => one.uri === uri);
  if (index < 0) return null;
  changed('lineup');
  return waiting.splice(index, 1)[0];
}

/** The requests in the order they will play. */
export function queued() {
  return resuming ? [resuming, ...waiting] : [...waiting];
}

/** The request that plays next, or null. */
export function upNext() {
  return resuming ?? waiting[0] ?? null;
}

/**
 * Puts the next request on, when nothing is: it starts in a moment.
 * `durationMs` is how long its sound really lasts, when that is known.
 * Returns the request, or null when nothing changed.
 * @param {number | null} [durationMs]
 * @param {number} [now]
 */
export function putOn(durationMs = null, now = Date.now()) {
  if (current || !upNext()) return null;
  const { resume, ...request } = /** @type {Queued & { resume?: { ms: number, paused: boolean } }} */ (resuming ?? waiting.shift());
  resuming = null;
  const track = durationMs ? { ...request.track, durationMs } : request.track;
  if (resume) {
    // On again after a restart: from where it was, and the room stays where it is.
    current = { ...request, track, startsAt: now + LEAD_IN_MS - resume.ms, pausedAt: resume.paused ? resume.ms : null };
  } else {
    if (started) turn += 1;
    started = true;
    current = { ...request, track, startsAt: now + LEAD_IN_MS, pausedAt: null };
  }
  changed('lineup');
  return current;
}

/** Only called while a track is on. */
function positionOf(now) {
  const on = /** @type {NonNullable<typeof current>} */ (current);
  return on.pausedAt ?? now - on.startsAt;
}

/**
 * What is on: { uri, track, by, avatar, ms, paused }, `ms` being how far into
 * the track the music is, under zero in the moment before it starts. Null
 * when nothing is on.
 */
export function onAir(now = Date.now()) {
  if (!current) return null;
  const { startsAt, pausedAt, at, ...request } = current;
  return { ...request, ms: positionOf(now), paused: pausedAt !== null };
}

/** Takes the track off once it has played to its end. Returns its request then, null otherwise. */
export function endIfOver(now = Date.now()) {
  if (!current || current.pausedAt !== null || positionOf(now) < current.track.durationMs) return null;
  return takeOff();
}

/** Takes the track that is on off, whatever is left of it. Returns its request, or null. */
export function takeOff() {
  const ended = current;
  current = null;
  if (ended) changed('lineup');
  return ended;
}

/** Pauses the music, or starts it again where it stopped. Returns whether that changed anything. */
export function setPaused(paused, now = Date.now()) {
  if (!current || (current.pausedAt !== null) === paused) return false;
  if (paused) {
    current.pausedAt = Math.max(0, positionOf(now));
  } else {
    current.startsAt = now - /** @type {number} */ (current.pausedAt);
    current.pausedAt = null;
  }
  changed('lineup');
  return true;
}

/**
 * How many tracks have started after the first one this server played. The
 * page changes its scenery each time this goes up.
 */
export function turns() {
  return turn;
}

/**
 * Where the room is, when the map has taken it somewhere: { stop, trips, at }.
 * `stop` counts the places it has been through, the tracks and the trips
 * together: the page shows the place `stop` modulo their number. `trips` is
 * how many times the map took it somewhere, `at` when it last did. Null as
 * long as nobody used the map: the room then follows the tracks alone.
 */
export function whereabouts() {
  return trips ? { stop: turn + shift, trips, at: tripAt } : null;
}

/**
 * Takes the room to place `index` of `count` places, at once: it goes on
 * from there with the next tracks, in the same order as ever. Returns false
 * when the room is there already.
 */
export function goTo(index, count, now = Date.now()) {
  const ahead = (((index - turn - shift) % count) + count) % count;
  if (!ahead) return false;
  shift += ahead;
  trips += 1;
  tripAt = now;
  changed('lineup');
  return true;
}

// --- Snapshot ----------------------------------------------------------------------
// What the store keeps (lib/store.js): the queue, the track that is on and how
// far into it the music is, and where the room is in the scenery.

const isCount = (n) => Number.isSafeInteger(n) && n >= 0;
const isTime = (n) => Number.isFinite(n);
const isRecord = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

function isRequest(one) {
  return (
    isRecord(one) &&
    typeof one.uri === 'string' &&
    isRecord(one.track) &&
    typeof one.track.name === 'string' &&
    isTime(one.track.durationMs) &&
    (one.by === null || typeof one.by === 'string') &&
    (one.avatar === null || isRecord(one.avatar)) &&
    (one.playlist === undefined || (isRecord(one.playlist) && typeof one.playlist.id === 'string'))
  );
}

/** The queue and the track that is on, as plain data: the track on carries `ms`, how far into it the music is at `now`. */
export function dumpLineup(now = Date.now()) {
  /** @type {object | null} */
  let on = null;
  if (current) {
    const { startsAt, pausedAt, ...request } = current;
    on = { ...request, ms: positionOf(now), paused: pausedAt !== null };
  } else if (resuming) {
    const { resume, ...request } = resuming;
    on = { ...request, ...resume };
  }
  return { v: 1, waiting, current: on, turn, started, shift, trips, tripAt };
}

/**
 * Puts back what `dumpLineup` gave. The track that was on waits for its
 * sound first, ahead of the queue, then goes on from where it was; one that
 * had played to its end is over. Returns false, and changes nothing, when
 * `data` is not a snapshot of this version.
 */
export function restoreLineup(data) {
  const on = data?.current;
  const valid =
    data?.v === 1 &&
    Array.isArray(data.waiting) &&
    data.waiting.every(isRequest) &&
    (on === null || (isRequest(on) && isTime(on.ms) && typeof on.paused === 'boolean')) &&
    [data.turn, data.shift, data.trips].every(isCount) &&
    typeof data.started === 'boolean' &&
    (data.tripAt === null || isTime(data.tripAt));
  if (!valid) return false;

  waiting = data.waiting.map(({ resume, ...request }) => request);
  current = null;
  resuming = null;
  if (on && (on.paused || on.ms < on.track.durationMs)) {
    const { ms, paused, ...request } = on;
    resuming = { ...request, resume: { ms: Math.max(0, ms), paused } };
  }
  ({ turn, started, shift, trips, tripAt } = data);
  return true;
}

/** Empties the queue, and the room is back where the tracks alone take it. Tests start from here. */
export function resetLineup() {
  waiting = [];
  current = null;
  resuming = null;
  turn = 0;
  started = false;
  shift = 0;
  trips = 0;
  tripAt = null;
}
