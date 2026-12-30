// @ts-check
// The playlists people brought to the page, and those that play in the
// background, one or several mixed: their tracks come one after the other, at
// random, whenever nobody's request waits. A request always goes first (see
// lib/lineup.js).
//
// Several playlists mixed are drawn from as if they were a single one. Every
// track plays once before any plays again, and one that was heard stays away
// for half of them all at least. What was heard is remembered on the
// tracks themselves (`heard`), whatever played them: someone's request, or
// another playlist. Stopping a playlist and launching it again forgets nothing.
//
// A playlist is read once, from its link (lib/sources.js). A track that is
// not from YouTube is looked for there when its turn comes, and stays found.
//
// Like the queue, they live in the memory of one server. When a Redis is set,
// the store keeps a snapshot of them (dumpPlaylists, restorePlaylists), the
// ones in the background and what was heard of them included.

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
// The playlists stop by themselves when this many of their tracks in a row are not
// found on YouTube. When it is their sound that does not come, the player is
// more likely at fault than each of them: they rest this long between
// two tries instead, and go on by themselves once a sound comes.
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
 * @property {number} [since] what `plays` was when its tracks last started over: one heard after that has had its turn
 */

/** @type {Playlist[]} */
let library = []; // [{ id, key, source, name, image, tracks, by, avatar, at, since? }], in the order they came
// How many tracks were heard so far. A track that was heard keeps, as `heard`,
// what this was then: the higher, the more lately.
let plays = 0;
// What plays in the background: the ids of the playlists, one at least, in the order they
// were launched, and how many of their tracks were missed in a row.
/** @typedef {{ ids: string[], missed: number }} Background */
/** @type {Background | null} */
let background = null;
// How many of their tracks in a row had no sound, and until when they rest for it.
// Not kept across a restart: the player is given a new chance at once.
let silent = 0;
let restsUntil = 0;
/** @type {object | null} */
let drawing = null; // stands for the draw under way: one at a time
let retryAt = 0;

const plain = (words) =>
  (words ?? '')
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');

/** @type {WeakMap<object, string>} */
const names = new WeakMap();
/** What a track is called and by whom, to know it again in another playlist. Worked out once: there are thousands. */
function nameOf(track) {
  let name = names.get(track);
  if (name === undefined) {
    // A name all of signs, like "+" or "???", is taken as it is.
    name = `${plain(track.name) || track.name}|${plain(track.artists) || track.artists}`;
    names.set(track, name);
  }
  return name;
}

/** Whether two tracks are the same one: the same video, or the same title by the same artist. */
function isSame(one, other) {
  const uri = one.uri ?? one.found?.uri;
  return (uri !== undefined && uri === (other.uri ?? other.found?.uri)) || nameOf(one) === nameOf(other);
}

/**
 * A track is heard: every playlist that has it lets the others go first.
 * What a playlist lines up is already counted, from the moment it was drawn.
 */
export function remember(track) {
  const listed = library.flatMap(({ tracks }) => tracks.filter((one) => isSame(one, track)));
  if (!listed.length) return;
  plays += 1;
  for (const one of listed) one.heard = plays;
  changed('playlists');
}

