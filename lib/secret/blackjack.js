// @ts-check
// Blackjack as the dealer of the back room plays it: the rules and nothing
// else. No page here, so that `npm test` plays it too; the server deals the
// table with them (lib/secret-table.js), and ui/secret/table/ lays the cards
// on the felt. A game of the house, as ./base.js says: a round is a state,
// each move and each step of the dealer gives a new one, and the shoes come
// from the caller, shuffled.
//
// A shoe of four decks, shuffled again when under one deck is left. The dealer
// draws to 16 and stands on every 17. A blackjack pays 3 to 2. The player may
// take a card, stand, or double on the first two cards; no split, no
// insurance. Play chips only.

import { GameError } from './base.js';

export const name = 'blackjack';
export const title = 'Blackjack';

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

// --- A round ---------------------------------------------------------------------------------
// One dealer and one shoe for every hand of the table, played all at the same
// time. Its phases: 'bet' while the bets come, 'play' once the cards are
// dealt, 'done' once the dealer played and every hand was paid. Who sits where,
// the chips and the time are the table's (lib/secret-table.js): a hand only
// carries its `place` and the browser that bet, `visitorId`, for it.

/** @typedef {{ rank: string, suit: string }} Card */

/**
 * @typedef {object} Hand
 * @property {number} bet
 * @property {boolean} doubled
 * @property {Card[]} cards
 * @property {boolean} standing whether it takes no more card
 * @property {string | null} outcome how it ended, a bust as soon as it happens
 * @property {number} won what came back, the bet included, once the round is over
 * @property {number | null} place
 * @property {string | null} visitorId
 */

/**
 * @typedef {object} Round
 * @property {number} n counts the rounds
 * @property {'bet' | 'play' | 'done'} phase
 * @property {Card[]} shoe the cards left, drawn from its end
 * @property {boolean} shuffled whether its deal began with a new shoe
 * @property {Card[]} dealer
 * @property {Map<string, Hand>} hands the hands of those who bet, by player, in the order they did
 */

/** @returns {Round} A round where the bets are awaited, with the shoe left by the one before. */
export function start(n = 0, shoe = /** @type {Card[]} */ ([])) {
  return { n, phase: 'bet', shoe, shuffled: false, dealer: [], hands: new Map() };
}

/** A copy of `round` that a rule may change: the one given stays as it is. */
function copy(/** @type {Round} */ round) {
  return { ...round, shoe: [...round.shoe], dealer: [...round.dealer], hands: new Map([...round.hands].map(([who, hand]) => [who, { ...hand, cards: [...hand.cards] }])) };
}

/** The next card of the shoe of `round`; an empty shoe is replaced by `fresh()`, a new one from the caller. */
function draw(/** @type {Round} */ round, fresh) {
  if (!round.shoe.length) round.shoe = fresh();
  return /** @type {Card} */ (round.shoe.pop());
}

/** Doubling is for the first two cards of a hand still played, with `chips` to match the bet. */
export function mayDouble(/** @type {Round} */ round, /** @type {Hand | null | undefined} */ hand, chips) {
  return round.phase === 'play' && Boolean(hand) && !hand?.standing && hand?.cards.length === 2 && chips >= hand.bet;
}

/**
 * Why `player`, who holds `chips`, may not play `move` ('deal' with `bet`,
 * 'hit', 'stand', 'double') in `round` now: a code, or null when they may.
 */
export function refusal(/** @type {Round} */ round, player, move, { bet = 0, chips = 0 } = {}) {
  const hand = round.hands.get(player);
  const playing = round.phase === 'play';
  switch (move) {
    case 'deal':
      if (playing) return hand ? 'in_play' : 'dealt';
      if (round.phase === 'bet' && hand) return 'staked';
      return canBet({ phase: 'bet', chips }, bet) ? null : 'bad_bet';
    case 'hit':
    case 'stand':
      if (!playing || !hand) return 'no_hand';
      return hand.standing ? 'served' : null;
    case 'double':
      if (!playing || !hand) return 'no_hand';
      if (hand.standing) return 'served';
      return mayDouble(round, hand, chips) ? null : 'no_double';
    default:
      return 'bad_move';
  }
}

/**
 * `player` plays `move.move` in `round`: 'deal' puts a bet of `move.bet` down
 * at `move.place` (a round that is over gives way to the next one), 'hit' and
 * 'double' take a card, the bet doubled for the second, 'stand' takes no more.
 * `move.chips` are those the player holds, the bet not counted. `fresh()`
 * gives a new shoe, shuffled, when the one in play runs out. Throws a
 * GameError, with the code `refusal` gives, when the move is not allowed.
 * @param {Round} round
 * @param {string} player
 * @param {{ move: string, bet?: number, chips?: number, place?: number | null, visitorId?: string | null }} move
 * @param {() => Card[]} fresh
 * @returns {Round}
 */
