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
// Like the room, it lives in the memory of one server: a restart empties it.

const MAX_WAITING = 50;
// A track starts this long after it is put on, so that the browsers that
// follow hear it from its first note.
export const LEAD_IN_MS = 2000;

let waiting = []; // [{ uri, track, by, avatar, at, playlist? }]: the requests, in the order they will play
// The request whose track is on: { ...request, startsAt, pausedAt }. `startsAt`
// is the moment its first note plays, or would have without the pauses;
// `pausedAt` is how far into it the music stopped, null while it plays.
let current = null;
let turn = 0; // how many tracks have started after the first one
let started = false; // whether a track has ever been put on
// Where the map has taken the room: how many places it moved it on, past
// where the tracks had taken it, how many trips it made and when the last one left.
let shift = 0;
let trips = 0;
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
  if (current?.uri === request.uri) return 'playing';
  const index = waiting.findIndex((one) => one.uri === request.uri);
  if (index >= 0 && request.playlist) return 'waiting';
  if (index >= 0 && !waiting[index].playlist) {
    waiting.unshift(...waiting.splice(index, 1));
    return 'moved';
  }
  // Someone asks for the track a playlist had lined up: it is their request now.
  if (index >= 0) waiting.splice(index, 1);
  // The requests are counted apart from what a playlist lines up, which never keeps one out.
  const alike = waiting.filter((one) => Boolean(one.playlist) === Boolean(request.playlist));
  if (alike.length >= MAX_WAITING) return 'full';
  const behind = request.playlist ? -1 : waiting.findIndex((one) => one.playlist);
  waiting.splice(behind < 0 ? waiting.length : behind, 0, { ...request, at: now });
  return 'added';
}

/** Takes out what a playlist had lined up: it stops, or another one starts. */
export function withdrawBackground() {
  waiting = waiting.filter((one) => !one.playlist);
}

/** Takes every request out of the queue, and leaves what a playlist lined up. Returns them. */
export function withdrawRequests() {
  const gone = waiting.filter((one) => !one.playlist);
  waiting = waiting.filter((one) => one.playlist);
  return gone;
}

/**
 * Moves what waits for `uri` to the head of the queue, as the admin may.
 * A track a playlist had lined up becomes a request of `claim`, { by,
 * avatar }, as if they had asked for it: requests play first, and it is now
 * one. Returns what waited, as it was, or null when nothing waits for `uri`.
 */
export function promote(uri, claim) {
  const index = waiting.findIndex((one) => one.uri === uri);
  if (index < 0) return null;
  const [request] = waiting.splice(index, 1);
  const { playlist, ...asked } = request;
  waiting.unshift(playlist ? { ...asked, ...claim } : request);
  return request;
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
  return true;
}

/** Empties the queue, and the room is back where the tracks alone take it. Tests start from here. */
export function resetLineup() {
  waiting = [];
  current = null;
  turn = 0;
  started = false;
  shift = 0;
  trips = 0;
  tripAt = null;
}
