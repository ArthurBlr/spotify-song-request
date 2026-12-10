// Three leaves of the greenhouse, on the server's side (lib/eggs.js): whoever
// presses all three, in any order, gets the avatar body 'plant'.
//
// The page says which leaf was pressed. The server keeps, per owner, which of
// the three were, in memory only, and forgets them LEAVES_FORGET_MS after the
// last press. A leaf pressed again changes nothing; a name it does not know
// counts for nothing. The page is told how many are pressed so far, never
// which ones are left.

import { award } from '../wardrobe.js';

export const id = 'leaves';
export const LEAVES = ['shoot-left', 'shoot-middle', 'shoot-right'];
export const LEAVES_FORGET_MS = 10 * 60_000;
// Owners kept at most: past that, the one pressed the longest ago goes.
const KEPT_MAX = 5000;

const pressed = new Map(); // owner -> { leaves: Set of leaf ids, last: when }, the oldest press first

/** Forgets every press: for the tests. */
export function resetLeaves() {
  pressed.clear();
}

/** Drops the owners whose last press is too old, and the oldest when there are too many. */
function forgetOld(now) {
  for (const [owner, held] of pressed) {
    if (now - held.last < LEAVES_FORGET_MS) break;
    pressed.delete(owner);
  }
  while (pressed.size > KEPT_MAX) pressed.delete(pressed.keys().next().value);
}

/** The leaves `owner` pressed lately, made when there are none. */
function leavesOf(owner, now) {
  const held = pressed.get(owner) ?? { leaves: new Set(), last: now };
  // Moved to the end: the owners stay in the order of their last press.
  pressed.delete(owner);
  held.last = now;
  pressed.set(owner, held);
  return held.leaves;
}

/**
 * One leaf pressed: { leaves: how many of the three are pressed now }, with
 * { found: 'plant' } when the third one gives the body. A press from nobody,
 * from a guest or of a leaf that is not one of the three answers nothing.
 */
export function press({ finder, body, now }) {
  const leaf = body?.leaf;
  if (!finder?.owner || finder.guest || !LEAVES.includes(leaf)) return {};
  forgetOld(now);
  const leaves = leavesOf(finder.owner, now);
  leaves.add(leaf);
  if (leaves.size < LEAVES.length) return { leaves: leaves.size };
  // All three: the round is over, and starts again from none.
  pressed.delete(finder.owner);
  const { outcome } = award(finder, 'plant', now);
  return outcome === 'found' ? { leaves: LEAVES.length, found: 'plant' } : { leaves: LEAVES.length };
}
