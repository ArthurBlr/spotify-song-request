// The lucky cat of the noodle bar, on the server's side: shaking its paw
// brings luck, once a day per owner, in the days of the office (Paris).
//
// The first shake of a day slips CHIPS chips into the owner's purse
// (lib/secret-table.js credit) and keeps that day with the owner
// (lib/wardrobe.js setMark), so that a restart does not give a second one.
// Now and then it also hands out the golden lucky cat, to wear as a body
// (award, which the journal tells the room); someone who has it already just
// gets the chips. The page is told { shake, chips, said }, with { found } when
// the cat is handed out. A press later the same day gets { said } only: the
// cat keeps beckoning. While the purses are not back after a restart, the
// chips cannot be given: { asleep, said }, and the day is not spent.

import { kinder, luckOf } from '../luck.js';
import { credit, settlePurse } from '../secret-table.js';
import { award, draw, markOf, setMark } from '../wardrobe.js';

export const id = 'maneki';

// What a daily shake slips into the purse.
export const CHIPS = 100;
// The chance, at each daily shake, that the golden cat comes with the chips: one in a hundred.
export const GOLDEN = 0.01;
export const BODY = 'body-maneki';
// The mark that keeps the day of the last shake, as a number of days since 1970 in Paris.
export const MARK = 'maneki-day';

export const SHAKE_LINE = 'Le chat te glisse 100 jetons. À toi de trouver où les dépenser.';
export const FOUND_LINE = 'Et un chat doré te saute dans les bras : il est à toi !';
export const ASLEEP_LINE = 'Le chat dort encore. Reviens dans un petit moment.';
// What is said to a press later the same day, one as likely as another.
export const AGAIN_LINES = [
  'Reviens demain : la chance se repose.',
  'Le chat te fait signe… mais sa patte a déjà donné aujourd’hui.',
  'Une fois par jour, pas plus. Le chat est formel.',
  'Le chat cligne des yeux, lentement. À demain.',
  'La chance, ça se mérite. Reviens demain.',
];

const DAY_MS = 86_400_000;
const DAYS = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', year: 'numeric', month: 'numeric', day: 'numeric' });

/** The day of `now` in Paris, as a number of days since 1 January 1970. */
export function dayOf(now) {
  const parts = Object.fromEntries(DAYS.formatToParts(now).map(({ type, value }) => [type, value]));
  return Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day)) / DAY_MS;
}

// The purse the chips go to: lib/secret-table.js, or what a test puts in its place.
let purse = { credit, settlePurse };

/** Puts `given` ({ credit, settlePurse }) in place of the purse, or the real one back: for the tests. */
export function usePurse(given = { credit, settlePurse }) {
  purse = given;
}

/** One shake of the paw by `finder`: the chips once a day, now and then the golden cat. */
export function press({ finder, now = Date.now(), random = Math.random }) {
  const owner = finder?.owner;
  if (!owner || finder.guest) return {};
  const day = dayOf(now);
  if ((markOf(owner, MARK) ?? -Infinity) >= day) {
    return { said: AGAIN_LINES[Math.min(AGAIN_LINES.length - 1, Math.floor(random() * AGAIN_LINES.length))] };
  }
  const holder = purse.settlePurse(finder.visitorId, finder.personId ?? null);
  if (!holder || !purse.credit(holder, CHIPS, 'chat porte-bonheur')) return { asleep: true, said: ASLEEP_LINE };
  setMark(owner, MARK, day, now);
  if (draw(kinder({ [BODY]: GOLDEN }, [BODY], luckOf(owner, now)), random) && award(finder, BODY, now).outcome === 'found') {
    return { shake: true, chips: CHIPS, found: BODY, said: `${SHAKE_LINE} ${FOUND_LINE}` };
  }
  return { shake: true, chips: CHIPS, said: SHAKE_LINE };
}
