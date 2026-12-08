// The rules of the blackjack table of the back room (public/blackjack.js): no page, no server.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  borrow,
  canBet,
  canDouble,
  dealerDraws,
  deal,
  DECKS,
  double,
  handValue,
  hit,
  isBlackjack,
  isBroke,
  isBust,
  LOAN,
  LOW_SHOE,
  MAX_BET,
  newShoe,
  newTable,
  outcomeOf,
  payout,
  RANKS,
  stand,
  STAKE,
  SUITS,
} from '../public/blackjack.js';

/** A hand from its ranks: 'A 10' is an ace and a ten. */
const hand = (ranks) => ranks.split(' ').map((rank, i) => ({ rank, suit: SUITS[i % 4] }));

/** A table whose shoe gives these ranks, in this order: player, dealer, player, dealer, then the draws. */
function rigged(ranks, chips = STAKE) {
  const table = newTable({ chips });
  // Cards leave the shoe from its end; enough cards under them to keep it from being shuffled again.
  table.shoe = [...newShoe(), ...hand(ranks).reverse()];
  return table;
}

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

test('a hand from the bet to the chips: stand, and the dealer plays', () => {
  // Player 10 9, dealer 6 10, then the dealer draws a 5: twenty-one.
  const table = rigged('10 6 9 10 5');
  assert.equal(table.chips, STAKE);
  assert.equal(deal(table, 100), true);
  assert.equal(table.phase, 'play');
  assert.equal(table.chips, 900);
  assert.deepEqual(table.player.map((card) => card.rank), ['10', '9']);
  assert.deepEqual(table.dealer.map((card) => card.rank), ['6', '10']);
  // No second bet on a hand in play.
  assert.equal(deal(table, 100), false);
  assert.equal(stand(table), true);
  assert.deepEqual(table.dealer.map((card) => card.rank), ['6', '10', '5']);
  assert.equal(table.phase, 'done');
  assert.equal(table.outcome, 'lose');
  assert.equal(table.chips, 900);
  // The hand is over: nothing more to do with it.
  assert.equal(hit(table), false);
  assert.equal(stand(table), false);
  assert.equal(double(table), false);
});

test('a card too many loses the bet at once, and the dealer does not draw', () => {
  const table = rigged('10 6 6 10 R');
  deal(table, 50);
  assert.equal(hit(table), true);
  assert.equal(table.outcome, 'bust');
  assert.equal(table.dealer.length, 2);
  assert.equal(table.chips, STAKE - 50);
});

test('the dealer breaks, and the player who stood is paid', () => {
  const table = rigged('10 6 3 10 R');
  deal(table, 100);
  stand(table);
  assert.equal(table.outcome, 'win');
  assert.equal(table.won, 200);
  assert.equal(table.chips, STAKE + 100);
});

test('a blackjack is paid three to two at once; the dealer’s ends the hand too', () => {
  const lucky = rigged('A 9 R 7');
  deal(lucky, 100);
  assert.equal(lucky.phase, 'done');
  assert.equal(lucky.outcome, 'blackjack');
  assert.equal(lucky.chips, STAKE + 150);

  const unlucky = rigged('10 A 9 R');
  deal(unlucky, 100);
  assert.equal(unlucky.phase, 'done');
  assert.equal(unlucky.outcome, 'lose');
  assert.equal(unlucky.chips, STAKE - 100);

  const both = rigged('A A R D');
  deal(both, 100);
  assert.equal(both.outcome, 'push');
  assert.equal(both.chips, STAKE);
});

test('doubling is for the first two cards: twice the bet, one card, and the dealer plays', () => {
  // Player 5 6 then a 10: twenty-one. Dealer 10 7 stands.
  const table = rigged('5 10 6 7 10');
  deal(table, 100);
  assert.equal(canDouble(table), true);
  assert.equal(double(table), true);
  assert.equal(table.bet, 200);
  assert.equal(table.doubled, true);
  assert.equal(table.player.length, 3);
  assert.equal(table.outcome, 'win');
  assert.equal(table.chips, STAKE + 200);

  // Not after a card was taken.
  const late = rigged('2 10 3 7 4 5');
  deal(late, 100);
  hit(late);
  assert.equal(canDouble(late), false);
  assert.equal(double(late), false);
  assert.equal(late.bet, 100);

  // Not without the chips to match the bet.
  const short = rigged('5 10 6 7 10', 150);
  deal(short, 100);
  assert.equal(canDouble(short), false);
  assert.equal(double(short), false);
});

test('a bet is made of whole chips, within the table’s limits and the player’s stack', () => {
  const table = newTable({ chips: 120 });
  assert.equal(canBet(table, 10), true);
  assert.equal(canBet(table, 120), true);
  assert.equal(canBet(table, 130), false);
  assert.equal(canBet(table, 5), false);
  assert.equal(canBet(table, 15), false);
  assert.equal(canBet(table, 0), false);
  assert.equal(canBet(table, '50'), false);
  assert.equal(canBet(newTable({ chips: 5000 }), MAX_BET), true);
  assert.equal(canBet(newTable({ chips: 5000 }), MAX_BET + 10), false);
  assert.equal(deal(table, 130), false);
  assert.equal(table.chips, 120);
});

test('a shoe that runs low is shuffled again before the next hand', () => {
  const table = newTable();
  table.shoe.length = LOW_SHOE - 1;
  deal(table, 10);
  assert.equal(table.shuffled, true);
  assert.equal(table.shoe.length, DECKS * 52 - 4);
  if (table.phase === 'play') stand(table);
  deal(table, 10);
  assert.equal(table.shuffled, false);
});

test('the house lends to a broke player, and to nobody else', () => {
  const table = rigged('10 6 6 10 R', 10);
  assert.equal(isBroke(table), false);
  assert.equal(borrow(table), false);
  deal(table, 10);
  // Not in the middle of a hand, even with no chip left.
  assert.equal(table.chips, 0);
  assert.equal(isBroke(table), false);
  hit(table);
  assert.equal(table.outcome, 'bust');
  assert.equal(isBroke(table), true);
  assert.equal(borrow(table), true);
  assert.equal(table.chips, LOAN);
  assert.equal(borrow(table), false);
});

test('whole games keep the count of the chips right', () => {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const table = newTable({ random });
  for (let round = 0; round < 500; round += 1) {
    if (isBroke(table)) borrow(table);
    const before = table.chips;
    const bet = Math.min(50, Math.floor(table.chips / 10) * 10);
    assert.equal(deal(table, bet), true);
    // Draws to seventeen, as the dealer does.
    while (table.phase === 'play' && handValue(table.player).total < 17) hit(table);
    if (table.phase === 'play') stand(table);
    assert.equal(table.phase, 'done');
    assert.equal(table.outcome, outcomeOf(table.player, table.dealer));
    assert.equal(table.chips, before - bet + payout(table.outcome, bet));
    if (table.outcome !== 'bust' && !isBlackjack(table.player) && !isBlackjack(table.dealer)) {
      assert.ok(handValue(table.dealer).total >= 17, 'the dealer never stops under seventeen');
    }
    assert.ok(table.shoe.length >= LOW_SHOE - 30);
  }
});
