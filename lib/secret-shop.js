// The counter of the back room: there the chips of the table (lib/secret-table.js)
// buy avatar items (lib/wardrobe.js, drawn in public/won.js). CATALOGUE says what
// it sells, each item once, with its price in chips. api/secret-shop.js lets a
// browser buy, once the back room is open to it.
//
// A purchase takes the chips and hands the item over in one go: nothing runs in
// between, so that no other request, from the same browser or from another
// browser of the same person, can pay twice or get the item for nothing. A
// purchase refused changes nothing; an item already owned is refused before a
// chip is taken. The journal tells the room « X s’est offert : … », and never
// where.

import { chipsOf, credit, debit, settlePurse, tableOpen } from './secret-table.js';
import { award, has, itemOf, settleOwner } from './wardrobe.js';

export const CATALOGUE = [
  { id: 'color-orange', price: 400 },
  { id: 'color-violet', price: 400 },
  { id: 'color-green', price: 400 },
  { id: 'color-blue', price: 400 },
  { id: 'color-white', price: 400 },
  { id: 'extra-hat', price: 800 },
  { id: 'extra-visor', price: 1500 },
  { id: 'extra-fan', price: 3000 },
  { id: 'extra-chain', price: 5000 },
  { id: 'body-chip', price: 5000 },
  { id: 'body-card', price: 8000 },
  { id: 'body-slot', price: 12000 },
  { id: 'color-jackpot', price: 25000 },
];

const PRICES = new Map(CATALOGUE.map(({ id, price }) => [id, price]));

/** "1 000": a count of chips as the page writes its numbers. */
const count = (chips) => chips.toLocaleString('fr-FR');

/** What the man behind the counter says when he does not sell: the page shows it as his line. */
const REFUSALS = {
  unknown: () => 'Ça, je ne l’ai pas en rayon.',
  owned: () => 'Tu l’as déjà. Je ne vends pas deux fois la même chose.',
  short: (missing) => `Il te manque ${count(missing)} jetons. La table est juste là.`,
  counting: () => 'Le croupier recompte la caisse. Reviens dans un instant.',
};

const refused = (error, missing) => ({ error, message: REFUSALS[error](missing) });

/**
 * The counter as `owner` may see it: { chips, pieces }, `pieces` being each
 * item for sale, { id, list, n, name, rare, price, owned }, in the order of
 * the catalogue.
 */
export function counterOf(owner) {
  const pieces = CATALOGUE.filter(({ id }) => itemOf(id)).map(({ id, price }) => {
    const { list, n, name, rare } = itemOf(id);
    return { id, list, n, name, rare, price, owned: has(owner, id) };
  });
  return { chips: chipsOf(owner), pieces };
}

/**
 * Buys item `itemId` for the browser `buyer` stands for, { visitorId,
 * personId, admin }: its owner pays the price and holds the item from now
 * on. Returns { item } when it is done, or { error, message } when it is
 * not, and then nothing has changed: `unknown` for an item not for sale,
 * `owned` for one the owner holds already, `short` when the chips are not
 * there, `counting` while the purses are not back from the store.
 */
export function buy(buyer, itemId, now = Date.now()) {
  if (!tableOpen()) return refused('counting');
  const price = typeof itemId === 'string' ? PRICES.get(itemId) : undefined;
  const item = price && itemOf(itemId);
  if (!item) return refused('unknown');
  const { visitorId, personId = null, admin = false } = buyer ?? {};
  const owner = settlePurse(visitorId, personId, now);
  if (!owner) return refused('unknown');
  settleOwner(visitorId, personId, now);
  if (has(owner, item.id)) return refused('owned');
  const chips = chipsOf(owner);
  if (chips < price) return refused('short', price - chips);
  if (!debit(owner, price, `le comptoir : ${item.name}`, now)) return refused(tableOpen() ? 'short' : 'counting', price);
  const { outcome } = award({ visitorId, personId, admin }, item.id, now, { says: 's’est offert' });
  if (outcome !== 'found') {
    // Never so, with the checks above: the chips go back all the same.
    credit(owner, price, `le comptoir rend : ${item.name}`, now);
    return refused('owned');
  }
  return { item };
}
