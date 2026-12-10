// The snack stand of the drive-in, in the desert, on the server's side:
// whoever orders gets what it serves, which is never quite what one hoped,
// now and then the dark glasses someone left on its counter, and once in a
// long while a striped box of popcorn to wear.
//
// One order per owner every ORDER_EVERY_MS, kept in memory: an order during
// that wait only gets the seconds left. The page is told { outcome }:
// - 'served', with `dish` and `said`: one of DISHES, what the page draws
//   coming out of the hatch and the line it shows;
// - 'shades' or 'popcorn', with `found`: an item handed out (lib/wardrobe.js
//   award, which the journal tells);
// - 'spare', with `item`: that item came out, but its owner has one already;
// - 'wait', with `seconds`: the fryer is not hot again yet.

import { kinder, luckOf } from '../luck.js';
import { award, draw, has } from '../wardrobe.js';

export const id = 'snack';

// What an order brings, by chance: the glasses 12 times in a hundred, the popcorn 3 times;
// the other 85, one of the DISHES.
export const CHANCES = { shades: 0.12, popcorn: 0.03 };
// One order per owner this often.
export const ORDER_EVERY_MS = 60_000;
export const ITEMS = { shades: 'extra-shades', popcorn: 'extra-popcorn' };
// What the stand serves, each with the thing the page draws coming out of the hatch.
export const DISHES = [
  { dish: 'fries', said: 'Des frites froides. Très froides. Presque une glace.' },
  { dish: 'soda', said: 'Un soda sans bulles. Le vendeur jure qu’il y en avait ce matin.' },
  { dish: 'hotdog', said: 'Un hot-dog d’un âge incertain. Il te regarde.' },
  { dish: 'noodles', said: 'Des nouilles instantanées, trempées dans l’eau du radiateur.' },
  { dish: 'burger', said: 'Un burger « spécial désert » : il croque. C’est du sable.' },
  { dish: 'icecream', said: 'Une glace, servie fondue, avec une paille.' },
  { dish: 'coffee', said: 'Un café qui a déjà vu trois séances.' },
  { dish: 'donut', said: 'Un beignet rassis. Il fait « toc » sur le comptoir.' },
  { dish: 'battery', said: 'Une batterie de rechange, parfum citron. Pour les robots.' },
  { dish: 'pickle', said: 'Un cornichon géant, offert avec rien.' },
  { dish: 'water', said: 'Un verre d’eau tiède : douze crédits, désert oblige.' },
];
// The waits kept at most: past that, those that have run out go, then the oldest.
const KEPT_MAX = 5000;

const waits = new Map(); // owner -> when they may order again, the latest at the end

/** Forgets every wait: for the tests. */
export function resetSnack() {
  waits.clear();
}

/** Starts `owner`'s wait for their next order, within KEPT_MAX. */
function startWait(owner, now) {
  waits.delete(owner);
  if (waits.size >= KEPT_MAX) for (const [one, until] of waits) if (until <= now) waits.delete(one);
  while (waits.size >= KEPT_MAX) waits.delete(waits.keys().next().value);
  waits.set(owner, now + ORDER_EVERY_MS);
}

/** An order at the stand, from `finder`: what comes of it is drawn here, never told by the page. */
export function press({ finder, now = Date.now(), random = Math.random }) {
  const owner = finder?.owner;
  if (!owner || finder.guest) return {};
  const until = waits.get(owner) ?? -Infinity;
  if (until > now) return { outcome: 'wait', seconds: Math.ceil((until - now) / 1000) };
  startWait(owner, now);
  const drawn = draw(kinder(CHANCES, ['shades', 'popcorn'], luckOf(owner, now)), random);
  if (drawn) {
    const item = ITEMS[drawn];
    if (has(owner, item)) return { outcome: 'spare', item: drawn };
    const { outcome } = award(finder, item, now);
    if (outcome === 'found') return { outcome: drawn, found: item };
    return outcome === 'already' ? { outcome: 'spare', item: drawn } : {};
  }
  const { dish, said } = DISHES[Math.min(DISHES.length - 1, Math.floor(random() * DISHES.length))];
  return { outcome: 'served', dish, said };
}
