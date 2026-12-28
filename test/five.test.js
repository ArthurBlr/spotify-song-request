// The high five: someone offers one to someone else in the room, who takes it
// while it is open, and the two clap on every page. The rules are the server's
// (lib/room.js offerFive, takeFive); the route is POST /api/queue { five },
// { clap }, where a guest and someone in jail are turned away as for anything else.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

import { GET as queue, POST as post } from '../api/queue.js';
import { resetAudio } from '../lib/audio.js';
import { resetEvents } from '../lib/events.js';
import { resetLineup } from '../lib/lineup.js';
import { resetPeople, setMode } from '../lib/people.js';
import {
  FIVE_MS,
  FIVE_REST_MS,
  keyOf,
  leave,
  markPresent,
  offerFive,
  presentPeople,
  resetRoom,
  sendToJail,
  stayApart,
  takeFive,
} from '../lib/room.js';

const ORIGIN = 'https://songs.example';
const CODE = 'sésame 42';

let run = 0;
beforeEach(() => {
  run += 1;
  process.env.LAVALINK_URL = 'http://lavalink.test:2333';
  process.env.LAVALINK_PASSWORD = 'lava-pass';
  process.env.ACCESS_CODE = CODE;
  delete process.env.ADMIN_CODE_HASHES;
  for (const name of ['REDIS_URL', 'REDIS_HOST', 'REDIS_PORT', 'REDIS_USER', 'REDIS_PASSWORD', 'REDIS_DB']) delete process.env[name];
  resetRoom();
  resetLineup();
  resetAudio();
  resetEvents();
  resetPeople();
  globalThis.fetch = async (input) => {
    throw new Error(`Unexpected call to ${input}`);
  };
});

/** `ids` on the page at `now`. */
function here(ids, now = 0) {
  for (const id of ids) markPresent(id, now);
}

/** Person `id` as `selfId` sees them at `now`. */
const seen = (id, selfId, now) => presentPeople(selfId, now).find((person) => person.key === keyOf(id));

// --- The rules ---------------------------------------------------------------------------

test('a high five offered shows over its giver for everyone, for twenty seconds, then lapses', () => {
  here(['ana', 'bob', 'cleo']);
  assert.deepEqual(offerFive('ana', keyOf('bob'), 1_000), { outcome: 'offered', id: 'bob' });
  // Everyone sees the raised hand, and to whom it is offered; nobody else offers one.
  for (const viewer of ['ana', 'bob', 'cleo']) {
    assert.deepEqual(seen('ana', viewer, 2_000).five, { to: keyOf('bob'), at: 1_000, left: 19 });
    assert.equal(seen('bob', viewer, 2_000).five, undefined);
  }
  here(['ana', 'bob', 'cleo'], 20_000);
  assert.equal(seen('ana', 'cleo', 20_999).five.left, 1);
  // Not taken in time: it lapses, and taking it then does nothing.
  assert.equal(seen('ana', 'cleo', 1_000 + FIVE_MS).five, undefined);
  assert.deepEqual(takeFive('bob', keyOf('ana'), 1_000 + FIVE_MS), { outcome: 'lapsed', id: 'ana' });
  assert.equal(seen('ana', 'cleo', 1_000 + FIVE_MS).acts.length, 0);
});

test('taken while it is open, the two clap: one act of the giver, to the other, for every page to play', () => {
  here(['ana', 'bob', 'cleo']);
  offerFive('ana', keyOf('bob'), 1_000);
  assert.deepEqual(takeFive('bob', keyOf('ana'), 5_000), { outcome: 'clapped', id: 'ana' });
  const ana = seen('ana', 'cleo', 5_500);
  assert.deepEqual(ana.acts, [{ at: 5_000, kind: 'five', value: 'clap', to: keyOf('bob') }]);
  // The hand comes down: nothing is offered any more, and nothing is left to take.
  assert.equal(ana.five, undefined);
  assert.deepEqual(takeFive('bob', keyOf('ana'), 6_000), { outcome: 'lapsed', id: 'ana' });
});

