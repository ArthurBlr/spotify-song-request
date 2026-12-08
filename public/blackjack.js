// Blackjack as the dealer of the back room plays it: the rules and nothing
// else. No page here, so that `npm test` plays it too; secret-room.js lays the
// cards on the felt.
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
 * A table for one player: its shoe, the player's chips, and the hand in play.
 * `phase` is 'bet' between two hands, 'play' while the player decides, 'done'
 * once the hand is settled: `outcome` then says how, and `won` what came back.
 * `shuffled` is true for the hand that opened a fresh shoe.
 */
export function newTable({ chips = STAKE, random = Math.random } = {}) {
  return {
    random,
    shoe: newShoe(random),
    chips,
    bet: 0,
    player: [],
    dealer: [],
    phase: 'bet',
    outcome: null,
    won: 0,
    doubled: false,
    shuffled: false,
  };
}

/** Whether `bet` is one the table takes from this player now. */
export function canBet(table, bet) {
  return table.phase !== 'play' && Number.isInteger(bet) && bet >= MIN_BET && bet <= MAX_BET && bet % MIN_BET === 0 && bet <= table.chips;
}

function settle(table) {
  table.outcome = outcomeOf(table.player, table.dealer);
  table.won = payout(table.outcome, table.bet);
  table.chips += table.won;
  table.phase = 'done';
}

/** The dealer turns the hole card and draws as the house rules say, then the hand is settled. */
function dealerPlays(table) {
  while (dealerDraws(table.dealer)) table.dealer.push(table.shoe.pop());
  settle(table);
}

/**
 * Takes the bet and deals: two cards each, the dealer's second one face down
 * for the page. A blackjack on either side ends the hand at once. False when
 * the bet is not one the table takes.
 */
export function deal(table, bet) {
  if (!canBet(table, bet)) return false;
  table.shuffled = table.shoe.length < LOW_SHOE;
  if (table.shuffled) table.shoe = newShoe(table.random);
  table.chips -= bet;
  table.bet = bet;
  table.doubled = false;
  table.outcome = null;
  table.won = 0;
  const { shoe } = table;
  table.player = [shoe.pop()];
  table.dealer = [shoe.pop()];
  table.player.push(shoe.pop());
  table.dealer.push(shoe.pop());
  table.phase = 'play';
  if (isBlackjack(table.player) || isBlackjack(table.dealer)) settle(table);
  return true;
}

/** One more card for the player; over twenty-one, the hand is lost. */
export function hit(table) {
  if (table.phase !== 'play') return false;
  table.player.push(table.shoe.pop());
  if (isBust(table.player)) settle(table);
  else if (handValue(table.player).total === 21) dealerPlays(table);
  return true;
}

/** The player stands: the dealer plays. */
export function stand(table) {
  if (table.phase !== 'play') return false;
  dealerPlays(table);
  return true;
}

/** Doubling is for the first two cards, with the chips to match the bet. */
export function canDouble(table) {
  return table.phase === 'play' && table.player.length === 2 && table.chips >= table.bet;
}

/** Doubles the bet for one card, and one only: then the dealer plays. */
export function double(table) {
  if (!canDouble(table)) return false;
  table.chips -= table.bet;
  table.bet *= 2;
  table.doubled = true;
  table.player.push(table.shoe.pop());
  if (isBust(table.player)) settle(table);
  else dealerPlays(table);
  return true;
}

/** Broke: not enough chips left for the smallest bet, and no hand in play. */
export function isBroke(table) {
  return table.phase !== 'play' && table.chips < MIN_BET;
}

/** The house lends a broke player what it takes to sit down again. */
export function borrow(table) {
  if (!isBroke(table)) return false;
  table.chips += LOAN;
  return true;
}
