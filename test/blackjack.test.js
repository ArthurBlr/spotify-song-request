// The rules of the blackjack table of the back room (public/blackjack.js): no page, no server.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { canBet, dealerDraws, DECKS, handValue, isBlackjack, isBust, MAX_BET, newShoe, outcomeOf, payout, RANKS, SUITS } from '../public/blackjack.js';

/** A hand from its ranks: 'A 10' is an ace and a ten. */
const hand = (ranks) => ranks.split(' ').map((rank, i) => ({ rank, suit: SUITS[i % 4] }));

test('a shoe holds four whole decks, in an order of its own', () => {
  const shoe = newShoe();
  assert.equal(shoe.length, DECKS * 52);
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      assert.equal(shoe.filter((card) => card.rank === rank && card.suit === suit).length, DECKS, `${rank}${suit}`);
    }
  }
  const order = (cards) => cards.map(({ rank, suit }) => rank + suit).join(' ');
  assert.notEqual(order(shoe), order(newShoe()));
  // The same draws give the same shoe: the shuffle takes its chance from where it is told.
  const seeded = () => {
    let seed = 42;
    return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  };
  assert.equal(order(newShoe(seeded())), order(newShoe(seeded())));
});

test('a hand counts its aces for eleven as long as that does not break it', () => {
  assert.deepEqual(handValue(hand('7 9')), { total: 16, soft: false });
  assert.deepEqual(handValue(hand('V D')), { total: 20, soft: false });
  assert.deepEqual(handValue(hand('A 6')), { total: 17, soft: true });
  assert.deepEqual(handValue(hand('A 6 10')), { total: 17, soft: false });
  assert.deepEqual(handValue(hand('A A')), { total: 12, soft: true });
  assert.deepEqual(handValue(hand('A A 9')), { total: 21, soft: true });
  assert.deepEqual(handValue(hand('A A R 9')), { total: 21, soft: false });
  assert.deepEqual(handValue(hand('R D 2')), { total: 22, soft: false });
  assert.deepEqual(handValue([]), { total: 0, soft: false });
  assert.equal(isBust(hand('R D 2')), true);
  assert.equal(isBust(hand('A R D')), false);
});

test('a blackjack is twenty-one in two cards, and nothing else', () => {
  assert.equal(isBlackjack(hand('A R')), true);
  assert.equal(isBlackjack(hand('10 A')), true);
  assert.equal(isBlackjack(hand('7 7 7')), false);
  assert.equal(isBlackjack(hand('A 5 5')), false);
  assert.equal(isBlackjack(hand('R D')), false);
});

test('the dealer draws to sixteen and stands on every seventeen', () => {
  assert.equal(dealerDraws(hand('10 6')), true);
  assert.equal(dealerDraws(hand('A 5')), true);
  assert.equal(dealerDraws(hand('10 7')), false);
  // A soft seventeen too.
  assert.equal(dealerDraws(hand('A 6')), false);
  assert.equal(dealerDraws(hand('R D 5')), false);
});

test('a hand is won, lost or pushed, and paid for what it is', () => {
  assert.equal(outcomeOf(hand('10 9'), hand('10 8')), 'win');
  assert.equal(outcomeOf(hand('10 7'), hand('10 8')), 'lose');
  assert.equal(outcomeOf(hand('10 8'), hand('9 9')), 'push');
  assert.equal(outcomeOf(hand('10 5'), hand('10 6 R')), 'win');
  // Over twenty-one is lost, whatever the dealer does afterwards.
  assert.equal(outcomeOf(hand('10 6 R'), hand('10 6 R')), 'bust');
  assert.equal(outcomeOf(hand('A R'), hand('10 9')), 'blackjack');
  assert.equal(outcomeOf(hand('A R'), hand('D A')), 'push');
  // Twenty-one in three cards does not beat a blackjack, and is not one.
  assert.equal(outcomeOf(hand('7 7 7'), hand('A V')), 'lose');
  assert.equal(outcomeOf(hand('7 7 7'), hand('10 9')), 'win');

  assert.equal(payout('blackjack', 100), 250);
  assert.equal(payout('blackjack', 10), 25);
  assert.equal(payout('win', 100), 200);
  assert.equal(payout('push', 100), 100);
  assert.equal(payout('lose', 100), 0);
  assert.equal(payout('bust', 100), 0);
});

test('a bet is made of whole chips, within the table’s limits and the player’s stack', () => {
  const player = { phase: 'bet', chips: 120 };
  assert.equal(canBet(player, 10), true);
  assert.equal(canBet(player, 120), true);
  assert.equal(canBet(player, 130), false);
  assert.equal(canBet(player, 5), false);
  assert.equal(canBet(player, 15), false);
  assert.equal(canBet(player, 0), false);
  assert.equal(canBet(player, '50'), false);
  assert.equal(canBet({ phase: 'done', chips: 5000 }, MAX_BET), true);
  assert.equal(canBet({ phase: 'done', chips: 5000 }, MAX_BET + 10), false);
  // Not in the middle of a hand.
  assert.equal(canBet({ phase: 'play', chips: 120 }, 10), false);
});