test('only the one it is offered to takes it', () => {
  here(['ana', 'bob', 'cleo']);
  offerFive('ana', keyOf('bob'), 1_000);
  assert.deepEqual(takeFive('cleo', keyOf('ana'), 2_000), { outcome: 'lapsed', id: 'ana' });
  assert.deepEqual(takeFive('ana', keyOf('bob'), 2_000), { outcome: 'lapsed', id: 'bob' });
  assert.equal(seen('ana', 'bob', 2_000).five.to, keyOf('bob'));
});

test('two who offer one to each other clap at once', () => {
  here(['ana', 'bob']);
  assert.equal(offerFive('ana', keyOf('bob'), 1_000).outcome, 'offered');
  assert.deepEqual(offerFive('bob', keyOf('ana'), 1_200), { outcome: 'clapped', id: 'ana' });
  assert.deepEqual(seen('ana', 'bob', 1_300).acts, [{ at: 1_200, kind: 'five', value: 'clap', to: keyOf('bob') }]);
  for (const id of ['ana', 'bob']) assert.equal(seen(id, 'ana', 1_300).five, undefined);
});

test('a clap ends whatever else the two offered', () => {
  here(['ana', 'bob', 'cleo']);
  offerFive('bob', keyOf('cleo'), 1_000);
  offerFive('ana', keyOf('bob'), 2_000);
  assert.equal(takeFive('bob', keyOf('ana'), 3_000).outcome, 'clapped');
  assert.equal(seen('bob', 'cleo', 3_000).five, undefined);
  assert.deepEqual(takeFive('cleo', keyOf('bob'), 3_500), { outcome: 'lapsed', id: 'bob' });
});

test('one offer at a time per person, and a rest before offering another to the same person', () => {
  here(['ana', 'bob', 'cleo']);
  offerFive('ana', keyOf('bob'), 1_000);
  assert.deepEqual(offerFive('ana', keyOf('bob'), 2_000), { outcome: 'busy', id: 'bob', to: 'bob' });
  assert.deepEqual(offerFive('ana', keyOf('cleo'), 2_000), { outcome: 'busy', id: 'cleo', to: 'bob' });
  // Once it has lapsed, to someone else at once; to the same person, after the rest.
  here(['ana', 'bob', 'cleo'], 1_000 + FIVE_MS);
  assert.deepEqual(offerFive('ana', keyOf('bob'), 1_000 + FIVE_MS), { outcome: 'wait', id: 'bob', wait: (FIVE_REST_MS - FIVE_MS) / 1000 });
  assert.equal(offerFive('ana', keyOf('cleo'), 1_000 + FIVE_MS).outcome, 'offered');
  here(['ana', 'bob', 'cleo'], 40_000);
  assert.equal(offerFive('cleo', keyOf('ana'), 40_000).outcome, 'clapped');
  assert.deepEqual(offerFive('ana', keyOf('bob'), 45_999), { outcome: 'wait', id: 'bob', wait: 1 });
  assert.equal(offerFive('ana', keyOf('bob'), 1_000 + FIVE_REST_MS).outcome, 'offered');
  // The rest is about one giver and one taker: the other way round, nothing to wait.
  assert.equal(offerFive('bob', keyOf('cleo'), 46_500).outcome, 'offered');
});

test('nobody offers one to themselves, to someone who is not here, nor in another room', () => {
  here(['ana', 'bob', 'cleo']);
  assert.deepEqual(offerFive('ana', keyOf('ana'), 1_000), { outcome: 'self', id: 'ana' });
  assert.deepEqual(takeFive('ana', keyOf('ana'), 1_000), { outcome: 'self', id: 'ana' });
  assert.deepEqual(offerFive('ana', 'nobody', 1_000), { outcome: 'unknown' });
  assert.deepEqual(offerFive('dan', keyOf('ana'), 1_000), { outcome: 'unknown' });
  assert.deepEqual(takeFive('ana', 'nobody', 1_000), { outcome: 'unknown' });
  stayApart('cleo', 'cellar', 1_000);
  assert.deepEqual(offerFive('ana', keyOf('cleo'), 1_000), { outcome: 'unknown' });
});

