// The vending machine of the metro (lib/eggs/dispenser.js): one coin every 45
// seconds per owner, a can most of the time on the server's dice, the coin
// kept now and then, the inspector's cap once in a while, and a second cap
// kept by the machine.

import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

process.env.LAVALINK_URL = 'http://lavalink.test';
process.env.LAVALINK_PASSWORD = 'secret';
process.env.SECRET = 'a-secret-for-the-tests-0123456789';
delete process.env.ACCESS_CODE;
delete process.env.ADMIN_CODE_HASHES;

const { CAP, CHANCES, COIN_EVERY_MS, DRINKS, KEPT, press, resetDispenser } = await import('../lib/eggs/dispenser.js');
const { POST: pressRoute } = await import('../api/egg.js');
const { eggOf, resetEggs } = await import('../lib/eggs.js');
const { EGGS: PAGE_EGGS } = await import('../public/eggs.js');
const { CANS } = await import('../public/eggs/dispenser.js');
const { WON_ITEMS } = await import('../public/won.js');
const { resetPeople, setMode } = await import('../lib/people.js');
const { has, itemOf, owns, resetWardrobe } = await import('../lib/wardrobe.js');
const { journalOf, resetRoom } = await import('../lib/room.js');
const { bless } = await import('../lib/luck.js');

const finder = (name, more = {}) => ({ visitorId: name, personId: null, owner: `v:${name}`, admin: false, guest: false, ...more });
/** A random that gives `values` in turn. */
const dice = (...values) => () => values.shift() ?? 0.5;
// Values of the first die: CHANCES are drawn in their order, the cap then the coin kept.
const CAP_DIE = 0.01;
const KEPT_DIE = CHANCES.cap + 0.01;
const CAN_DIE = 0.5;

beforeEach(() => {
  resetEggs();
  resetRoom();
  resetPeople();
  resetWardrobe();
  resetDispenser();
});

test('the machine is an egg on both sides, and hands out a new cap, rare, number 323', () => {
  assert.equal(eggOf('dispenser').press, press);
  assert.ok(PAGE_EGGS.some((egg) => egg.id === 'dispenser'));
  assert.deepEqual(CHANCES, { cap: 0.04, kept: 0.15 });
  assert.equal(COIN_EVERY_MS, 45_000);
  assert.equal(CAP, 'extra-cap');
  assert.deepEqual(itemOf(CAP), { id: CAP, list: 'extra', n: 323, name: 'Casquette de contrôleur', rare: true });
  const cap = WON_ITEMS.find((item) => item.id === CAP);
  assert.equal(cap.onHead, true);
  assert.ok(cap.shape.includes('cap-badge'));
  assert.equal(cap.pixels.anchor, 'top');
  assert.ok(cap.pixels.rows.every((row) => row.length === 12));
});

test('a can most of the time: one of a dozen drinks, each with its line and its colours on the page', () => {
  assert.ok(DRINKS.length >= 10);
  assert.equal(new Set(DRINKS.map((one) => one.drink)).size, DRINKS.length);
  assert.equal(new Set(DRINKS.map((one) => one.said)).size, DRINKS.length);
  assert.deepEqual(DRINKS.map((one) => one.drink).sort(), Object.keys(CANS).sort());
  DRINKS.forEach((one, i) => {
    resetWardrobe();
    assert.deepEqual(press({ finder: finder('anne'), now: 0, random: dice(CAN_DIE, (i + 0.5) / DRINKS.length) }), { outcome: 'can', ...one });
  });
  resetWardrobe();
  assert.deepEqual(press({ finder: finder('anne'), now: 0, random: dice(0.9999, 0.9999) }), { outcome: 'can', ...DRINKS.at(-1) });
  assert.deepEqual(owns('v:anne'), []);
  assert.deepEqual(journalOf(null), []);
});

