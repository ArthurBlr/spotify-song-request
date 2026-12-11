// The lucky cat of the noodle bar (lib/eggs/maneki.js): its paw is shaken
// once a day per owner, in the days of Paris, for chips; now and then the
// golden cat comes with them. The day is kept as a mark, which outlives a
// restart, and is not spent while the chips cannot be given.

import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';

process.env.LAVALINK_URL = 'http://lavalink.test';
process.env.LAVALINK_PASSWORD = 'secret';
process.env.SECRET = 'a-secret-for-the-tests-0123456789';
delete process.env.ACCESS_CODE;
delete process.env.ADMIN_CODE_HASHES;

const maneki = await import('../lib/eggs/maneki.js');
const { AGAIN_LINES, ASLEEP_LINE, BODY, CHIPS, FOUND_LINE, GOLDEN, MARK, SHAKE_LINE, dayOf, press, usePurse } = maneki;
const { POST: pressRoute } = await import('../api/egg.js');
const { eggOf, resetEggs } = await import('../lib/eggs.js');
const { EGGS: PAGE_EGGS } = await import('../public/eggs.js');
const { WON_ITEMS } = await import('../public/won.js');
const { resetPeople, setMode } = await import('../lib/people.js');
const { dumpWardrobe, has, itemOf, markOf, owns, resetWardrobe, restoreWardrobe } = await import('../lib/wardrobe.js');
const { journalOf, resetRoom } = await import('../lib/room.js');
const { bless } = await import('../lib/luck.js');

const finder = (name, more = {}) => ({ visitorId: name, personId: null, owner: `v:${name}`, admin: false, guest: false, ...more });
const dice = (value) => () => value;
// Noon in Paris on 10 December 2026, and the hours around it.
const NOON = Date.parse('2026-12-10T11:00:00Z');
const HOUR = 3_600_000;

// A purse that keeps what it is given, and can refuse as the real one does before its snapshot is back.
let given;
let open;
beforeEach(() => {
  given = [];
  open = true;
  usePurse({
    settlePurse: (visitorId, personId) => (personId ? `p:${personId}` : `v:${visitorId}`),
    credit: (owner, amount, why) => open && Boolean(given.push({ owner, amount, why })),
  });
  resetEggs();
  resetRoom();
  resetPeople();
  resetWardrobe();
});
afterEach(() => usePurse());

test('the cat is an egg on both sides, and the golden cat a rare body of the wardrobe that keeps its own colour', () => {
  assert.equal(eggOf('maneki').press, press);
  assert.ok(PAGE_EGGS.some((egg) => egg.id === 'maneki'));
  assert.deepEqual(itemOf(BODY), { id: 'body-maneki', list: 'body', n: 321, name: 'Maneki doré', rare: true });
  const body = WON_ITEMS.find((item) => item.id === BODY);
  assert.deepEqual(body.color, { value: '#ffd34d', effect: 'gold' });
  assert.equal(body.pixels.rows.length, 14);
  assert.ok(body.pixels.rows.every((row) => row.length === 12));
  assert.equal(CHIPS, 100);
  assert.equal(GOLDEN, 0.01);
  assert.ok(AGAIN_LINES.length >= 4);
  assert.equal(SHAKE_LINE, 'Le chat te glisse 100 jetons. À toi de trouver où les dépenser.');
});

test('the days are those of Paris', () => {
  const day = dayOf(NOON);
  assert.equal(dayOf(Date.parse('2026-12-10T00:30:00+01:00')), day);
  assert.equal(dayOf(Date.parse('2026-12-10T23:59:00+01:00')), day);
  assert.equal(dayOf(Date.parse('2026-12-09T23:59:00+01:00')), day - 1);
  // 23:30 UTC is already the next day in Paris.
  assert.equal(dayOf(Date.parse('2026-12-10T23:30:00Z')), day + 1);
  // In summer too.
  assert.equal(dayOf(Date.parse('2026-07-01T22:30:00Z')) - dayOf(Date.parse('2026-07-01T21:30:00Z')), 1);
});

