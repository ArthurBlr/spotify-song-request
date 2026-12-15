// The table of the back room, dealt by the server (lib/secret-table.js,
// api/secret-table.js): the chips, the hands, the loans, the purse of the
// other features, and what is kept across a restart. The cook asks the tests'
// own question; the handlers are called as the server calls them, with the fake
// Redis of test/fake-redis.js for what is kept. The shoes are stacked by a
// `random` of the tests, so that each hand is the one a test needs.

import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';

import { GET as queue } from '../api/queue.js';
import { GET as cook, POST as answerCook } from '../api/secret.js';
import { GET as sitAt, POST as playAt } from '../api/secret-table.js';
import { DECKS, handValue, isBlackjack, LOAN, MAX_BET, outcomeOf, payout, RANKS, STAKE, SUITS } from '../lib/secret/blackjack.js';
import { resetEvents } from '../lib/events.js';
import { resetLineup } from '../lib/lineup.js';
import { resetPeople, setMode } from '../lib/people.js';
import { resetRoom } from '../lib/room.js';
import { hashOf, resetSecret } from '../lib/secret.js';
import {
  chipsOf,
  credit,
  debit,
  BET_MS,
  dumpPurse,
  holdsPurse,
  leaveSeat,
  LOAN_EVERY_MS,
  look,
  MOVES_KEPT,
  movesOf,
  OWNERS_MAX,
  play,
  PLACES,
  PLAY_MS,
  resetPurse,
  restorePurse,
  SEAT_MS,
  seatsBeside,
  settlePurse,
  TAKEOVER_MAX,
  tableOpen,
  takeSeat,
} from '../lib/secret-table.js';
import { SNAPSHOTS } from '../lib/snapshots.js';
import { flushStore, startStore, status, stopStore } from '../lib/store.js';
import { resetWardrobe } from '../lib/wardrobe.js';
import { fakeRedis } from './fake-redis.js';

const ORIGIN = 'https://songs.example';
const CODE = 'sésame 42';
let run = 0;

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

async function until(check, ms = 5000) {
  const end = performance.now() + ms;
  while (!(await check())) {
    if (performance.now() > end) throw new Error('Waited too long');
    await wait(10);
  }
}

// --- A stacked shoe ----------------------------------------------------------------------

/**
 * A `random` that makes the next shoe give `cards` first, in that order, as
 * '10♥' or 'A♠': it plays the shuffle of blackjack.js backwards. Past that
 * shoe, it is Math.random.
 */
function stacked(cards) {
  const shoe = [];
  for (let deck = 0; deck < DECKS; deck += 1) for (const suit of SUITS) for (const rank of RANKS) shoe.push(`${rank}${suit}`);
  const values = [];
  for (let i = shoe.length - 1; i > 0; i -= 1) {
    const want = cards[shoe.length - 1 - i];
    const j = want === undefined ? i : shoe.lastIndexOf(want, i);
    assert.ok(j >= 0, `no ${want} left in the shoe`);
    values.push((j + 0.5) / (i + 1));
    [shoe[i], shoe[j]] = [shoe[j], shoe[i]];
  }
  let next = 0;
  return () => (next < values.length ? values[next++] : Math.random());
}

/** A hand dealt as the table deals: player, dealer, player, dealer (face down), then what is drawn. */
const hand = (mine, theirs, ...after) => [mine[0], theirs[0], mine[1], theirs[1], ...after];
const named = (cards) => cards.map(({ rank, suit }) => `${rank}${suit}`);

let owner;
/** A new owner at the table, whose shoe gives `cards` first. */
function seated(cards = [], chips = STAKE) {
  run += 1;
  owner = `v:player-${run}`;
  resetPurse({ random: stacked(cards) });
  assert.equal(play(owner, 'sit', { chips }).table.chips, chips);
  return owner;
}
const act = (move, options) => play(owner, move, options);

// --- Browsers ------------------------------------------------------------------------------

