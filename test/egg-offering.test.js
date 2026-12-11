// The censer of the temple (lib/eggs/offering.js) and the luck it brings
// (lib/luck.js): an offering is paid from the purse, never twice while luck
// holds; luck is kept as a mark, so it outlives a restart; its sign shows
// over the avatar under any mishap, and comes back after a restart at the
// next press of an egg. The purse, the dice and the time are given here.

import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';

process.env.LAVALINK_URL = 'http://lavalink.test';
process.env.LAVALINK_PASSWORD = 'secret';
process.env.SECRET = 'a-secret-for-the-tests-0123456789';
delete process.env.ACCESS_CODE;
delete process.env.ADMIN_CODE_HASHES;

const offering = await import('../lib/eggs/offering.js');
const { OFFERING, SHORT_LINE, press, usePurse } = offering;
const { FACTOR, LUCK_MS, MARK, SIGN, bless, kinder, luckLeft, luckOf, showLuck } = await import('../lib/luck.js');
const { POST: pressRoute } = await import('../api/egg.js');
const { eggOf, resetEggs } = await import('../lib/eggs.js');
const { EGGS: PAGE_EGGS } = await import('../public/eggs.js');
const { mishapKind } = await import('../public/mishaps.js');
const { afflict, mishapOf, resetMishaps, signOf, stuckFor } = await import('../lib/mishaps.js');
const { resetPeople, setMode } = await import('../lib/people.js');
const { journalOf, resetRoom } = await import('../lib/room.js');
const { dumpWardrobe, finderOf, markOf, resetWardrobe, restoreWardrobe } = await import('../lib/wardrobe.js');

const finder = (name, more = {}) => ({ visitorId: name, personId: null, owner: `v:${name}`, admin: false, guest: false, ...more });
const MINUTE = 60_000;

// A purse of chips per owner, that refuses as the real one does when short or not back yet.
let chips;
let back;
let taken;
beforeEach(() => {
  chips = new Map();
  back = true;
  taken = [];
  usePurse({
    settlePurse: (visitorId, personId) => (personId ? `p:${personId}` : `v:${visitorId}`),
    debit: (owner, amount, why) => {
      if (!back || (chips.get(owner) ?? 0) < amount) return false;
      chips.set(owner, chips.get(owner) - amount);
      taken.push({ owner, amount, why });
      return true;
    },
  });
  resetEggs();
  resetRoom();
  resetPeople();
  resetMishaps();
  resetWardrobe();
});
afterEach(() => usePurse());

test('the censer is an egg on both sides, an offering costs 500 chips, and luck is twice as kind for ten minutes', () => {
  assert.equal(eggOf('offering').press, press);
  assert.ok(PAGE_EGGS.some((egg) => egg.id === 'offering'));
  assert.equal(OFFERING, 500);
  assert.equal(LUCK_MS, 10 * MINUTE);
  assert.equal(FACTOR, 2);
  assert.equal(MARK, 'luck-until');
  assert.deepEqual(mishapKind(SIGN), { kind: 'blessed', stuck: false, sign: true });
  assert.equal(SHORT_LINE, 'Il te faudrait 500 jetons pour une offrande.');
});

test('kinder multiplies the chances of the items named, each 1 at most, and leaves the others', () => {
  const chances = { hat: 0.1, shard: 0.3, cap: 0.7 };
  assert.deepEqual(kinder(chances, ['hat', 'cap'], 2), { hat: 0.2, shard: 0.3, cap: 1 });
  assert.deepEqual(kinder(chances, ['hat'], 1), chances);
  assert.deepEqual(chances, { hat: 0.1, shard: 0.3, cap: 0.7 });
});

test('someone short of chips, or a press while the purses are not back, gets a line and nothing else', () => {
  chips.set('v:anne', OFFERING - 1);
  assert.deepEqual(press({ finder: finder('anne'), now: 1_000 }), { outcome: 'short', said: SHORT_LINE });
  chips.set('v:anne', OFFERING);
  back = false;
  assert.deepEqual(press({ finder: finder('anne'), now: 2_000 }), { outcome: 'short', said: SHORT_LINE });
  assert.equal(chips.get('v:anne'), OFFERING);
  assert.equal(luckOf('v:anne', 2_000), 1);
  assert.equal(mishapOf('anne', 2_000), null);
  assert.deepEqual(journalOf(null), []);
});

