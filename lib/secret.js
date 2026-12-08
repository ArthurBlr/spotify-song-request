// The cook of the noodle counter has a question for the curious, and a back
// room under his kitchen for whoever answers it. Here are his question, what
// he takes for a right answer, and who he has let down: it all lives in the
// memory of the server, by visitor. When a Redis is set, the store keeps a
// snapshot of it (dumpSecret, restoreSecret): a restart neither closes the
// back room to whoever got in, nor turns the cook back towards whoever he
// turned away from.
//
// The answer is written nowhere, not even here: only the SHA-256 of each word
// he takes. The page is sent the question and, later, whether what was typed
// is right.

import { createHash } from 'node:crypto';

import { changed } from './store.js';

// How many wrong answers the cook takes before he turns away, and for how long.
export const TRIES = 3;
export const AWAY_MS = 5 * 60_000;
// How long a right answer keeps the back room open to the browser that gave it.
export const PASS_MS = 12 * 3600_000;
// A browser keeps the same question this long: opening the dialogue again does not draw another.
export const QUESTION_MS = 30 * 60_000;

/**
 * What the cook asks: each `question` with the `hashes` of the words he takes
 * for an answer, as `hashOf` gives them (the singular and the plural are two
 * words). There is one question; the list takes more.
 */
export const QUESTIONS = [
  {
    question: 'Quel est le métier de Léo ?',
    hashes: [
      '028f8919274682ecb9a7f8365bed87799c8e7dd07966eed22fff68d8e03ea256',
      '22728a044a41458f13be10c50a5c2c45e0703a2849657cecade9412faf93fb53',
    ],
  },
];

/**
 * The words of an answer, once case, accents and punctuation are gone:
 * « C’est l’Écho ! » gives c, est, l, echo.
 */
