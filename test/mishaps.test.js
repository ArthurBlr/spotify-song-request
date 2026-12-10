// Mishaps: a state the server puts on a visitor for a while, that every page
// draws on their avatar (lib/mishaps.js, its part in lib/room.js and
// api/queue.js). The tests use kinds of their own: the real list may change.

import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';

process.env.LAVALINK_URL = 'http://lavalink.test';
process.env.LAVALINK_PASSWORD = 'secret';
process.env.SECRET = 'a-secret-for-the-tests-0123456789';
process.env.COOLDOWN_SECONDS = '0';
delete process.env.ACCESS_CODE;
delete process.env.ADMIN_CODE_HASHES;

const { GET: queue, POST: post } = await import('../api/queue.js');
const { openStream, resetEvents } = await import('../lib/events.js');
const { afflict, endMishap, kindOf, mishapOf, MISHAPS_KEPT, resetMishaps, shownMishap, signOf, stuckFor } = await import('../lib/mishaps.js');
const { MISHAPS, mishapKind } = await import('../public/mishaps.js');
const { resetPeople } = await import('../lib/people.js');
const { markPresent, presentPeople, presentVisitors, resetRoom } = await import('../lib/room.js');

const KINDS = [
  { kind: 'soaked', stuck: false },
  { kind: 'glued', stuck: true, why: 'Les pieds collés : pas de danse.' },
  { kind: 'haloed', stuck: false, sign: true },
];

beforeEach(() => {
  resetRoom();
  resetPeople();
  resetEvents();
  resetMishaps(KINDS);
});

afterEach(() => resetMishaps());

test('the real list of kinds is well formed, and the page reads the same one', () => {
  const names = MISHAPS.map((one) => one.kind);
  assert.equal(new Set(names).size, names.length);
  for (const one of MISHAPS) {
    assert.match(one.kind, /^[a-z][a-z0-9-]*$/, one.kind);
    assert.equal(typeof one.stuck, 'boolean', one.kind);
    assert.equal(mishapKind(one.kind), one);
  }
  assert.equal(mishapKind('nope'), undefined);
});

test('a mishap lasts its time, then ends by itself', () => {
  assert.deepEqual(afflict('a', 'soaked', 10_000, 1_000), { kind: 'soaked', at: 1_000, until: 11_000 });
  assert.deepEqual(mishapOf('a', 5_000), { kind: 'soaked', at: 1_000, until: 11_000, stuck: false });
  assert.deepEqual(shownMishap('a', 5_000), { kind: 'soaked', left: 6, at: 1_000 });
  assert.deepEqual(shownMishap('a', 10_500), { kind: 'soaked', left: 1, at: 1_000 });
  assert.equal(mishapOf('a', 11_000), null);
  assert.equal(shownMishap('a', 12_000), null);
  assert.equal(mishapOf('b', 5_000), null);
});

test('a new mishap takes the place of the last; an unknown kind, no one or no time is nothing', () => {
  afflict('a', 'soaked', 10_000, 0);
  afflict('a', 'glued', 5_000, 2_000);
  assert.equal(mishapOf('a', 3_000).kind, 'glued');
  assert.equal(mishapOf('a', 7_500), null);
  assert.equal(afflict('a', 'nope', 5_000, 0), null);
  assert.equal(afflict(null, 'soaked', 5_000, 0), null);
  assert.equal(afflict('a', 'soaked', 0, 0), null);
  assert.equal(kindOf('soaked').why, 'Ton avatar ne peut pas bouger pour l’instant.');
});

test('a stuck mishap says why, a loose one does not keep anyone still; one can be ended early', () => {
  afflict('a', 'glued', 30_000, 0);
  afflict('b', 'soaked', 30_000, 0);
  assert.deepEqual(stuckFor('a', 10_000), { kind: 'glued', left: 20, why: 'Les pieds collés : pas de danse.' });
  assert.equal(stuckFor('b', 10_000), null);
  assert.equal(stuckFor('a', 30_000), null);
  assert.equal(endMishap('b', 10_000), true);
  assert.equal(endMishap('b', 10_000), false);
  assert.equal(mishapOf('b', 10_000), null);
});

