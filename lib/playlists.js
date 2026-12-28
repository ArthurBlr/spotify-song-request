// @ts-check
// The playlists people brought to the page, and the one that plays in the
// background: its tracks come one after the other, in no order, whenever
// nobody's request waits. A request always goes first (see lib/lineup.js).
//
// A playlist is read once, from its link (lib/sources.js). A track that is
// not from YouTube is looked for there when its turn comes, and stays found.
//
// Like the queue, they live in the memory of one server. When a Redis is set,
// the store keeps a snapshot of them (dumpPlaylists, restorePlaylists), the
// one in the background and where it is in its tracks included.

import { randomBytes } from 'node:crypto';

import { findTrack } from './lavalink.js';
import { note } from './room.js';
import { changed } from './store.js';

const MAX_PLAYLISTS = 30;
// All the playlists together keep this many tracks: they sit in the memory of
// the server, and in every snapshot of them.
export const MAX_TRACKS_KEPT = 50_000;
// A search that failed is not tried again before this long.
const RETRY_MS = 10_000;
// A playlist stops by itself when this many of its tracks in a row are not
// found on YouTube. When it is their sound that does not come, the player is
// more likely at fault than each of them: the playlist rests this long between
// two tries instead, and goes on by itself once a sound comes.
const GIVE_UP_AFTER = 5;
export const REST_MS = 2 * 60_000;

/**
 * @typedef {object} Playlist
 * @property {string} id
 * @property {string} key
 * @property {string} source
 * @property {string} name
 * @property {string | null} image
 * @property {any[]} tracks
 * @property {string | null} by
 * @property {any} avatar
 * @property {number} at
 */

/** @type {Playlist[]} */
let library = []; // [{ id, key, source, name, image, tracks, by, avatar, at }], in the order they came
// What plays in the background: the id of the playlist, the tracks still to
// come before every one has played once, and how many were missed in a row.
/** @typedef {{ id: string, left: any[], last: any, missed: number }} Background */
/** @type {Background | null} */
let background = null; // { id, left: [track], last, missed }
// How many of its tracks in a row had no sound, and until when it rests for it.
// Not kept across a restart: the player is given a new chance at once.
let silent = 0;
let restsUntil = 0;
/** @type {object | null} */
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
 * with no playlist, 'full' when there are too many playlists and 'heavy'
 * when they would hold too many tracks between them.
 * @returns {{ outcome: 'heavy', playlist: null } | { outcome: 'full', playlist: null } | { outcome: 'added' | 'updated', playlist: Playlist }}
 */
export function keep({ key, source, name, image, tracks }, by = null, avatar = null, now = Date.now()) {
  const known = library.find((one) => one.key === key);
  const others = library.reduce((sum, one) => sum + (one === known ? 0 : one.tracks.length), 0);
  if (others + tracks.length > MAX_TRACKS_KEPT) return { outcome: 'heavy', playlist: null };
  if (known) {
    Object.assign(known, { name, image, tracks });
    if (background?.id === known.id) background.left = [];
    changed('playlists');
    return { outcome: 'updated', playlist: known };
  }
  if (library.length >= MAX_PLAYLISTS) return { outcome: 'full', playlist: null };
  const playlist = { id: randomBytes(6).toString('base64url'), key, source, name, image, tracks, by, avatar, at: now };
  library.push(playlist);
  changed('playlists');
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
  heard();
  changed('playlists');
  return playlist;
}

/** Stops the playlist in the background. Returns it, or null when none played. */
export function stop() {
  const playlist = inBackground();
  background = null;
  drawing = null;
  heard();
  if (playlist) changed('playlists');
  return playlist;
}

/** Takes a playlist away, and stops it when it plays. Returns it, or null when it is not here. */
export function forget(id) {
  const playlist = playlistOf(id);
  if (!playlist) return null;
  if (background?.id === id) stop();
  library = library.filter((one) => one !== playlist);
  changed('playlists');
  return playlist;
}

/** The next track of the playlist in the background: every one plays before any plays again. */
function pick(playlist) {
  // Only called while a playlist plays in the background.
  const playing = /** @type {Background} */ (background);
  if (!playing.left.length) {
    playing.left = shuffled(playlist.tracks);
    // Not the same track twice in a row when the pile is dealt again.
    if (playing.left.length > 1 && playing.left.at(-1) === playing.last) playing.left.reverse();
  }
  playing.last = playing.left.pop();
  changed('playlists');
  return playing.last;
}

/**
 * A track of the playlist in the background could not be found. After a few
 * in a row the playlist stops, and the journal says so.
 */
function missed() {
  if (!background) return;
  background.missed += 1;
  changed('playlists');
  if (background.missed < GIVE_UP_AFTER) return;
  const playlist = /** @type {Playlist} */ (stop());
  note(null, `La playlist « ${playlist.name} » s’arrête : ses titres ne peuvent pas être lus pour l’instant`);
}