test('an offer ends when either of them leaves, goes to another room, or to jail', () => {
  here(['ana', 'bob', 'cleo']);
  offerFive('ana', keyOf('bob'), 1_000);
  offerFive('bob', keyOf('cleo'), 1_000);
  // Bob stops polling: gone from the page, and both offers with him, his and the one to him.
  here(['ana', 'cleo'], 15_000);
  assert.equal(seen('bob', 'cleo', 15_000).five.to, keyOf('cleo'));
  assert.equal(seen('bob', 'cleo', 41_000), undefined);
  assert.equal(seen('ana', 'cleo', 41_000).five, undefined);

  // Cleo offers Ana one later; Ana goes to a room apart.
  here(['ana', 'cleo'], 70_000);
  offerFive('cleo', keyOf('ana'), 70_000);
  assert.equal(seen('cleo', 'cleo', 70_500).five.to, keyOf('ana'));
  stayApart('ana', 'cellar', 71_000);
  assert.equal(seen('cleo', 'cleo', 71_000).five, undefined);
  assert.deepEqual(takeFive('ana', keyOf('cleo'), 71_000), { outcome: 'unknown' });

  // A guest is no longer one of the room: what they offered goes.
  resetRoom();
  here(['ana', 'bob']);
  offerFive('ana', keyOf('bob'), 1_000);
  leave('ana');
  assert.deepEqual(takeFive('bob', keyOf('ana'), 2_000), { outcome: 'unknown' });
});

test('someone in jail neither offers, nor takes, nor is offered a high five', () => {
  here(['ana', 'bob', 'cleo']);
  offerFive('ana', keyOf('bob'), 1_000);
  offerFive('cleo', keyOf('ana'), 1_000);
  sendToJail('cleo', keyOf('ana'), 2_000);
  // Ana's hand comes down, and Cleo's offer to her is off.
  assert.equal(seen('ana', 'bob', 2_000).five, undefined);
  assert.equal(seen('cleo', 'bob', 2_000).five, undefined);
  assert.deepEqual(takeFive('bob', keyOf('ana'), 2_500), { outcome: 'jailed', id: 'ana' });
  assert.deepEqual(offerFive('bob', keyOf('ana'), 2_500), { outcome: 'jailed', id: 'ana' });
  assert.deepEqual(offerFive('ana', keyOf('bob'), 2_500), { outcome: 'jailed', id: 'bob' });
});

// --- The route ---------------------------------------------------------------------------

