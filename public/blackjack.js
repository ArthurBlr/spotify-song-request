// Blackjack as the dealer of the back room plays it: the rules and nothing
// else. No page here, so that `npm test` plays it too; the server deals the
// table with them (lib/secret-table.js), and secret-room.js lays the cards on
// the felt.
//
// A shoe of four decks, shuffled again when under one deck is left. The dealer
// draws to 16 and stands on every 17. A blackjack pays 3 to 2. The player may
// take a card, stand, or double on the first two cards; no split, no
// insurance. Play chips only.

export const SUITS = ['♠', '♥', '♦', '♣'];
// A French deck: valet, dame, roi.
export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'V', 'D', 'R'];
export const DECKS = 4;
// A shoe with fewer cards than this is shuffled again before the next hand.
export const LOW_SHOE = 52;
// The chips a bet is made of, the smallest and the largest bet of the table.
export const CHIPS = [10, 50, 100, 500];
export const MIN_BET = 10;
export const MAX_BET = 1000;
// What a browser sits down with, and what the house lends to one that is broke.
export const STAKE = 1000;
export const LOAN = 500;

/** A shoe of `decks` decks, shuffled: cards are drawn from its end. */
export function newShoe(random = Math.random, decks = DECKS) {
  const shoe = [];
  for (let deck = 0; deck < decks; deck += 1) {
    for (const suit of SUITS) for (const rank of RANKS) shoe.push({ rank, suit });
  }
  for (let i = shoe.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [shoe[i], shoe[j]] = [shoe[j], shoe[i]];
  }
  return shoe;
}

/** What a hand is worth: { total, soft }, `soft` when one of its aces counts for eleven. */
export function handValue(cards) {
  let total = 0;
  let aces = 0;
  for (const { rank } of cards) {
    if (rank === 'A') {
      aces += 1;
      total += 1;
    } else {
      total += Number(rank) || 10;
    }
  }
  const soft = aces > 0 && total + 10 <= 21;
  return { total: soft ? total + 10 : total, soft };
}

/** Twenty-one in the first two cards. */
export function isBlackjack(cards) {
  return cards.length === 2 && handValue(cards).total === 21;
}

export function isBust(cards) {
  return handValue(cards).total > 21;
}

/** Whether the dealer takes another card: up to 16, never on 17, soft or not. */
export function dealerDraws(cards) {
  return handValue(cards).total < 17;
}

/**
 * How a hand ends for the player, both hands played out: 'blackjack', 'win',
 * 'push', 'lose', or 'bust' when the player went over.
 */
export function outcomeOf(player, dealer) {
  if (isBust(player)) return 'bust';
  const mine = isBlackjack(player);
  const theirs = isBlackjack(dealer);
  if (mine || theirs) return mine && theirs ? 'push' : mine ? 'blackjack' : 'lose';
  if (isBust(dealer)) return 'win';
  const gap = handValue(player).total - handValue(dealer).total;
  return gap > 0 ? 'win' : gap < 0 ? 'lose' : 'push';
}

/** The chips that come back to the player for a bet of `bet`, the bet itself included. */
export function payout(outcome, bet) {
  if (outcome === 'blackjack') return bet + (bet * 3) / 2;
  if (outcome === 'win') return bet * 2;
  if (outcome === 'push') return bet;
  return 0;
}

/**
 * Whether `bet` is one the table takes from a player who holds `chips`, and
 * whose own `phase` is not 'play': whole chips, within the limits of the table.
 */
export function canBet({ phase, chips }, bet) {
  return phase !== 'play' && Number.isInteger(bet) && bet >= MIN_BET && bet <= MAX_BET && bet % MIN_BET === 0 && bet <= chips;
}
