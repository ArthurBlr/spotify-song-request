// The two robots that box in the ring of the pit, on the server's side: one
// may bet on either of them for the round in progress, and the server alone
// says who wins it.
//
// A round lasts as long as the track that plays: its bets close CLOSE_MS
// before that track ends, so that its end is played in the ring before the
// room moves on with the next one, or when the track changes sooner. While
// nothing plays, a round lasts IDLE_ROUND_MS from its first bet, and ends
// early if a track starts. There is one round for everyone: the coin is
// tossed once, when the first press after its end comes, and every bettor of
// that round sees the same robot win.
//
// One bet per owner and per round, which cannot be changed. Whoever bet on the
// winner gets the boxing gloves the first time (lib/wardrobe.js award), and
// cheers after that; whoever bet on the other one takes a black eye for
// SHINER_MS, a mishap everyone sees (lib/mishaps.js), and the journal says so.
// What a bettor won or lost is kept for them until their page asks for it.
//
// The page sends { robot: 'brute' | 'stilt' } to bet, or { peek: true } to
// know where its owner stands. It is told { outcome }:
// - 'bet', with `robot` and `seconds`: the bet is taken; `seconds` until the
//   bets of the round close, null when that is not a matter of time (paused);
// - 'already': a bet of this round stands, on `robot`, with `seconds`;
// - 'closed': the track that plays takes no more bets: the next one will;
// - 'waiting', to a peek: a bet stands, on `robot`, with `seconds`; 'none':
//   no bet, and nothing to tell;
// - 'result', to any press: the round of the owner's bet is over, with
//   `robot` (theirs), `winner`, and `prize`: 'gloves' (found, with `found`),
//   'cheer' (won again) or 'shiner' (lost).

import { onAir, turns } from '../lineup.js';
import { afflict } from '../mishaps.js';
import { note } from '../room.js';
import { award, draw, has } from '../wardrobe.js';

export const id = 'pit';

export const ROBOTS = ['brute', 'stilt'];
// The coin: one robot or the other, one time in two.
export const CHANCES = { brute: 0.5 };
// While nothing plays, a round lasts this long from its first bet.
export const IDLE_ROUND_MS = 2 * 60_000;
// The bets of a track close this long before its end, for the end of the round to be played.
export const CLOSE_MS = 8_000;
// How long the black eye of a bad bet lasts.
export const SHINER_MS = 2 * 60_000;
// A round settled this long after it closed no longer hands out a black eye: its bettors are long gone.
export const STALE_MS = 5 * 60_000;
// What a bettor won or lost is kept this long for their page to ask.
export const RESULT_KEPT_MS = 60 * 60_000;
// The bets of one round, and the results waiting to be told, kept at most.
const KEPT_MAX = 5000;
export const GLOVES = 'extra-gloves';

// The round in progress: { track, at, closesAt, bets: Map(owner -> { robot,
// finder }) }. `track` is the key of the track it is the round of, null while
// nothing plays; `closesAt` when its bets close, as last seen.
let round = null;
// owner -> { robot, winner, prize, at }: what a bettor has not been told yet.
const results = new Map();

/** Forgets the round and every result: for the tests. */
export function resetPit() {
  round = null;
  results.clear();
}

/**
 * The track that plays, as { key, closesAt, closed }: `key` changes with
 * each new track, `closesAt` is when its bets close, null when it is paused
 * or its length unknown, and `closed` says they are. Null when nothing plays.
 */
function trackNow(now) {
  const playing = onAir(now);
  if (!playing) return null;
  const length = playing.track?.durationMs;
  const closesAt = !playing.paused && length > 0 ? now + Math.max(0, length - playing.ms - CLOSE_MS) : null;
  return { key: `${turns()} ${playing.uri}`, closesAt, closed: length > 0 && playing.ms >= length - CLOSE_MS };
}

/**
 * Whether the round is over by `now`: its bets closed, its track gone, or a
 * track started on silence. While it goes on, when its bets close is noted.
 */
function isOver(now) {
  const track = trackNow(now);
  if (round.track === null) return track !== null || now >= round.closesAt;
  if (!track || track.key !== round.track) return true;
  if (track.closed) return true;
  round.closesAt = track.closesAt ?? round.closesAt;
  return false;
}

/** The seconds until the bets of the round close, null when that is not a matter of time. */
function secondsLeft(now) {
  const track = round.track === null ? null : trackNow(now);
  const closesAt = round.track === null ? round.closesAt : track?.closesAt;
  return closesAt == null ? null : Math.max(1, Math.ceil((closesAt - now) / 1000));
}

/** Keeps `value` under `key` in `map`, the latest at the end, within KEPT_MAX. */
function keep(map, key, value) {
  map.delete(key);
  while (map.size >= KEPT_MAX) map.delete(map.keys().next().value);
  map.set(key, value);
}

/** Ends the round when it is over: the coin is tossed, and each bettor wins or loses. */
function settle(now, random) {
  for (const [owner, result] of results) if (now - result.at >= RESULT_KEPT_MS) results.delete(owner);
  if (!round || !isOver(now)) return;
  const ended = round;
  round = null;
  if (!ended.bets.size) return;
  const winner = draw(CHANCES, random) ?? 'stilt';
  const fresh = ended.closesAt === null || now - ended.closesAt < STALE_MS;
  for (const [owner, { robot, finder }] of ended.bets) {
    let prize = 'cheer';
    if (robot !== winner) {
      prize = 'shiner';
      if (fresh) {
        afflict(finder.visitorId, 'shiner', SHINER_MS, now);
        note(finder.visitorId, 'a misé sur le mauvais robot', now, Boolean(finder.admin));
      }
    } else if (!has(owner, GLOVES) && award(finder, GLOVES, now).outcome === 'found') {
      prize = 'gloves';
    }
    keep(results, owner, { robot, winner, prize, at: now });
  }
}

/** A new round, of the track that plays or of the silence, or null when the track takes no more bets. */
function open(now) {
  const track = trackNow(now);
  if (track?.closed) return null;
  return { track: track?.key ?? null, closesAt: track ? track.closesAt : now + IDLE_ROUND_MS, bets: new Map() };
}

/** A bet on one of the robots, or a peek with { peek: true }, from `finder`. */
export function press({ finder, body, now = Date.now(), random = Math.random }) {
  const owner = finder?.owner;
  if (!owner || finder.guest) return {};
  settle(now, random);
  const told = results.get(owner);
  if (told) {
    results.delete(owner);
    const { robot, winner, prize } = told;
    return prize === 'gloves' ? { outcome: 'result', robot, winner, prize, found: GLOVES } : { outcome: 'result', robot, winner, prize };
  }
  const mine = round?.bets.get(owner);
  if (body?.peek) return mine ? { outcome: 'waiting', robot: mine.robot, seconds: secondsLeft(now) } : { outcome: 'none' };
  const robot = body?.robot;
  if (!ROBOTS.includes(robot)) return {};
  if (mine) return { outcome: 'already', robot: mine.robot, seconds: secondsLeft(now) };
  round ??= open(now);
  if (!round) return { outcome: 'closed' };
  keep(round.bets, owner, { robot, finder: { visitorId: finder.visitorId, personId: finder.personId, admin: finder.admin } });
  return { outcome: 'bet', robot, seconds: secondsLeft(now) };
}
