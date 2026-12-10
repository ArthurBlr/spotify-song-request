// The tumble dryer of the laundromat, on the server's side: whoever opens its
// door gets what was left in it, drawn here with the server's own dice. Mostly
// laundry; now and then a sheet that floats out on its own, with two holes for
// eyes: the ghost's body, to wear.
//
// One opening per owner every OPEN_EVERY_MS; a press meanwhile finds the door
// still hot: { wait, said }, with the seconds left. Otherwise the page is told
// what came out, { out, emoji, said }: `out` is 'sheet' for the ghost, the name
// of a piece of laundry otherwise. The sheet hands the body out (lib/wardrobe.js
// award, which the journal tells the room), { found }; someone who has it
// already only sees it float away, { back: true }.

import { kinder, luckOf } from '../luck.js';
import { award, draw, mayTry } from '../wardrobe.js';

export const id = 'dryer';

// The chance that the sheet comes out, out of 1; the rest of the time, laundry.
export const CHANCES = { sheet: 0.12 };
// One opening per owner this often.
export const OPEN_EVERY_MS = 45_000;
const BODY = 'body-ghost';

// What else comes out, one as likely as another.
export const LAUNDRY = [
  { out: 'sock', emoji: '🧦', said: 'Une chaussette orpheline. Sa jumelle a disparu ici en 2019.' },
  { out: 'jumper', emoji: '👕', said: 'Un pull qui a rétréci. Taille 3 mois, désormais.' },
  { out: 'banknote', emoji: '💸', said: 'Un billet de 20 oublié dans une poche… il part en miettes dans ta main.' },
  { out: 'lint', emoji: '☁️', said: 'Une boule de peluches grosse comme un chat. Elle est encore tiède.' },
  { out: 'glove', emoji: '🧤', said: 'Un gant tout seul. Il te fait signe, par habitude.' },
  { out: 'receipt', emoji: '🧾', said: 'Un ticket de caisse lavé, séché, plié : un origami illisible.' },
  { out: 'earbud', emoji: '🎧', said: 'Un écouteur sans fil. Il joue encore, tout bas, un titre de 2031.' },
  { out: 'lipstick', emoji: '💄', said: 'Un rouge à lèvres fondu. Tout le tambour est rose, maintenant.' },
  { out: 'boxers', emoji: '🩲', said: 'Un caleçon à cœurs. Personne ne viendra le réclamer.' },
  { out: 'coin', emoji: '🪙', said: 'Une pièce de 2 €, chaude comme une braise. Aïe.' },
];

const SHEET = {
  emoji: '👻',
  found: 'Un drap s’échappe tout seul du tambour… il te regarde par ses deux trous. Il te suit, maintenant.',
  back: 'Le drap fantôme ressort, te fait coucou, et s’envole. Il est déjà à toi.',
};

// When each owner last opened the door, for the seconds left: as mayTry keeps it, in memory only.
const opened = new Map(); // owner -> when
// Openings kept at most: past that, the oldest go.
const OPENED_MAX = 5000;

/** Forgets every opening: for the tests (the waits of mayTry go with resetWardrobe). */
export function resetDryer() {
  opened.clear();
}

/** The line for a door opened too soon: the seconds left, at least one. */
function tooSoon(owner, now) {
  const last = opened.get(owner) ?? now;
  const wait = Math.max(1, Math.ceil((last + OPEN_EVERY_MS - now) / 1000));
  return { wait, said: `La porte est encore brûlante… Patiente ${wait} s.` };
}

/** One opening of the dryer by `finder`: what came out, and the body it hands out if any. */
export function press({ finder, now = Date.now(), random = Math.random }) {
  const owner = finder?.owner;
  if (!owner || finder.guest) return {};
  if (!mayTry(owner, id, OPEN_EVERY_MS, now)) return tooSoon(owner, now);
  opened.delete(owner);
  opened.set(owner, now);
  while (opened.size > OPENED_MAX) opened.delete(opened.keys().next().value);

  if (draw(kinder(CHANCES, ['sheet'], luckOf(owner, now)), random) !== 'sheet') {
    const piece = LAUNDRY[Math.min(LAUNDRY.length - 1, Math.floor(random() * LAUNDRY.length))];
    return { ...piece };
  }
  const { outcome } = award(finder, BODY, now);
  if (outcome === 'found') return { out: 'sheet', emoji: SHEET.emoji, said: SHEET.found, found: BODY };
  if (outcome === 'already') return { out: 'sheet', emoji: SHEET.emoji, said: SHEET.back, back: true };
  return {};
}
