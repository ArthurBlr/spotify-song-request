// The whale of the pier (lib/eggs/whale.js): five presses give the fisherman's
// hat, counted on the server per owner and forgotten after ten minutes alone.

import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

process.env.LAVALINK_URL = 'http://lavalink.test';
process.env.LAVALINK_PASSWORD = 'secret';
process.env.SECRET = 'a-secret-for-the-tests-0123456789';
delete process.env.ACCESS_CODE;
delete process.env.ADMIN_CODE_HASHES;

const { FORGET_MS, PRESSES, press, resetWhale, SAME_PRESS_MS } = await import('../lib/eggs/whale.js');
const { eggOf, resetEggs } = await import('../lib/eggs.js');
const { EGGS: PAGE_EGGS } = await import('../public/eggs.js');
const { itemOf, owns, resetWardrobe } = await import('../lib/wardrobe.js');
const { journalOf, resetRoom } = await import('../lib/room.js');

const finder = (name, more = {}) => ({ visitorId: name, personId: null, owner: `v:${name}`, admin: false, guest: false, ...more });
/** Presses `times` times, a second apart from `from`, and gives the last answer. */
function pressFor(who, times, from = 0) {
  let told;
  for (let i = 0; i < times; i += 1) told = press({ finder: who, now: from + i * 1000, random: () => 0 });
  return told;
}

beforeEach(() => {
  resetEggs();
  resetRoom();
  resetWardrobe();
  resetWhale();
});

test('the whale is an egg on both sides, and its hat an item of the wardrobe', () => {
  assert.equal(eggOf('whale').press, press);
  assert.ok(PAGE_EGGS.some((egg) => egg.id === 'whale'));
  assert.deepEqual(itemOf('fisher-hat'), { id: 'fisher-hat', list: 'extra', n: 300, name: 'Chapeau du pêcheur', rare: false });
  assert.equal(PRESSES, 5);
});

test('five presses give the fisherman’s hat, each one answered by the whale', () => {
  const anne = finder('anne');
  for (let i = 0; i < PRESSES - 1; i += 1) assert.deepEqual(press({ finder: anne, now: i * 1000 }), { spout: true });
  assert.deepEqual(owns('v:anne'), []);
  assert.deepEqual(press({ finder: anne, now: 9000 }), { spout: true, found: 'fisher-hat' });
  assert.deepEqual(owns('v:anne'), ['fisher-hat']);
  assert.deepEqual(journalOf(null).map((line) => line.text), ['a déniché : Chapeau du pêcheur']);
  // Hers now: the whale still answers, and nothing more is handed out.
  assert.deepEqual(pressFor(anne, 6, 20_000), { spout: true });
  assert.equal(journalOf(null).length, 1);
});

test('each owner has a count of their own, and the page’s count is not taken', () => {
  const anne = finder('anne');
  const bob = finder('bob');
  pressFor(anne, 3);
  assert.deepEqual(press({ finder: bob, body: { count: 5 }, now: 5000 }), { spout: true });
  assert.deepEqual(owns('v:bob'), []);
  assert.deepEqual(pressFor(anne, 2, 10_000), { spout: true, found: 'fisher-hat' });
  assert.deepEqual(owns('v:bob'), []);
});

test('a count left alone for ten minutes is forgotten', () => {
  const anne = finder('anne');
  pressFor(anne, 4);
  // Ten minutes after the last press: the fifth is a first one again.
  assert.deepEqual(press({ finder: anne, now: 3000 + FORGET_MS }), { spout: true });
  assert.deepEqual(owns('v:anne'), []);
  assert.deepEqual(pressFor(anne, 3, 4000 + FORGET_MS), { spout: true });
  assert.deepEqual(owns('v:anne'), []);
  assert.deepEqual(press({ finder: anne, now: 8000 + FORGET_MS }), { spout: true, found: 'fisher-hat' });
  // Just under ten minutes between presses keeps the count.
  const bob = finder('bob');
  for (let i = 0; i < PRESSES - 1; i += 1) press({ finder: bob, now: i * (FORGET_MS - 1) });
  assert.deepEqual(press({ finder: bob, now: 4 * (FORGET_MS - 1) }), { spout: true, found: 'fisher-hat' });
});

test('a double click is one press', () => {
  const anne = finder('anne');
  pressFor(anne, 4);
  assert.deepEqual(press({ finder: anne, now: 3000 + SAME_PRESS_MS - 1 }), {});
  assert.deepEqual(owns('v:anne'), []);
  assert.deepEqual(press({ finder: anne, now: 3000 + SAME_PRESS_MS }), { spout: true, found: 'fisher-hat' });
});

test('nothing for a guest nor for a request without an owner', () => {
  const gus = finder('gus', { guest: true });
  assert.deepEqual(pressFor(gus, 6), {});
  assert.deepEqual(owns('v:gus'), []);
  assert.deepEqual(press({ finder: { visitorId: null, owner: null }, now: 0 }), {});
  assert.deepEqual(press({ finder: undefined, now: 0 }), {});
  assert.deepEqual(journalOf(null), []);
});