/**
 * The sound of a track of the playlist in the background did not come. After a
 * few in a row the playlist rests between two tries, and the journal says so
 * once: it goes on by itself when the player does.
 */
export function unheard(now = Date.now()) {
  const playlist = inBackground();
  if (!playlist) return;
  silent += 1;
  if (!isSilent()) return;
  restsUntil = now + REST_MS;
  if (silent === GIVE_UP_AFTER) note(null, `La playlist « ${playlist.name} » attend : aucun son n’arrive pour l’instant. Nouvel essai toutes les deux minutes`);
}

/** The sound of a track came, whoever asked for it: the player gives some again. */
export function heard() {
  silent = 0;
  restsUntil = 0;
}

/** Whether the last tracks of the playlist in the background had no sound, too many in a row to be their fault. */
export function isSilent() {
  return silent >= GIVE_UP_AFTER;
}

/** Whether the playlist in the background waits before it tries another sound. */
export function isResting(now = Date.now()) {
  return now < restsUntil;
}

/** A track of the playlist in the background has started. */
export function played() {
  if (!background?.missed) return;
  background.missed = 0;
  changed('playlists');
}

/**
 * Looks for the next track of the playlist in the background, ready to
 * queue: a promise of { uri, track, playlist: { id, name } }, or of null when
 * it is not to be had this time. Returns no promise, but null, when no
 * playlist plays, when a track is already being looked for, or just after a
 * search failed. `take` is given the track the moment it is found, before
 * another draw can start: what lines the tracks up counts them right.
 */
export function drawNext(now = Date.now(), /** @type {((request: any) => void) | null} */ take = null) {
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
      if (!listed.uri && !listed.found) {
        listed.found = track;
        changed('playlists');
      }
      const request = { uri: track.uri, track, playlist: { id: playlist.id, name: playlist.name } };
      take?.(request);
      return request;
    },
    (err) => {
      console.error(`No track drawn from playlist ${playlist.key}: ${err.message}`);
      if (drawing !== mine) return null;
      drawing = null;
      retryAt = now + RETRY_MS;
      // Its turn comes again first.
      /** @type {Background} */ (background).left.push(listed);
      changed('playlists');
      return null;
    },
  );
}

// --- Snapshot ----------------------------------------------------------------------
// What the store keeps (lib/store.js): the playlists, and where the one in the
// background is in its tracks. The tracks still to come are kept as their
// places in the playlist, so a snapshot holds each track once.

const isRecord = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const isText = (value) => typeof value === 'string';

function isPlaylist(one) {
  return (
    isRecord(one) &&
    [one.id, one.key, one.source, one.name].every(isText) &&
    (one.image === null || isText(one.image)) &&
    Array.isArray(one.tracks) &&
    one.tracks.length > 0 &&
    one.tracks.every((track) => isRecord(track) && isText(track.name)) &&
    (one.by === null || isText(one.by)) &&
    (one.avatar === null || isRecord(one.avatar)) &&
    Number.isFinite(one.at)
  );
}

/** The playlists and the one in the background, as plain data. */
export function dumpPlaylists() {
  /** @type {{ id: string, left: number[], last: number, missed: number } | null} */
  let playing = null;
  if (background) {
    // Where each track is in its playlist, looked up once: a long playlist has thousands.
    const places = new Map(/** @type {Playlist} */ (playlistOf(background.id)).tracks.map((track, n) => [track, n]));
    playing = {
      id: background.id,
      // A track of the playlist as it was before it was read again is no longer one of it.
      left: background.left.map((track) => places.get(track) ?? -1).filter((n) => n >= 0),
      last: places.get(background.last) ?? -1,
      missed: background.missed,
    };
  }
  return { v: 1, library, background: playing };
}

/** Puts back what `dumpPlaylists` gave. Returns false, and changes nothing, when it is not a snapshot of this version. */
export function restorePlaylists(data) {
  if (data?.v !== 1 || !Array.isArray(data.library) || !data.library.every(isPlaylist)) return false;
  const playing = data.background;
  const list = playing ? data.library.find((one) => one.id === playing.id) : null;
  const place = (n) => Number.isInteger(n) && n >= 0 && n < list.tracks.length;
  const valid =
    playing === null ||
    (list &&
      Array.isArray(playing.left) &&
      playing.left.every(place) &&
      (playing.last === -1 || place(playing.last)) &&
      Number.isSafeInteger(playing.missed));
  if (!valid) return false;

  library = data.library;
  background = playing && {
    id: playing.id,
    left: playing.left.map((n) => list.tracks[n]),
    last: playing.last < 0 ? null : list.tracks[playing.last],
    missed: playing.missed,
  };
  drawing = null;
  retryAt = 0;
  return true;
}

/** Forgets every playlist. Tests start from here. */
export function resetPlaylists() {
  library = [];
  background = null;
  drawing = null;
  retryAt = 0;
  heard();
}
