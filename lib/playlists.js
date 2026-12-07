// The playlists people brought to the page, and the one that plays in the
// background: its tracks come one after the other, in no order, whenever
// nobody's request waits. A request always goes first (see lib/lineup.js).
//
// A playlist is read once, from its link (lib/sources.js). A track that is
// not from YouTube is looked for there when its turn comes, and stays found.
//
// Like the queue, they live in the memory of one server: a restart forgets them.

import { randomBytes } from 'node:crypto';

import { findTrack } from './lavalink.js';
import { note } from './room.js';

const MAX_PLAYLISTS = 30;
// A search that failed is not tried again before this long.
const RETRY_MS = 10_000;
// A playlist stops by itself when this many of its tracks in a row are not
// found on YouTube, or cannot be played.
const GIVE_UP_AFTER = 5;

let library = []; // [{ id, key, source, name, image, tracks, by, avatar, at }], in the order they came
// What plays in the background: the id of the playlist, the tracks still to
// come before every one has played once, and how many were missed in a row.
let background = null; // { id, left: [track], last, missed }
let drawing = null; // stands for the draw under way: one at a time
let retryAt = 0;

function shuffled(items) {
  const mixed = [...items];
  for (let i = mixed.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [mixed[i], mixed[j]] = [mixed[j], mixed[i]];
  }
  return mixed;
}

/**
 * Keeps a playlist as lib/sources.js read it, brought by visitor `by` who
 * looked like `avatar`. Returns { outcome, playlist }: 'added', 'updated'
 * when it was here already and its tracks are now the ones just read, or
 * 'full' with no playlist.
 */
export function keep({ key, source, name, image, tracks }, by = null, avatar = null, now = Date.now()) {
  const known = library.find((one) => one.key === key);
  if (known) {
    Object.assign(known, { name, image, tracks });
    if (background?.id === known.id) background.left = [];
    return { outcome: 'updated', playlist: known };
  }
  if (library.length >= MAX_PLAYLISTS) return { outcome: 'full', playlist: null };
  const playlist = { id: randomBytes(6).toString('base64url'), key, source, name, image, tracks, by, avatar, at: now };
  library.push(playlist);
  return { outcome: 'added', playlist };
}

/** The playlists, the latest first. */
export function playlists() {
  return [...library].reverse();
}

export function playlistOf(id) {
  return library.find((one) => one.id === id) ?? null;
}

/** The playlist that plays in the background, or null. */
export function inBackground() {
  return background ? playlistOf(background.id) : null;
}

/** Whether a track of the playlist in the background is being looked for. */
export function isDrawing() {
  return Boolean(drawing);
}

/** Makes a playlist the one that plays in the background. Returns it, or null when it is not here. */
export function launch(id) {
  const playlist = playlistOf(id);
  if (!playlist) return null;
  background = { id, left: [], last: null, missed: 0 };
  drawing = null;
  retryAt = 0;
  return playlist;
}

/** Stops the playlist in the background. Returns it, or null when none played. */
export function stop() {
  const playlist = inBackground();
  background = null;
  drawing = null;
  return playlist;
}

/** Takes a playlist away, and stops it when it plays. Returns it, or null when it is not here. */
export function forget(id) {
  const playlist = playlistOf(id);
  if (!playlist) return null;
  if (background?.id === id) stop();
  library = library.filter((one) => one !== playlist);
  return playlist;
}

/** The next track of the playlist in the background: every one plays before any plays again. */
function pick(playlist) {
  if (!background.left.length) {
    background.left = shuffled(playlist.tracks);
    // Not the same track twice in a row when the pile is dealt again.
    if (background.left.length > 1 && background.left.at(-1) === background.last) background.left.reverse();
  }
  background.last = background.left.pop();
  return background.last;
}

/**
 * A track of the playlist in the background could not be found, or played.
 * After a few in a row the playlist stops, and the journal says so.
 */
export function missed() {
  if (!background) return;
  background.missed += 1;
  if (background.missed < GIVE_UP_AFTER) return;
  const playlist = stop();
  note(null, `La playlist « ${playlist.name} » s’arrête : ses titres ne peuvent pas être lus pour l’instant`);
}

/** A track of the playlist in the background has started. */
export function played() {
  if (background) background.missed = 0;
}

/**
 * Looks for the next track of the playlist in the background, ready to
 * queue: a promise of { uri, track, playlist: { id, name } }, or of null when
 * it is not to be had this time. Returns no promise, but null, when no
 * playlist plays, when a track is already being looked for, or just after a
 * search failed.
 */
export function drawNext(now = Date.now()) {
  const playlist = inBackground();
  if (!playlist || drawing || now < retryAt) return null;
  const mine = {};
  drawing = mine;
  const listed = pick(playlist);
  const found = listed.uri ? Promise.resolve(listed) : listed.found ? Promise.resolve(listed.found) : findTrack(listed);
  return found.then(
    (track) => {
      // Stopped, or another playlist launched, while the search was under way.
      if (drawing !== mine) return null;
      drawing = null;
      if (!track) {
        missed();
        return null;
      }
      if (!listed.uri) listed.found = track;
      return { uri: track.uri, track, playlist: { id: playlist.id, name: playlist.name } };
    },
    (err) => {
      console.error(`No track drawn from playlist ${playlist.key}: ${err.message}`);
      if (drawing !== mine) return null;
      drawing = null;
      retryAt = now + RETRY_MS;
      // Its turn comes again first.
      background.left.push(listed);
      return null;
    },
  );
}

/** Forgets every playlist. Tests start from here. */
export function resetPlaylists() {
  library = [];
  background = null;
  drawing = null;
  retryAt = 0;
}
