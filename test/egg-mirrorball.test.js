// The mirror ball of the game hall (lib/eggs/mirrorball.js): the server counts
// the presses of each owner, forgets them after ten minutes without one, takes
// two presses too close for one, and hands out the colour Disco at the tenth.

import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

process.env.LAVALINK_URL = 'http://lavalink.test';
process.env.LAVALINK_PASSWORD = 'secret';
process.env.SECRET = 'a-secret-for-the-tests-0123456789';
delete process.env.ACCESS_CODE;
delete process.env.ADMIN_CODE_HASHES;

const { BOUNCE_MS, COLOR, FORGET_MS, PRESSES, press, resetMirrorball } = await import('../lib/eggs/mirrorball.js');
const { POST: pressRoute } = await import('../api/egg.js');
const { eggOf, resetEggs } = await import('../lib/eggs.js');
const { EGGS: PAGE_EGGS } = await import('../public/eggs.js');
const { WON_ITEMS } = await import('../public/won.js');
const { resetPeople, setMode } = await import('../lib/people.js');
const { grant, has, itemOf, owns, resetWardrobe } = await import('../lib/wardrobe.js');
const { journalOf, resetRoom } = await import('../lib/room.js');

const finder = (name, more = {}) => ({ visitorId: name, personId: null, owner: `v:${name}`, admin: false, guest: false, ...more });
const GAP = 1_000;

/** Presses `count` times for `who`, a second apart from `from` on, and gives the last answer. */
function presses(who, count, from = 0) {
  let told;
  for (let i = 0; i < count; i += 1) told = press({ finder: who, now: from + i * GAP });
  return told;
}

beforeEach(() => {
  resetEggs();
  resetRoom();
  resetPeople();
  resetWardrobe();
  resetMirrorball();
});

test('the ball is an egg on both sides, and its colour is a rare animated one of the wardrobe', () => {
  assert.equal(eggOf('mirrorball').press, press);
  assert.ok(PAGE_EGGS.some((egg) => egg.id === 'mirrorball'));
  assert.deepEqual(itemOf(COLOR), { id: 'color-disco', list: 'color', n: 320, name: 'Disco', rare: true });
  assert.equal(WON_ITEMS.find((item) => item.id === COLOR).effect, 'disco');
  assert.equal(PRESSES, 10);
  assert.equal(FORGET_MS, 600_000);
  assert.equal(BOUNCE_MS, 250);
});

test('each press counts, and the tenth hands the colour out, says so in the journal and starts over', () => {
  const anne = finder('anne');
  for (let i = 1; i < PRESSES; i += 1) assert.deepEqual(press({ finder: anne, now: i * GAP }), { count: i });
  assert.equal(has('v:anne', COLOR), false);
  assert.deepEqual(journalOf(null), []);
  assert.deepEqual(press({ finder: anne, now: PRESSES * GAP }), { count: 10, found: COLOR });
  assert.equal(has('v:anne', COLOR), true);
  assert.deepEqual(journalOf(null).map((line) => line.text), ['a déniché : Disco (rare)']);
});

test('two presses closer than 250 ms are one', () => {
  const anne = finder('anne');
  assert.deepEqual(press({ finder: anne, now: 1_000 }), { count: 1 });
  assert.deepEqual(press({ finder: anne, now: 1_100 }), { count: 1, counted: false });
  assert.deepEqual(press({ finder: anne, now: 1_249 }), { count: 1, counted: false });
  assert.deepEqual(press({ finder: anne, now: 1_250 }), { count: 2 });
  // A burst of clicks is one press every 250 ms at most: ten fast clicks are not ten presses.
  for (let t = 1_300; t < 1_500; t += 50) press({ finder: anne, now: t });
  assert.deepEqual(press({ finder: anne, now: 1_500 }), { count: 3 });
});

test('a count is forgotten after ten minutes without a press', () => {
  const anne = finder('anne');
  assert.deepEqual(presses(anne, 9), { count: 9 });
  const last = 8 * GAP;
  assert.deepEqual(press({ finder: anne, now: last + FORGET_MS }), { count: 1 });
  assert.deepEqual(presses(anne, 8, last + FORGET_MS + GAP), { count: 9 });
  // Just under ten minutes, it holds.
  assert.deepEqual(press({ finder: anne, now: last + FORGET_MS + 8 * GAP + FORGET_MS - 1 }), { count: 10, found: COLOR });
});

test('each owner has a count of their own', () => {
  presses(finder('anne'), 9);
  assert.deepEqual(press({ finder: finder('bob'), now: 9_500 }), { count: 1 });
  assert.deepEqual(press({ finder: finder('anne'), now: 9_500 }), { count: 10, found: COLOR });
  assert.equal(has('v:bob', COLOR), false);
});

test('someone who owns the colour gets the answer of the ball, and nothing is counted', () => {
  grant('v:anne', COLOR, 0);
  for (let i = 0; i < 12; i += 1) assert.deepEqual(press({ finder: finder('anne'), now: i * GAP }), { owned: true });
  assert.deepEqual(owns('v:anne'), [COLOR]);
  assert.deepEqual(journalOf(null), []);
});

test('nothing for a guest, nor for a request without a visitor, and the route refuses guests', async () => {
  assert.deepEqual(press({ finder: finder('gus', { guest: true }), now: 0 }), {});
  assert.deepEqual(press({ finder: { visitorId: null, owner: null }, now: 0 }), {});
  assert.deepEqual(press({ finder: null, now: 0 }), {});
  // The guest's presses were not counted: once let in, they start at one.
  assert.deepEqual(press({ finder: finder('gus'), now: 1_000 }), { count: 1 });

  setMode('invite');
  const res = await pressRoute(
    new Request('http://localhost/api/egg', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.9.0.2' },
      body: JSON.stringify({ egg: 'mirrorball' }),
    }),
  );
  assert.equal(res.status, 403);
  assert.equal((await res.json()).error, 'guest');
});
