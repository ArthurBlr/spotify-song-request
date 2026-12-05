// The queue of the page: the tracks people asked for, in the order they will
// play. Spotify can neither take a track out of its own queue nor move one
// up, so the page keeps the requests itself and hands them to Spotify one at
// a time, shortly before the track that is playing ends. Until then, anyone
// can take a request out, and asking for it again moves it to the head.
//
// Like the room, it lives in the memory of one server instance: `npm start`
// is a single instance; on a hosted deployment it can be lost or split.

const MAX_WAITING = 50;
// A track handed to Spotify shows in its queue within this time: after that,
// when it is not there, it has played (or the owner took it out in Spotify).
const SETTLE_MS = 10_000;
// A track handed to Spotify plays within this time, or it is forgotten.
const SENT_MS = 60 * 60_000;

let waiting = []; // [{ uri, track, by, avatar, at }]: the requests, in the order they will play
let sent = null; // the request handed to Spotify that has not started yet: { ...request, sentAt }
let onAir = null; // the request whose track is playing
let lastPlayed = null; // the track that was playing at the last look
let turn = 0; // how many tracks have started since the first one this server saw

/**
 * Takes a request, { uri, track, by, avatar }: `track` is what the page shows,
 * `by` the visitor who asked and `avatar` the look they had. Returns what
 * became of it: 'added' at the end, 'moved' to the head because it was
 * already waiting, or refused as 'playing', 'next' (Spotify has it, it plays
 * right after this one) or 'full'.
 */
export function enqueue(request, playingUri, now = Date.now()) {
  if (request.uri === playingUri) return 'playing';
  if (sent?.uri === request.uri) return 'next';
  const index = waiting.findIndex((one) => one.uri === request.uri);
  if (index >= 0) {
    waiting.unshift(...waiting.splice(index, 1));
    return 'moved';
  }
  if (waiting.length >= MAX_WAITING) return 'full';
  waiting.push({ ...request, at: now });
  return 'added';
}

/**
 * Takes a request out of the queue. Returns it, 'sent' when Spotify already
 * has it and it can no longer be taken out, or null when it is not queued.
 */
export function withdraw(uri) {
  if (sent?.uri === uri) return 'sent';
  const index = waiting.findIndex((one) => one.uri === uri);
  return index < 0 ? null : waiting.splice(index, 1)[0];
}

/**
 * The request to hand to Spotify now, counted as handed over from here on.
 * Null when Spotify already has one that has not started, or when none waits.
 */
export function takeNext(now = Date.now()) {
  if (sent || !waiting.length) return null;
  sent = { ...waiting.shift(), sentAt: now };
  return sent;
}

/** Spotify did not take `request` after all: it waits again, first in line. */
export function giveBack(request) {
  if (sent !== request) return;
  const { sentAt, ...back } = sent;
  sent = null;
  waiting.unshift(back);
}

/**
 * Follows the player: `playingUri` is the track that is playing, and
 * `nextUris` Spotify's own queue, both read at `readAt`.
 */
export function follow(playingUri, nextUris, readAt, now = Date.now()) {
  if (playingUri && playingUri !== lastPlayed) {
    if (lastPlayed) turn += 1;
    lastPlayed = playingUri;
  }
  if (sent && sent.uri === playingUri) {
    onAir = sent;
    sent = null;
  } else if (sent && ((readAt - sent.sentAt > SETTLE_MS && !nextUris.includes(sent.uri)) || now - sent.sentAt > SENT_MS)) {
    sent = null;
  }
  // A waiting track that plays anyway, from the owner's playlist: the request is met.
  const index = playingUri ? waiting.findIndex((one) => one.uri === playingUri) : -1;
  if (index >= 0) onAir = waiting.splice(index, 1)[0];
  if (onAir && onAir.uri !== playingUri) onAir = null;
}

/** The requests in the order they will play, `locked` for the one Spotify already has. */
export function queued() {
  const first = sent ? [{ ...sent, locked: true }] : [];
  return [...first, ...waiting.map((one) => ({ ...one, locked: false }))];
}

/** Whether a request waits to be handed to Spotify. */
export function hasWaiting() {
  return waiting.length > 0;
}

/** The uri of the request Spotify has and has not started yet, or null. */
export function sentUri() {
  return sent?.uri ?? null;
}

/** The request whose track is `uri`, when that track is playing; null otherwise. */
export function onAirFor(uri) {
  return uri && onAir?.uri === uri ? onAir : null;
}

/**
 * How many tracks have started since the first one this server saw play. The
 * page changes its scenery each time this goes up.
 */
export function turns() {
  return turn;
}

/** Empties the queue. Tests start from here. */
export function resetLineup() {
  waiting = [];
  sent = null;
  onAir = null;
  lastPlayed = null;
  turn = 0;
}
