// The fishing rod of the pier (lib/eggs/fishing.js): one cast a minute per
// owner, and what comes up on the server's dice: junk, Claw'd, or now and then
// the golden one.

import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

process.env.LAVALINK_URL = 'http://lavalink.test';
process.env.LAVALINK_PASSWORD = 'secret';
process.env.SECRET = 'a-secret-for-the-tests-0123456789';
delete process.env.ACCESS_CODE;
delete process.env.ADMIN_CODE_HASHES;

const { CAST_EVERY_MS, CHANCES, CLAWD, GOLDEN, JUNK, press, resetFishing } = await import('../lib/eggs/fishing.js');
const { eggOf, resetEggs } = await import('../lib/eggs.js');
const { EGGS: PAGE_EGGS } = await import('../public/eggs.js');
const { draw, itemOf, owns, resetWardrobe } = await import('../lib/wardrobe.js');
const { journalOf, resetRoom } = await import('../lib/room.js');
const { bless } = await import('../lib/luck.js');

const finder = (name, more = {}) => ({ visitorId: name, personId: null, owner: `v:${name}`, admin: false, guest: false, ...more });
/** A random that gives `values` in turn. */
const dice = (...values) => () => values.shift() ?? 0.5;
// Values of the first die: the golden one, Claw'd, and junk.
const GOLD = 0.0005;
const CRAB = 0.01;
const JUNK_DIE = 0.5;

beforeEach(() => {
  resetEggs();
  resetRoom();
  resetWardrobe();
  resetFishing();
});

test('the rod is an egg on both sides, and its two crabs are bodies of the wardrobe', () => {
  assert.equal(eggOf('fishing').press, press);
  assert.ok(PAGE_EGGS.some((egg) => egg.id === 'fishing'));
  assert.deepEqual(itemOf('clawd'), { id: 'clawd', list: 'body', n: 300, name: 'Claw’d', rare: true });
  assert.deepEqual(itemOf('clawd-gold'), { id: 'clawd-gold', list: 'body', n: 301, name: 'Claw’d doré', rare: true });
  assert.ok(Math.abs(CHANCES.clawd - 0.019) < 1e-12);
  assert.ok(Math.abs(CHANCES['clawd-gold'] - 0.001) < 1e-12);
  assert.equal(CLAWD * GOLDEN, CHANCES['clawd-gold']);
});

test('junk comes up most of the time, each with its own line and its own drawing on the float', () => {
  assert.ok(JUNK.length >= 8);
  assert.equal(new Set(JUNK.map((one) => one.caught)).size, JUNK.length);
  assert.equal(new Set(JUNK.map((one) => one.said)).size, JUNK.length);
  JUNK.forEach((one, i) => {
    resetWardrobe();
    const told = press({ finder: finder('anne'), now: 0, random: dice(JUNK_DIE, (i + 0.5) / JUNK.length) });
    assert.deepEqual(told, one);
    assert.ok(told.emoji && told.said);
  });
  // The last of the list too, for a die just under 1.
  resetWardrobe();
  assert.equal(press({ finder: finder('anne'), now: 0, random: dice(0.9999, 0.9999) }).caught, JUNK.at(-1).caught);
  assert.deepEqual(owns('v:anne'), []);
  assert.deepEqual(journalOf(null), []);
});

test('Claw’d comes up 1.9 times in a hundred, and the golden one 0.1', () => {
  assert.equal(draw(CHANCES, () => GOLD), 'clawd-gold');
  assert.equal(draw(CHANCES, () => 0.000999), 'clawd-gold');
  assert.equal(draw(CHANCES, () => 0.001), 'clawd');
  assert.equal(draw(CHANCES, () => 0.019999), 'clawd');
  assert.equal(draw(CHANCES, () => 0.02), null);
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const counts = { clawd: 0, 'clawd-gold': 0, null: 0 };
  for (let i = 0; i < 200_000; i += 1) counts[draw(CHANCES, random)] += 1;
  assert.ok(Math.abs(counts.clawd - 3800) < 300, JSON.stringify(counts));
  assert.ok(Math.abs(counts['clawd-gold'] - 200) < 60, JSON.stringify(counts));
});

