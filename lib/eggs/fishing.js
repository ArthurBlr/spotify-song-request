// The fishing rod of the pier, on the server's side: a cast once a minute,
// and what comes up is decided here, with the server's own dice. Mostly junk;
// now and then Claw'd, a small crab to wear as a body, and once in a long
// while the golden one.
//
// The page is told what was caught, with the line to show and what hangs on
// the float: { caught, emoji, said }, and { found } when an item is handed out
// (lib/wardrobe.js award, which the journal tells the room). Someone who pulls
// out a Claw'd they already have puts it back: { back: true }. A cast before
// the minute is up is answered with the seconds left: { wait, said }.

import { kinder, luckOf } from '../luck.js';
import { award, draw, mayTry } from '../wardrobe.js';

export const id = 'fishing';

// The chances of a cast, out of 1. Claw'd comes up two times in a hundred,
// and when he does, he is the golden one one time in twenty: 1.9 % Claw'd,
// 0.1 % Claw'd doré. The rest of the time, junk.
export const CLAWD = 0.02;
export const GOLDEN = 1 / 20;
export const CHANCES = { 'clawd-gold': CLAWD * GOLDEN, clawd: CLAWD * (1 - GOLDEN) };
// One cast per owner per minute.
export const CAST_EVERY_MS = 60_000;

// What the line brings up the rest of the time, one as likely as another.
export const JUNK = [
  { caught: 'boot', emoji: '🥾', said: 'Une vieille botte. Pointure 43, et pas la paire.' },
  { caught: 'can', emoji: '🥫', said: 'Une boîte de conserve. Périmée depuis 2031.' },
  { caught: 'seaweed', emoji: '🌿', said: 'Une poignée d’algues. Au moins, c’est bio.' },
  { caught: 'tyre', emoji: '🛞', said: 'Un pneu ! Il ne manque plus que la voiture.' },
  { caught: 'bottle', emoji: '🍾', said: 'Une bouteille à la mer. Le message dit : « Reviens demain ».' },
  { caught: 'sock', emoji: '🧦', said: 'Une chaussette. L’autre est sûrement plus loin.' },
  { caught: 'keyboard', emoji: '⌨️', said: 'Un clavier trempé. La touche Échap a disparu.' },
  { caught: 'duck', emoji: '🦆', said: 'Un canard en plastique. Il n’a rien vu, il ne dira rien.' },
  { caught: 'phone', emoji: '📱', said: 'Un téléphone : 47 appels manqués.' },
  { caught: 'umbrella', emoji: '☂️', said: 'Un parapluie. Un peu tard pour lui.' },
  { caught: 'holofish', emoji: '🐟', said: 'Un poisson… holographique. Il s’éteint dans ta main.' },
];

// What is said when Claw'd comes up: found for the first time, or put back.
const CLAWDS = {
  clawd: {
    emoji: '🦀',
    found: 'Claw’d ! Un petit crabe s’accroche à ta ligne… et ne te lâche plus.',
    back: 'Encore Claw’d ! Tu l’as déjà : tu le remets à l’eau.',
  },
  'clawd-gold': {
    emoji: '🦀',
    found: 'Claw’d doré !!! Il brille au bout de ta ligne. Il est à toi.',
    back: 'Claw’d doré, encore lui ! Tu le remets à l’eau, il te fait un clin d’œil.',
  },
};

// When each owner last cast, for the seconds left to wait: as mayTry keeps it, in memory only.
const casts = new Map(); // owner -> when
// Casts kept at most: past that, the oldest go.
const CASTS_MAX = 5000;

/** Forgets every cast: for the tests (the waits of mayTry go with resetWardrobe). */
export function resetFishing() {
  casts.clear();
}

/** The line for a cast too soon: how many seconds are left, at least one. */
function tooSoon(owner, now) {
  const last = casts.get(owner) ?? now;
  const wait = Math.max(1, Math.ceil((last + CAST_EVERY_MS - now) / 1000));
  return { wait, said: `Ça ne mord pas encore… Réessaie dans ${wait} s.` };
}

/** One cast of the rod by `finder`: what came up, and the item it hands out if any. */
export function press({ finder, now = Date.now(), random = Math.random }) {
  const owner = finder?.owner;
  if (!owner || finder.guest) return {};
  if (!mayTry(owner, id, CAST_EVERY_MS, now)) return tooSoon(owner, now);
  casts.delete(owner);
  casts.set(owner, now);
  while (casts.size > CASTS_MAX) casts.delete(casts.keys().next().value);

  const crab = draw(kinder(CHANCES, ['clawd-gold', 'clawd'], luckOf(owner, now)), random);
  if (!crab) {
    const junk = JUNK[Math.min(JUNK.length - 1, Math.floor(random() * JUNK.length))];
    return { ...junk };
  }
  const { outcome } = award(finder, crab, now);
  const lines = CLAWDS[crab];
  if (outcome === 'found') return { caught: crab, emoji: lines.emoji, said: lines.found, found: crab };
  if (outcome === 'already') return { caught: crab, emoji: lines.emoji, said: lines.back, back: true };
  return {};
}
