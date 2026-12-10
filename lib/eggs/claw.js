// The claw machine of the game hall, on the server's side: one try every two
// minutes per owner, and what the claw brings up is decided here, with the
// server's own dice. Mostly a near miss; now and then the teddy bear, to wear
// as a body.
//
// The page is told what to play in the machine and the line to show after:
// { scene, said }, where `scene` is one of SCENES, and { found } when the bear
// is handed out (lib/wardrobe.js award, which the journal tells the room).
// Someone who wins a bear they already have leaves it for the next kid:
// { scene: 'bear', said, again: true }, and nothing else. A try before the two
// minutes are up is answered with the seconds left: { wait, said }.

import { kinder, luckOf } from '../luck.js';
import { award, draw, mayTry } from '../wardrobe.js';

export const id = 'claw';

// The bear one try in ten; a near miss the other nine.
export const CHANCES = { bear: 0.1 };
// One try per owner every two minutes.
export const TRY_EVERY_MS = 2 * 60_000;
export const BEAR = 'body-bear';

// What the page plays in the machine: the claw closes on nothing ('air'), lifts
// the bear and drops it on the way up ('slip') or just short of the chute
// ('late'), carries a capsule to the chute ('capsule'), or the bear ('bear').
export const SCENES = ['air', 'slip', 'late', 'capsule', 'bear'];

// The near misses, one as likely as another.
export const MISSES = [
  { scene: 'slip', said: 'L’ours glisse au tout dernier moment. Si près…' },
  { scene: 'slip', said: 'La pince le soulève, le chatouille… et le repose. Gentille pince.' },
  { scene: 'late', said: 'Il tombe pile à côté du trou. Il te fait coucou.' },
  { scene: 'air', said: 'La pince se referme sur du vide. Elle a l’air très fière d’elle.' },
  { scene: 'air', said: 'La pince hésite, change d’avis et remonte les mains vides.' },
  { scene: 'capsule', said: 'Une capsule ! Dedans : un porte-clés… sans anneau.' },
  { scene: 'capsule', said: 'Une capsule ! Dedans : un autocollant « J’ai gagné une capsule ».' },
  { scene: 'capsule', said: 'Une capsule ! Dedans : une gomme parfum « voiture neuve ».' },
];

const WON = { scene: 'bear', said: 'Gagné ! L’ours est à toi. Il ne te quitte plus.' };
const AGAIN = { scene: 'bear', said: 'Encore un ours ! Tu as déjà le tien : tu laisses celui-ci au prochain gamin.' };

// When each owner last tried, for the time left to wait: as mayTry keeps it, in memory only.
const tries = new Map(); // owner -> when
// Tries kept at most: past that, the oldest go.
const TRIES_MAX = 5000;

/** Forgets every try: for the tests (the waits of mayTry go with resetWardrobe). */
export function resetClaw() {
  tries.clear();
}

/** The line for a try too soon: the time left, at least a second, said as a person would. */
function tooSoon(owner, now) {
  const last = tries.get(owner) ?? now;
  const wait = Math.max(1, Math.ceil((last + TRY_EVERY_MS - now) / 1000));
  const left = wait < 60 ? `${wait} s` : `${Math.floor(wait / 60)} min${wait % 60 ? ` ${String(wait % 60).padStart(2, '0')}` : ''}`;
  return { wait, said: `La machine avale la pièce et clignote « REVENEZ PLUS TARD ». Encore ${left}.` };
}

/** One try of the claw by `finder`: what it brings up, and the bear if it is won. */
export function press({ finder, now = Date.now(), random = Math.random }) {
  const owner = finder?.owner;
  if (!owner || finder.guest) return {};
  if (!mayTry(owner, id, TRY_EVERY_MS, now)) return tooSoon(owner, now);
  tries.delete(owner);
  tries.set(owner, now);
  while (tries.size > TRIES_MAX) tries.delete(tries.keys().next().value);

  if (!draw(kinder(CHANCES, ['bear'], luckOf(owner, now)), random)) {
    const miss = MISSES[Math.min(MISSES.length - 1, Math.floor(random() * MISSES.length))];
    return { ...miss };
  }
  const { outcome } = award(finder, BEAR, now);
  if (outcome === 'found') return { ...WON, found: BEAR };
  if (outcome === 'already') return { ...AGAIN, again: true };
  return {};
}
