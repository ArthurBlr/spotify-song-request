// Luck: for a while after an offering, the hidden things of the page are
// kinder to whoever made it. Each egg that may hand an item out multiplies
// the chance of that item by luckOf(owner) (lib/eggs/); the chances of a
// mishap, of a plain answer, and what is counted rather than drawn stay as
// they are.
//
// Luck belongs to an OWNER (lib/wardrobe.js), and when it ends is kept as a
// mark with what they own, so that a restart does not take away what was paid
// for. While it runs, each browser of that owner carries a sign over its
// avatar for the room to see, the mishap kind SIGN (lib/mishaps.js), which
// mishaps cover for as long as they last. Signs live in memory only: after a
// restart, a browser gets its sign back the next time it presses one of the
// eggs (showLuck, from api/egg.js).

import { afflict, signOf } from './mishaps.js';
import { markOf, setMark } from './wardrobe.js';

// How long luck lasts after an offering.
export const LUCK_MS = 10 * 60_000;
// How much kinder the dice are meanwhile.
export const FACTOR = 2;
// The mark that keeps when an owner's luck ends, as a time in ms.
export const MARK = 'luck-until';
// The sign over the avatar of the lucky ones.
export const SIGN = 'blessed';

/** The ms of luck `owner` has left at `now`, 0 when they have none. */
export function luckLeft(owner, now = Date.now()) {
  const until = owner ? markOf(owner, MARK) : null;
  return until > now ? until - now : 0;
}

/** FACTOR while `owner` is lucky at `now`, 1 otherwise: what the chances of an item are multiplied by. */
export function luckOf(owner, now = Date.now()) {
  return luckLeft(owner, now) > 0 ? FACTOR : 1;
}

/** Starts LUCK_MS of luck for `owner` from `now`: false when it could not be kept. */
export function bless(owner, now = Date.now()) {
  return setMark(owner, MARK, now + LUCK_MS, now);
}

/**
 * `chances` ({ outcome: probability }, as draw takes them) with those of
 * `items` multiplied by `luck`, each one 1 at most; the others as they are.
 */
export function kinder(chances, items, luck) {
  const kind = { ...chances };
  for (const item of items) kind[item] = Math.min(1, kind[item] * luck);
  return kind;
}

/**
 * Puts the sign over the avatar of the browser `finder` stands for, for the
 * luck its owner has left, when it does not carry it already. Returns whether
 * it carries it now.
 */
export function showLuck(finder, now = Date.now()) {
  const left = luckLeft(finder?.owner, now);
  if (!left || !finder.visitorId) return false;
  if (signOf(finder.visitorId, now)?.kind === SIGN) return true;
  return Boolean(afflict(finder.visitorId, SIGN, left, now));
}
