// The whale of light over the bay of the pier, on the server's side: whoever
// presses it five times gets the fisherman's hat, for sure.
//
// The presses are counted here, per owner, and not on the word of the page:
// a count left alone for ten minutes is forgotten, and starts again from
// nothing. Each press that counts makes the whale answer on the page that
// pressed it (`spout`); the fifth hands the hat out (lib/wardrobe.js award),
// which the journal tells the room. Someone who has the hat already still
// gets an answer from the whale, and nothing is counted for them.

import { award, has } from '../wardrobe.js';

export const id = 'whale';

// How many presses give the hat.
export const PRESSES = 5;
// A count is forgotten after this long without a press.
export const FORGET_MS = 10 * 60_000;
// A press this soon after the last one that counted is the same press (a double click).
export const SAME_PRESS_MS = 250;
// The counts kept at most: past that, those forgotten are dropped, then the oldest.
const COUNTS_MAX = 5000;
const HAT = 'fisher-hat';

const counts = new Map(); // owner -> { count, at }, the least recently pressed first

/** Forgets every count: for the tests. */
export function resetWhale() {
  counts.clear();
}

/** Keeps the counts within COUNTS_MAX: the forgotten ones go first, then the oldest. */
function prune(now) {
  if (counts.size < COUNTS_MAX) return;
  for (const [owner, kept] of counts) if (now - kept.at >= FORGET_MS) counts.delete(owner);
  while (counts.size >= COUNTS_MAX) counts.delete(counts.keys().next().value);
}

/** One press of the whale by `finder`: { spout } when it counts, with { found } on the fifth. */
export function press({ finder, now = Date.now() }) {
  const owner = finder?.owner;
  if (!owner || finder.guest) return {};
  if (has(owner, HAT)) return { spout: true };
  const last = counts.get(owner);
  const fresh = last && now - last.at < FORGET_MS;
  if (fresh && now - last.at < SAME_PRESS_MS) return {};
  const count = (fresh ? last.count : 0) + 1;
  counts.delete(owner);
  if (count < PRESSES) {
    prune(now);
    counts.set(owner, { count, at: now });
    return { spout: true };
  }
  const { outcome } = award(finder, HAT, now);
  return outcome === 'found' ? { spout: true, found: HAT } : { spout: true };
}
