// The claw machine of the game hall (lib/eggs/claw.js): one try every two
// minutes per owner, a near miss most of the time on the server's dice, the
// bear one time in ten, and a second bear left for the next kid.

import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

process.env.LAVALINK_URL = 'http://lavalink.test';
process.env.LAVALINK_PASSWORD = 'secret';
process.env.SECRET = 'a-secret-for-the-tests-0123456789';
delete process.env.ACCESS_CODE;
delete process.env.ADMIN_CODE_HASHES;

const { BEAR, CHANCES, MISSES, SCENES, TRY_EVERY_MS, press, resetClaw } = await import('../lib/eggs/claw.js');
const { POST: pressRoute } = await import('../api/egg.js');
const { eggOf, resetEggs } = await import('../lib/eggs.js');
const { EGGS: PAGE_EGGS } = await import('../public/eggs.js');
const { resetPeople, setMode } = await import('../lib/people.js');
const { has, itemOf, owns, resetWardrobe } = await import('../lib/wardrobe.js');
const { journalOf, resetRoom } = await import('../lib/room.js');
const { bless } = await import('../lib/luck.js');

const finder = (name, more = {}) => ({ visitorId: name, personId: null, owner: `v:${name}`, admin: false, guest: false, ...more });
/** A random that gives `values` in turn. */
const dice = (...values) => () => values.shift() ?? 0.5;
// Values of the first die: the bear, and a near miss.
const WIN = 0.05;
const MISS = 0.5;

beforeEach(() => {
  resetEggs();
  resetRoom();
  resetPeople();
  resetWardrobe();
  resetClaw();
});

test('the claw is an egg on both sides, and hands out the bear of the wardrobe one time in ten', () => {
  assert.equal(eggOf('claw').press, press);
  assert.ok(PAGE_EGGS.some((egg) => egg.id === 'claw'));
  assert.deepEqual(CHANCES, { bear: 0.1 });
  assert.equal(TRY_EVERY_MS, 120_000);
  assert.equal(BEAR, 'body-bear');
  assert.equal(itemOf(BEAR).name, 'Ours');
});

test('a near miss most of the time, each with its own line and a scene the page knows', () => {
  assert.ok(MISSES.length >= 6);
  assert.equal(new Set(MISSES.map((one) => one.said)).size, MISSES.length);
  assert.ok(MISSES.every((one) => SCENES.includes(one.scene) && one.scene !== 'bear'));
  // Every kind of near miss is there: on air, slipping on the way up, just short of the chute, a capsule.
  assert.deepEqual([...new Set(MISSES.map((one) => one.scene))].sort(), ['air', 'capsule', 'late', 'slip']);
  MISSES.forEach((one, i) => {
    resetWardrobe();
    assert.deepEqual(press({ finder: finder('anne'), now: 0, random: dice(MISS, (i + 0.5) / MISSES.length) }), one);
  });
  // The last of the list too, for a die just under 1.
  resetWardrobe();
  assert.deepEqual(press({ finder: finder('anne'), now: 0, random: dice(0.9999, 0.9999) }), MISSES.at(-1));
  assert.deepEqual(owns('v:anne'), []);
  assert.deepEqual(journalOf(null), []);
});

test('one try every two minutes: a press meanwhile gets the time left, and changes nothing', () => {
  assert.equal(press({ finder: finder('anne'), now: 1_000, random: dice(MISS) }).scene !== undefined, true);
  const soon = press({ finder: finder('anne'), now: 21_000, random: dice(WIN) });
  assert.deepEqual(soon, { wait: 100, said: 'La machine avale la pièce et clignote « REVENEZ PLUS TARD ». Encore 1 min 40.' });
  assert.equal(press({ finder: finder('anne'), now: 61_000, random: dice(WIN) }).said.endsWith('Encore 1 min.'), true);
  assert.equal(press({ finder: finder('anne'), now: 120_500, random: dice(WIN) }).said.endsWith('Encore 1 s.'), true);
  assert.equal(has('v:anne', BEAR), false);
  // Someone else may try meanwhile.
  assert.ok(press({ finder: finder('bob'), now: 21_000, random: dice(MISS) }).scene);
  // Two minutes on, the try is played.
  assert.deepEqual(press({ finder: finder('anne'), now: 121_000, random: dice(WIN) }), {
    scene: 'bear',
    said: 'Gagné ! L’ours est à toi. Il ne te quitte plus.',
    found: BEAR,
  });
});

test('the bear is won and the journal says so; a second one is left for the next kid', () => {
  assert.deepEqual(press({ finder: finder('anne'), now: 0, random: dice(WIN) }), {
    scene: 'bear',
    said: 'Gagné ! L’ours est à toi. Il ne te quitte plus.',
    found: BEAR,
  });
  assert.equal(has('v:anne', BEAR), true);
  assert.deepEqual(journalOf(null).map((line) => line.text), ['a déniché : Ours']);
  const again = press({ finder: finder('anne'), now: TRY_EVERY_MS, random: dice(WIN) });
  assert.deepEqual(again, {
    scene: 'bear',
    said: 'Encore un ours ! Tu as déjà le tien : tu laisses celui-ci au prochain gamin.',
    again: true,
  });
  assert.equal(journalOf(null).length, 1);
  assert.deepEqual(owns('v:anne'), [BEAR]);
});

test('nothing for a guest, nor for a request without a visitor, and the route refuses guests', async () => {
  assert.deepEqual(press({ finder: finder('gus', { guest: true }), now: 0, random: dice(WIN) }), {});
  assert.deepEqual(press({ finder: { visitorId: null, owner: null }, now: 0, random: dice(WIN) }), {});
  assert.deepEqual(press({ finder: null, now: 0, random: dice(WIN) }), {});
  assert.deepEqual(owns('v:gus'), []);
  // A guest has no wait started either: once let in, the first try is played.
  assert.ok(press({ finder: finder('gus'), now: 1, random: dice(MISS) }).scene);

  setMode('invite');
  const res = await pressRoute(
    new Request('http://localhost/api/egg', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.9.0.1' },
      body: JSON.stringify({ egg: 'claw' }),
    }),
  );
  assert.equal(res.status, 403);
  assert.equal((await res.json()).error, 'guest');
  assert.deepEqual(journalOf(null), []);
});

test('luck doubles the chance of the bear, for whoever made an offering only', () => {
  bless('v:anne', 0);
  assert.equal(press({ finder: finder('anne'), now: 0, random: dice(0.15) }).found, BEAR);
  assert.equal(press({ finder: finder('bob'), now: 0, random: dice(0.15) }).found, undefined);
  assert.equal(press({ finder: finder('carl'), now: 0, random: dice(0.2) }).found, undefined);
});
