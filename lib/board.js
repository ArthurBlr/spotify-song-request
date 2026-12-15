// @ts-check
// The sounds of the room: short sound files the admin adds to the soundboard,
// next to the sounds the page makes itself (lib/room.js, SOUNDBOARD). Anyone
// present plays them, with the same waits; only the admin adds, renames,
// moves or removes one (api/board.js).
//
// Each sound is kept whole in memory, and in Redis with the rest of the room
// (lib/snapshots.js, sr:board), so that it survives a restart and a deploy.
// They are small: 300 KB at most each, 24 at most, about 10 MB in all.
//
// A sound is known by an id made from its bytes: the browsers keep a file for
// as long as they like, since another file gets another id.

import { createHash } from 'node:crypto';

import { changed } from './store.js';

// At most this many sounds of the room…
export const BOARD_MAX = 24;
// …each one this big at most, in bytes…
export const SOUND_MAX_BYTES = 300_000;
// …this long at most: the page measures it before it sends the file, the server trusts it no further than this.
export const SOUND_MAX_MS = 8000;
// Their names, as short as those of the page's own sounds.
export const LABEL_MAX = 24;
const DEFAULT_EMOJI = '🔊';

// The kinds of file taken, told by their first bytes, never by their name: [type, test].
/** @type {[string, (bytes: Buffer) => boolean][]} */
const KINDS = [
  ['audio/mpeg', (b) => (b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)],
  ['audio/ogg', (b) => ascii(b, 0, 4) === 'OggS'],
  ['audio/wav', (b) => ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WAVE'],
  ['audio/mp4', (b) => ascii(b, 4, 8) === 'ftyp'],
  ['audio/webm', (b) => b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3],
  ['audio/flac', (b) => ascii(b, 0, 4) === 'fLaC'],
];

function ascii(bytes, from, to) {
  return bytes.length >= to ? String.fromCharCode(...bytes.subarray(from, to)) : '';
}

/** The type of an audio file from its first bytes, or null when it is not one the board takes. */
export function audioType(bytes) {
  return KINDS.find(([, test]) => bytes.length > 12 && test(bytes))?.[0] ?? null;
}

// id -> { id, label, emoji, type, bytes, durationMs, at }, in the order of the board.
const sounds = new Map();
// Whether the board was ever changed or read back: until then, nothing is written to Redis.
let used = false;

/** Asks the store to write the board. */
function save() {
  used = true;
  changed('board');
}

/** A name as the board shows it: one line, trimmed, short. Empty when there is nothing left. */
export function cleanLabel(value) {
  return String(value ?? '')
    // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what this takes out.
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, LABEL_MAX)
    .trim();
}

/** One emoji, or a short sign: what floats up from whoever plays the sound. */
export function cleanEmoji(value) {
  const text = String(value ?? '').trim();
  const [first] = new Intl.Segmenter('fr', { granularity: 'grapheme' }).segment(text);
  const sign = first?.segment ?? '';
  return sign && sign.length <= 16 && /\p{Extended_Pictographic}|\p{Emoji_Presentation}/u.test(sign) ? sign : DEFAULT_EMOJI;
}

/** The sounds of the board as the page lists them, in their order: [{ id, label, emoji }]. */
export function boardSounds() {
  return [...sounds.values()].map(({ id, label, emoji }) => ({ id, label, emoji }));
}

/** The ids of the sounds of the board, in their order. */
export function boardIds() {
  return [...sounds.keys()];
}

/** Whether `id` is a sound of the board. */
export function isBoardSound(id) {
  return typeof id === 'string' && sounds.has(id);
}

/** The sound `id`, { type, bytes }, for whoever plays it; undefined when there is none. */
export function boardFile(id) {
  const sound = typeof id === 'string' ? sounds.get(id) : undefined;
  return sound && { type: sound.type, bytes: sound.bytes };
}

/** The sounds of the board for the admin's card: with their size and length. */
export function boardForAdmin() {
  return [...sounds.values()].map(({ id, label, emoji, bytes, durationMs, at }) => ({ id, label, emoji, size: bytes.length, durationMs, at }));
}

/**
 * Adds a sound to the board, from `data`, its file as base64. Returns
 * { sound } once it is there, or { error } with what the admin reads.
 */
