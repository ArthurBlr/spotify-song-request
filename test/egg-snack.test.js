// The snack stand of the drive-in (lib/eggs/snack.js): one order per owner
// every minute, and what it brings on the server's dice: a dish, mostly, the
// dark glasses left on the counter now and then, and once in a long while a
// box of popcorn to wear. The dice and the time are given here.

import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

process.env.LAVALINK_URL = 'http://lavalink.test';
process.env.LAVALINK_PASSWORD = 'secret';
process.env.SECRET = 'a-secret-for-the-tests-0123456789';
process.env.COOLDOWN_SECONDS = '0';
delete process.env.ACCESS_CODE;
delete process.env.ADMIN_CODE_HASHES;

const snack = await import('../lib/eggs/snack.js');
const { POST: route } = await import('../api/egg.js');
const { eggOf, resetEggs } = await import('../lib/eggs.js');
const { EGGS: PAGE_EGGS } = await import('../public/eggs.js');
const { resetPeople, setMode } = await import('../lib/people.js');
const { journalOf, resetRoom } = await import('../lib/room.js');
const { grant, has, itemOf, resetWardrobe } = await import('../lib/wardrobe.js');
const { bless } = await import('../lib/luck.js');

const { CHANCES, DISHES, ITEMS, ORDER_EVERY_MS, press, resetSnack } = snack;
const finder = (name, more = {}) => ({ visitorId: name, personId: null, owner: `v:${name}`, admin: false, guest: false, ...more });
/** A random that gives `values` in turn. */
const dice = (...values) => () => values.shift() ?? 0.5;
// Values of the first die: the glasses, the popcorn, a dish (CHANCES are drawn in their order).
const SHADES = 0.01;
const POPCORN = CHANCES.shades + 0.01;
const DISH = 0.9;
const order = (who, now, ...values) => press({ finder: who, now, random: dice(...values) });

beforeEach(() => {
  resetEggs();
  resetRoom();
  resetPeople();
  resetWardrobe();
  resetSnack();
});

test('the stand is an egg on both sides, the popcorn a rare accessory, the glasses one that waited to be handed out', () => {
  assert.equal(eggOf('snack').press, press);
  assert.ok(PAGE_EGGS.some((egg) => egg.id === 'snack'));
  assert.deepEqual(itemOf(ITEMS.popcorn), { id: 'extra-popcorn', list: 'extra', n: 321, name: 'Cornet de pop-corn', rare: true });
  assert.deepEqual(itemOf(ITEMS.shades), { id: 'extra-shades', list: 'extra', n: 2, name: 'Lunettes noires', rare: false });
  assert.deepEqual(CHANCES, { shades: 0.12, popcorn: 0.03 });
  assert.equal(ORDER_EVERY_MS, 60_000);
});

test('mostly a dish, each with its own line and its own drawing', () => {
  assert.ok(DISHES.length >= 10);
  assert.equal(new Set(DISHES.map((one) => one.said)).size, DISHES.length);
  assert.equal(new Set(DISHES.map((one) => one.dish)).size, DISHES.length);
  DISHES.forEach(({ dish, said }, i) => {
    resetSnack();
    assert.deepEqual(order(finder('anne'), 0, DISH, (i + 0.5) / DISHES.length), { outcome: 'served', dish, said });
  });
  resetSnack();
  assert.equal(order(finder('anne'), 0, DISH, 0.99999).dish, DISHES.at(-1).dish);
  assert.equal(has('v:anne', ITEMS.shades), false);
  assert.deepEqual(journalOf(null), []);
});

test('one order per owner a minute: meanwhile the fryer heats, with the seconds left', () => {
  const anne = finder('anne');
  order(anne, 1_000, DISH);
  assert.deepEqual(order(anne, 1_001, POPCORN), { outcome: 'wait', seconds: 60 });
  assert.deepEqual(order(anne, 60_999, POPCORN), { outcome: 'wait', seconds: 1 });
  // Someone else is not kept waiting.
  assert.equal(order(finder('bob'), 2_000, DISH).outcome, 'served');
  assert.equal(order(anne, 61_000, DISH).outcome, 'served');
  assert.equal(has('v:anne', ITEMS.popcorn), false);
});

test('now and then the glasses left on the counter; someone who has them gets a line instead', () => {
  const anne = finder('anne');
  assert.deepEqual(order(anne, 0, SHADES), { outcome: 'shades', found: 'extra-shades' });
  assert.equal(has('v:anne', 'extra-shades'), true);
  assert.deepEqual(journalOf(null).map((line) => line.text), ['a déniché : Lunettes noires']);
  assert.deepEqual(order(anne, ORDER_EVERY_MS, SHADES), { outcome: 'spare', item: 'shades' });
  assert.equal(journalOf(null).length, 1);
});

test('once in a long while the box of popcorn; someone who has it gets a line instead', () => {
  const anne = finder('anne');
  assert.deepEqual(order(anne, 0, POPCORN), { outcome: 'popcorn', found: 'extra-popcorn' });
  assert.deepEqual(journalOf(null).map((line) => line.text), ['a déniché : Cornet de pop-corn (rare)']);
  assert.deepEqual(order(anne, ORDER_EVERY_MS, POPCORN), { outcome: 'spare', item: 'popcorn' });
  grant('v:bob', ITEMS.popcorn, 0);
  assert.deepEqual(order(finder('bob'), 0, POPCORN), { outcome: 'spare', item: 'popcorn' });
  assert.equal(journalOf(null).length, 1);
});

test('nothing for a guest, nor for a request without a visitor', async () => {
  assert.deepEqual(order(finder('gus', { guest: true }), 0, POPCORN), {});
  assert.deepEqual(press({ finder: { visitorId: null, owner: null }, now: 0, random: dice(POPCORN) }), {});
  assert.equal(has('v:gus', ITEMS.popcorn), false);

  setMode('invite');
  const res = await route(
    new Request('http://localhost/api/egg', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.9.0.4' },
      body: JSON.stringify({ egg: 'snack' }),
    }),
  );
  assert.equal(res.status, 403);
  assert.equal((await res.json()).error, 'guest');
  assert.deepEqual(journalOf(null), []);
});

test('luck doubles the chances of both items, for whoever made an offering only', () => {
  bless('v:anne', 0);
  assert.equal(order(finder('anne'), 0, 0.2).outcome, 'shades');
  assert.equal(order(finder('bob'), 0, 0.2).outcome, 'served');
  assert.equal(order(finder('anne'), ORDER_EVERY_MS, 0.27).outcome, 'popcorn');
  assert.equal(order(finder('carl'), 0, 0.27).outcome, 'served');
});
