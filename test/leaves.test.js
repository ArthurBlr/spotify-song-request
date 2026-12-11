// The three leaves of the greenhouse (lib/eggs/leaves.js): pressed in any
// order, each once, within ten minutes of each other, they give the body
// 'plant'. The egg is pressed as the route presses it, with the time given.

import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

process.env.LAVALINK_URL = 'http://lavalink.test';
process.env.LAVALINK_PASSWORD = 'secret';
process.env.SECRET = 'a-secret-for-the-tests-0123456789';
delete process.env.ACCESS_CODE;
delete process.env.ADMIN_CODE_HASHES;

const { POST: route } = await import('../api/egg.js');
const { LEAVES, LEAVES_FORGET_MS, press, resetLeaves } = await import('../lib/eggs/leaves.js');
const { resetEggs } = await import('../lib/eggs.js');
const { resetPeople } = await import('../lib/people.js');
const { journalOf, resetRoom } = await import('../lib/room.js');
const { has, owns, resetWardrobe } = await import('../lib/wardrobe.js');
const { WON_ITEMS } = await import('../public/won.js');
const { EGGS: PAGE_EGGS } = await import('../public/eggs.js');

const [LEFT, MIDDLE, RIGHT] = LEAVES;
const MINUTE = 60_000;

/** Who asks, as finderOf tells it, for a visitor without a link. */
const finder = (visitorId, more = {}) => ({ visitorId, personId: null, owner: `v:${visitorId}`, admin: false, guest: false, ...more });
const tap = (who, leaf, now) => press({ finder: who, body: { leaf }, now, random: Math.random });
const found = () => journalOf(null).map((line) => line.text);

beforeEach(() => {
  resetRoom();
  resetPeople();
  resetWardrobe();
  resetEggs();
  resetLeaves();
});

test('the leaves are the spots of the page, and the body they give is drawn in both styles', () => {
  const page = PAGE_EGGS.find((egg) => egg.id === 'leaves');
  const spots = page.spots({ ask: async () => ({}), say() {} });
  assert.deepEqual(spots.map((spot) => spot.id), LEAVES);
  assert.ok(spots.every((spot) => spot.place === 'greenhouse' && typeof spot.onPress === 'function'));
  const plant = WON_ITEMS.find((item) => item.id === 'plant');
  assert.equal(plant.list, 'body');
  assert.equal(plant.n, 302);
  assert.equal(plant.pixels.rows.length, 14);
  assert.ok(plant.pixels.rows.every((row) => row.length === 12));
});

test('the three, in any order, give the plant; the page hears only how many', () => {
  const anne = finder('anne');
  assert.deepEqual(tap(anne, RIGHT, 1_000), { leaves: 1 });
  assert.deepEqual(tap(anne, LEFT, 2_000), { leaves: 2 });
  assert.equal(has(anne.owner, 'plant'), false);
  assert.deepEqual(tap(anne, MIDDLE, 3_000), { leaves: 3, found: 'plant' });
  assert.deepEqual(owns(anne.owner), ['plant']);
  assert.deepEqual(found(), ['a déniché : Pousse']);

  // Another order, someone else: the same.
  const bob = finder('bob');
  for (const [i, leaf] of [MIDDLE, RIGHT, LEFT].entries()) tap(bob, leaf, 4_000 + i);
  assert.equal(has(bob.owner, 'plant'), true);
});

test('a leaf pressed again changes nothing', () => {
  const anne = finder('anne');
  assert.deepEqual(tap(anne, LEFT, 1_000), { leaves: 1 });
  assert.deepEqual(tap(anne, LEFT, 2_000), { leaves: 1 });
  assert.deepEqual(tap(anne, LEFT, 3_000), { leaves: 1 });
  assert.deepEqual(tap(anne, MIDDLE, 4_000), { leaves: 2 });
  assert.deepEqual(tap(anne, MIDDLE, 5_000), { leaves: 2 });
  assert.equal(has(anne.owner, 'plant'), false);
  assert.deepEqual(tap(anne, RIGHT, 6_000), { leaves: 3, found: 'plant' });
});

test('the leaves are forgotten ten minutes after the last press', () => {
  const anne = finder('anne');
  tap(anne, LEFT, 0);
  tap(anne, MIDDLE, 9 * MINUTE);
  // Each press keeps the others: nine minutes after the last one, they are all there.
  assert.deepEqual(tap(anne, RIGHT, 18 * MINUTE), { leaves: 3, found: 'plant' });

  const bob = finder('bob');
  tap(bob, LEFT, 0);
  tap(bob, MIDDLE, MINUTE);
  assert.deepEqual(tap(bob, RIGHT, MINUTE + LEAVES_FORGET_MS), { leaves: 1 });
  assert.deepEqual(tap(bob, LEFT, MINUTE + LEAVES_FORGET_MS + 1), { leaves: 2 });
  assert.equal(has(bob.owner, 'plant'), false);
});

test('a leaf that is not one of the three counts for nothing', () => {
  const anne = finder('anne');
  for (const leaf of ['shoot-elsewhere', '', null, 3, ['shoot-left'], { leaf: LEFT }]) assert.deepEqual(tap(anne, leaf, 1_000), {});
  assert.deepEqual(press({ finder: anne, body: null, now: 1_000 }), {});
  assert.deepEqual(tap(anne, LEFT, 2_000), { leaves: 1 });
});

test('found once: the three again say so, and nothing more is handed out', () => {
  const anne = finder('anne');
  for (const leaf of LEAVES) tap(anne, leaf, 1_000);
  assert.deepEqual(tap(anne, LEFT, 2_000), { leaves: 1 });
  assert.deepEqual(tap(anne, MIDDLE, 3_000), { leaves: 2 });
  assert.deepEqual(tap(anne, RIGHT, 4_000), { leaves: 3 });
  assert.deepEqual(owns(anne.owner), ['plant']);
  assert.deepEqual(found(), ['a déniché : Pousse']);
});

test('nothing for a guest, nor for a request without a visitor', () => {
  const gus = finder('gus', { guest: true });
  for (const leaf of LEAVES) assert.deepEqual(tap(gus, leaf, 1_000), {});
  assert.equal(has(gus.owner, 'plant'), false);
  const nobody = { visitorId: null, personId: null, owner: null, guest: false };
  for (const leaf of LEAVES) assert.deepEqual(tap(nobody, leaf, 1_000), {});
  assert.deepEqual(found(), []);
});

test('through the route, a browser keeps its leaves by its cookie', async () => {
  let cookie = '';
  const call = async (leaf) => {
    const res = await route(
      new Request('http://localhost/api/egg', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.9.1.1', ...(cookie && { cookie }) },
        body: JSON.stringify({ egg: 'leaves', leaf }),
      }),
    );
    const sent = res.headers.get('set-cookie');
    if (sent) cookie = sent.split(';')[0];
    assert.equal(res.status, 200);
    return res.json();
  };
  assert.deepEqual(await call(LEFT), { leaves: 1 });
  assert.deepEqual(await call(LEFT), { leaves: 1 });
  assert.deepEqual(await call(RIGHT), { leaves: 2 });
  assert.deepEqual(await call(MIDDLE), { leaves: 3, found: 'plant' });
  assert.deepEqual(found(), ['a déniché : Pousse']);
});
