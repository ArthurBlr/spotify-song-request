// The snow cannon by the slopes, on the server's side: whoever fires it is
// standing right in front of it. Mostly a faceful of snow; now and then
// buried, the avatar turned into a snowman for a while (a mishap,
// lib/mishaps.js); once in a long while a bobble hat lands on their head.
//
// One press per owner every PRESS_EVERY_MS: a press during that wait finds
// the cannon still building pressure, and someone still buried is refused,
// both with the seconds left. The page is told { outcome }:
// - 'snow': a faceful, with the line to show, `said`;
// - 'pressure': the wait is not over, for `seconds`;
// - 'snowman': the presser is buried for `seconds`, and the journal says so;
// - 'buried': the presser is still a snowman, for `seconds`;
// - 'bobble': the hat landed on them, { found }; 'spare': they had it
//   already, and the second one flies off down the slope.

import { kinder, luckOf } from '../luck.js';
import { afflict, stuckFor } from '../mishaps.js';
import { note } from '../room.js';
import { award, draw } from '../wardrobe.js';

// What a shot does, by chance: the hat 5 times in a hundred, buried 25 times; the other 70, a faceful.
export const CHANCES = { bobble: 0.05, snowman: 0.25 };
// One press per owner this often: the cannon builds its pressure again.
export const PRESS_EVERY_MS = 30_000;
// How long someone buried stays a snowman, stuck where they stand.
export const SNOWMAN_MS = 2 * 60_000;
export const HAT = 'extra-bobble';
// Owners remembered at most: past that, the oldest go.
const KEPT_MAX = 5000;

// What a faceful makes them say, one as likely as another.
export const FACEFULS = [
  'Pfff… plein la figure.',
  'Brrr ! Ça rentre par le col.',
  'Atchoum ! Ça pique le nez.',
  'De la poudreuse fraîche… en pleine face.',
  'Tu craches un flocon. Puis deux.',
  'Tu ressembles à un yéti, maintenant.',
  'Les sourcils ont gelé. Joli.',
  'Ça, c’était une rafale bien tassée.',
];

export const id = 'cannon';

const fired = new Map(); // owner -> when they last fired it

/** Forgets every shot: for the tests. */
export function resetCannon() {
  fired.clear();
}

/** A press on the cannon by `finder`: what comes of the shot is drawn here, never told by the page. */
export function press({ finder, now = Date.now(), random = Math.random }) {
  const owner = finder?.owner;
  if (!owner || finder.guest) return {};
  const buried = stuckFor(finder.visitorId, now);
  if (buried?.kind === 'snowman') return { outcome: 'buried', seconds: buried.left };
  const last = fired.get(owner) ?? -Infinity;
  if (now - last < PRESS_EVERY_MS) return { outcome: 'pressure', seconds: Math.max(1, Math.ceil((last + PRESS_EVERY_MS - now) / 1000)) };
  fired.delete(owner);
  fired.set(owner, now);
  while (fired.size > KEPT_MAX) fired.delete(fired.keys().next().value);

  const drawn = draw(kinder(CHANCES, ['bobble'], luckOf(owner, now)), random);
  if (drawn === 'bobble') {
    const { outcome } = award(finder, HAT, now);
    if (outcome === 'found') return { outcome: 'bobble', found: HAT };
    if (outcome === 'already') return { outcome: 'spare' };
    return {};
  }
  if (drawn === 'snowman') {
    afflict(finder.visitorId, 'snowman', SNOWMAN_MS, now);
    note(finder.visitorId, 'a fini en bonhomme de neige', now, Boolean(finder.admin));
    return { outcome: 'snowman', seconds: SNOWMAN_MS / 1000 };
  }
  const said = FACEFULS[Math.min(FACEFULS.length - 1, Math.floor(random() * FACEFULS.length))];
  return { outcome: 'snow', said };
}