test('a first Claw’d is found and told to the room; pulled again, it goes back to the water', () => {
  const anne = finder('anne');
  assert.deepEqual(press({ finder: anne, now: 0, random: dice(CRAB) }), {
    caught: 'clawd',
    emoji: '🦀',
    said: 'Claw’d ! Un petit crabe s’accroche à ta ligne… et ne te lâche plus.',
    found: 'clawd',
  });
  assert.deepEqual(owns('v:anne'), ['clawd']);
  assert.deepEqual(journalOf(null).map((line) => line.text), ['a déniché : Claw’d (rare)']);
  const again = press({ finder: anne, now: CAST_EVERY_MS, random: dice(CRAB) });
  assert.equal(again.back, true);
  assert.equal(again.found, undefined);
  assert.match(again.said, /remets à l’eau/);
  assert.equal(journalOf(null).length, 1);
  // The golden one can still come to someone who has the plain one.
  const gold = press({ finder: anne, now: 2 * CAST_EVERY_MS, random: dice(GOLD) });
  assert.equal(gold.found, 'clawd-gold');
  assert.deepEqual(owns('v:anne'), ['clawd', 'clawd-gold']);
  assert.deepEqual(journalOf(null).map((line) => line.text), ['a déniché : Claw’d doré (rare)', 'a déniché : Claw’d (rare)']);
  assert.equal(press({ finder: anne, now: 3 * CAST_EVERY_MS, random: dice(GOLD) }).back, true);
  assert.deepEqual(owns('v:anne'), ['clawd', 'clawd-gold']);
});

test('the golden one first, then the plain one, are two finds', () => {
  const bob = finder('bob');
  assert.equal(press({ finder: bob, now: 0, random: dice(GOLD) }).found, 'clawd-gold');
  assert.equal(press({ finder: bob, now: CAST_EVERY_MS, random: dice(CRAB) }).found, 'clawd');
  assert.deepEqual(owns('v:bob'), ['clawd', 'clawd-gold']);
});

test('one cast a minute per owner: before that, the seconds left and nothing drawn', () => {
  const anne = finder('anne');
  assert.equal(press({ finder: anne, now: 1000, random: dice(JUNK_DIE) }).caught !== undefined, true);
  let rolled = false;
  const watched = () => ((rolled = true), CRAB);
  assert.deepEqual(press({ finder: anne, now: 31_000, random: watched }), { wait: 30, said: 'Ça ne mord pas encore… Réessaie dans 30 s.' });
  assert.deepEqual(press({ finder: anne, now: 60_500, random: watched }), { wait: 1, said: 'Ça ne mord pas encore… Réessaie dans 1 s.' });
  assert.equal(rolled, false);
  assert.deepEqual(owns('v:anne'), []);
  // Someone else casts meanwhile.
  assert.equal(press({ finder: finder('bob'), now: 31_000, random: dice(JUNK_DIE) }).wait, undefined);
  // A minute after her cast, she may again.
  assert.equal(press({ finder: anne, now: 61_000, random: watched }).found, 'clawd');
  assert.equal(rolled, true);
});

test('nothing for a guest nor for a request without an owner', () => {
  assert.deepEqual(press({ finder: finder('gus', { guest: true }), now: 0, random: dice(GOLD) }), {});
  assert.deepEqual(press({ finder: { visitorId: null, owner: null }, now: 0, random: dice(GOLD) }), {});
  assert.deepEqual(press({ finder: undefined, now: 0, random: dice(GOLD) }), {});
  assert.deepEqual(owns('v:gus'), []);
  assert.deepEqual(journalOf(null), []);
});

test('luck doubles the chances of both crabs, for whoever made an offering only', () => {
  bless('v:anne', 0);
  // Out of reach without luck, within it with: the golden one, then the plain one.
  assert.equal(press({ finder: finder('anne'), now: 0, random: dice(0.0015) }).caught, 'clawd-gold');
  assert.equal(press({ finder: finder('bob'), now: 0, random: dice(0.0015) }).caught, 'clawd');
  assert.equal(press({ finder: finder('anne'), now: 60_000, random: dice(0.03) }).caught, 'clawd');
  assert.equal(press({ finder: finder('bob'), now: 60_000, random: dice(0.03, 0.5) }).caught, JUNK[5].caught);
});
