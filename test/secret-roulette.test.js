// The wheel of the back room (lib/secret/roulette.js, lib/secret-roulette.js,
// api/secret-roulette.js): what each bet covers and pays, the bets it refuses,
// a spin and what it does to the purse, and who may spin. The cook asks the
// tests' own question; the handlers are called as the server calls them.

import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';

import { GET as queue } from '../api/queue.js';
import { GET as cook, POST as answerCook } from '../api/secret.js';
import { GET as lookAt, POST as spinAt } from '../api/secret-roulette.js';
import { POST as tableMove } from '../api/secret-table.js';
import { resetAudio } from '../lib/audio.js';
import { resetEvents } from '../lib/events.js';
import { resetLineup } from '../lib/lineup.js';
import { resetPeople } from '../lib/people.js';
import { resetPlaylists } from '../lib/playlists.js';
import { resetRoom } from '../lib/room.js';
import { hashOf as answerHash, resetSecret } from '../lib/secret.js';
import { resetRoulette, spin } from '../lib/secret-roulette.js';
import { chipsOf, credit, resetPurse } from '../lib/secret-table.js';
import { stopStore } from '../lib/store.js';
import { resetWardrobe } from '../lib/wardrobe.js';
import { cleanBets, colorOf, covers, MAX_TOTAL, move, outcome, payoutOf, settle, start, WHEEL } from '../lib/secret/roulette.js';

const ORIGIN = 'https://songs.example';
const CODE = 'sésame 42';
let run = 0;