/** Tracks a playlist had lined up leave the queue before their turn: they were not heard after all. */
export function giveBack(tracks) {
  if (!tracks.length) return;
  for (const { tracks: listed } of library) {
    for (const one of listed) if (one.heard && tracks.some((track) => isSame(one, track))) delete one.heard;
  }
  changed('playlists');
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
  // What was heard lately was, whichever playlist it comes back in.
  const heardIn = library.flatMap((one) => one.tracks.filter((track) => track.heard));
  const byUri = new Map(heardIn.map((track) => [track.uri ?? track.found?.uri, track.heard]));
  const byName = new Map(heardIn.map((track) => [nameOf(track), track.heard]));
  for (const track of tracks) {
    const heard = (track.uri && byUri.get(track.uri)) ?? byName.get(nameOf(track));
    if (heard) track.heard = heard;
  }
  if (known) {
    Object.assign(known, { name, image, tracks });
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

/** The playlists that play in the background, in the order they were launched; none, when none does. */
export function inBackground() {
  return /** @type {Playlist[]} */ ((background?.ids ?? []).map(playlistOf).filter(Boolean));
}

/** How many different tracks the playlists in the background have between them, counted up to `most`. */
export function variety(most) {
  const seen = new Set();
  for (const { tracks } of inBackground()) {
    for (const track of tracks) {
      seen.add(nameOf(track));
      if (seen.size >= most) return most;
    }
  }
  return seen.size;
}

/** Whether a track of the playlists in the background is being looked for. */
export function isDrawing() {
  return Boolean(drawing);
}

/** `ids` play in the background from now on, or nothing when there are none. */
function play(ids) {
  background = ids.length ? { ids, missed: 0 } : null;
  drawing = null;
  retryAt = 0;
  heard();
  changed('playlists');
}

/** Makes a playlist the only one that plays in the background. Returns it, or null when it is not here. */
export function launch(id) {
  const playlist = playlistOf(id);
  if (playlist) play([id]);
  return playlist;
}

/** Mixes a playlist with those that play in the background, if any. Returns it, or null when it is not here. */
export function mix(id) {
  const playlist = playlistOf(id);
  if (playlist) play([...(background?.ids ?? []).filter((one) => one !== id), id]);
  return playlist;
}

/** Takes a playlist out of those that play in the background: the others go on. Returns it, or null when it does not play. */
export function unmix(id) {
  const playlist = inBackground().find((one) => one.id === id) ?? null;
  if (playlist) play((background?.ids ?? []).filter((one) => one !== id));
  return playlist;
}

/** Stops all that plays in the background. Returns the playlists that did. */
export function stop() {
  const playing = inBackground();
  if (playing.length) play([]);
  return playing;
}

/** Takes a playlist away, and out of what plays in the background. Returns it, or null when it is not here. */
export function forget(id) {
  const playlist = playlistOf(id);
  if (!playlist) return null;
  unmix(id);
  library = library.filter((one) => one !== playlist);
  changed('playlists');
  return playlist;
}

/**
 * The next track of `lists`, drawn from as one: at random among the tracks
 * that have not had their turn yet, without the half of them all heard the
 * most lately: that many others come between two times the same. When nothing
 * else is left, the one heard the longest ago.
 * @param {Playlist[]} lists
 * @returns {{ playlist: Playlist, track: any }}
 */
function pick(lists) {
  const all = lists.flatMap((playlist) => playlist.tracks.map((track) => ({ playlist, track })));
  let left = all.filter(({ playlist, track }) => (track.heard ?? 0) <= (playlist.since ?? 0));
  if (!left.length) {
    for (const playlist of lists) playlist.since = plays;
    left = all;
  }
  // A track that is in two of the playlists counts once: it comes no more often than another.
  if (lists.length > 1) left = [...new Map(left.map((one) => [nameOf(one.track), one])).values()];
  const total = lists.length > 1 ? new Set(all.map(({ track }) => nameOf(track))).size : all.length;
  const last = new Set();
  for (const { track } of all.filter((one) => one.track.heard).sort((a, b) => b.track.heard - a.track.heard)) {
    if (last.size >= Math.floor(total / 2)) break;
    last.add(lists.length > 1 ? nameOf(track) : track);
  }
  const rested = left.filter(({ track }) => !last.has(lists.length > 1 ? nameOf(track) : track));
  if (rested.length) return rested[Math.floor(Math.random() * rested.length)];
  return left.reduce((oldest, one) => (one.track.heard < oldest.track.heard ? one : oldest));
}

/** « La playlist « A » s’arrête », or of several, « Les playlists en fond s’arrêtent ». */
const saying = (playing, one, several) => (playing.length > 1 ? `Les playlists en fond ${several}` : `La playlist « ${playing[0].name} » ${one}`);

/**
 * A track of the playlists in the background could not be found. After a few
 * in a row they stop, and the journal says so.
 */
function missed() {
  if (!background) return;
  background.missed += 1;
  changed('playlists');
  if (background.missed < GIVE_UP_AFTER) return;
  const playing = stop();
  note(null, `${saying(playing, 's’arrête : ses', 's’arrêtent : leurs')} titres ne peuvent pas être lus pour l’instant`);
}

/**
 * The sound of a track of the playlists in the background did not come. After a
 * few in a row they rest between two tries, and the journal says so once: they
 * go on by themselves when the player does.
 */
export function unheard(now = Date.now()) {
  const playing = inBackground();
  if (!playing.length) return;
  silent += 1;
  if (!isSilent()) return;
  restsUntil = now + REST_MS;
  if (silent === GIVE_UP_AFTER) note(null, `${saying(playing, 'attend', 'attendent')} : aucun son n’arrive pour l’instant. Nouvel essai toutes les deux minutes`);
}

/** The sound of a track came, whoever asked for it: the player gives some again. */
export function heard() {
  silent = 0;
  restsUntil = 0;
}

/** Whether the last tracks of the playlists in the background had no sound, too many in a row to be their fault. */
export function isSilent() {
  return silent >= GIVE_UP_AFTER;
}

/** Whether the playlists in the background wait before they try another sound. */
export function isResting(now = Date.now()) {
  return now < restsUntil;
}

/** A track of the playlists in the background has started. */
export function played() {
  if (!background?.missed) return;
  background.missed = 0;
  changed('playlists');
}

/**
 * Looks for the next track of the playlists in the background, ready to
 * queue: a promise of { uri, track, playlist: { id, name } }, the playlist
 * being the one it comes from, or of null when it is not to be had this time. Returns no promise, but null, when no
 * playlist plays, when a track is already being looked for, or just after a
 * search failed. `take` is given the track the moment it is found, before
 * another draw can start: what lines the tracks up counts them right.
 */
export function drawNext(now = Date.now(), /** @type {((request: any) => void) | null} */ take = null) {
  const playing = inBackground();
  if (!playing.length || drawing || now < retryAt) return null;
  const mine = {};
  drawing = mine;
  const { playlist, track: listed } = pick(playing);
  const found = listed.uri ? Promise.resolve(listed) : listed.found ? Promise.resolve(listed.found) : findTrack(listed);
  return found.then(
    (track) => {
      // Stopped, or what plays in the background changed, while the search was under way.
      if (drawing !== mine) return null;
      drawing = null;
      if (track && !listed.uri) listed.found = track;
      // Its turn is over, found or not.
      remember(listed);
      if (!track) {
        missed();
        return null;
      }
      const { heard: _, ...shown } = track;
      const request = { uri: track.uri, track: shown, playlist: { id: playlist.id, name: playlist.name } };
      take?.(request);
      return request;
    },
    (err) => {
      console.error(`No track drawn from playlist ${playlist.key}: ${err.message}`);
      if (drawing !== mine) return null;
      drawing = null;
      retryAt = now + RETRY_MS;
      return null;
    },
  );
}

// --- Snapshot ----------------------------------------------------------------------
// What the store keeps (lib/store.js): the playlists, what was heard of their
// tracks, and which ones play in the background.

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
    Number.isFinite(one.at) &&
    (one.since === undefined || Number.isSafeInteger(one.since))
  );
}