test('the first shake of a day gives the chips and keeps the day; the next ones that day get a line', () => {
  const anne = finder('anne');
  assert.deepEqual(press({ finder: anne, now: NOON, random: dice(0.5) }), { shake: true, chips: CHIPS, said: SHAKE_LINE });
  assert.deepEqual(given, [{ owner: 'v:anne', amount: 100, why: 'chat porte-bonheur' }]);
  assert.equal(markOf('v:anne', MARK), dayOf(NOON));
  for (const [now, roll] of [[NOON + HOUR, 0], [NOON + 11 * HOUR, 0.99]]) {
    const told = press({ finder: anne, now, random: dice(roll) });
    assert.deepEqual(told, { said: roll ? AGAIN_LINES.at(-1) : AGAIN_LINES[0] });
  }
  assert.equal(given.length, 1);
  // The next day in Paris, the paw gives again.
  assert.equal(press({ finder: anne, now: NOON + 13 * HOUR, random: dice(0.5) }).shake, true);
  assert.equal(given.length, 2);
  assert.equal(markOf('v:anne', MARK), dayOf(NOON) + 1);
});

test('the day kept outlives a restart', () => {
  press({ finder: finder('anne'), now: NOON, random: dice(0.5) });
  const snapshot = JSON.parse(JSON.stringify(dumpWardrobe()));
  resetWardrobe();
  assert.ok(restoreWardrobe(snapshot));
  assert.deepEqual(press({ finder: finder('anne'), now: NOON + HOUR, random: dice(0) }), { said: AGAIN_LINES[0] });
  assert.equal(given.length, 1);
});

test('one shake in a hundred also hands out the golden cat; someone who has it just gets the chips', () => {
  const anne = finder('anne');
  assert.deepEqual(press({ finder: anne, now: NOON, random: dice(0.0099) }), {
    shake: true,
    chips: CHIPS,
    found: BODY,
    said: `${SHAKE_LINE} ${FOUND_LINE}`,
  });
  assert.deepEqual(owns('v:anne'), [BODY]);
  assert.deepEqual(journalOf(null).map((line) => line.text), ['a déniché : Maneki doré (rare)']);
  // The next day, the dice fall the same way: she has it, the chips only.
  assert.deepEqual(press({ finder: anne, now: NOON + 24 * HOUR, random: dice(0) }), { shake: true, chips: CHIPS, said: SHAKE_LINE });
  assert.equal(given.length, 2);
  assert.equal(journalOf(null).length, 1);
  // Just past one in a hundred, no cat.
  assert.equal(press({ finder: finder('bob'), now: NOON, random: dice(0.01) }).found, undefined);
  assert.equal(has('v:bob', BODY), false);
});

test('while the purses are not back the cat sleeps, and the day is not spent', () => {
  open = false;
  const anne = finder('anne');
  assert.deepEqual(press({ finder: anne, now: NOON, random: dice(0) }), { asleep: true, said: ASLEEP_LINE });
  assert.equal(markOf('v:anne', MARK), null);
  assert.equal(has('v:anne', BODY), false);
  open = true;
  assert.equal(press({ finder: anne, now: NOON + 60_000, random: dice(0.5) }).shake, true);
  assert.equal(given.length, 1);
});

test('each owner has a day of their own, and a person gets the chips in their own purse', () => {
  press({ finder: finder('anne'), now: NOON, random: dice(0.5) });
  assert.equal(press({ finder: finder('bob'), body: { day: 0 }, now: NOON, random: dice(0.5) }).shake, true);
  const carla = finder('carla', { personId: 'carla-id', owner: 'p:carla-id' });
  assert.equal(press({ finder: carla, now: NOON, random: dice(0.5) }).shake, true);
  assert.deepEqual(
    given.map(({ owner }) => owner),
    ['v:anne', 'v:bob', 'p:carla-id'],
  );
  assert.equal(markOf('p:carla-id', MARK), dayOf(NOON));
});

test('nothing for a guest, nor for a request without a visitor, and the route refuses guests', async () => {
  assert.deepEqual(press({ finder: finder('gus', { guest: true }), now: NOON, random: dice(0) }), {});
  assert.deepEqual(press({ finder: { visitorId: null, owner: null }, now: NOON }), {});
  assert.deepEqual(press({ finder: null, now: NOON }), {});
  assert.deepEqual(given, []);
  assert.equal(markOf('v:gus', MARK), null);

  setMode('invite');
  const res = await pressRoute(
    new Request('http://localhost/api/egg', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.9.0.4' },
      body: JSON.stringify({ egg: 'maneki' }),
    }),
  );
  assert.equal(res.status, 403);
  assert.equal((await res.json()).error, 'guest');
});

test('luck doubles the chance of the golden cat, never the chips, for whoever made an offering only', () => {
  bless('v:anne', NOON);
  assert.equal(press({ finder: finder('anne'), now: NOON, random: dice(0.015) }).found, BODY);
  assert.equal(press({ finder: finder('bob'), now: NOON, random: dice(0.015) }).found, undefined);
  assert.deepEqual(given.map((one) => one.amount), [CHIPS, CHIPS]);
});