function call(path, { method = 'GET', headers = {}, body } = {}) {
  return new Request(ORIGIN + path, {
    method,
    headers: {
      host: 'songs.example',
      'x-forwarded-proto': 'https',
      'x-forwarded-host': 'songs.example',
      'x-forwarded-for': `10.8.0.${run}`,
      'x-access-code': encodeURIComponent(CODE),
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

/** One visitor's browser, named `name`: it keeps its cookies, and sends its avatar with each poll as the page does. */
function browser(name) {
  const jar = new Map();
  const look = encodeURIComponent(JSON.stringify({ name, style: 1, color: 2, body: 1, extra: 0 }));
  const open = async (handler, path, options = {}) => {
    const cookie = [...jar].map(([key, value]) => `${key}=${value}`).join('; ');
    const res = await handler(call(path, { ...options, headers: { 'x-avatar': look, ...options.headers, ...(cookie && { cookie }) } }));
    for (const line of res.headers.getSetCookie()) {
      const pair = line.split(';')[0];
      jar.set(pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1));
    }
    return res;
  };
  return { open, id: () => /** @type {string} */ (jar.get('sr_id')).split('.')[0] };
}

const poll = async (who) => (await who.open(queue, '/api/queue')).json();
async function doing(who, body) {
  const res = await who.open(post, '/api/queue', { method: 'POST', body });
  return { status: res.status, ...(await res.json()) };
}

/** Ana and Bob on the page, each seen by the other: { ana, bob, keys }. */
async function twoOnThePage() {
  const ana = browser('Ana');
  const bob = browser('Bob');
  await poll(ana);
  await poll(bob);
  const people = (await poll(ana)).people;
  const keys = { ana: people.find((person) => person.you).key, bob: people.find((person) => !person.you).key };
  return { ana, bob, keys };
}

test('POST { five } offers one, POST { clap } takes it, and the poll shows the hand, then the clap', async () => {
  const { ana, bob, keys } = await twoOnThePage();
  assert.deepEqual(await doing(ana, { five: keys.bob }), { status: 200, ok: true, clapped: false, name: 'Bob', seconds: 20 });
  const offered = (await poll(bob)).people.find((person) => person.key === keys.ana);
  assert.equal(offered.five.to, keys.bob);
  assert.ok(offered.five.left > 18 && offered.five.left <= 20);

  assert.deepEqual(await doing(bob, { clap: keys.ana }), { status: 200, ok: true, clapped: true, name: 'Ana', seconds: 20 });
  const clapped = (await poll(ana)).people.find((person) => person.key === keys.ana);
  assert.equal(clapped.five, undefined);
  assert.deepEqual(clapped.acts.map(({ kind, value, to }) => ({ kind, value, to })), [{ kind: 'five', value: 'clap', to: keys.bob }]);

  // Taken already: nothing left to take.
  const again = await doing(bob, { clap: keys.ana });
  assert.deepEqual([again.status, again.error, again.message], [409, 'five_lapsed', 'Trop tard : ce tope-là est retombé.']);
});

test('the route says why a high five is refused', async () => {
  const { ana, bob, keys } = await twoOnThePage();
  const refusal = async (who, body) => {
    const { status, error, message } = await doing(who, body);
    return [status, error, message];
  };
  assert.deepEqual(await refusal(ana, { five: 42 }), [400, 'bad_request', 'Tope-là invalide.']);
  assert.deepEqual(await refusal(ana, { clap: '' }), [400, 'bad_request', 'Tope-là invalide.']);
  assert.deepEqual(await refusal(ana, { five: keys.ana }), [400, 'bad_request', 'Pas de tope-là avec toi-même.']);
  assert.deepEqual(await refusal(ana, { five: 'nobody' }), [404, 'unknown_person', "Cette personne n'est plus sur la page."]);
  assert.deepEqual(await refusal(bob, { clap: keys.ana }), [409, 'five_lapsed', 'Trop tard : ce tope-là est retombé.']);
  assert.equal((await doing(ana, { five: keys.bob })).status, 200);
  assert.deepEqual(await refusal(ana, { five: keys.bob }), [409, 'five_open', 'Ton tope-là attend encore Bob.']);

  const cleo = browser('Cléo');
  await poll(cleo);
  const keyOfCleo = (await poll(ana)).people.find((person) => person.key !== keys.ana && person.key !== keys.bob).key;
  assert.deepEqual(await refusal(ana, { five: keyOfCleo }), [409, 'five_open', 'Un tope-là à la fois : le tien pour Bob attend encore.']);
});

test('a guest and someone in jail cannot offer one, nor take one, nor be offered one', async () => {
  const { ana, bob, keys } = await twoOnThePage();
  assert.equal((await doing(ana, { five: keys.bob })).status, 200);

  // Bob goes to jail: Ana's offer is off, and he can do nothing about it.
  sendToJail('nobody', keys.bob);
  assert.equal((await poll(ana)).people.find((person) => person.key === keys.ana).five, undefined);
  for (const body of [{ clap: keys.ana }, { five: keys.ana }]) {
    const answer = await doing(bob, body);
    assert.deepEqual([answer.status, answer.error], [403, 'jailed'], JSON.stringify(body));
  }
  const toJail = await doing(ana, { five: keys.bob });
  assert.deepEqual([toJail.status, toJail.error, toJail.message], [409, 'jailed_person', 'En prison, pas de tope-là.']);

  // « sur invitation », Gus only watches: refused before anything else, and not on the floor for anyone to pick.
  assert.equal(setMode('invite').outcome, 'done');
  const gus = browser('Gus');
  assert.equal((await poll(gus)).guest, true);
  for (const body of [{ five: keys.ana }, { clap: keys.ana }]) {
    const answer = await doing(gus, body);
    assert.deepEqual([answer.status, answer.error], [403, 'guest'], JSON.stringify(body));
  }
  assert.deepEqual(offerFive('someone', keyOf(gus.id())), { outcome: 'unknown' });
});

test('too many tries in a row are refused, whatever they are', async () => {
  const { ana } = await twoOnThePage();
  for (let i = 0; i < 12; i += 1) assert.equal((await doing(ana, { five: 'nobody' })).status, 404);
  const answer = await doing(ana, { five: 'nobody' });
  assert.deepEqual([answer.status, answer.error], [429, 'rate_limited']);
});
