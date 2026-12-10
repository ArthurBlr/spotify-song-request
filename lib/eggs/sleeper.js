// The one who sleeps on the bench, on the server's side: whoever pokes them
// mostly gets a grunt, now and then a blow that leaves them dazed for a
// while (a mishap, lib/mishaps.js), and once in a long while a hat.
//
// One poke per owner every POKE_EVERY_MS: a poke during that wait only gets
// a snore, and so does one from someone still dazed, with a word of why. The
// page is told what came of it, { outcome }, and shows it over the sleeper:
// - 'sleep': they sleep on; 'snore': the wait is not over;
// - 'shard': the poker is dazed for `seconds`, stuck where they stand, and the
//   journal says so;
// - 'stuck': the poker is still dazed, for `seconds`;
// - 'hat': the poker found the hat; 'shrug': they had it already.

import { kinder, luckOf } from '../luck.js';
import { afflict, stuckFor } from '../mishaps.js';
import { note } from '../room.js';
import { award, draw, mayTry } from '../wardrobe.js';

// What a poke does, by chance: a blow 17 times in a hundred, the hat 3 times;
// the other 80, they sleep on.
export const CHANCES = { shard: 0.17, hat: 0.03 };
// One poke per owner this often.
export const POKE_EVERY_MS = 20_000;
// How long a blow leaves the poker dazed, stuck where they stand.
export const SHARD_MS = 2 * 60_000;
export const HAT = 'note-hat';

export const id = 'sleeper';

/** A poke, from `finder`: what comes of it is drawn here, never told by the page. */
export function press({ finder, now, random }) {
  if (!finder.owner || finder.guest) return {};
  const dazed = stuckFor(finder.visitorId, now);
  if (dazed?.kind === 'shard') return { outcome: 'stuck', seconds: dazed.left };
  if (!mayTry(finder.owner, 'sleeper', POKE_EVERY_MS, now)) return { outcome: 'snore' };
  const drawn = draw(kinder(CHANCES, ['hat'], luckOf(finder.owner, now)), random);
  if (drawn === 'shard') {
    afflict(finder.visitorId, 'shard', SHARD_MS, now);
    note(finder.visitorId, 's’est pris un coup de tesson sur le crâne', now, Boolean(finder.admin));
    return { outcome: 'shard', seconds: SHARD_MS / 1000 };
  }
  if (drawn === 'hat') {
    const { outcome } = award(finder, HAT, now);
    if (outcome === 'found') return { outcome: 'hat', found: HAT };
    if (outcome === 'already') return { outcome: 'shrug' };
    return {};
  }
  return { outcome: 'sleep' };
}
