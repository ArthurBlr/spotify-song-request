// The vending machine of the metro platform, on the server's side: whoever
// slips it a coin (a make-believe one: nothing is counted or paid) mostly
// gets a can of some drink nobody would choose, now and then nothing at all,
// and once in a long while an inspector's cap.
//
// One coin per owner every COIN_EVERY_MS: a coin before that gets { wait,
// said }, with the seconds left. Otherwise the page is told { outcome, said },
// and plays it in the machine:
// - 'can': a can drops in the tray, `drink` says which one (one of DRINKS);
// - 'kept': the machine keeps the coin, with one of KEPT;
// - 'cap': the cap drops, and is handed out (lib/wardrobe.js award, which the
//   journal tells the room): { found };
// - 'spare': a cap again, for someone who has one: the machine keeps it.

import { kinder, luckOf } from '../luck.js';
import { award, draw, mayTry } from '../wardrobe.js';

export const id = 'dispenser';

// What a coin brings, by chance: the cap 4 times in a hundred, nothing 15
// times; the other 81, a can.
export const CHANCES = { cap: 0.04, kept: 0.15 };
// One coin per owner this often.
export const COIN_EVERY_MS = 45_000;
export const CAP = 'extra-cap';

// The drinks that come out, one as likely as another: what the page draws
// (its colours are those of eggs/dispenser.js) and the line that goes with it.
export const DRINKS = [
  { drink: 'neo-cola', said: 'Néo-Cola, millésime 2079. Tiède, comme il se doit.' },
  { drink: 'algae', said: 'Soda aux algues du port. Ça pétille, et ça sent la marée.' },
  { drink: 'durian', said: 'Durian Fizz : un parfum que personne n’a jamais demandé.' },
  { drink: 'decaf', said: 'Café glacé sans café. Il reste la glace. Enfin, il restait.' },
  { drink: 'synth-milk', said: 'Lait de synthèse, saveur « vache ». Laquelle, l’étiquette ne le dit pas.' },
  { drink: 'neon', said: 'Boisson Néon : elle brille dans le noir. Dans l’estomac aussi.' },
  { drink: 'rain', said: 'Eau de pluie filtrée trois fois, d’après l’étiquette. Une seule, d’après le goût.' },
  { drink: 'ramen', said: 'Bouillon ramen en canette, à boire debout entre deux rames.' },
  { drink: 'battery', said: 'Jus de batterie, goût cerise. Ne pas boire par temps d’orage.' },
  { drink: 'smog', said: 'Gingembre & smog, l’apéritif des quais. Légèrement fumé.' },
  { drink: 'lemonade', said: 'Limonade d’avant : un goût de vacances que tu n’as jamais eues.' },
  { drink: 'blank', said: 'Une canette sans étiquette. Tu la secoues : elle répond.' },
];

// When the machine keeps the coin, one as likely as another.
export const KEPT = [
  'La machine avale ta pièce et fait comme si de rien n’était.',
  'Clonk. Rien. L’écran affiche « MERCI POUR VOTRE DON ».',
  'La canette se coince entre la vitre et la spirale. Elle te regarde.',
  'BZZT. « CRÉDIT INSUFFISANT » : il en fallait deux, apparemment.',
  'La pièce roule, roule… et disparaît dans les entrailles de la machine.',
];

const FOUND = 'Clonk ! Pas une canette : une casquette de contrôleur. Titre de transport, s’il vous plaît.';
const SPARE = 'Encore une casquette ! Tu as déjà la tienne : la machine garde celle-ci pour le prochain contrôleur.';

// When each owner last slipped a coin, for the time left to wait: as mayTry keeps it, in memory only.
const coins = new Map(); // owner -> when
// Coins kept at most: past that, the oldest go.
const COINS_MAX = 5000;

/** Forgets every coin: for the tests (the waits of mayTry go with resetWardrobe). */
export function resetDispenser() {
  coins.clear();
}

/** One of `list`, by the die `random`. */
function pick(list, random) {
  return list[Math.min(list.length - 1, Math.floor(random() * list.length))];
}

/** One coin in the machine from `finder`: what drops, if anything. */
export function press({ finder, now = Date.now(), random = Math.random }) {
  const owner = finder?.owner;
  if (!owner || finder.guest) return {};
  if (!mayTry(owner, id, COIN_EVERY_MS, now)) {
    const wait = Math.max(1, Math.ceil(((coins.get(owner) ?? now) + COIN_EVERY_MS - now) / 1000));
    return { wait, said: `La fente est encore bouchée par ta pièce d’avant. Réessaie dans ${wait} s.` };
  }
  coins.delete(owner);
  coins.set(owner, now);
  while (coins.size > COINS_MAX) coins.delete(coins.keys().next().value);

  const drawn = draw(kinder(CHANCES, ['cap'], luckOf(owner, now)), random);
  if (drawn === 'kept') return { outcome: 'kept', said: pick(KEPT, random) };
  if (drawn === 'cap') {
    const { outcome } = award(finder, CAP, now);
    if (outcome === 'found') return { outcome: 'cap', said: FOUND, found: CAP };
    if (outcome === 'already') return { outcome: 'spare', said: SPARE };
    return {};
  }
  return { outcome: 'can', ...pick(DRINKS, random) };
}
