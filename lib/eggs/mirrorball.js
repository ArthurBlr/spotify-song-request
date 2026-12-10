// The mirror ball of the game hall, on the server's side: whoever presses it
// ten times gets a colour for their avatar, « Disco », that shines as the ball
// does.
//
// The presses are counted here, per owner, never by the page: a count is
// forgotten after FORGET_MS without a press, and a press that comes less than
// BOUNCE_MS after the last one counted is the same press. The page is told
// { count } after a press that counts, from 1 to PRESSES, and plays the ball's
// answer, faster as the count grows; { count, counted: false } for one that
// did not; { count: PRESSES, found } for the tenth, which hands the colour out
// (lib/wardrobe.js award, which the journal tells the room) and starts over.
// Someone who has the colour already gets { owned: true }: the ball answers,
// and nothing is counted.

import { award, has } from '../wardrobe.js';

export const id = 'mirrorball';

// How many presses give the colour.
export const PRESSES = 10;
// A count is forgotten after ten minutes without a press.
export const FORGET_MS = 10 * 60_000;
// Two presses closer than this are one: a double click, or a shaky finger.
export const BOUNCE_MS = 250;
export const COLOR = 'color-disco';

// The count of each owner, and when their last press that counted came.
const counts = new Map(); // owner -> { count, at }
// Counts kept at most: past that, the oldest go.
const COUNTS_MAX = 5000;

/** Forgets every count: for the tests. */
export function resetMirrorball() {
  counts.clear();
}

/** One press on the ball by `finder`: where their count stands, and the colour at the tenth. */
export function press({ finder, now = Date.now() }) {
  const owner = finder?.owner;
  if (!owner || finder.guest) return {};
  if (has(owner, COLOR)) return { owned: true };
  const last = counts.get(owner);
  const fresh = !last || now - last.at >= FORGET_MS;
  if (!fresh && now - last.at < BOUNCE_MS) return { count: last.count, counted: false };
  const count = fresh ? 1 : last.count + 1;
  counts.delete(owner);
  if (count < PRESSES) {
    counts.set(owner, { count, at: now });
    while (counts.size > COUNTS_MAX) counts.delete(counts.keys().next().value);
    return { count };
  }
  const { outcome } = award(finder, COLOR, now);
  if (outcome === 'found') return { count, found: COLOR };
  if (outcome === 'already') return { owned: true };
  return {};
}
