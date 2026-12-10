// The motorbike of the expressway (lib/eggs/traffic.js): three catches give
// the motorbike helmet, counted on the server per owner, one per pass of the
// bike at most, and forgotten after ten minutes without a catch.

import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

process.env.LAVALINK_URL = 'http://lavalink.test';
process.env.LAVALINK_PASSWORD = 'secret';
process.env.SECRET = 'a-secret-for-the-tests-0123456789';
delete process.env.ACCESS_CODE;
delete process.env.ADMIN_CODE_HASHES;

const { CATCH_EVERY_MS, CATCHES, FORGET_MS, FOUND_LINE, HELMET, LINES, press, resetTraffic } = await import('../lib/eggs/traffic.js');
const { POST: pressRoute } = await import('../api/egg.js');
const { eggOf, resetEggs } = await import('../lib/eggs.js');
const { EGGS: PAGE_EGGS } = await import('../public/eggs.js');
const { WON_ITEMS } = await import('../public/won.js');
const { resetPeople, setMode } = await import('../lib/people.js');
const { grant, has, itemOf, owns, resetWardrobe } = await import('../lib/wardrobe.js');
const { journalOf, resetRoom } = await import('../lib/room.js');

const finder = (name, more = {}) => ({ visitorId: name, personId: null, owner: `v:${name}`, admin: false, guest: false, ...more });
const PASS = 25_000;
const dice = (value) => () => value;

/** Catches the bike `times` times for `who`, a pass apart from `from` on, and gives the last answer. */
function catches(who, times, from = 0) {
  let told;
  for (let i = 0; i < times; i += 1) told = press({ finder: who, now: from + i * PASS, random: dice(0) });
  return told;
}

beforeEach(() => {
  resetEggs();
  resetRoom();
  resetPeople();
  resetWardrobe();
  resetTraffic();
});

test('the bike is an egg on both sides, and its helmet an item of the wardrobe drawn in both styles', () => {
  assert.equal(eggOf('traffic').press, press);
  assert.ok(PAGE_EGGS.some((egg) => egg.id === 'traffic'));
  assert.deepEqual(itemOf(HELMET), { id: 'extra-helmet', list: 'extra', n: 324, name: 'Casque de moto', rare: false });
  const helmet = WON_ITEMS.find((item) => item.id === HELMET);
  assert.ok(helmet.shape.includes('helmet-visor'));
  assert.ok(helmet.pixels.rows.every((row) => row.length === 12));
  assert.equal(CATCHES, 3);
  assert.equal(CATCH_EVERY_MS, 10_000);
  assert.equal(FORGET_MS, 600_000);
  assert.ok(LINES.length >= 5);
});

test('each catch is answered with a honk and a line, and the third hands the helmet out', () => {
  const anne = finder('anne');
  assert.deepEqual(press({ finder: anne, now: 0, random: dice(0) }), { honk: true, said: LINES[0] });
  assert.deepEqual(press({ finder: anne, now: PASS, random: dice(0.99) }), { honk: true, said: LINES.at(-1) });
  assert.equal(has('v:anne', HELMET), false);
  assert.deepEqual(journalOf(null), []);
  assert.deepEqual(press({ finder: anne, now: 2 * PASS, random: dice(0) }), { honk: true, said: FOUND_LINE, found: HELMET });
  assert.deepEqual(owns('v:anne'), [HELMET]);
  assert.deepEqual(journalOf(null).map((line) => line.text), ['a déniché : Casque de moto']);
});

test('a catch counts only ten seconds after the last one that did: one per pass', () => {
  const anne = finder('anne');
  assert.equal(press({ finder: anne, now: 0, random: dice(0) }).honk, true);
  // Clicks on the same bike, or a press too soon: nothing, and the wait does not start again.
  for (const now of [200, 3_000, 9_999]) assert.deepEqual(press({ finder: anne, now, random: dice(0) }), {});
  assert.equal(press({ finder: anne, now: 10_000, random: dice(0) }).honk, true);
  assert.deepEqual(press({ finder: anne, now: 15_000, random: dice(0) }), {});
  assert.deepEqual(press({ finder: anne, now: 20_000, random: dice(0) }), { honk: true, said: FOUND_LINE, found: HELMET });
});

test('a count is forgotten after ten minutes without a catch', () => {
  const anne = finder('anne');
  catches(anne, 2);
  // Ten minutes after the second catch: the next is a first one again.
  assert.equal(press({ finder: anne, now: PASS + FORGET_MS, random: dice(0) }).found, undefined);
  assert.equal(press({ finder: anne, now: 2 * PASS + FORGET_MS, random: dice(0) }).found, undefined);
  assert.equal(has('v:anne', HELMET), false);
  assert.equal(press({ finder: anne, now: 3 * PASS + FORGET_MS, random: dice(0) }).found, HELMET);
  // Just under ten minutes between catches keeps the count.
  const bob = finder('bob');
  catches(bob, 1);
  press({ finder: bob, now: FORGET_MS - 1, random: dice(0) });
  assert.equal(press({ finder: bob, now: 2 * (FORGET_MS - 1), random: dice(0) }).found, HELMET);
});

test('each owner has a count of their own, and the page’s word is not taken', () => {
  catches(finder('anne'), 2);
  assert.equal(press({ finder: finder('bob'), body: { count: 3, caught: true }, now: 2 * PASS, random: dice(0) }).found, undefined);
  assert.equal(press({ finder: finder('anne'), now: 2 * PASS, random: dice(0) }).found, HELMET);
  assert.equal(has('v:bob', HELMET), false);
});

test('someone who owns the helmet gets the honk and a line, and nothing is counted', () => {
  grant('v:anne', HELMET, 0);
  for (let i = 0; i < 5; i += 1) assert.deepEqual(press({ finder: finder('anne'), now: i * 1000, random: dice(0) }), { honk: true, said: LINES[0] });
  assert.deepEqual(owns('v:anne'), [HELMET]);
  assert.deepEqual(journalOf(null), []);
});

test('nothing for a guest, nor for a request without a visitor, and the route refuses guests', async () => {
  assert.deepEqual(press({ finder: finder('gus', { guest: true }), now: 0, random: dice(0) }), {});
  assert.deepEqual(press({ finder: { visitorId: null, owner: null }, now: 0 }), {});
  assert.deepEqual(press({ finder: null, now: 0 }), {});
  // The guest's catches were not counted.
  catches(finder('gus'), 2, PASS);
  assert.equal(has('v:gus', HELMET), false);

  setMode('invite');
  const res = await pressRoute(
    new Request('http://localhost/api/egg', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.9.0.3' },
      body: JSON.stringify({ egg: 'traffic' }),
    }),
  );
  assert.equal(res.status, 403);
  assert.equal((await res.json()).error, 'guest');
});