export function move(round, player, { move, bet = 0, chips = 0, place = null, visitorId = null }, fresh) {
  const before = move === 'deal' && round.phase === 'done' ? start(round.n + 1, round.shoe) : round;
  const why = refusal(before, player, move, { bet, chips });
  if (why) throw new GameError(why, 'Coup refusé.');
  const next = copy(before);
  if (move === 'deal') {
    next.hands.set(player, { bet, doubled: false, cards: [], standing: false, outcome: null, won: 0, place, visitorId });
    return next;
  }
  const hand = /** @type {Hand} */ (next.hands.get(player));
  if (move === 'stand') {
    hand.standing = true;
    return next;
  }
  if (move === 'double') {
    hand.bet *= 2;
    hand.doubled = true;
  }
  hand.cards.push(draw(next, fresh));
  const { total } = handValue(hand.cards);
  // Over, the hand is lost at once; at twenty-one or doubled, it takes no more.
  if (total > 21) hand.outcome = 'bust';
  hand.standing = total >= 21 || move === 'double';
  return next;
}

/**
 * The bets are in: two cards each, the dealer's second one face down for the
 * pages, from a new shoe when this one runs low. A blackjack of his, or every
 * hand a blackjack, ends the round at once.
 * @param {Round} round
 * @param {() => Card[]} fresh
 * @returns {Round}
 */
export function deal(round, fresh) {
  const next = copy(round);
  next.shuffled = next.shoe.length < LOW_SHOE;
  if (next.shuffled) next.shoe = fresh();
  const hands = [...next.hands.values()];
  for (let i = 0; i < 2; i += 1) {
    for (const hand of hands) hand.cards.push(draw(next, fresh));
    next.dealer.push(draw(next, fresh));
  }
  next.phase = 'play';
  for (const hand of hands) hand.standing = isBlackjack(hand.cards);
  if (isBlackjack(next.dealer) || hands.every((hand) => hand.standing)) return finish(next, fresh);
  return next;
}

/**
 * Every hand stands: the dealer turns his card and draws once for all, and
 * every hand is paid (`outcome`, `won`).
 * @param {Round} round
 * @param {() => Card[]} fresh
 * @returns {Round}
 */
export function finish(round, fresh) {
  const next = copy(round);
  const hands = [...next.hands.values()];
  // He draws only when a hand is left to beat: neither over, nor a blackjack paid as it is.
  if (hands.some((hand) => !isBust(hand.cards) && !isBlackjack(hand.cards))) {
    while (dealerDraws(next.dealer)) next.dealer.push(draw(next, fresh));
  }
  for (const hand of hands) {
    hand.standing = true;
    hand.outcome = outcomeOf(hand.cards, next.dealer);
    hand.won = payout(hand.outcome, hand.bet);
  }
  next.phase = 'done';
  return next;
}

/** Whether every hand of a round in play stands: the dealer may play. */
export const allStanding = (/** @type {Round} */ round) => [...round.hands.values()].every((hand) => hand.standing);

/** Null until the round is over; then, by player, { bet, outcome, won }: what each hand came to. */
export function outcome(/** @type {Round} */ round) {
  if (round.phase !== 'done') return null;
  return new Map([...round.hands].map(([who, { bet, outcome: how, won }]) => [who, { bet, outcome: how, won }]));
}

/** The hand of `from` is that of `to` from now on, at the same place. */
export function handOver(/** @type {Round} */ round, from, to) {
  return { ...round, hands: new Map([...round.hands].map(([who, hand]) => [who === from ? to : who, hand])) };
}

/** The round without the hand of `player`. */
export function withoutHand(/** @type {Round} */ round, player) {
  const hands = new Map(round.hands);
  hands.delete(player);
  return { ...round, hands };
}

const cardsOf = (/** @type {Card[]} */ cards) => cards.map(({ rank, suit }) => ({ rank, suit }));

/**
 * What `player` may see of `round`: their own hand, and the dealer's first
 * card only while the round is played (`hole` says one more lies face down).
 * `phase` is the player's own: 'bet' while they have no cards (`staked` once
 * their bet is down), then that of the round.
 */
export function view(/** @type {Round} */ round, player) {
  const hand = round.hands.get(player) ?? null;
  const playing = round.phase === 'play';
  const done = round.phase === 'done';
  const dealer = cardsOf(playing ? round.dealer.slice(0, 1) : round.dealer);
  const cards = cardsOf(hand?.cards ?? []);
  return {
    phase: hand ? round.phase : 'bet',
    staked: Boolean(hand) && round.phase === 'bet',
    bet: hand?.bet ?? 0,
    doubled: hand?.doubled ?? false,
    shuffled: round.shuffled,
    player: cards,
    dealer,
    hole: playing,
    standing: playing && Boolean(hand?.standing),
    totals: { player: handValue(cards), dealer: handValue(dealer) },
    outcome: hand?.outcome ?? null,
    won: done && hand ? hand.won : 0,
  };
}
