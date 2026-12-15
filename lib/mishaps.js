// @ts-check
// Mishaps: a state the server puts on a visitor for a while, that every page
// draws on their avatar, and that ends by itself. A hidden thing of the page
// that goes wrong for whoever tried it puts one on them; the kinds there are,
// and whether each one keeps the character where it stands, are listed once
// in public/mishaps.js, for the server and the page alike.
//
// - afflict(visitorId, kind, ms) puts one on a visitor, in place of the one
//   they had, and makes every page ask again at once;
// - mishapOf(visitorId) is the one they are under, while it lasts;
// - stuckFor(visitorId) says, while it lasts, that a stuck one keeps their
//   avatar from dancing, and why (api/queue.js refuses the moves);
// - lib/room.js hands each person present with theirs, { kind, left, at }:
//   `left` the seconds left, `at` when it began on the server's clock, so that
//   a stuck character stands at the same spot on every screen.
//
// A kind declared with `sign` is not a mishap but a quiet mark of something
// that runs for a while: it is kept apart, under the mishaps. A visitor under
// a mishap shows that one; their sign shows again when it ends, if it still
// runs. A new sign takes the place of their last sign, never of a mishap.
//
// Kept in memory only: a restart of the server ends every mishap. Only the
// latest MISHAPS_KEPT are kept, and as many signs; past that, the one that
// ends first goes.

import { MISHAPS } from '../public/mishaps.js';
import { stir } from './events.js';

export const MISHAPS_KEPT = 1000;
// What someone is told when a move is refused, for a kind that says nothing of its own.
const STILL = 'Ton avatar ne peut pas bouger pour l’instant.';

let kinds = new Map(); // kind -> { kind, stuck, why, sign }
const mishaps = new Map(); // visitor id -> { kind, at, until }
const signs = new Map(); // visitor id -> { kind, at, until }, for the kinds that are signs

/** The kinds there are, from `list`: MISHAPS, or the tests' own. */
function useKinds(list) {
  kinds = new Map(list.map(({ kind, stuck, why, sign }) => [kind, { kind, stuck: Boolean(stuck), why: why || STILL, sign: Boolean(sign) }]));
}
useKinds(MISHAPS);

/** The kind called `kind`, { kind, stuck, why }, or undefined. */
export function kindOf(kind) {
  return kinds.get(kind);
}

/** Keeps `list` within MISHAPS_KEPT: those run out by `now` go, then the one that ends first. */
function trim(list, now) {
  if (list.size <= MISHAPS_KEPT) return;
  for (const [id, one] of list) if (one.until <= now) list.delete(id);
  while (list.size > MISHAPS_KEPT) {
    /** @type {any} */
    let first = null;
    for (const [id, one] of list) if (!first || one.until < first[1].until) first = [id, one];
    list.delete(first[0]);
  }
}

/**
 * Puts mishap `kind` on visitor `visitorId` for `ms`, in place of any other
 * (or, for a sign, in place of their last sign). Returns { kind, at, until },
 * or null when there is no such kind, no visitor, or no time. Every page asks
 * again at once and draws it.
 */
export function afflict(visitorId, kind, ms, now = Date.now()) {
  if (!visitorId || !kinds.has(kind) || !(ms > 0)) return null;
  const mishap = { kind, at: now, until: now + ms };
  const list = kinds.get(kind).sign ? signs : mishaps;
  list.delete(visitorId);
  list.set(visitorId, mishap);
  trim(list, now);
  stir(now);
  return { ...mishap };
}

/** What `list` keeps for visitor `visitorId` while it lasts, or null. */
function liveIn(list, visitorId, now) {
  const one = list.get(visitorId);
  if (!one) return null;
  if (one.until <= now || !kinds.has(one.kind)) {
    list.delete(visitorId);
    return null;
  }
  return one;
}

/**
 * The mishap visitor `visitorId` is under at `now`, { kind, at, until,
 * stuck }: their sign when they are under no mishap, null when neither runs.
 */
export function mishapOf(visitorId, now = Date.now()) {
  const mishap = liveIn(mishaps, visitorId, now) ?? liveIn(signs, visitorId, now);
  return mishap && { ...mishap, stuck: kinds.get(mishap.kind).stuck };
}

/** The sign visitor `visitorId` carries at `now`, { kind, at, until }, shown or under a mishap; null when none. */
export function signOf(visitorId, now = Date.now()) {
  const sign = liveIn(signs, visitorId, now);
  return sign && { ...sign };
}

/** A mishap as the pages get it: { kind, left, at }, `left` in seconds; null when there is none. */
export function shownMishap(visitorId, now = Date.now()) {
  const mishap = mishapOf(visitorId, now);
  return mishap && { kind: mishap.kind, left: Math.ceil((mishap.until - now) / 1000), at: mishap.at };
}

/**
 * While visitor `visitorId` is under a mishap that keeps them where they
 * stand: { kind, left, why }, `why` being what they are told when they try
 * to dance. Null otherwise.
 */
export function stuckFor(visitorId, now = Date.now()) {
  const mishap = mishapOf(visitorId, now);
  if (!mishap?.stuck) return null;
  return { kind: mishap.kind, left: Math.ceil((mishap.until - now) / 1000), why: kinds.get(mishap.kind).why };
}

/** Ends the mishap of visitor `visitorId` before its time, their sign apart: true when there was one. */
export function endMishap(visitorId, now = Date.now()) {
  const had = Boolean(liveIn(mishaps, visitorId, now));
  mishaps.delete(visitorId);
  if (had) stir(now);
  return had;
}

/** Forgets every mishap. Tests start from here; `list` puts other kinds in place of MISHAPS. */
export function resetMishaps(list = MISHAPS) {
  useKinds(list);
  mishaps.clear();
  signs.clear();
}