function call(path, { method = 'GET', headers = {}, body } = {}) {
  return new Request(ORIGIN + path, {
    method,
    headers: {
      host: 'songs.example',
      'x-forwarded-proto': 'https',
      'x-forwarded-host': 'songs.example',
      'x-forwarded-for': `10.7.0.${run % 250}`,
      'x-access-code': encodeURIComponent(CODE),
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

// A clock of the tests, when one runs: each request moves it on a little, as a
// player who waits for the cards, under the table's limit of moves a second.
let clock = null;

/** One visitor's browser: it keeps the cookies the server hands out, and reads each answer as text and JSON. */
function browser() {
  const jar = new Map();
  return async (handler, path, options = {}) => {
    const cookie = [...jar].map(([name, value]) => `${name}=${value}`).join('; ');
    const res = await handler(call(path, { ...options, headers: { ...options.headers, ...(cookie && { cookie }) } }));
    for (const line of res.headers.getSetCookie()) {
      const pair = line.split(';')[0];
      jar.set(pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1));
    }
    const text = await res.text();
    clock?.tick(300);
    return { status: res.status, text, ...JSON.parse(text) };
  };
}

/** A browser the cook let down to the back room. */
async function downstairs() {
  run += 1;
  const open = browser();
  await open(cook, '/api/secret');
  assert.equal((await open(answerCook, '/api/secret', { method: 'POST', body: { answer: 'test' } })).right, true);
  return open;
}
const sits = (open) => open(sitAt, '/api/secret-table');
const moves = (open, body) => open(playAt, '/api/secret-table', { method: 'POST', body });

beforeEach(() => {
  run += 1;
  clock = null;
  process.env.LAVALINK_URL = 'http://lavalink.test:2333';
  process.env.LAVALINK_PASSWORD = 'lava-pass';
  process.env.ACCESS_CODE = CODE;
  for (const name of ['REDIS_URL', 'REDIS_HOST', 'REDIS_PORT', 'REDIS_USER', 'REDIS_PASSWORD', 'REDIS_DB']) delete process.env[name];
  resetRoom();
  resetLineup();
  resetEvents();
  resetPeople();
  resetWardrobe();
  resetSecret([{ question: 'Test ?', hashes: [hashOf('test')] }]);
  resetPurse();
});

afterEach(() => {
  stopStore();
  resetPurse();
});

// --- Sitting down -------------------------------------------------------------------------

test('the chips a browser kept are taken over once, up to 5000; none brings the stake', () => {
  assert.equal(play('v:rich', 'sit', { chips: 1e9 }).table.chips, TAKEOVER_MAX);
  assert.equal(play('v:rich', 'sit', { chips: 1e9 }).table.chips, TAKEOVER_MAX);
  assert.equal(play('v:rich', 'sit', { chips: 10 }).table.chips, TAKEOVER_MAX);
  assert.equal(play('v:poor', 'sit', { chips: 40 }).table.chips, 40);
  assert.equal(play('v:poor', 'sit', { chips: 4000 }).table.chips, 40);
  assert.equal(play('v:new', 'sit', {}).table.chips, STAKE);
  for (const [name, chips] of [['a', '3000'], ['b', -5], ['c', 1.5], ['d', Infinity], ['e', null], ['f', [3000]]]) {
    assert.equal(play(`v:odd-${name}`, 'sit', { chips }).table.chips, STAKE, String(chips));
  }
  // Before sitting, nothing is played, and the takeover is still to come.
  assert.equal(look('v:later').seated, false);
  assert.equal(play('v:later', 'deal', { bet: 10 }).error, 'not_seated');
  assert.equal(play('v:later', 'sit', { chips: 2500 }).table.chips, 2500);
});

// --- The hands --------------------------------------------------------------------------------

test('a won hand pays the bet twice, and the dealer draws to 17', () => {
  seated(hand(['10♠', '9♠'], ['10♥', '6♥'], '2♦'));
  const dealt = act('deal', { bet: 100 }).table;
  assert.equal(dealt.phase, 'play');
  assert.equal(dealt.chips, STAKE - 100);
  assert.deepEqual(named(dealt.player), ['10♠', '9♠']);
  assert.deepEqual(named(dealt.dealer), ['10♥']);
  assert.equal(dealt.hole, true);
  assert.deepEqual(dealt.totals.player, { total: 19, soft: false });
  assert.equal(dealt.totals.dealer.total, 10);
  const done = act('stand').table;
  assert.equal(done.phase, 'done');
  assert.deepEqual(named(done.dealer), ['10♥', '6♥', '2♦']);
  assert.equal(done.hole, false);
  assert.equal(done.outcome, 'win');
  assert.equal(done.won, 200);
  assert.equal(done.chips, STAKE + 100);
});

test('a blackjack pays 3 to 2 at once; the dealer’s own takes the bet; two make a push', () => {
  seated(hand(['A♠', 'R♠'], ['9♥', '7♥']));
  let table = act('deal', { bet: 100 }).table;
  assert.equal(table.phase, 'done');
  assert.equal(table.outcome, 'blackjack');
  assert.equal(table.won, 250);
  assert.equal(table.chips, STAKE + 150);

  seated(hand(['9♠', '7♠'], ['A♥', 'D♥']));
  table = act('deal', { bet: 50 }).table;
  assert.equal(table.outcome, 'lose');
  assert.deepEqual(named(table.dealer), ['A♥', 'D♥']);
  assert.equal(table.chips, STAKE - 50);

  seated(hand(['A♠', 'V♠'], ['A♥', 'R♥']));
  table = act('deal', { bet: 50 }).table;
  assert.equal(table.outcome, 'push');
  assert.equal(table.won, 50);
  assert.equal(table.chips, STAKE);
});

test('a push gives the bet back, a bust loses it, the dealer’s bust pays', () => {
  seated(hand(['10♠', '8♠'], ['10♥', '8♥']));
  act('deal', { bet: 100 });
  let table = act('stand').table;
  assert.deepEqual([table.outcome, table.won, table.chips], ['push', 100, STAKE]);

  seated(hand(['10♠', '6♠'], ['10♥', '7♥'], 'R♦'));
  act('deal', { bet: 100 });
  table = act('hit').table;
  assert.deepEqual([table.outcome, table.won, table.chips, table.phase], ['bust', 0, STAKE - 100, 'done']);
  // The dealer did not draw: his hole card shows, nothing more.
  assert.deepEqual(named(table.dealer), ['10♥', '7♥']);

  seated(hand(['10♠', '7♠'], ['10♥', '6♥'], 'R♦'));
  act('deal', { bet: 100 });
  table = act('stand').table;
  assert.deepEqual([table.outcome, table.won, table.chips], ['win', 200, STAKE + 100]);
  assert.equal(table.totals.dealer.total, 26);
});

test('a double takes the bet again for one card: won, it pays both; lost, both go', () => {
  seated(hand(['6♠', '5♠'], ['10♥', '7♥'], '10♦'));
  let table = act('deal', { bet: 200 }).table;
  assert.equal(table.canDouble, true);
  table = act('double').table;
  assert.equal(table.doubled, true);
  assert.equal(table.bet, 400);
  assert.equal(table.player.length, 3);
  assert.deepEqual([table.outcome, table.won, table.chips], ['win', 800, STAKE + 400]);

  seated(hand(['6♠', '5♠'], ['10♥', '9♥'], '2♦'));
  act('deal', { bet: 200 });
  table = act('double').table;
  assert.deepEqual([table.outcome, table.won, table.chips], ['lose', 0, STAKE - 400]);

  // Twenty-one by a hit plays the dealer's hand at once.
  seated(hand(['6♠', '5♠'], ['10♥', '7♥'], 'R♦'));
  act('deal', { bet: 100 });
  table = act('hit').table;
  assert.deepEqual([table.phase, table.outcome], ['done', 'win']);
});

/** Starts the clock of the tests. */
function ticking(t) {
  clock = t.mock.timers;
  clock.enable({ apis: ['Date'], now: Date.now() });
}

test('the hole card is in no answer while the hand is in play, over HTTP either', async (t) => {
  ticking(t);
  const open = await downstairs();
  resetPurse({ random: stacked(hand(['10♠', '6♠'], ['9♥', '7♦'], '2♣', '3♣')) });
  await moves(open, { move: 'sit', chips: 1000 });
  const hole = /"rank":"7","suit":"♦"/;
  for (const answer of [await moves(open, { move: 'deal', bet: 10 }), await moves(open, { move: 'hit' }), await sits(open), await moves(open, { move: 'deal', bet: 10 })]) {
    assert.equal(answer.table.phase, 'play');
    assert.deepEqual(named(answer.table.dealer), ['9♥']);
    assert.doesNotMatch(answer.text, hole);
  }
  const done = await moves(open, { move: 'stand' });
  assert.equal(done.status, 200);
  assert.deepEqual(named(done.table.dealer).slice(0, 2), ['9♥', '7♦']);
});

test('a move the table does not take is refused, and changes nothing', () => {
  seated(hand(['10♠', '6♠'], ['10♥', '7♥'], '2♦', '3♦'), 300);
  const same = (move, options, error) => {
    const before = JSON.stringify(look(owner));
    const answer = act(move, options);
    assert.equal(answer.error, error, `${move} ${JSON.stringify(options)}`);
    assert.ok(answer.message);
    assert.equal(JSON.stringify(answer.table), before);
    assert.equal(JSON.stringify(look(owner)), before);
  };
  // No hand yet.
  for (const move of ['hit', 'stand', 'double']) same(move, {}, 'no_hand');
  same('borrow', {}, 'not_broke');
  same('fold', {}, 'bad_move');
  for (const bet of [0, 5, 15, -10, 1010, 400, '100', 100.5, null, undefined, NaN]) same('deal', { bet }, 'bad_bet');
  assert.equal(act('deal', { bet: 200 }).table.phase, 'play');
  // A hand in play: no other deal, no loan, no double without the chips to match.
  same('deal', { bet: 10 }, 'in_play');
  same('borrow', {}, 'in_play');
  same('double', {}, 'no_double');
  assert.equal(act('hit').table.player.length, 3);
  same('double', {}, 'no_double');
  assert.equal(act('stand').table.phase, 'done');
  same('stand', {}, 'no_hand');
  // The most a bet may be is the table's, then the chips.
  assert.equal(look(owner).most, Math.min(look(owner).chips, MAX_BET));
});

test('what the page sends but the bet changes nothing: not the outcome, the cards, nor the chips', async (t) => {
  ticking(t);
  const open = await downstairs();
  resetPurse({ random: stacked(hand(['10♠', '6♠'], ['10♥', '8♥'], '9♦')) });
  assert.equal((await moves(open, { move: 'sit', chips: 1000 })).table.chips, 1000);
  const forged = { chips: 999_999, outcome: 'blackjack', won: 5000, phase: 'done', player: [{ rank: 'A', suit: '♠' }, { rank: 'R', suit: '♠' }] };
  const dealt = await moves(open, { move: 'deal', bet: 100, ...forged });
  assert.equal(dealt.table.chips, 900);
  assert.deepEqual(named(dealt.table.player), ['10♠', '6♠']);
  const done = await moves(open, { move: 'stand', ...forged });
  assert.deepEqual([done.table.outcome, done.table.chips], ['lose', 900]);
  // Sitting again does not take chips again; borrowing while rich is refused.
  assert.equal((await moves(open, { move: 'sit', chips: 5000 })).table.chips, 900);
  const loan = await moves(open, { move: 'borrow', chips: 5000 });
  assert.deepEqual([loan.status, loan.error, loan.table.chips], [409, 'not_broke', 900]);
  for (const body of [{ move: 'win' }, { move: 'credit', amount: 100 }, {}, { chips: 100 }]) {
    const refused = await moves(open, body);
    assert.equal(refused.status, 400);
    assert.equal(refused.table.chips, 900);
  }
  assert.equal((await sits(open)).table.chips, 900);
});

// --- Loans -------------------------------------------------------------------------------------

test('the house lends 500 to whoever is broke, once in ten minutes', () => {
  const now = Date.UTC(2026, 11, 10, 15);
  resetPurse({ random: stacked(hand(['10♠', '6♠'], ['10♥', '8♥'], 'R♦', ...hand(['10♣', '6♣'], ['9♥', '9♦'], 'R♣'))) });
  owner = 'v:broke';
  assert.equal(play(owner, 'sit', { chips: 0 }, now).table.broke, true);
  assert.equal(play(owner, 'sit', {}, now).table.loanIn, 0);
  let table = play(owner, 'borrow', {}, now).table;
  assert.deepEqual([table.chips, table.broke, table.loanIn], [LOAN, false, LOAN_EVERY_MS / 1000]);
  play(owner, 'deal', { bet: 500 }, now + 1000);
  table = play(owner, 'hit', {}, now + 2000).table;
  assert.deepEqual([table.outcome, table.chips, table.broke], ['bust', 0, true]);
  // Broke again too soon: the wait is said, and nothing is lent.
  const early = play(owner, 'borrow', {}, now + 60_000);
  assert.equal(early.error, 'loan_wait');
  assert.equal(early.table.loanIn, (LOAN_EVERY_MS - 60_000) / 1000);
  assert.equal(early.table.chips, 0);
  table = play(owner, 'borrow', {}, now + LOAN_EVERY_MS).table;
  assert.equal(table.chips, LOAN);
});

// --- Owners --------------------------------------------------------------------------------------

test('a visitor’s chips go to their person: all when the person has none, else the larger purse', () => {
  assert.equal(play('v:laptop', 'sit', { chips: 3000 }).table.chips, 3000);
  assert.equal(settlePurse('laptop', 'anne'), 'p:anne');
  assert.equal(chipsOf('p:anne'), 3000);
  assert.equal(look('p:anne').seated, true);
  assert.equal(chipsOf('v:laptop'), 0);
  // A second browser, set up as a visitor: the larger one is kept, never the sum.
  play('v:phone', 'sit', { chips: 1200 });
  settlePurse('phone', 'anne');
  assert.equal(chipsOf('p:anne'), 3000);
  play('v:tablet', 'sit', { chips: 4500 });
  settlePurse('tablet', 'anne');
  assert.equal(chipsOf('p:anne'), 4500);
  // A browser of the person takes nothing over from then on.
  assert.equal(play(settlePurse('desk', 'anne'), 'sit', { chips: 5000 }).table.chips, 4500);
  // Without a link, a browser keeps its own.
  assert.equal(settlePurse('stranger'), 'v:stranger');
  assert.equal(settlePurse(null), null);
});

test(`${OWNERS_MAX} purses are kept at most: the one not seen for the longest goes`, () => {
  for (let i = 0; i <= OWNERS_MAX; i += 1) credit(`v:o${i}`, 10, 'test', 1000 + i);
  assert.equal(chipsOf('v:o0'), 0);
  assert.equal(chipsOf('v:o1'), 10);
  assert.equal(dumpPurse().owners.length, OWNERS_MAX);
});

// --- The purse of the other features ---------------------------------------------------------

test('credit and debit move chips, refuse what they cannot do, and the page sees it at its next look', async () => {
  const open = await downstairs();
  const { table } = await moves(open, { move: 'sit' });
  assert.equal(table.chips, STAKE);
  const who = dumpPurse().owners[0][0];
  assert.equal(chipsOf(who), STAKE);
  assert.equal(credit(who, 250, 'un pari gagné'), true);
  assert.equal((await sits(open)).table.chips, STAKE + 250);
  assert.equal(debit(who, 2000, 'trop cher'), false);
  assert.equal(debit(who, 1250, 'un chapeau'), true);
  assert.equal(chipsOf(who), 0);
  assert.equal((await sits(open)).table.broke, true);
  for (const amount of [0, -5, 1.5, '10', NaN, Infinity]) {
    assert.equal(credit(who, amount, 'non'), false);
    assert.equal(debit(who, amount, 'non'), false);
  }
  assert.equal(credit('nobody', 10, 'non'), false);
  assert.equal(debit('v:nobody', 10, 'non'), false);
  assert.deepEqual(
    movesOf(who).map(({ amount, why }) => [amount, why]),
    [
      [250, 'un pari gagné'],
      [-1250, 'un chapeau'],
    ],
  );
  for (let i = 0; i < 20; i += 1) credit(who, 1, `  tour\n${i} ${'x'.repeat(100)}`);
  assert.equal(movesOf(who).length, MOVES_KEPT);
  assert.ok(movesOf(who).every(({ why }) => why.length <= 60 && !why.includes('\n')));
  assert.equal(chipsOf(who), 20);
  // An owner who never sat has the chips credited to them, and sits with them and their browser's.
  assert.equal(credit('v:later', 300, 'cadeau'), true);
  assert.equal(chipsOf('v:later'), 300);
  assert.equal(play('v:later', 'sit', { chips: 100 }).table.chips, 400);
  // A debit during a hand leaves the bet in play alone.
  seated(hand(['10♠', '6♠'], ['10♥', '8♥']), 500);
  act('deal', { bet: 100 });
  assert.equal(debit(owner, 400, 'tout'), true);
  assert.equal(debit(owner, 1, 'encore'), false);
  assert.equal(act('stand').table.chips, 0);
});

// --- Who may sit --------------------------------------------------------------------------------

test('the table is for a browser the back room is open to, a few moves a second at most', async () => {
  run += 1;
  const stranger = browser();
  for (const answer of [await sits(stranger), await moves(stranger, { move: 'sit', chips: 5000 })]) {
    assert.equal(answer.status, 403);
    assert.equal(answer.error, 'closed');
    assert.equal(answer.table, undefined);
  }
  assert.equal(dumpPurse(), null);

  const open = await downstairs();
  assert.equal((await moves(open, { move: 'sit' })).status, 200);
  let limited = null;
  for (let i = 0; i < 8 && !limited; i += 1) {
    const answer = await sits(open);
    if (answer.status === 429) limited = answer;
  }
  assert.ok(limited, 'a burst is cut short');
  assert.equal(limited.error, 'rate_limited');
  await wait(1100);
  assert.equal((await sits(open)).status, 200);

  // A form from another site is not JSON.
  const form = await open(playAt, '/api/secret-table', { method: 'POST', headers: { 'content-type': 'text/plain' } });
  assert.equal(form.status, 415);

  // « Sur invitation », a guest is turned back, even with the room open to them.
  assert.equal(setMode('invite').outcome, 'done');
  const guest = await sits(open);
  assert.deepEqual([guest.status, guest.error], [403, 'guest']);
});

// --- One table for everyone ------------------------------------------------------------------

/** Players of the tests, seated at a table whose shoe gives `cards` first: each a browser, { id, owner }. */
function tableOf(cards, names, now) {
  resetPurse({ random: stacked(cards) });
  return names.map((name) => {
    const one = { id: `${name}-1`, owner: `v:${name}` };
    play(one.owner, 'sit', {}, now);
    assert.equal(takeSeat(one.id, one.owner, now), true);
    return one;
  });
}
/** What `who` does at `now`, their browser still at the table. */
function does(who, move, now, options = {}) {
  takeSeat(who.id, who.owner, now);
  return play(who.owner, move, { ...options, visitorId: who.id }, now);
}
const sees = (who, now) => {
  takeSeat(who.id, who.owner, now);
  return look(who.owner, now);
};
const beside = (who, now) => seatsBeside(who.id, who.owner, { now });

test('one round for everyone seated: one dealer, each their own hand, all paid on his draw', () => {
  const now = 1_000_000;
  // Ann 10 6, Ben 9 9, the dealer 9 and 7 face down; Ann draws a 4, the dealer a 3.
  const [ann, ben] = tableOf(['10♠', '9♠', '9♥', '6♠', '9♣', '7♦', '4♣', '3♣'], ['ann', 'ben'], now);

  // No seat before sitting down.
  assert.equal(takeSeat('x1', 'v:nobody', now), false);

  // The first bet opens the round and waits for the other; with his, the cards come at once.
  const staked = does(ann, 'deal', now, { bet: 50 }).table;
  assert.deepEqual([staked.phase, staked.staked, staked.bet, staked.chips, staked.most], ['bet', true, 50, STAKE - 50, 0]);
  assert.deepEqual([staked.round.phase, staked.round.hands, staked.round.dealsIn], ['bet', 1, BET_MS / 1000]);
  assert.deepEqual([staked.player, staked.dealer], [[], []]);
  assert.equal(does(ann, 'deal', now, { bet: 50 }).error, 'staked');
  assert.equal(does(ann, 'hit', now).error, 'no_hand');
  assert.deepEqual(beside(ben, now).map((seat) => [seat.visitorId, seat.phase, seat.bet, seat.cards.length]), [['ann-1', 'bet', 50, 0]]);
  const dealt = does(ben, 'deal', now + 1000, { bet: 100 }).table;
  assert.deepEqual([dealt.phase, dealt.round.phase, dealt.round.endsIn, named(dealt.player), named(dealt.dealer), dealt.hole], ['play', 'play', PLAY_MS / 1000, ['9♠', '9♣'], ['9♥'], true]);

  // Everyone sees the hands of the others, and nobody the dealer's second card.
  const hers = sees(ann, now + 1000);
  assert.deepEqual([named(hers.player), named(hers.dealer), hers.hole, hers.totals.dealer.total], [['10♠', '6♠'], ['9♥'], true, 9]);
  const [his] = beside(ann, now + 1000);
  assert.deepEqual([his.visitorId, his.phase, his.bet, his.chips, named(his.cards), his.standing], ['ben-1', 'play', 100, STAKE - 100, ['9♠', '9♣'], false]);
  assert.deepEqual(Object.keys(his).sort(), ['bet', 'cards', 'chips', 'doubled', 'outcome', 'phase', 'place', 'standing', 'visitorId', 'won']);
  assert.doesNotMatch(JSON.stringify([hers, dealt, beside(ann, now + 1000), beside(ben, now + 1000)]), /"rank":"7"/);

  // Ann draws and stands: she waits for Ben, and the dealer's card stays down.
  assert.deepEqual(named(does(ann, 'hit', now + 2000).table.player), ['10♠', '6♠', '4♣']);
  const waiting = does(ann, 'stand', now + 3000).table;
  assert.deepEqual([waiting.phase, waiting.standing, waiting.hole, waiting.outcome, waiting.canDouble], ['play', true, true, null, false]);
  assert.equal(does(ann, 'hit', now + 3000).error, 'served');
  assert.equal(beside(ben, now + 3000)[0].standing, true);

  // Ben stands: the dealer plays once, for both. 19 against Ann's 20 and Ben's 18.
  const his2 = does(ben, 'stand', now + 4000).table;
  assert.deepEqual([his2.phase, named(his2.dealer), his2.outcome, his2.won, his2.chips], ['done', ['9♥', '7♦', '3♣'], 'lose', 0, STAKE - 100]);
  const hers2 = sees(ann, now + 4000);
  assert.deepEqual([hers2.phase, named(hers2.dealer), hers2.outcome, hers2.won, hers2.chips, hers2.most], ['done', ['9♥', '7♦', '3♣'], 'win', 100, STAKE + 50, MAX_BET]);
  assert.deepEqual(hers2.last, { n: 0, bet: 50, outcome: 'win', won: 100 });
  assert.deepEqual(beside(ann, now + 4000).map((seat) => [seat.phase, seat.outcome, seat.won, seat.chips]), [['done', 'lose', 0, STAKE - 100]]);

  // The cards stay until the next first bet, which clears the table for a new round.
  const next = does(ben, 'deal', now + 9000, { bet: 10 }).table;
  assert.deepEqual([next.round.n, next.round.phase, next.staked, next.dealer.length], [1, 'bet', true, 0]);
  const cleared = sees(ann, now + 9000);
  assert.deepEqual([cleared.phase, cleared.player.length, cleared.outcome, cleared.most, cleared.last.outcome], ['bet', 0, null, MAX_BET, 'win']);
});

test('the cards do not wait for ever: a round is dealt without who has not bet, and played without who has not played', () => {
  const now = 2_000_000;
  // Ann 10 7, the dealer 10 8; then Ann 10 5, Ben 10 6, the dealer 9 8.
  const [ann, ben] = tableOf(['10♠', '10♥', '7♠', '8♦', '10♣', '10♦', '9♥', '5♠', '6♠', '8♣'], ['ann', 'ben'], now);
  does(ann, 'deal', now, { bet: 50 });
  assert.equal(sees(ben, now + BET_MS - 1).round.dealsIn, 1);
  // Past the wait, the round goes without Ben: he watches it, and bets on the next.
  const watching = sees(ben, now + BET_MS);
  assert.deepEqual([watching.phase, watching.round.phase, watching.player.length, named(watching.dealer), watching.hole, watching.most], ['bet', 'play', 0, ['10♥'], true, 0]);
  assert.equal(does(ben, 'deal', now + BET_MS, { bet: 50 }).error, 'dealt');
  assert.equal(does(ben, 'hit', now + BET_MS).error, 'no_hand');
  assert.equal(chipsOf(ben.owner), STAKE);
  assert.deepEqual(beside(ben, now + BET_MS).map((seat) => named(seat.cards)), [['10♠', '7♠']]);
  assert.equal(does(ann, 'stand', now + BET_MS + 1000).table.outcome, 'lose');

  // Both in; Ben does nothing: when the time to play is over, his hand stands as it is.
  const at = now + 20_000;
  for (const who of [ann, ben]) sees(who, at);
  does(ann, 'deal', at, { bet: 50 });
  does(ben, 'deal', at, { bet: 50 });
  does(ann, 'stand', at);
  for (let passed = 1000; passed < PLAY_MS; passed += 1000) sees(ben, at + passed);
  assert.equal(sees(ben, at + PLAY_MS - 1).round.endsIn, 1);
  assert.equal(sees(ann, at + PLAY_MS - 1).phase, 'play');
  const late = sees(ben, at + PLAY_MS);
  assert.deepEqual([late.phase, named(late.player), late.outcome, named(late.dealer)], ['done', ['10♦', '6♠'], 'lose', ['9♥', '8♣']]);
  assert.equal(sees(ann, at + PLAY_MS).outcome, 'lose');
});

test('a page that leaves the table is not waited for: its bet stays, its hand stands', () => {
  const now = 3_000_000;
  // Ann 10 9, Ben 10 6, the dealer 10 7.
  const [ann, ben, cleo] = tableOf(['10♠', '10♥', '10♦', '9♥', '6♠', '7♠'], ['ann', 'ben', 'cleo'], now);
  does(ann, 'deal', now, { bet: 50 });
  does(ben, 'deal', now, { bet: 50 });
  // Cleo folds the table before betting: the cards come without waiting for her.
  assert.equal(sees(ann, now).round.phase, 'bet');
  leaveSeat(cleo.id, now);
  assert.equal(sees(ann, now).round.phase, 'play');
  assert.deepEqual(beside(ann, now).map((seat) => seat.visitorId), ['ben-1']);

  // Ben closes his page in the middle of his hand: once his seat is lost, he stands, and the round ends.
  does(ann, 'stand', now);
  for (let passed = 1000; passed < SEAT_MS; passed += 1000) assert.equal(sees(ann, now + passed).phase, 'play');
  const over = sees(ann, now + SEAT_MS);
  assert.deepEqual([over.phase, over.outcome], ['done', 'win']);
  assert.deepEqual(look(ben.owner, now + SEAT_MS).last, { n: 0, bet: 50, outcome: 'lose', won: 0 });
  // His hand is still on the table for the others, though he sits there no more.
  assert.deepEqual(beside(ann, now + SEAT_MS).map((seat) => [seat.visitorId, named(seat.cards), seat.outcome]), [['ben-1', ['10♥', '6♠'], 'lose']]);

  // A page that only watches is not waited for either, and takes part again as soon as it bets.
  takeSeat(cleo.id, cleo.owner, now + 10_000);
  for (const who of [ann, cleo]) sees(who, now + 10_000);
  assert.equal(does(ann, 'deal', now + 10_000, { bet: 50 }).table.round.phase, 'bet');
  takeSeat(cleo.id, cleo.owner, now + 10_500, { watching: true });
  // (The stacked cards are spent: these hands end as they may.)
  assert.notEqual(look(ann.owner, now + 10_500).round.phase, 'bet');
  assert.equal(look(cleo.owner, now + 10_500).player.length, 0);
  does(ann, 'stand', now + 11_000);
  assert.equal(does(cleo, 'deal', now + 12_000, { bet: 50 }).table.staked, true);
  assert.equal(sees(ann, now + 12_000).round.phase, 'bet');
  assert.notEqual(does(ann, 'deal', now + 12_500, { bet: 50 }).table.round.phase, 'bet');
  assert.equal(look(cleo.owner, now + 12_500).player.length >= 2, true);
  for (const who of [ann, cleo]) does(who, 'stand', now + 13_000);
  assert.equal(look(ann.owner, now + 13_000).round.phase, 'done');

  // Getting up says so at once.
  does(ann, 'deal', now + 30_000, { bet: 50 });
  assert.notEqual(sees(ann, now + 30_000).phase, 'bet');
  leaveSeat(ann.id, now + 30_500);
  assert.equal(look(ann.owner, now + 30_500).phase, 'done');
});

test('a bust is known at once and waits for nobody; blackjacks are settled with the dealer’s hand', () => {
  const now = 4_000_000;
  // Ann 10 6 then a 10: over. Ben A R: blackjack. Cleo 10 9. The dealer 10 7.
  const [ann, ben, cleo] = tableOf(['10♠', 'A♥', '10♦', '10♥', '6♠', 'R♥', '9♦', '7♣', '10♣'], ['ann', 'ben', 'cleo'], now);
  for (const who of [ann, ben, cleo]) does(who, 'deal', now, { bet: 100 });
  const natural = sees(ben, now);
  assert.deepEqual([natural.phase, natural.standing, natural.outcome, natural.hole], ['play', true, null, true]);
  const bust = does(ann, 'hit', now + 1000).table;
  assert.deepEqual([bust.phase, bust.standing, bust.outcome, bust.won, bust.hole, bust.round.phase], ['play', true, 'bust', 0, true, 'play']);
  assert.deepEqual(beside(cleo, now + 1000).map((seat) => [seat.visitorId, seat.outcome, seat.standing]), [
    ['ann-1', 'bust', true],
    ['ben-1', null, true],
  ]);
  const done = does(cleo, 'stand', now + 2000).table;
  assert.deepEqual([done.phase, done.outcome, done.won, named(done.dealer)], ['done', 'win', 200, ['10♥', '7♣']]);
  assert.deepEqual([chipsOf(ann.owner), chipsOf(ben.owner), chipsOf(cleo.owner)], [STAKE - 100, STAKE + 150, STAKE + 100]);

  // A blackjack of the dealer ends the round as it is dealt: only another one holds against it.
  const [dan, eve] = tableOf(['A♠', '10♠', 'A♦', 'R♠', '9♠', 'R♦'], ['dan', 'eve'], now);
  does(dan, 'deal', now, { bet: 100 });
  const ended = does(eve, 'deal', now, { bet: 100 }).table;
  assert.deepEqual([ended.phase, ended.outcome, named(ended.dealer), ended.hole], ['done', 'lose', ['A♦', 'R♦'], false]);
  assert.deepEqual([sees(dan, now).outcome, chipsOf(dan.owner), chipsOf(eve.owner)], ['push', STAKE, STAKE - 100]);
});

test(`the table has ${PLACES} places: each seat keeps its own, and one more browser only looks until one is free`, () => {
  const now = 5_000_000;
  // Seventeen or eighteen for each of the seven, and seventeen for the dealer.
  const cards = ['10♠', '10♥', '10♦', '10♣', 'V♠', 'V♥', 'V♦', '9♥', '7♠', '7♥', '7♦', '7♣', '8♠', '8♥', '8♦', '8♣'];
  const players = tableOf(cards, Array.from({ length: PLACES + 2 }, (_, i) => `p${i}`), now);
  // The places go in the order people sat down; past the last one, there is none.
  assert.deepEqual(players.map((who) => sees(who, now).place), [0, 1, 2, 3, 4, 5, 6, null, null]);
  for (const who of players.slice(0, PLACES - 1)) assert.equal(does(who, 'deal', now, { bet: 10 }).error, undefined);
  assert.equal(does(players[PLACES], 'deal', now, { bet: 10 }).error, 'full');
  // Who has no place is not waited for: with the last bet of those who have one, the cards.
  assert.equal(does(players[PLACES - 1], 'deal', now, { bet: 10 }).table.round.phase, 'play');
  // Around the table by place; never oneself, even from a second browser, which sits at the same place.
  takeSeat('p0-2', players[0].owner, now);
  assert.deepEqual(beside(players[0], now).map((seat) => [seat.place, seat.visitorId]), [1, 2, 3, 4, 5, 6].map((place) => [place, `p${place}-1`]));
  assert.deepEqual(seatsBeside('p0-2', 'v:p0', { now }).map((seat) => seat.place), [1, 2, 3, 4, 5, 6]);
  // Who has no place sees the seven who have one, and is seen by nobody.
  assert.deepEqual(beside(players[PLACES], now).map((seat) => seat.place), [0, 1, 2, 3, 4, 5, 6]);
  // Written now, every bet is back in its purse.
  const kept = Object.fromEntries(dumpPurse().owners.map(([owner, , chips]) => [owner, chips]));
  assert.equal(kept['v:p0'], STAKE);
  assert.equal(chipsOf('v:p0'), STAKE - 10);

  // p2 gets up: the hand stays at its place while the round is played, and the others see how it ends.
  leaveSeat('p2-1', now);
  for (const who of players.slice(0, PLACES - 1)) if (who.id !== 'p2-1') does(who, 'stand', now);
  assert.equal(look(players[0].owner, now).round.phase, 'play');
  assert.equal(sees(players[PLACES], now).place, null);
  does(players[PLACES - 1], 'stand', now);
  assert.equal(look(players[0].owner, now).round.phase, 'done');
  assert.deepEqual(beside(players[0], now).map((seat) => [seat.place, seat.phase]).slice(0, 2), [[1, 'done'], [2, 'done']]);
  // The round over, the place of who is gone goes to the first who waits for one, and the cards left there with it.
  assert.equal(sees(players[PLACES], now).place, 2);
  assert.deepEqual(beside(players[0], now).map((seat) => [seat.place, seat.visitorId, seat.phase]).slice(0, 2), [[1, 'p1-1', 'done'], [2, 'p7-1', 'bet']]);
  assert.equal(does(players[PLACES], 'deal', now + 1000, { bet: 10 }).error, undefined);
  assert.equal(sees(players[PLACES + 1], now + 1000).place, null);
  // The others kept theirs.
  assert.deepEqual(players.slice(0, 2).map((who) => sees(who, now + 1000).place), [0, 1]);
  assert.deepEqual(beside(players[0], now + 1000).map((seat) => [seat.place, seat.visitorId]).slice(0, 2), [[1, 'p1-1'], [2, 'p7-1']]);
});

test('whole rounds keep the count of the chips right, for everyone against the same dealer', () => {
  let seed = 7;
  let now = 6_000_000;
  const players = tableOf([], ['one', 'two', 'three'], now);
  resetPurse({ random: () => (seed = (seed * 16807) % 2147483647) / 2147483647 });
  for (const who of players) play(who.owner, 'sit', {}, now);
  for (let n = 0; n < 300; n += 1) {
    now += 1000;
    for (const who of players) sees(who, now);
    const before = new Map();
    for (const who of players) {
      // The house lends once in a while: until then, a broke player sits the round out.
      if (sees(who, now).broke && does(who, 'borrow', now).error) continue;
      const chips = chipsOf(who.owner);
      const bet = Math.min(50, Math.floor(chips / 10) * 10);
      assert.equal(does(who, 'deal', now, { bet }).error, undefined);
      before.set(who, { chips, bet });
    }
    // The cards come with the last bet, or once the wait for who sits out is over.
    now += before.size === players.length ? 0 : BET_MS;
    for (const who of players) assert.equal(sees(who, now).round.n, n);
    for (const who of before.keys()) {
      // Draws to seventeen, as the dealer does.
      let table = sees(who, now);
      // A fresh shoe for the first round; the next is dealt from the same.
      if (n < 2) assert.equal(table.shuffled, n === 0);
      while (table.phase === 'play' && !table.standing) ({ table } = does(who, table.totals.player.total < 17 ? 'hit' : 'stand', now));
    }
    const dealers = new Set();
    for (const [who, { chips, bet }] of before) {
      const table = sees(who, now);
      assert.equal(table.phase, 'done');
      assert.equal(table.outcome, outcomeOf(table.player, table.dealer));
      assert.equal(table.chips, chips - bet + payout(table.outcome, bet));
      dealers.add(named(table.dealer).join(' '));
      if (table.outcome !== 'bust' && !isBlackjack(table.player) && !isBlackjack(table.dealer)) {
        assert.ok(handValue(table.dealer).total >= 17, 'the dealer never stops under seventeen');
      }
    }
    assert.equal(dealers.size, 1);
  }
});

test('over HTTP the page that has the table open plays with the others who are down there', async (t) => {
  ticking(t);
  const says = (open, below) => open(answerCook, '/api/secret', { method: 'POST', body: { below } });
  const seats = async (open) => {
    const answer = await open(sitAt, '/api/secret-table?seats=1');
    assert.equal(answer.status, 200);
    return answer;
  };
  const [alice, bob] = [await downstairs(), await downstairs()];
  // Alice 10 6, Bob 10 8, the dealer 9 and 7 face down; he draws a 5.
  resetPurse({ random: stacked(['10♠', '10♥', '9♥', '6♠', '8♠', '7♦', '5♣']) });
  for (const open of [alice, bob]) {
    // The room knows them, their page says it is down there, and they sit down.
    await open(queue, '/api/queue');
    assert.equal((await says(open, true)).below, true);
    await moves(open, { move: 'sit' });
  }
  // A plain look holds no seat and lists nobody.
  assert.equal((await sits(alice)).seats, undefined);
  assert.deepEqual((await seats(bob)).seats, []);
  assert.deepEqual((await seats(alice)).seats.map((seat) => [seat.phase, seat.cards.length]), [['bet', 0]]);

  // Alice bets: the table waits for Bob, who has it open. With his bet, the cards.
  const staked = await moves(alice, { move: 'deal', bet: 100 });
  assert.deepEqual([staked.status, staked.table.staked, staked.table.round.phase, staked.seats.length], [200, true, 'bet', 1]);
  const dealt = await moves(bob, { move: 'deal', bet: 50 });
  assert.deepEqual([dealt.table.phase, named(dealt.table.player), named(dealt.table.dealer)], ['play', ['10♥', '8♠'], ['9♥']]);
  const [hers] = dealt.seats;
  assert.deepEqual([hers.phase, hers.bet, hers.chips, named(hers.cards)], ['play', 100, STAKE - 100, ['10♠', '6♠']]);
  assert.match(hers.key, /^[\w-]+$/);
  assert.equal(hers.visitorId, undefined);
  // The dealer's card face down is in no answer while the round is played.
  const stood = await moves(alice, { move: 'stand' });
  assert.deepEqual([stood.table.phase, stood.table.standing], ['play', true]);
  for (const answer of [dealt, stood, await seats(alice), await seats(bob)]) assert.doesNotMatch(answer.text, /"rank":"7"/);

  const done = await moves(bob, { move: 'stand' });
  assert.deepEqual([done.table.phase, named(done.table.dealer), done.table.outcome], ['done', ['9♥', '7♦', '5♣'], 'lose']);
  assert.deepEqual(done.seats.map((seat) => [seat.outcome, seat.won]), [['lose', 0]]);

  // She gets up: gone at once from the seats, her last hand still on the table until the next round.
  const up = await moves(alice, { move: 'up' });
  assert.deepEqual([up.status, up.seats], [200, undefined]);
  assert.deepEqual((await seats(bob)).seats.map((seat) => seat.phase), ['done']);
  const alone = await moves(bob, { move: 'deal', bet: 50 });
  assert.deepEqual([alone.table.phase, alone.seats], ['play', []]);
});

test('the room tells a browser the chips it holds, once it has a purse', async (t) => {
  ticking(t);
  const open = await downstairs();
  const room = async () => JSON.parse((await open(queue, '/api/queue')).text);
  assert.equal(holdsPurse('v:nobody'), false);
  assert.equal(Object.hasOwn(await room(), 'chips'), false);
  resetPurse({ random: stacked(hand(['10♠', '6♠'], ['9♥', '7♦'])) });
  await moves(open, { move: 'sit', chips: 1230 });
  assert.equal((await room()).chips, 1230);
  await moves(open, { move: 'deal', bet: 30 });
  assert.equal((await room()).chips, 1200);
});

// --- Across a restart ---------------------------------------------------------------------------

test('after a restart every purse is back, a hand in play with its bet returned; a bad snapshot is left aside', async (t) => {
  const redis = await fakeRedis();
  t.after(() => redis.close());
  const lines = [];
  assert.equal(await startStore(SNAPSHOTS, { settings: redis.settings, log: (line) => lines.push(line), gatherMs: 10 }), true);
  assert.equal(await flushStore(), true);
  assert.equal(redis.data.has('sr:purse'), false);

  resetPurse({ random: stacked(hand(['A♠', 'R♠'], ['9♥', '7♥'], ...hand(['10♠', '6♠'], ['10♥', '8♥']))) });
  play('v:won', 'sit', { chips: 1000 });
  assert.equal(play('v:won', 'deal', { bet: 100 }).table.chips, 1150);
  assert.equal(play('v:won', 'deal', { bet: 300 }).table.phase, 'play');
  assert.equal(chipsOf('v:won'), 850);
  credit('v:shop', 70, 'cadeau');
  await until(() => redis.data.has('sr:purse'));
  assert.equal(await flushStore(), true);

  // A new server: empty, then its snapshots.
  stopStore();
  resetPurse();
  assert.equal(chipsOf('v:won'), 0);
  assert.equal(await startStore(SNAPSHOTS, { settings: redis.settings, log: (line) => lines.push(line) }), true);
  assert.match(lines.at(-1), /sr:purse/);
  const back = look('v:won');
  assert.deepEqual([back.chips, back.phase, back.seated, back.player.length], [1150, 'bet', true, 0]);
  assert.equal(chipsOf('v:shop'), 70);
  assert.deepEqual(movesOf('v:shop').map(({ amount, why }) => [amount, why]), [[70, 'cadeau']]);
  // Sitting again takes nothing over, and the table deals from a fresh shoe.
  assert.equal(play('v:won', 'sit', { chips: 5000 }).table.chips, 1150);
  const fresh = play('v:won', 'deal', { bet: 10 }).table;
  assert.equal(fresh.shuffled, true);

  for (const bad of [
    null,
    { v: 2, owners: [] },
    { v: 1, owners: [['x:who', 1, 10, true, null, []]] },
    { v: 1, owners: [['v:a', 1, -10, true, null, []]] },
    { v: 1, owners: [['v:a', 1, 1.5, true, null, []]] },
    { v: 1, owners: [['v:a', 1, 10, 'yes', null, []]] },
    { v: 1, owners: [['v:a', 1, 10, true, null, [[1, 10]]]] },
    { v: 1, owners: [['v:a', 1, 10, true, null, []], ['v:a', 2, 99, true, null, []]] },
  ]) {
    assert.equal(restorePurse(bad), false, JSON.stringify(bad));
  }
  assert.equal(chipsOf('v:shop'), 70);
});

test('until the snapshot is back the table waits: it opens neither empty nor twice', async (t) => {
  const redis = await fakeRedis();
  t.after(() => redis.close());
  redis.data.set('sr:purse', JSON.stringify({ v: 1, owners: [['v:regular', 5, 2600, true, null, []]] }));
  await redis.stop();
  assert.equal(await startStore(SNAPSHOTS, { settings: redis.settings, log: () => {}, restoreMs: 200, gatherMs: 10 }), false);
  assert.equal(status().state, 'waiting');
  assert.equal(tableOpen(), false);
  assert.equal(play('v:regular', 'sit', { chips: 5000 }).error, 'counting');
  assert.equal(credit('v:regular', 10, 'trop tôt'), false);
  assert.equal(settlePurse('regular', 'reg'), 'p:reg');

  const open = await downstairs();
  const waiting = await moves(open, { move: 'sit', chips: 5000 });
  assert.deepEqual([waiting.status, waiting.error], [503, 'counting']);

  await redis.start();
  await until(() => status().state === 'active', 8000);
  assert.equal(play('v:regular', 'sit', { chips: 5000 }).table.chips, 2600);
  assert.equal((await moves(open, { move: 'sit', chips: 40 })).table.chips, 40);
  await until(() => JSON.parse(redis.data.get('sr:purse') ?? '{"owners":[]}').owners.length === 2);
});