function call(path, { method = 'GET', headers = {}, body } = {}) {
  return new Request(ORIGIN + path, {
    method,
    headers: {
      host: 'songs.example',
      'x-forwarded-proto': 'https',
      'x-forwarded-host': 'songs.example',
      'x-forwarded-for': `10.9.0.${run % 250}`,
      'x-access-code': encodeURIComponent(CODE),
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function browser(name = 'Anne') {
  const jar = new Map();
  const open = async (handler, path, options = {}) => {
    const cookie = [...jar].map(([key, value]) => `${key}=${value}`).join('; ');
    const avatar = encodeURIComponent(JSON.stringify({ name, style: 0, color: 0, body: 0, extra: 0 }));
    const res = await handler(call(path, { ...options, headers: { 'x-avatar': avatar, ...options.headers, ...(cookie && { cookie }) } }));
    for (const line of res.headers.getSetCookie()) {
      const pair = line.split(';')[0];
      jar.set(pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1));
    }
    return { status: res.status, ...(await res.json()) };
  };
  open.jar = jar;
  return open;
}

async function seen(name) {
  run += 1;
  const open = browser(name);
  await open(queue, '/api/queue');
  return open;
}

async function downstairs(name) {
  const open = await seen(name);
  await open(cook, '/api/secret');
  assert.equal((await open(answerCook, '/api/secret', { method: 'POST', body: { answer: 'test' } })).right, true);
  return open;
}

const ownerOf = (open) => `v:${open.jar.get('sr_id').split('.')[0]}`;
const spinning = (open, bets) => open(spinAt, '/api/secret-roulette', { method: 'POST', body: { bets } });
/** A random draw that stops the ball on `n`. */
const stopsOn = (n) => () => (WHEEL.indexOf(n) + 0.5) / WHEEL.length;

beforeEach(() => {
  run += 1;
  process.env.LAVALINK_URL = 'http://lavalink.test:2333';
  process.env.LAVALINK_PASSWORD = 'lava-pass';
  process.env.ACCESS_CODE = CODE;
  process.env.COOLDOWN_SECONDS = '0';
  delete process.env.SECRET;
  for (const name of ['REDIS_URL', 'REDIS_HOST', 'REDIS_PORT', 'REDIS_USER', 'REDIS_PASSWORD', 'REDIS_DB']) delete process.env[name];
  resetRoom();
  resetLineup();
  resetPlaylists();
  resetAudio();
  resetEvents();
  resetPeople();
  resetWardrobe();
  resetSecret([{ question: 'Test ?', hashes: [answerHash('test')] }]);
  resetPurse();
  resetRoulette();
  globalThis.fetch = async () => new Response('', { status: 404 });
});

afterEach(() => {
  stopStore();
  resetPurse();
  resetRoulette();
});

// --- The rules ---------------------------------------------------------------------------------

test('the wheel holds each number once, half the others red', () => {
  assert.equal(WHEEL.length, 37);
  assert.deepEqual([...WHEEL].sort((a, b) => a - b), Array.from({ length: 37 }, (_, n) => n));
  assert.equal(colorOf(0), 'green');
  assert.equal(WHEEL.filter((n) => colorOf(n) === 'red').length, 18);
  assert.equal(WHEEL.filter((n) => colorOf(n) === 'black').length, 18);
  // Red and black take turns round the wheel.
  for (let i = 1; i < WHEEL.length - 1; i += 1) assert.notEqual(colorOf(WHEEL[i]), colorOf(WHEEL[i + 1]));
});

test('each bet covers its numbers and pays its price', () => {
  const cases = [
    ['n:17', 35, [17]],
    ['n:0', 35, [0]],
    ['red', 1, [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]],
    ['even', 1, Array.from({ length: 18 }, (_, i) => (i + 1) * 2)],
    ['low', 1, Array.from({ length: 18 }, (_, i) => i + 1)],
    ['dozen:2', 2, Array.from({ length: 12 }, (_, i) => i + 13)],
    ['column:1', 2, Array.from({ length: 12 }, (_, i) => i * 3 + 1)],
    ['column:3', 2, Array.from({ length: 12 }, (_, i) => i * 3 + 3)],
  ];
  for (const [on, pays, numbers] of cases) {
    assert.equal(payoutOf(on), pays, on);
    assert.deepEqual(WHEEL.filter((n) => covers(on, n)).sort((a, b) => a - b), numbers, on);
  }
  for (const on of ['odd', 'black', 'high', 'dozen:1', 'column:2']) assert.equal(covers(on, 0), false, on);
});

test('what the wheel does not take', () => {
  for (const on of ['n:37', 'n:-1', 'n:', 'n:1:2', 'dozen:0', 'dozen:4', 'column:9', 'green', 'toString', '__proto__', 17, null]) {
    assert.equal(payoutOf(on), null, String(on));
  }
  assert.equal(cleanBets([]), null);
  assert.equal(cleanBets([{ on: 'red', amount: 15 }]), null);
  assert.equal(cleanBets([{ on: 'red', amount: 0 }]), null);
  assert.equal(cleanBets([{ on: 'red', amount: MAX_TOTAL }, { on: 'black', amount: 10 }]), null);
  assert.equal(cleanBets(Array.from({ length: 41 }, () => ({ on: 'red', amount: 10 }))), null);
  assert.deepEqual(cleanBets([{ on: 'red', amount: 10 }, { on: 'n:7', amount: 20 }, { on: 'red', amount: 30 }]), [
    { on: 'red', amount: 40 },
    { on: 'n:7', amount: 20 },
  ]);
});

test('a spin gives back stake and win of each bet that won', () => {
  const bets = [{ on: 'n:7', amount: 10 }, { on: 'red', amount: 20 }, { on: 'black', amount: 50 }, { on: 'column:1', amount: 30 }];
  assert.deepEqual(settle(bets, 7), {
    won: [
      { on: 'n:7', amount: 10, back: 360 },
      { on: 'red', amount: 20, back: 40 },
      { on: 'column:1', amount: 30, back: 90 },
    ],
    back: 490,
  });
  assert.deepEqual(settle(bets, 0), { won: [], back: 0 });
});

test('a spin is a move of the house: the pocket comes from outside, and the cloth before it is left as it was', () => {
  const before = start();
  assert.equal(outcome(before), null);
  const after = move(before, 'v:anne', { bets: [{ on: 'red', amount: 20 }, { on: 'red', amount: 10 }], pocket: WHEEL.indexOf(7) });
  assert.deepEqual(before, { bets: [], pocket: null, number: null });
  assert.deepEqual(outcome(after), { number: 7, color: 'red', staked: 30, won: [{ on: 'red', amount: 30, back: 60 }], back: 60 });
  assert.throws(() => move(after, 'v:anne', { bets: [{ on: 'red', amount: 10 }], pocket: 0 }), { code: 'game_over' });
  assert.throws(() => move(before, 'v:anne', { bets: [{ on: 'blue', amount: 10 }], pocket: 0 }), { code: 'bad_bet' });
  assert.throws(() => move(before, 'v:anne', { bets: [{ on: 'red', amount: 10 }], pocket: 37 }), { code: 'bad_move' });
});

// --- The spin ----------------------------------------------------------------------------------

test('a spin takes the bets from the purse and pays what won', () => {
  credit('v:anne', 500, 'test');
  resetRoulette({ random: stopsOn(7) });
  const { spin: done } = spin({ visitorId: 'anne' }, [{ on: 'n:7', amount: 10 }, { on: 'black', amount: 100 }]);
  assert.equal(done.number, 7);
  assert.equal(done.color, 'red');
  assert.equal(WHEEL[done.pocket], 7);
  assert.equal(done.staked, 110);
  assert.equal(done.back, 360);
  assert.equal(done.chips, 750);
  assert.equal(chipsOf('v:anne'), 750);
});

test('a spin that comes to more than the purse changes nothing', () => {
  credit('v:anne', 50, 'test');
  const refused = spin({ visitorId: 'anne' }, [{ on: 'red', amount: 60 }]);
  assert.equal(refused.error, 'short');
  assert.match(refused.message, /10 jetons/);
  assert.equal(chipsOf('v:anne'), 50);
  assert.equal(spin({ visitorId: 'anne' }, [{ on: 'blue', amount: 10 }]).error, 'bad_bet');
  assert.equal(chipsOf('v:anne'), 50);
});

test('over many spins, the house keeps about one chip in 37', () => {
  credit('v:anne', 10_000_000, 'test');
  let draw = 0;
  resetRoulette({ random: () => ((draw++ * 0.618034) % 1) });
  const spins = 37 * 400;
  for (let i = 0; i < spins; i += 1) spin({ visitorId: 'anne' }, [{ on: 'red', amount: 10 }, { on: `n:${i % 37}`, amount: 10 }]);
  const lost = 10_000_000 - chipsOf('v:anne');
  const expected = (spins * 20) / 37;
  assert.ok(Math.abs(lost - expected) < expected * 0.5, `${lost} lost, about ${expected} expected`);
});

// --- Who may spin ------------------------------------------------------------------------------

test('only a browser the cook let down may spin', async () => {
  const upstairs = await seen('Bob');
  assert.equal((await upstairs(lookAt, '/api/secret-roulette')).status, 403);
  assert.equal((await spinning(upstairs, [{ on: 'red', amount: 10 }])).status, 403);
});

test('a browser at the table spins with the chips of the table', async () => {
  const open = await downstairs('Anne');
  const sat = await open(tableMove, '/api/secret-table', { method: 'POST', body: { move: 'sit' } });
  const start = sat.table.chips;
  assert.ok(start > 0);
  assert.equal((await open(lookAt, '/api/secret-roulette')).chips, start);

  resetRoulette({ random: stopsOn(0) });
  const lost = await spinning(open, [{ on: 'red', amount: 100 }]);
  assert.equal(lost.status, 200);
  assert.equal(lost.spin.number, 0);
  assert.equal(lost.spin.chips, start - 100);
  assert.equal(chipsOf(ownerOf(open)), start - 100);

  const refused = await spinning(open, [{ on: 'red', amount: start }]);
  assert.equal(refused.status, 409);
  assert.equal(refused.error, 'short');
  assert.equal(refused.chips, start - 100);

  // A few spins a second, no more: the ball has to turn.
  assert.equal((await spinning(open, [{ on: 'n:9', amount: 10 }])).status, 429);
});
