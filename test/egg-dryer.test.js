// The tumble dryer of the laundromat (lib/eggs/dryer.js): one opening per
// owner every 45 seconds, and what comes out on the server's dice: laundry,
// or now and then the sheet that is the ghost's body.

import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

process.env.LAVALINK_URL = 'http://lavalink.test';
process.env.LAVALINK_PASSWORD = 'secret';
process.env.SECRET = 'a-secret-for-the-tests-0123456789';
delete process.env.ACCESS_CODE;
delete process.env.ADMIN_CODE_HASHES;

const { CHANCES, LAUNDRY, OPEN_EVERY_MS, press, resetDryer } = await import('../lib/eggs/dryer.js');
const { eggOf, resetEggs } = await import('../lib/eggs.js');
const { EGGS: PAGE_EGGS } = await import('../public/eggs.js');
const { has, itemOf, resetWardrobe } = await import('../lib/wardrobe.js');
const { journalOf, resetRoom } = await import('../lib/room.js');
const { resetPeople, setMode } = await import('../lib/people.js');
const { POST: route } = await import('../api/egg.js');
const { bless } = await import('../lib/luck.js');

const finder = (name, more = {}) => ({ visitorId: name, personId: null, owner: `v:${name}`, admin: false, guest: false, ...more });
/** A random that gives `values` in turn. */
const dice = (...values) => () => values.shift() ?? 0.5;
// The first die: under 0.12 the sheet, over it the laundry; the second picks the piece.
const SHEET = 0.05;
const LAUNDRY_DIE = 0.5;

beforeEach(() => {
  resetEggs();
  resetRoom();
  resetWardrobe();
  resetDryer();
  resetPeople();
});

test('the dryer is an egg on both sides, and hands out the body of the wardrobe', () => {
  assert.equal(eggOf('dryer').press, press);
  assert.ok(PAGE_EGGS.some((egg) => egg.id === 'dryer'));
  assert.equal(itemOf('body-ghost').list, 'body');
  assert.deepEqual(CHANCES, { sheet: 0.12 });
  assert.equal(OPEN_EVERY_MS, 45_000);
});

test('mostly laundry: at least eight pieces, each with its emoji and its line, drawn by the second die', () => {
  assert.ok(LAUNDRY.length >= 8);
  assert.equal(new Set(LAUNDRY.map((piece) => piece.out)).size, LAUNDRY.length);
  for (const piece of LAUNDRY) {
    assert.ok(piece.emoji && piece.said.length > 10, piece.out);
    assert.notEqual(piece.out, 'sheet');
  }
  LAUNDRY.forEach((piece, index) => {
    const told = press({ finder: finder(`p${index}`), now: 1_000, random: dice(LAUNDRY_DIE, (index + 0.5) / LAUNDRY.length) });
    assert.deepEqual(told, piece);
  });
  // The dice at their very top still give a piece.
  assert.deepEqual(press({ finder: finder('top'), now: 1_000, random: dice(0.999, 0.9999999) }), LAUNDRY.at(-1));
  assert.equal(has('v:p0', 'body-ghost'), false);
  assert.deepEqual(journalOf(null), []);
});

test('the sheet gives the body, which the journal tells; drawn again, it only waves and flies off', () => {
  const anne = finder('anne');
  const first = press({ finder: anne, now: 1_000, random: dice(SHEET) });
  assert.equal(first.out, 'sheet');
  assert.equal(first.found, 'body-ghost');
  assert.match(first.said, /drap/);
  assert.equal(has('v:anne', 'body-ghost'), true);
  assert.deepEqual(journalOf(null).map((line) => line.text), ['a déniché : Fantôme']);
  const again = press({ finder: anne, now: 1_000 + OPEN_EVERY_MS, random: dice(SHEET) });
  assert.equal(again.out, 'sheet');
  assert.equal(again.back, true);
  assert.equal(again.found, undefined);
  assert.equal(journalOf(null).length, 1);
});

test('one opening per owner every 45 seconds: meanwhile the door is hot, with the seconds left', () => {
  const anne = finder('anne');
  assert.equal(press({ finder: anne, now: 1_000, random: dice(LAUNDRY_DIE, 0) }).out, LAUNDRY[0].out);
  assert.deepEqual(press({ finder: anne, now: 2_000, random: dice(SHEET) }), { wait: 44, said: 'La porte est encore brûlante… Patiente 44 s.' });
  assert.equal(press({ finder: anne, now: 45_999, random: dice(SHEET) }).wait, 1);
  // Someone else opens it meanwhile.
  assert.equal(press({ finder: finder('bob'), now: 2_000, random: dice(LAUNDRY_DIE, 0) }).out, LAUNDRY[0].out);
  // The wait over, the dice decide again; the hot door did not give the sheet.
  assert.equal(has('v:anne', 'body-ghost'), false);
  assert.equal(press({ finder: anne, now: 46_000, random: dice(SHEET) }).found, 'body-ghost');
});

test('nothing for a guest, nor for a request without a visitor', async () => {
  assert.deepEqual(press({ finder: finder('gus', { guest: true }), now: 1_000, random: dice(SHEET) }), {});
  assert.deepEqual(press({ finder: { visitorId: null, owner: null }, now: 1_000, random: dice(SHEET) }), {});
  assert.equal(has('v:gus', 'body-ghost'), false);
  setMode('invite');
  const res = await route(
    new Request('http://localhost/api/egg', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.8.1.1' },
      body: JSON.stringify({ egg: 'dryer' }),
    }),
  );
  assert.equal(res.status, 403);
  assert.deepEqual(journalOf(null), []);
});

test('luck doubles the chance of the sheet, for whoever made an offering only', () => {
  bless('v:anne', 0);
  assert.equal(press({ finder: finder('anne'), now: 1_000, random: dice(0.2) }).found, 'body-ghost');
  assert.equal(press({ finder: finder('bob'), now: 1_000, random: dice(0.2) }).out !== 'sheet', true);
});
