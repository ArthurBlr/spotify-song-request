// The motorbike of the expressway, on the server's side: whoever catches it
// on three of its passes gets a motorbike helmet.
//
// The catches are counted here, per owner, never by the page: a catch counts
// only CATCH_EVERY_MS after that owner's last one that counted, which keeps
// it to one per pass of the bike, and a count is forgotten FORGET_MS after
// the last catch. Each catch that counts makes the rider honk on the page
// that caught it, with a line: { honk, said }; the third hands the helmet out
// (lib/wardrobe.js award, which the journal tells the room) with { found },
// and starts over. A catch that does not count gets nothing. Someone who has
// the helmet already gets the honk and a line, and nothing is counted.

import { award, has } from '../wardrobe.js';

export const id = 'traffic';

// How many catches give the helmet.
export const CATCHES = 3;
// A catch counts only this long after the last one that did: the bike passes every 20 to 30 s.
export const CATCH_EVERY_MS = 10_000;
// A count is forgotten after ten minutes without a catch.
export const FORGET_MS = 10 * 60_000;
export const HELMET = 'extra-helmet';

// What is said for a catch, one as likely as another.
export const LINES = [
  'Tuuut ! Le motard te salue d’un coup de klaxon.',
  'Le motard lève le pouce sans quitter la route des yeux.',
  'Pouêt pouêt ! Il t’a vu.',
  'Le motard fait vrombir son moteur. Il te reconnaît.',
  'Un appel de phares, et la moto file dans la brume.',
  'Tuut tuut ! « Pas mal, pour un piéton. »',
];
export const FOUND_LINE = 'Le motard te lance son casque de rechange : il est à toi !';

const counts = new Map(); // owner -> { count, at }, the least recently caught first
// Counts kept at most: past that, the forgotten ones go, then the oldest.
const COUNTS_MAX = 5000;

/** Forgets every count: for the tests. */
export function resetTraffic() {
  counts.clear();
}

/** Keeps the counts within COUNTS_MAX: the forgotten ones first, then the oldest. */
function prune(now) {
  if (counts.size < COUNTS_MAX) return;
  for (const [owner, kept] of counts) if (now - kept.at >= FORGET_MS) counts.delete(owner);
  while (counts.size >= COUNTS_MAX) counts.delete(counts.keys().next().value);
}

/** One of LINES, by the dice. */
function line(random) {
  return LINES[Math.min(LINES.length - 1, Math.floor(random() * LINES.length))];
}

/** One catch of the bike by `finder`: { honk, said } when it counts, with { found } on the third. */
export function press({ finder, now = Date.now(), random = Math.random }) {
  const owner = finder?.owner;
  if (!owner || finder.guest) return {};
  if (has(owner, HELMET)) return { honk: true, said: line(random) };
  const last = counts.get(owner);
  const fresh = last && now - last.at < FORGET_MS;
  if (fresh && now - last.at < CATCH_EVERY_MS) return {};
  const count = (fresh ? last.count : 0) + 1;
  counts.delete(owner);
  if (count < CATCHES) {
    prune(now);
    counts.set(owner, { count, at: now });
    return { honk: true, said: line(random) };
  }
  const { outcome } = award(finder, HELMET, now);
  if (outcome === 'found') return { honk: true, said: FOUND_LINE, found: HELMET };
  return { honk: true, said: line(random) };
}
