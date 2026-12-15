// The rules of the blackjack table of the back room (lib/secret/blackjack.js): no page, no server.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { canBet, deal, dealerDraws, DECKS, finish, handValue, isBlackjack, isBust, MAX_BET, move, newShoe, outcome, outcomeOf, payout, RANKS, start, SUITS, view } from '../lib/secret/blackjack.js';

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

// --- A round, as the rules move it on ----------------------------------------------------------

/** A shoe that gives `ranks` in that order: cards are drawn from its end. */
const stacked = (ranks) => hand(ranks).reverse();

test('a round moves on by the rules alone: each step a new round, the one before left as it was', () => {
  const none = () => assert.fail('no new shoe was needed');
  const empty = start(0, stacked('A 9 7 R 5 2'));
  const bet = move(empty, 'p:anne', { move: 'deal', bet: 100, chips: 1000, place: 0 }, none);
  assert.equal(empty.hands.size, 0);
  assert.equal(view(bet, 'p:anne').staked, true);
  assert.throws(() => move(bet, 'p:anne', { move: 'deal', bet: 100, chips: 900 }, none), { code: 'staked' });

  // A shoe that runs low is replaced by the caller's before the deal.
  const dealt = deal(bet, () => stacked('A 9 7 R 5 2'));
  assert.equal(dealt.shuffled, true);
  assert.deepEqual(view(dealt, 'p:anne').player.map(({ rank }) => rank), ['A', '7']);
  assert.deepEqual(view(dealt, 'p:anne').dealer.map(({ rank }) => rank), ['9'], 'the second card of the dealer is face down');
  assert.equal(bet.phase, 'bet');
  assert.throws(() => move(dealt, 'p:anne', { move: 'double', chips: 50 }), { code: 'no_double' });

  const hit = move(dealt, 'p:anne', { move: 'hit', chips: 900 }, none);
  assert.deepEqual(hit.hands.get('p:anne')?.cards.map(({ rank }) => rank), ['A', '7', '5']);
  assert.equal(dealt.hands.get('p:anne')?.cards.length, 2);
  assert.equal(outcome(hit), null);

  const over = finish(move(hit, 'p:anne', { move: 'stand' }, none), none);
  assert.deepEqual(over.dealer.map(({ rank }) => rank), ['9', 'R']);
  assert.deepEqual(outcome(over)?.get('p:anne'), { bet: 100, outcome: 'lose', won: 0 });
  assert.equal(hit.phase, 'play');
});