test('a sign is kept under the mishaps: shown while none runs, back when one ends, never ended with it', () => {
  assert.deepEqual(afflict('a', 'haloed', 60_000, 0), { kind: 'haloed', at: 0, until: 60_000 });
  assert.deepEqual(shownMishap('a', 1_000), { kind: 'haloed', left: 59, at: 0 });
  afflict('a', 'glued', 10_000, 5_000);
  assert.deepEqual(mishapOf('a', 6_000), { kind: 'glued', at: 5_000, until: 15_000, stuck: true });
  assert.deepEqual(signOf('a', 6_000), { kind: 'haloed', at: 0, until: 60_000 });
  assert.deepEqual(shownMishap('a', 15_000), { kind: 'haloed', left: 45, at: 0 });
  // Ending the mishap early leaves the sign; a new sign takes the place of the last.
  afflict('a', 'soaked', 10_000, 20_000);
  assert.equal(endMishap('a', 21_000), true);
  assert.equal(mishapOf('a', 21_000).kind, 'haloed');
  assert.equal(endMishap('a', 21_000), false);
  afflict('a', 'haloed', 1_000, 22_000);
  assert.equal(mishapOf('a', 23_000), null);
  assert.equal(signOf('a', 23_000), null);
  assert.equal(stuckFor('a', 22_500), null);
});

test(`${MISHAPS_KEPT} mishaps are kept at most: those run out go first, then the one that ends first`, () => {
  afflict('old', 'soaked', 10, 0);
  afflict('soon', 'soaked', 1_000, 100);
  for (let i = 0; i < MISHAPS_KEPT - 2; i += 1) afflict(`v${i}`, 'soaked', 60_000, 100);
  afflict('late', 'soaked', 60_000, 200);
  assert.equal(mishapOf('soon', 200)?.kind, 'soaked');
  afflict('later', 'soaked', 60_000, 300);
  assert.equal(mishapOf('soon', 300), null);
  assert.equal(mishapOf('later', 300).kind, 'soaked');
  assert.equal(mishapOf('v0', 300).kind, 'soaked');
});

test('the people of the room carry their mishap while it lasts, for everyone', () => {
  markPresent('a', 0);
  markPresent('b', 0);
  afflict('a', 'glued', 20_000, 1_000);
  const seen = presentPeople('b', 6_000);
  assert.deepEqual(seen.find((one) => !one.you).mishap, { kind: 'glued', left: 15, at: 1_000 });
  assert.equal('mishap' in seen.find((one) => one.you), false);
  assert.equal(presentPeople('b', 21_000).some((one) => 'mishap' in one), false);
});

test('the pages are told at once', async () => {
  const reader = openStream('b', '10.0.0.1').getReader();
  await reader.read();
  afflict('a', 'soaked', 5_000);
  const { value } = await reader.read();
  assert.equal(new TextDecoder().decode(value), 'data: change\n\n');
  await reader.cancel();
});

// --- Through the routes ---------------------------------------------------------------

let address = 0;

/** One browser that keeps its cookies. */
function browser(name) {
  const jar = new Map();
  address += 1;
  return async (handler, body) => {
    const cookie = [...jar].map(([key, value]) => `${key}=${value}`).join('; ');
    const res = await handler(
      new Request('http://localhost/api/queue', {
        method: body ? 'POST' : 'GET',
        headers: {
          'x-forwarded-for': `10.8.0.${address}`,
          'x-avatar': encodeURIComponent(JSON.stringify({ name, style: 0, color: 1, body: 0, extra: 0 })),
          ...(body && { 'content-type': 'application/json' }),
          ...(cookie && { cookie }),
        },
        body: body && JSON.stringify(body),
      }),
    );
    for (const line of res.headers.getSetCookie()) {
      const pair = line.split(';')[0];
      jar.set(pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1));
    }
    return res;
  };
}

/** The visitor id behind a browser, alone in the room: the one the server knows it by. */
async function idOf(open) {
  await open(queue);
  return presentVisitors().at(-1).id;
}

test('a stuck avatar may not dance until it ends, and may still react, speak and chat', async () => {
  const anne = browser('Anne');
  const id = await idOf(anne);
  afflict(id, 'glued', 60_000);
  const refused = await anne(post, { move: 'spin' });
  assert.equal(refused.status, 409);
  assert.deepEqual(await refused.json(), { error: 'stuck', message: 'Les pieds collés : pas de danse.', stuck: 60 });
  assert.equal((await anne(post, { react: '🔥' })).status, 200);
  assert.equal((await anne(post, { say: 'Encore !' })).status, 200);
  assert.equal((await anne(post, { chat: 'Au secours' })).status, 200);
  const me = (await (await anne(queue)).json()).people.find((one) => one.you);
  assert.equal(me.mishap.kind, 'glued');

  endMishap(id);
  assert.equal((await anne(post, { move: 'spin' })).status, 200);
  // A mishap that does not keep anyone still lets them dance.
  afflict(id, 'soaked', 60_000);
  assert.equal((await anne(post, { move: 'jump' })).status, 200);
});
