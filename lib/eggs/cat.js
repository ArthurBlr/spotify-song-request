// The cat on the rail of the rooftop pool, on the server's side: whoever
// strokes it three times, slowly, gets its body to wear.
//
// The strokes are counted here, per owner, and not on the word of the page: a
// count left alone for ten minutes is forgotten. A stroke counts only when
// PATIENCE_MS have passed since that owner's last one; one that comes sooner
// scares the cat, which runs off and stays away from that owner until the
// track that plays changes, or for AWAY_MS when nothing plays. Meanwhile their
// strokes are refused, and the count starts again from nothing.
//
// The page is told { outcome }:
// - 'purr', with `count`, 1 or 2: the stroke counted;
// - 'body': the third, which hands the body out (lib/wardrobe.js award, that
//   the journal tells the room), with { found };
// - 'content': the stroker has the body already, and gets a purr, nothing else;
// - 'fled': too soon, the cat runs off; 'away': it is away for this owner. Both
//   with `seconds` until it comes back when nothing plays, null when it waits
//   for the next track;
// - 'here': the answer to { peek: true }, which the page sends to know whether
//   the cat is there for it, and which strokes nothing.

import { onAir, turns } from '../lineup.js';
import { award, has } from '../wardrobe.js';

export const id = 'cat';

// How many strokes that count give the body.
export const STROKES = 3;
// A stroke counts only this long after the stroker's previous one; sooner, it scares the cat.
export const PATIENCE_MS = 4000;
// A count is forgotten after this long without a stroke.
export const FORGET_MS = 10 * 60_000;
// How long the cat stays away from someone who scared it, when nothing plays.
export const AWAY_MS = 3 * 60_000;
// A stroke this soon after the last one is the same stroke (a double click), and does nothing.
export const SAME_STROKE_MS = 250;
// The strokers kept at most: past that, the forgotten ones are dropped, then the oldest.
const KEPT_MAX = 5000;
const BODY = 'body-cat';

// owner -> { count, at, away }: `at` is when they last stroked, null right
// after a scare; `away` is { track, at } while the cat keeps away from them.
const strokers = new Map();

/** Forgets every count and every scare: for the tests. */
export function resetCat() {
  strokers.clear();
}

/** What plays, as one key that changes with each new track: null when nothing does. */
function trackNow(now) {
  const playing = onAir(now);
  return playing ? `${turns()} ${playing.uri}` : null;
}

/**
 * Whether the cat is still away from someone it ran from, `away`: until the
 * track that played then is no longer on, or for AWAY_MS when nothing played.
 */
function stillAway(away, now) {
  if (!away) return false;
  if (away.track === null) return now - away.at < AWAY_MS;
  return trackNow(now) === away.track;
}

/** The seconds until the cat comes back, when that is a matter of time; null when it waits for a track. */
function secondsLeft(away, now) {
  if (away.track !== null) return null;
  return Math.max(1, Math.ceil((away.at + AWAY_MS - now) / 1000));
}

/** Keeps `owner`'s stroking, the latest at the end, within KEPT_MAX. */
function keep(owner, entry, now) {
  strokers.delete(owner);
  if (strokers.size >= KEPT_MAX) {
    for (const [one, kept] of strokers) if (!kept.away && now - (kept.at ?? 0) >= FORGET_MS) strokers.delete(one);
    while (strokers.size >= KEPT_MAX) strokers.delete(strokers.keys().next().value);
  }
  strokers.set(owner, entry);
}

/** One stroke of the cat by `finder`, or a peek with { peek: true }: what the cat does. */
export function press({ finder, body, now = Date.now() }) {
  const owner = finder?.owner;
  if (!owner || finder.guest) return {};
  if (has(owner, BODY)) return body?.peek ? { outcome: 'here' } : { outcome: 'content' };
  const last = strokers.get(owner);
  if (last?.away) {
    if (stillAway(last.away, now)) return { outcome: 'away', seconds: secondsLeft(last.away, now) };
    last.away = null;
  }
  if (body?.peek) return { outcome: 'here' };

  const fresh = last?.at != null && now - last.at < FORGET_MS;
  if (fresh && now - last.at < SAME_STROKE_MS) return {};
  if (fresh && now - last.at < PATIENCE_MS) {
    const away = { track: trackNow(now), at: now };
    keep(owner, { count: 0, at: null, away }, now);
    return { outcome: 'fled', seconds: secondsLeft(away, now) };
  }
  const count = (fresh ? last.count : 0) + 1;
  if (count < STROKES) {
    keep(owner, { count, at: now, away: null }, now);
    return { outcome: 'purr', count };
  }
  strokers.delete(owner);
  const { outcome } = award(finder, BODY, now);
  return outcome === 'found' ? { outcome: 'body', found: BODY } : { outcome: 'content' };
}