/**
 * The playlists and the ones in the background, as plain data. `left` and
 * `last` say nothing any more, and `id` only the first of `ids`: an older
 * version of the server wants them, and would throw the playlists away without.
 */
export function dumpPlaylists() {
  return { v: 1, library, plays, background: background && { ...background, id: background.ids[0], left: [], last: -1 } };
}

/** Puts back what `dumpPlaylists` gave. Returns false, and changes nothing, when it is not a snapshot of this version. */
export function restorePlaylists(data) {
  if (data?.v !== 1 || !Array.isArray(data.library) || !data.library.every(isPlaylist)) return false;
  const playing = data.background;
  // A snapshot from before playlists could be mixed has a single one.
  const ids = playing?.ids ?? [playing?.id];
  const list = playing ? data.library.find((one) => one.id === ids[0]) : null;
  const known = Array.isArray(ids) && ids.length > 0 && new Set(ids).size === ids.length && ids.every((id) => data.library.some((one) => one.id === id));
  const valid = playing === null || (known && Number.isSafeInteger(playing.missed));
  if (!valid || (data.plays !== undefined && !Number.isSafeInteger(data.plays))) return false;

  library = data.library;
  plays = data.plays ?? 0;
  background = playing && { ids: [...ids], missed: playing.missed };
  // A snapshot from before `plays` says which tracks were still to come: the others had their turn.
  if (data.plays === undefined && playing && Array.isArray(playing.left) && playing.left.length) {
    const left = new Set(playing.left);
    list.tracks.forEach((track, n) => {
      if (!left.has(n)) track.heard = 1;
    });
    plays = 1;
  }
  drawing = null;
  retryAt = 0;
  return true;
}

/** Forgets every playlist. Tests start from here. */
export function resetPlaylists() {
  library = [];
  plays = 0;
  background = null;
  drawing = null;
  retryAt = 0;
  heard();
}
