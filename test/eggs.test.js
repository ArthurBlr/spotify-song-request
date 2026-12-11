// The hidden things that hand something out: their two lists agree, and the
// route presses the one that is asked for, for whoever may (api/egg.js).

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { beforeEach, test } from 'node:test';

process.env.LAVALINK_URL = 'http://lavalink.test';
process.env.LAVALINK_PASSWORD = 'secret';
process.env.SECRET = 'a-secret-for-the-tests-0123456789';
delete process.env.ACCESS_CODE;
delete process.env.ADMIN_CODE_HASHES;

const { POST: press } = await import('../api/egg.js');
const { EGGS, resetEggs } = await import('../lib/eggs.js');
const { EGGS: PAGE_EGGS } = await import('../public/eggs.js');
const { resetPeople } = await import('../lib/people.js');
const { resetRoom } = await import('../lib/room.js');

let address = 0;
const call = (body, { cookie = '', type = 'application/json' } = {}) =>
  new Request('http://localhost/api/egg', {
    method: 'POST',
    headers: { 'content-type': type, 'x-forwarded-for': `10.9.0.${(address += 1)}`, ...(cookie && { cookie }) },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

beforeEach(() => {
  resetRoom();
  resetPeople();
  resetEggs();
});

test('each egg has one id, a half on the server and a half on the page', () => {
  const ids = EGGS.map((egg) => egg.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual([...ids].sort(), PAGE_EGGS.map((egg) => egg.id).sort());
  for (const egg of EGGS) {
    assert.match(egg.id, /^[a-z][a-z0-9-]*$/, egg.id);
    assert.equal(typeof egg.press, 'function', egg.id);
  }
});

test('the spots of an egg are placed in its own sheet', () => {
  for (const egg of PAGE_EGGS) {
    const spots = egg.spots?.({ ask: async () => ({}), say() {} }) ?? [];
    if (!spots.length) continue;
    const file = new URL(`../public/eggs/${egg.id}.css`, import.meta.url);
    assert.ok(egg.css && existsSync(file), `${egg.id}: no sheet`);
    const sheet = readFileSync(file, 'utf8');
    for (const spot of spots) assert.ok(sheet.includes(`.scene-spot[data-spot="${spot.id}"]`), `${spot.id}: no box in ${egg.id}.css`);
  }
});

test('the route presses the egg asked for, with who asks and what the page sent', async () => {
  const seen = [];
  resetEggs([{ id: 'well', press: (context) => (seen.push(context), { said: 'Plouf.' }) }]);
  const res = await press(call({ egg: 'well', coin: 2 }));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { said: 'Plouf.' });
  assert.match(res.headers.get('set-cookie') ?? '', /=/);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].body.coin, 2);
  assert.match(seen[0].finder.owner, /^v:/);
  assert.equal(typeof seen[0].random, 'function');
});

test('an egg nobody knows is a route that does not exist, and a form is refused', async () => {
  resetEggs([{ id: 'well', press: () => ({}) }]);
  assert.equal((await press(call({ egg: 'nope' }))).status, 404);
  assert.equal((await press(call({}))).status, 404);
  assert.equal((await press(call('egg=well', { type: 'application/x-www-form-urlencoded' }))).status, 415);
});