test('a paid offering takes 500 chips, brings luck for ten minutes, a sign over the avatar and a line in the journal', () => {
  const now = 1_000_000;
  chips.set('v:anne', 1_200);
  assert.deepEqual(press({ finder: finder('anne'), now }), { outcome: 'blessed', minutes: 10 });
  assert.deepEqual(taken, [{ owner: 'v:anne', amount: 500, why: 'offrande' }]);
  assert.equal(chips.get('v:anne'), 700);
  assert.equal(markOf('v:anne', MARK), now + LUCK_MS);
  assert.equal(luckOf('v:anne', now), 2);
  assert.equal(luckOf('v:bob', now), 1);
  assert.deepEqual(mishapOf('anne', now + 1), { kind: 'blessed', at: now, until: now + LUCK_MS, stuck: false });
  assert.equal(stuckFor('anne', now + 1), null);
  assert.deepEqual(journalOf(null).map((line) => line.text), ['a les faveurs des esprits']);

  // While it holds, nothing is taken, and the minutes left are told.
  assert.deepEqual(press({ finder: finder('anne'), now: now + 4.5 * MINUTE }), { outcome: 'lucky', minutes: 6 });
  assert.deepEqual(press({ finder: finder('anne'), now: now + LUCK_MS - 1 }), { outcome: 'lucky', minutes: 1 });
  assert.equal(chips.get('v:anne'), 700);
  assert.equal(journalOf(null).length, 1);

  // Then it ends, sign and all, and another offering may be made.
  assert.equal(luckOf('v:anne', now + LUCK_MS), 1);
  assert.equal(mishapOf('anne', now + LUCK_MS), null);
  assert.equal(press({ finder: finder('anne'), now: now + LUCK_MS }).outcome, 'blessed');
  assert.equal(chips.get('v:anne'), 200);
});

test('luck outlives a restart, and the sign comes back with the next press of any egg', async () => {
  const now = Date.now();
  chips.set('v:anne', 500);
  press({ finder: finder('anne'), now });
  const snapshot = JSON.parse(JSON.stringify(dumpWardrobe()));
  resetWardrobe();
  resetMishaps();
  assert.equal(restoreWardrobe(snapshot), true);
  assert.equal(luckLeft('v:anne', now + MINUTE), LUCK_MS - MINUTE);
  assert.equal(mishapOf('anne', now + MINUTE), null);
  // A press while lucky says so, and puts the sign back, without taking anything.
  assert.deepEqual(press({ finder: finder('anne'), now: now + MINUTE }), { outcome: 'lucky', minutes: 9 });
  assert.equal(mishapOf('anne', now + MINUTE).until, now + LUCK_MS);
  assert.equal(chips.get('v:anne'), 0);

  // Through the route, the press of any other egg gives a browser its sign back.
  const first = await pressRoute(egg('whale'));
  const cookie = first.headers.getSetCookie().map((line) => line.split(';')[0]).join('; ');
  const visitor = finderOf(new Request('http://localhost/api/egg', { headers: { cookie } }));
  bless(visitor.owner);
  resetMishaps();
  assert.equal(signOf(visitor.visitorId), null);
  assert.equal((await pressRoute(egg('whale', cookie))).status, 200);
  assert.equal(mishapOf(visitor.visitorId).kind, 'blessed');
});

test('a mishap shows over the sign, and the sign comes back when it ends, if luck still runs', () => {
  const now = 1_000_000;
  chips.set('v:anne', 500);
  press({ finder: finder('anne'), now });
  afflict('anne', 'shiner', 2 * MINUTE, now + MINUTE);
  assert.equal(mishapOf('anne', now + 2 * MINUTE).kind, 'shiner');
  assert.equal(signOf('anne', now + 2 * MINUTE).kind, 'blessed');
  assert.equal(mishapOf('anne', now + 3 * MINUTE).kind, 'blessed');
  // A stuck one keeps them still, and the sign never does.
  afflict('anne', 'shard', MINUTE, now + 4 * MINUTE);
  assert.equal(stuckFor('anne', now + 4.5 * MINUTE).kind, 'shard');
  assert.equal(stuckFor('anne', now + 5 * MINUTE), null);
  assert.equal(mishapOf('anne', now + 5 * MINUTE).kind, 'blessed');
  // A mishap that outlasts the luck: nothing under it once it ends.
  afflict('anne', 'shiner', 10 * MINUTE, now + 6 * MINUTE);
  assert.equal(mishapOf('anne', now + 16 * MINUTE), null);
});

test('showLuck puts the sign on a browser of a lucky owner only, once', () => {
  assert.equal(showLuck(finder('anne'), 1_000), false);
  bless('v:anne', 1_000);
  assert.equal(showLuck(finder('anne'), 2_000), true);
  const sign = signOf('anne', 2_000);
  assert.equal(showLuck(finder('anne'), 3_000), true);
  assert.deepEqual(signOf('anne', 3_000), sign);
  assert.equal(showLuck({ ...finder('bob'), visitorId: null }, 3_000), false);
});

test('nothing for a guest, nor for a request without a visitor', async () => {
  chips.set('v:gus', 1_000);
  assert.deepEqual(press({ finder: finder('gus', { guest: true }), now: 1_000 }), {});
  assert.deepEqual(press({ finder: { visitorId: null, owner: null }, now: 1_000 }), {});
  assert.equal(chips.get('v:gus'), 1_000);
  setMode('invite');
  assert.equal((await pressRoute(egg('offering'))).status, 403);
  assert.deepEqual(journalOf(null), []);
});

/** A press of egg `id` through the route, as a browser with `cookie` would send it. */
function egg(id, cookie) {
  return new Request('http://localhost/api/egg', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.9.0.7', ...(cookie && { cookie }) },
    body: JSON.stringify({ egg: id }),
  });
}