test('now and then the machine keeps the coin, with one of its lines', () => {
  assert.ok(KEPT.length >= 4);
  assert.equal(new Set(KEPT).size, KEPT.length);
  KEPT.forEach((said, i) => {
    resetWardrobe();
    assert.deepEqual(press({ finder: finder('anne'), now: 0, random: dice(KEPT_DIE, (i + 0.5) / KEPT.length) }), { outcome: 'kept', said });
  });
  assert.deepEqual(owns('v:anne'), []);
});

test('one coin every 45 seconds: a coin meanwhile gets the seconds left, and changes nothing', () => {
  assert.equal(press({ finder: finder('anne'), now: 1_000, random: dice(CAN_DIE) }).outcome, 'can');
  assert.deepEqual(press({ finder: finder('anne'), now: 11_000, random: dice(CAP_DIE) }), {
    wait: 35,
    said: 'La fente est encore bouchée par ta pièce d’avant. Réessaie dans 35 s.',
  });
  assert.equal(press({ finder: finder('anne'), now: 45_500, random: dice(CAP_DIE) }).wait, 1);
  assert.equal(has('v:anne', CAP), false);
  // Someone else may slip a coin meanwhile.
  assert.equal(press({ finder: finder('bob'), now: 11_000, random: dice(CAN_DIE) }).outcome, 'can');
  // 45 seconds on, the coin is played.
  assert.equal(press({ finder: finder('anne'), now: 46_000, random: dice(CAP_DIE) }).outcome, 'cap');
});

test('the cap is found and the journal says so; a second one stays in the machine', () => {
  const found = press({ finder: finder('anne'), now: 0, random: dice(CAP_DIE) });
  assert.equal(found.outcome, 'cap');
  assert.equal(found.found, CAP);
  assert.match(found.said, /casquette de contrôleur/);
  assert.equal(has('v:anne', CAP), true);
  assert.deepEqual(journalOf(null).map((line) => line.text), ['a déniché : Casquette de contrôleur (rare)']);
  const spare = press({ finder: finder('anne'), now: COIN_EVERY_MS, random: dice(CAP_DIE) });
  assert.deepEqual(spare, {
    outcome: 'spare',
    said: 'Encore une casquette ! Tu as déjà la tienne : la machine garde celle-ci pour le prochain contrôleur.',
  });
  assert.equal(journalOf(null).length, 1);
  assert.deepEqual(owns('v:anne'), [CAP]);
});

test('nothing for a guest, nor for a request without a visitor, and the route refuses guests', async () => {
  assert.deepEqual(press({ finder: finder('gus', { guest: true }), now: 0, random: dice(CAP_DIE) }), {});
  assert.deepEqual(press({ finder: { visitorId: null, owner: null }, now: 0, random: dice(CAP_DIE) }), {});
  assert.deepEqual(press({ finder: null, now: 0, random: dice(CAP_DIE) }), {});
  assert.deepEqual(owns('v:gus'), []);
  // A guest started no wait: once let in, the first coin is played.
  assert.equal(press({ finder: finder('gus'), now: 1, random: dice(CAN_DIE) }).outcome, 'can');

  setMode('invite');
  const res = await pressRoute(
    new Request('http://localhost/api/egg', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.9.0.1' },
      body: JSON.stringify({ egg: 'dispenser' }),
    }),
  );
  assert.equal(res.status, 403);
  assert.equal((await res.json()).error, 'guest');
  assert.deepEqual(journalOf(null), []);
});

test('luck doubles the chance of the cap, never that of a kept coin, for whoever made an offering only', () => {
  bless('v:anne', 0);
  assert.equal(press({ finder: finder('anne'), now: 0, random: dice(0.06) }).outcome, 'cap');
  assert.equal(press({ finder: finder('bob'), now: 0, random: dice(0.06) }).outcome, 'kept');
  // The coin is still kept 15 times in a hundred: right after the cap's eight, for the lucky one.
  assert.equal(press({ finder: finder('anne'), now: COIN_EVERY_MS, random: dice(0.22) }).outcome, 'kept');
  assert.equal(press({ finder: finder('carl'), now: 0, random: dice(0.22) }).outcome, 'can');
});
