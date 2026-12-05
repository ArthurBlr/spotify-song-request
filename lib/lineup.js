// The queue of the page and the track that is playing. The server is the
// player everyone follows: it knows which track is on and how far into it
// the music is, and every browser on the page plays that, at that point.
// Nothing here makes a sound: the browsers do.
//
// The tracks people asked for wait in the order they will play. Until its
// turn, anyone can take a request out, and asking for it again moves it to
// the head.
//
// Like the room, it lives in the memory of one server: a restart empties it.

const MAX_WAITING = 50;
// A track starts this long after it is put on, so that the browsers that
// follow hear it from its first note.
export const LEAD_IN_MS = 2000;

let waiting = []; // [{ uri, track, by, avatar, at }]: the requests, in the order they will play
// The request whose track is on: { ...request, startsAt, pausedAt }. `startsAt`
// is the moment its first note plays, or would have without the pauses;
// `pausedAt` is how far into it the music stopped, null while it plays.
let current = null;
let turn = 0; // how many tracks have started after the first one
let started = false; // whether a track has ever been put on

/**
 * Takes a request, { uri, track, by, avatar }: `track` is what the page shows,
 * `by` the visitor who asked and `avatar` the look they had. Returns what
 * became of it: 'added' at the end, 'moved' to the head because it was
 * already waiting, or refused as 'playing' or 'full'.
 */
export function enqueue(request, now = Date.now()) {
  if (current?.uri === request.uri) return 'playing';
  const index = waiting.findIndex((one) => one.uri === request.uri);
  if (index >= 0) {
    waiting.unshift(...waiting.splice(index, 1));
    return 'moved';
  }
  if (waiting.length >= MAX_WAITING) return 'full';
  waiting.push({ ...request, at: now });
  return 'added';
}

/** Takes a request out of the queue. Returns it, or null when it is not queued. */
export function withdraw(uri) {
  const index = waiting.findIndex((one) => one.uri === uri);
  return index < 0 ? null : waiting.splice(index, 1)[0];
}

/** The requests in the order they will play. */
export function queued() {
  return [...waiting];
}

/** The request that plays next, or null. */
export function upNext() {
  return waiting[0] ?? null;
}

/**
 * Puts the next request on, when nothing is: it starts in a moment.
 * `durationMs` is how long its sound really lasts, when that is known.
 * Returns the request, or null when nothing changed.
 */
export function putOn(durationMs = null, now = Date.now()) {
  if (current || !waiting.length) return null;
  const request = waiting.shift();
  const track = durationMs ? { ...request.track, durationMs } : request.track;
  if (started) turn += 1;
  started = true;
  current = { ...request, track, startsAt: now + LEAD_IN_MS, pausedAt: null };
  return current;
}

function positionOf(now) {
  return current.pausedAt ?? now - current.startsAt;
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
  return ended;
}

/** Pauses the music, or starts it again where it stopped. Returns whether that changed anything. */
export function setPaused(paused, now = Date.now()) {
  if (!current || (current.pausedAt !== null) === paused) return false;
  if (paused) {
    current.pausedAt = Math.max(0, positionOf(now));
  } else {
    current.startsAt = now - current.pausedAt;
    current.pausedAt = null;
  }
  return true;
}

/**
 * How many tracks have started after the first one this server played. The
 * page changes its scenery each time this goes up.
 */
export function turns() {
  return turn;
}

/** Empties the queue. Tests start from here. */
export function resetLineup() {
  waiting = [];
  current = null;
  turn = 0;
  started = false;
}