export function wordsOf(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/** The SHA-256 of a word as `wordsOf` leaves it, in hex: what a question keeps of its answer. */
export function hashOf(word) {
  return createHash('sha256').update(wordsOf(word).join(' ')).digest('hex');
}

/**
 * Whether `text` answers the question `index`: one of its words is the one
 * the cook waits for, alone or in a short sentence, with or without an article.
 */
function isRight(index, text) {
  const { hashes } = questions[index];
  return wordsOf(text).some((word) => hashes.includes(hashOf(word)));
}

let questions = QUESTIONS;
const asked = new Map(); // visitor id -> { index, at }: the question they have, and since when
const last = new Map(); // visitor id -> index of the question they had before: the next one differs, when there are several
const strikes = new Map(); // visitor id -> wrong answers since the question was drawn
const away = new Map(); // visitor id -> when the cook listens to them again
const passes = new Map(); // visitor id -> when the back room closes to them

/** Keeps the maps from growing for ever: what has run out goes. */
function prune(now) {
  if (asked.size + away.size + passes.size + last.size < 5000) return;
  for (const [id, { at }] of asked) {
    if (now - at < QUESTION_MS) continue;
    asked.delete(id);
    strikes.delete(id);
  }
  for (const [id, until] of away) if (until <= now) away.delete(id);
  for (const [id, until] of passes) if (until <= now) passes.delete(id);
  for (const id of last.keys()) if (!asked.has(id) && !away.has(id)) last.delete(id);
}

/** The seconds the back room stays open to visitor `id`: 0 when it is closed to them. */
export function passLeft(id, now = Date.now()) {
  const until = passes.get(id);
  if (!until) return 0;
  if (until > now) return Math.ceil((until - now) / 1000);
  passes.delete(id);
  return 0;
}

/** The seconds the cook still has his back turned on visitor `id`: 0 when he listens. */
export function awayLeft(id, now = Date.now()) {
  const until = away.get(id);
  if (!until) return 0;
  if (until > now) return Math.ceil((until - now) / 1000);
  away.delete(id);
  return 0;
}

/** The question visitor `id` has, drawn now if they have none or theirs is old. */
function questionOf(id, now) {
  const held = asked.get(id);
  if (held && now - held.at < QUESTION_MS) return held.index;
  prune(now);
  // Not the one they had before, when he has another.
  let index = Math.floor(Math.random() * questions.length);
  if (index === last.get(id)) index = (index + 1) % questions.length;
  asked.set(id, { index, at: now });
  last.set(id, index);
  strikes.delete(id);
  changed('secret');
  return index;
}

/**
 * What the cook has for visitor `id` when they come to him: { open } when the
 * back room is open to them, with the seconds left; { wait }, the seconds he
 * still has his back turned; or { question, tries }, his question and how
 * many answers they may still give.
 */
export function comeTo(id, now = Date.now()) {
  const open = passLeft(id, now);
  if (open) return { open };
  const wait = awayLeft(id, now);
  if (wait) return { wait };
  const index = questionOf(id, now);
  return { question: questions[index].question, tries: TRIES - (strikes.get(id) ?? 0) };
}

/**
 * Visitor `id` answers their question with `text`: { right: true } opens the
 * back room to them; { right: false, tries } leaves them that many answers;
 * { right: false, wait } is the third wrong one, and the seconds the cook
 * turns away for. An answer given while he has his back turned, or to a room
 * already open, changes nothing: it is told as `comeTo` tells it.
 */
export function answer(id, text, now = Date.now()) {
  if (passLeft(id, now) || awayLeft(id, now)) return comeTo(id, now);
  const index = questionOf(id, now);
  changed('secret');
  if (isRight(index, text)) {
    asked.delete(id);
    strikes.delete(id);
    passes.set(id, now + PASS_MS);
    return { right: true, open: Math.ceil(PASS_MS / 1000) };
  }
  const wrong = (strikes.get(id) ?? 0) + 1;
  if (wrong < TRIES) {
    strikes.set(id, wrong);
    return { right: false, question: questions[index].question, tries: TRIES - wrong };
  }
  // The question goes with him: he draws one again when he comes back.
  asked.delete(id);
  strikes.delete(id);
  away.set(id, now + AWAY_MS);
  return { right: false, wait: Math.ceil(AWAY_MS / 1000) };
}

// --- Snapshot ----------------------------------------------------------------------
// What the store keeps (lib/store.js): who has which question, their wrong
// answers, the cook's back turned and the back room open, each with its time.

const isRecord = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const isEntries = (list, check) =>
  Array.isArray(list) && list.every((pair) => Array.isArray(pair) && pair.length === 2 && typeof pair[0] === 'string' && check(pair[1]));
const isIndex = (n) => Number.isInteger(n) && n >= 0;

/** Who the cook knows, as plain data. */
export function dumpSecret() {
  return { v: 1, asked: [...asked], last: [...last], strikes: [...strikes], away: [...away], passes: [...passes] };
}

/**
 * Puts back what `dumpSecret` gave: what has run out by `now` stays out, as
 * a question he no longer has. Returns false, and changes nothing, when
 * `data` is not a snapshot of this version.
 */
export function restoreSecret(data, now = Date.now()) {
  const valid =
    data?.v === 1 &&
    isEntries(data.asked, (held) => isRecord(held) && isIndex(held.index) && Number.isFinite(held.at)) &&
    isEntries(data.last, isIndex) &&
    isEntries(data.strikes, isIndex) &&
    isEntries(data.away, Number.isFinite) &&
    isEntries(data.passes, Number.isFinite);
  if (!valid) return false;

  for (const map of [asked, last, strikes, away, passes]) map.clear();
  for (const [id, held] of data.asked) {
    if (held.index < questions.length && now - held.at < QUESTION_MS) asked.set(id, { index: held.index, at: held.at });
  }
  for (const [id, index] of data.last) if (index < questions.length) last.set(id, index);
  // Wrong answers count against the question they were given to.
  for (const [id, wrong] of data.strikes) if (asked.has(id) && wrong < TRIES) strikes.set(id, wrong);
  for (const [id, until] of data.away) if (until > now) away.set(id, until);
  for (const [id, until] of data.passes) if (until > now) passes.set(id, until);
  return true;
}

/**
 * Forgets everyone. Tests start from here, with questions of their own in
 * `list`, [{ question, hashes }]: the cook's real answer is never in a test.
 */
export function resetSecret(list = QUESTIONS) {
  questions = list;
  asked.clear();
  last.clear();
  strikes.clear();
  away.clear();
  passes.clear();
}
