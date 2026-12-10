// The snow cannon by the slopes (lib/eggs/cannon.js): one shot per owner
// every thirty seconds, and what it does on the server's dice: a faceful of
// snow, buried as a snowman for a while, or now and then a bobble hat. The
// dice and the time are given here.

import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

process.env.LAVALINK_URL = 'http://lavalink.test';
process.env.LAVALINK_PASSWORD = 'secret';
process.env.SECRET = 'a-secret-for-the-tests-0123456789';
process.env.COOLDOWN_SECONDS = '0';
delete process.env.ACCESS_CODE;
delete process.env.ADMIN_CODE_HASHES;

const cannon = await import('../lib/eggs/cannon.js');
const { POST: pressRoute } = await import('../api/egg.js');
const { eggOf, resetEggs } = await import('../lib/eggs.js');
const { EGGS: PAGE_EGGS } = await import('../public/eggs.js');
const { mishapKind } = await import('../public/mishaps.js');
const { mishapOf, resetMishaps, stuckFor } = await import('../lib/mishaps.js');
const { resetPeople, setMode } = await import('../lib/people.js');
const { journalOf, resetRoom } = await import('../lib/room.js');
const { has, itemOf, resetWardrobe } = await import('../lib/wardrobe.js');
const { bless } = await import('../lib/luck.js');

const { CHANCES, FACEFULS, HAT, PRESS_EVERY_MS, SNOWMAN_MS, press, resetCannon } = cannon;
const finder = (name, more = {}) => ({ visitorId: name, personId: null, owner: `v:${name}`, admin: false, guest: false, ...more });
/** A random that gives `values` in turn. */
const dice = (...values) => () => values.shift() ?? 0.5;
// Values of the first die: the hat, buried, and a faceful (CHANCES are drawn in their order).
const BOBBLE = 0.01;
const SNOWMAN = CHANCES.bobble + 0.01;
const FACEFUL = 0.9;

beforeEach(() => {
  resetEggs();
  resetRoom();
  resetPeople();
  resetMishaps();
  resetWardrobe();
  resetCannon();
});

test('the cannon is an egg on both sides, the hat a rare accessory, and buried a mishap that keeps one still', () => {
  assert.equal(eggOf('cannon').press, press);
  assert.ok(PAGE_EGGS.some((egg) => egg.id === 'cannon'));
  assert.deepEqual(itemOf(HAT), { id: 'extra-bobble', list: 'extra', n: 322, name: 'Bonnet à pompon', rare: true });
  assert.equal(mishapKind('snowman').stuck, true);
  assert.deepEqual(CHANCES, { bobble: 0.05, snowman: 0.25 });
  assert.equal(PRESS_EVERY_MS, 30_000);
  assert.equal(SNOWMAN_MS, 120_000);
});

test('mostly a faceful of snow, each with its own line', () => {
  assert.ok(FACEFULS.length >= 6);
  assert.equal(new Set(FACEFULS).size, FACEFULS.length);
  FACEFULS.forEach((said, i) => {
    resetCannon();
    assert.deepEqual(press({ finder: finder('anne'), now: 0, random: dice(FACEFUL, (i + 0.5) / FACEFULS.length) }), { outcome: 'snow', said });
  });
  resetCannon();
  assert.equal(press({ finder: finder('anne'), now: 0, random: dice(FACEFUL, 0.9999) }).said, FACEFULS.at(-1));
  assert.equal(mishapOf('anne', 1), null);
  assert.deepEqual(journalOf(null), []);
});

test('one shot per owner every thirty seconds: meanwhile it builds its pressure, with the seconds left', () => {
  const anne = finder('anne');
  press({ finder: anne, now: 1_000, random: dice(FACEFUL) });
  assert.deepEqual(press({ finder: anne, now: 1_001, random: dice(BOBBLE) }), { outcome: 'pressure', seconds: 30 });
  assert.deepEqual(press({ finder: anne, now: 30_999, random: dice(BOBBLE) }), { outcome: 'pressure', seconds: 1 });
  // Someone else is not kept waiting.
  assert.equal(press({ finder: finder('bob'), now: 2_000, random: dice(FACEFUL) }).outcome, 'snow');
  assert.equal(press({ finder: anne, now: 31_000, random: dice(FACEFUL) }).outcome, 'snow');
  assert.equal(has('v:anne', HAT), false);
});

test('buried: the presser is a snowman for two minutes, for everyone, with one line, and may not fire meanwhile', () => {
  const anne = finder('anne');
  const now = Date.now();
  assert.deepEqual(press({ finder: anne, now, random: dice(SNOWMAN) }), { outcome: 'snowman', seconds: 120 });
  assert.deepEqual(mishapOf('anne', now + 1), { kind: 'snowman', at: now, until: now + SNOWMAN_MS, stuck: true });
  assert.match(stuckFor('anne', now + 1).why, /neige/);
  assert.deepEqual(journalOf(null).map((line) => line.text), ['a fini en bonhomme de neige']);
  // Refused while it lasts, even once the wait is over; after it, the cannon fires again.
  assert.deepEqual(press({ finder: anne, now: now + 60_000, random: dice(BOBBLE) }), { outcome: 'buried', seconds: 60 });
  assert.equal(press({ finder: anne, now: now + SNOWMAN_MS, random: dice(FACEFUL) }).outcome, 'snow');
  assert.equal(journalOf(null).length, 1);
});

test('now and then a bobble hat lands on the presser; someone who has it sees a second one fly off', () => {
  const anne = finder('anne');
  assert.deepEqual(press({ finder: anne, now: 0, random: dice(BOBBLE) }), { outcome: 'bobble', found: 'extra-bobble' });
  assert.equal(has('v:anne', HAT), true);
  assert.deepEqual(journalOf(null).map((line) => line.text), ['a déniché : Bonnet à pompon (rare)']);
  assert.deepEqual(press({ finder: anne, now: PRESS_EVERY_MS, random: dice(BOBBLE) }), { outcome: 'spare' });
  assert.equal(journalOf(null).length, 1);
});

test('nothing for a guest, nor for a request without a visitor', async () => {
  assert.deepEqual(press({ finder: finder('gus', { guest: true }), now: 0, random: dice(BOBBLE) }), {});
  assert.deepEqual(press({ finder: { visitorId: null, owner: null }, now: 0, random: dice(SNOWMAN) }), {});
  assert.equal(has('v:gus', HAT), false);
  assert.equal(mishapOf('gus', 1), null);

  setMode('invite');
  const res = await pressRoute(
    new Request('http://localhost/api/egg', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.9.0.2' },
      body: JSON.stringify({ egg: 'cannon' }),
    }),
  );
  assert.equal(res.status, 403);
  assert.equal((await res.json()).error, 'guest');
  assert.deepEqual(journalOf(null), []);
});

test('luck doubles the chance of the hat, never that of the snowman, for whoever made an offering only', () => {
  bless('v:anne', 0);
  assert.deepEqual(press({ finder: finder('anne'), now: 0, random: dice(0.07) }), { outcome: 'bobble', found: HAT });
  assert.equal(press({ finder: finder('bob'), now: 0, random: dice(0.07) }).outcome, 'snowman');
  // The snowman keeps its 25 in a hundred: right after the hat's ten, for the lucky one.
  resetMishaps();
  assert.equal(press({ finder: finder('anne'), now: PRESS_EVERY_MS, random: dice(0.34) }).outcome, 'snowman');
  assert.equal(press({ finder: finder('carl'), now: 0, random: dice(0.34) }).outcome, 'snow');
});
