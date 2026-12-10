// The saucer that crashed on the moon, on the server's side: knock on it three
// times and something answers. The knocks are counted here, per owner, and
// the third one is the server's draw: mostly a tractor beam that lifts the
// knocker's avatar off the ground for a while (a mishap, lib/mishaps.js),
// now and then the hatch opens and hands over a small alien to wear as a body.
//
// Knocks are forgotten after FORGET_MS without one, and two closer than
// SAME_KNOCK_MS count as one. After the third, the saucer rests for REST_MS
// for that owner: knocks then get silence. Someone still in the beam is
// refused, with the seconds left. The page is told { outcome }:
// - 'toc': a hollow knock, `knocks` being how many so far (1 or 2);
// - 'rest': the saucer is silent, the wait after a third knock is not over;
// - 'beam': the knocker is lifted for `seconds`, and the journal says so;
// - 'beamed': the knocker is still in the beam, for `seconds`;
// - 'alien': the alien was handed over, { found }; 'wave': they had it already.

import { kinder, luckOf } from '../luck.js';
import { afflict, stuckFor } from '../mishaps.js';
import { note } from '../room.js';
import { award, draw } from '../wardrobe.js';

// The third knock: the hatch opens five times in a hundred; the other 95, the beam.
export const CHANCES = { alien: 0.05 };
// How many knocks make it answer, how long one is remembered, and how close two must be to count as one.
export const KNOCKS = 3;
export const FORGET_MS = 2 * 60_000;
export const SAME_KNOCK_MS = 250;
// How long the saucer stays silent for an owner after it answered them.
export const REST_MS = 90_000;
// How long the beam holds the knocker up in the air, stuck where they float.
export const BEAM_MS = 60_000;
export const ALIEN = 'body-alien';
// Owners remembered at most, in each list: past that, the oldest go.
const KEPT_MAX = 5000;

export const id = 'saucer';

const knocks = new Map(); // owner -> { count, last }
const rests = new Map(); // owner -> until when the saucer is silent for them

/** Forgets every knock and every wait: for the tests. */
export function resetSaucer() {
  knocks.clear();
  rests.clear();
}

/** Keeps `value` for `owner` in `list`, as the newest, the oldest dropped past KEPT_MAX. */
function keep(list, owner, value) {
  list.delete(owner);
  list.set(owner, value);
  while (list.size > KEPT_MAX) list.delete(list.keys().next().value);
}

/** How many knocks `owner` has made by `now`, this one counted: 1, 2 or 3. */
function knock(owner, now) {
  const last = knocks.get(owner);
  if (last && now - last.last < SAME_KNOCK_MS) return last.count;
  const count = last && now - last.last < FORGET_MS ? last.count + 1 : 1;
  keep(knocks, owner, { count, last: now });
  return count;
}

/** A knock on the saucer, from `finder`: counted and drawn here, never on the word of the page. */
export function press({ finder, now = Date.now(), random = Math.random }) {
  const owner = finder?.owner;
  if (!owner || finder.guest) return {};
  const lifted = stuckFor(finder.visitorId, now);
  if (lifted?.kind === 'beam') return { outcome: 'beamed', seconds: lifted.left };
  if ((rests.get(owner) ?? -Infinity) > now) return { outcome: 'rest' };
  rests.delete(owner);
  const count = knock(owner, now);
  if (count < KNOCKS) return { outcome: 'toc', knocks: count };

  knocks.delete(owner);
  keep(rests, owner, now + REST_MS);
  if (draw(kinder(CHANCES, ['alien'], luckOf(owner, now)), random) === 'alien') {
    const { outcome } = award(finder, ALIEN, now);
    if (outcome === 'found') return { outcome: 'alien', found: ALIEN };
    if (outcome === 'already') return { outcome: 'wave' };
    return {};
  }
  afflict(finder.visitorId, 'beam', BEAM_MS, now);
  note(finder.visitorId, 's’est fait aspirer par un rayon tracteur', now, Boolean(finder.admin));
  return { outcome: 'beam', seconds: BEAM_MS / 1000 };
}
