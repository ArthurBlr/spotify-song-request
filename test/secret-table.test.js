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
import { DECKS, LOAN, MAX_BET, RANKS, STAKE, SUITS } from '../public/blackjack.js';
import { resetEvents } from '../lib/events.js';
import { resetLineup } from '../lib/lineup.js';
import { resetPeople, setMode } from '../lib/people.js';
import { resetRoom } from '../lib/room.js';
import { hashOf, resetSecret } from '../lib/secret.js';
import {
  chipsOf,
  credit,
  debit,
  dumpPurse,
  holdsPurse,
  leaveSeat,
  LOAN_EVERY_MS,
  look,
  MOVES_KEPT,
  movesOf,
  OWNERS_MAX,
  play,
  resetPurse,
  restorePurse,
  SEAT_MS,
  SEATS_SHOWN,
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

// --- The others at the table ---------------------------------------------------------------

test('a seat is held while the page looks: the others see the hand of its game, never the dealer’s', () => {
  resetPurse({ random: stacked(hand(['10♠', '6♠'], ['9♥', '7♦'], '4♣', '10♣')) });
  const [ann, ben] = ['v:ann', 'p:ben'];
  const now = 1_000_000;
  // No seat before sitting down.
  assert.equal(takeSeat('a1', ann, now), false);
  for (const one of [ann, ben]) play(one, 'sit', {}, now);
  assert.equal(takeSeat('a1', ann, now), true);
  assert.deepEqual(seatsBeside('a1', ann, { now }), []);
  assert.equal(takeSeat('b1', ben, now), true);
  assert.deepEqual(seatsBeside('b1', ben, { now }), [{ visitorId: 'a1', chips: STAKE, phase: 'bet', bet: 0, doubled: false, cards: [], outcome: null, won: 0 }]);

  // Ann plays: Ben sees her cards and her bet, and nothing of the dealer she plays.
  play(ann, 'deal', { bet: 50 }, now);
  play(ann, 'hit', {}, now);
  const [playing] = seatsBeside('b1', ben, { now });
  assert.deepEqual([playing.phase, playing.bet, playing.chips, named(playing.cards)], ['play', 50, STAKE - 50, ['10♠', '6♠', '4♣']]);
  assert.deepEqual(Object.keys(playing).sort(), ['bet', 'cards', 'chips', 'doubled', 'outcome', 'phase', 'visitorId', 'won']);
  assert.doesNotMatch(JSON.stringify(playing), /"rank":"(9|7)"/);
  play(ann, 'stand', {}, now);
  const [done] = seatsBeside('b1', ben, { now });
  assert.deepEqual([done.phase, done.outcome, done.won, done.chips], ['done', 'win', 100, STAKE + 50]);

  // One seat per owner whatever its browsers, none for oneself, and only who may be shown.
  takeSeat('a2', ann, now);
  takeSeat('b2', ben, now);
  assert.deepEqual(seatsBeside('b1', ben, { now }).map((seat) => seat.visitorId), ['a1']);
  assert.deepEqual(seatsBeside('a2', ann, { now }).map((seat) => seat.visitorId), ['b1']);
  assert.deepEqual(seatsBeside('b1', ben, { now, may: (id) => id !== 'a1' }).map((seat) => seat.visitorId), ['a2']);

  // Getting up frees the seat at once; a page that stops looking loses its own after a while.
  leaveSeat('a1');
  assert.deepEqual(seatsBeside('b1', ben, { now }).map((seat) => seat.visitorId), ['a2']);
  takeSeat('b1', ben, now + SEAT_MS - 1);
  assert.deepEqual(seatsBeside('b1', ben, { now: now + SEAT_MS - 1 }).map((seat) => seat.visitorId), ['a2']);
  assert.deepEqual(seatsBeside('b1', ben, { now: now + SEAT_MS }), []);

  // A long table shows its first seats, the longest seated first.
  for (let i = 0; i < SEATS_SHOWN + 2; i += 1) {
    play(`v:more-${i}`, 'sit', {}, now);
    takeSeat(`m${i}`, `v:more-${i}`, now + SEAT_MS + i);
  }
  takeSeat('m0', 'v:more-0', now + SEAT_MS + 50);
  assert.deepEqual(
    seatsBeside('b1', ben, { now: now + SEAT_MS + 50 }).map((seat) => seat.visitorId),
    Array.from({ length: SEATS_SHOWN }, (_, i) => `m${i}`),
  );
});

test('over HTTP the page that has the table open gets the others who are down there, and gets up', async (t) => {
  ticking(t);
  const says = (open, below) => open(answerCook, '/api/secret', { method: 'POST', body: { below } });
  const seats = async (open) => {
    const answer = await open(sitAt, '/api/secret-table?seats=1');
    assert.equal(answer.status, 200);
    return answer;
  };
  const [alice, bob] = [await downstairs(), await downstairs()];
  resetPurse({ random: stacked(hand(['10♠', '6♠'], ['9♥', '7♦'], '2♣', '3♣')) });
  for (const open of [alice, bob]) {
    // The room knows them, their page says it is down there, and they sit down.
    await open(queue, '/api/queue');
    assert.equal((await says(open, true)).below, true);
    await moves(open, { move: 'sit' });
  }
  // A plain look holds no seat and lists nobody.
  assert.equal((await sits(alice)).seats, undefined);
  assert.deepEqual((await seats(bob)).seats, []);

  await moves(alice, { move: 'deal', bet: 100 });
  assert.deepEqual((await seats(alice)).seats.map((seat) => [seat.phase, seat.cards.length]), [['bet', 0]]);
  const told = await seats(bob);
  assert.equal(told.seats.length, 1);
  const [hers] = told.seats;
  assert.deepEqual([hers.phase, hers.bet, hers.chips, named(hers.cards)], ['play', 100, STAKE - 100, ['10♠', '6♠']]);
  assert.match(hers.key, /^[\w-]+$/);
  assert.equal(hers.visitorId, undefined);
  // Neither her dealer's hole card, nor his first one.
  assert.doesNotMatch(JSON.stringify(told.seats), /"rank":"(7|9)"/);
  assert.equal(told.table.phase, 'bet');

  // Back upstairs, she is at no table for those below, though her page still looks.
  await says(alice, false);
  await seats(alice);
  assert.deepEqual((await seats(bob)).seats, []);
  await says(alice, true);
  assert.equal((await seats(bob)).seats.length, 1);

  // She gets up: gone at once, her game as it was.
  const up = await moves(alice, { move: 'up' });
  assert.deepEqual([up.status, up.table.phase, up.seats], [200, 'play', undefined]);
  assert.deepEqual((await seats(bob)).seats, []);
});

test('the room tells a browser the chips it holds, once it has a purse', async (t) => {
  ticking(t);
  const open = await downstairs();
  const room = async () => JSON.parse((await open(queue, '/api/queue')).text);
  assert.equal(holdsPurse('v:nobody'), false);
  assert.equal(Object.hasOwn(await room(), 'chips'), false);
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