export function addSound(/** @type {Record<string, any>} */ { label, emoji, data, durationMs } = {}, now = Date.now()) {
  if (sounds.size >= BOARD_MAX) return { error: `La boîte est pleine : ${BOARD_MAX} sons au plus. Retire-en un d’abord.` };
  const name = cleanLabel(label);
  if (!name) return { error: 'Donne un nom à ce son.' };
  if (typeof data !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return { error: 'Ce fichier n’a pas pu être lu.' };
  const bytes = Buffer.from(data, 'base64');
  if (bytes.length > SOUND_MAX_BYTES) return { error: `Ce fichier est trop lourd : ${Math.round(SOUND_MAX_BYTES / 1000)} Ko au plus.` };
  const type = audioType(bytes);
  if (!type) return { error: 'Ce fichier n’est pas un son : MP3, M4A, OGG, WAV, WEBM ou FLAC.' };
  const ms = Number(durationMs);
  if (!Number.isFinite(ms) || ms <= 0) return { error: 'La page n’a pas pu écouter ce son : essaie un autre format.' };
  if (ms > SOUND_MAX_MS + 250) return { error: `Ce son est trop long : ${SOUND_MAX_MS / 1000} secondes au plus.` };
  const id = `b-${createHash('sha256').update(bytes).digest('hex').slice(0, 12)}`;
  if (sounds.has(id)) return { error: `Ce son est déjà dans la boîte, sous le nom « ${sounds.get(id).label} ».` };
  const sound = { id, label: name, emoji: cleanEmoji(emoji), type, bytes, durationMs: Math.round(ms), at: now };
  sounds.set(id, sound);
  save();
  return { sound };
}

/** Renames the sound `id`, or changes its emoji. Returns { sound } or { error }. */
export function renameSound(id, /** @type {Record<string, any>} */ { label, emoji } = {}) {
  const sound = sounds.get(id);
  if (!sound) return { error: 'Ce son n’est plus dans la boîte.' };
  if (label !== undefined) {
    const name = cleanLabel(label);
    if (!name) return { error: 'Donne un nom à ce son.' };
    sound.label = name;
  }
  if (emoji !== undefined) sound.emoji = cleanEmoji(emoji);
  save();
  return { sound };
}

/** Moves the sound `id` to the place `to` of the board, 0 being the first. Returns { sound } or { error }. */
export function moveSound(id, to) {
  const sound = sounds.get(id);
  if (!sound) return { error: 'Ce son n’est plus dans la boîte.' };
  if (!Number.isInteger(to)) return { error: 'Place invalide.' };
  const order = [...sounds.values()].filter((one) => one !== sound);
  order.splice(Math.max(0, Math.min(order.length, to)), 0, sound);
  sounds.clear();
  for (const one of order) sounds.set(one.id, one);
  save();
  return { sound };
}

/** Takes the sound `id` off the board. Returns { sound } or { error }. */
export function removeSound(id) {
  const sound = sounds.get(id);
  if (!sound) return { error: 'Ce son n’est plus dans la boîte.' };
  sounds.delete(id);
  save();
  return { sound };
}

// --- Kept across restarts --------------------------------------------------------

const isKept = (one) =>
  one &&
  typeof one.id === 'string' &&
  /^b-[0-9a-f]{12}$/.test(one.id) &&
  typeof one.label === 'string' &&
  typeof one.emoji === 'string' &&
  typeof one.data === 'string' &&
  Number.isFinite(one.durationMs) &&
  Number.isFinite(one.at);

/** The board as plain data; null while it is empty and never was otherwise. */
export function dumpBoard() {
  if (!sounds.size && !used) return null;
  return {
    v: 1,
    sounds: [...sounds.values()].map(({ id, label, emoji, bytes, durationMs, at }) => ({ id, label, emoji, data: bytes.toString('base64'), durationMs, at })),
  };
}

/**
 * Puts back what `dumpBoard` gave. A sound added before it came back stays,
 * after those that were kept. A sound whose file is not one the board takes is
 * left out. Returns false, and changes nothing, when `data` is not a snapshot
 * of this version.
 */
export function restoreBoard(data) {
  if (data?.v !== 1 || !Array.isArray(data.sounds) || !data.sounds.every(isKept)) return false;
  const here = [...sounds.values()];
  sounds.clear();
  for (const one of data.sounds.slice(0, BOARD_MAX)) {
    const bytes = Buffer.from(one.data, 'base64');
    const type = audioType(bytes);
    if (!type || bytes.length > SOUND_MAX_BYTES) continue;
    sounds.set(one.id, { id: one.id, label: cleanLabel(one.label) || 'Son', emoji: cleanEmoji(one.emoji), type, bytes, durationMs: one.durationMs, at: one.at });
  }
  for (const one of here) if (!sounds.has(one.id) && sounds.size < BOARD_MAX) sounds.set(one.id, one);
  used = true;
  return true;
}

/** Empties the board. Tests start from here. */
export function resetBoard() {
  sounds.clear();
  used = false;
}
