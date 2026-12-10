// The wardrobe: avatar items won, who owns them, and what the room makes of
// them (lib/wardrobe.js, its part in lib/room.js and api/queue.js). The tests
// put two items of their own in the registry: the real one may be empty. The
// handlers are called as the server calls them, with the fake Redis of
// test/fake-redis.js for what is kept: no player, no network.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, test } from 'node:test';

import { POST as changePeople } from '../api/people.js';
import { GET as queue, POST as post } from '../api/queue.js';
import { WON, WON_ITEMS } from '../public/won.js';
import { resetAudio } from '../lib/audio.js';
import { resetEvents } from '../lib/events.js';
import { resetLineup } from '../lib/lineup.js';
import { resetPeople, setMode } from '../lib/people.js';
import { resetPlaylists } from '../lib/playlists.js';
import { cleanAvatar, journalOf, resetRoom } from '../lib/room.js';
import { SNAPSHOTS } from '../lib/snapshots.js';
import { flushStore, startStore, status, stopStore } from '../lib/store.js';
import {
  award,
  draw,
  dumpWardrobe,
  finderOf,
  grant,
  has,
  itemCount,
  mayTry,
  OWNERS_MAX,
  ownerOf,
  owns,
  registryProblem,
  resetWardrobe,
  restoreWardrobe,
  settleOwner,
  wonNumbers,
} from '../lib/wardrobe.js';
import { fakeRedis } from './fake-redis.js';

const ORIGIN = 'https://songs.example';
const CODE = 'sésame 42';
const ADMIN_CODE = 'la clé du chef';
const hashOf = (text) => createHash('sha256').update(text).digest('hex');

// Two items of the tests' own: never the real ones.
const HAT = { id: 'test-hat', list: 'extra', n: 300, name: 'Chapeau test', rare: false };
const SUIT = { id: 'test-suit', list: 'body', n: 300, name: 'Costume test', rare: true };
const ITEMS = [HAT, SUIT];

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

async function until(check, ms = 5000) {
  const end = performance.now() + ms;
  while (!(await check())) {
    if (performance.now() > end) throw new Error('Waited too long');
    await wait(10);
  }
}

// --- Browsers ------------------------------------------------------------------------

let run = 0;

function call(path, { method = 'GET', headers = {}, body } = {}) {
  return new Request(ORIGIN + path, {
    method,
    headers: {
      host: 'songs.example',
      'x-forwarded-proto': 'https',
      'x-forwarded-host': 'songs.example',
      'x-forwarded-for': `10.9.0.${run}`,
      'x-access-code': encodeURIComponent(CODE),
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

/** One visitor's browser: it keeps its cookies, and sends `look` with each poll as the page does. */
function browser(name, look = {}) {
  const jar = new Map();
  const open = async (handler, path, options = {}) => {
    const cookie = [...jar].map(([key, value]) => `${key}=${value}`).join('; ');
    const avatar = encodeURIComponent(JSON.stringify({ name, style: 1, color: 2, body: 3, extra: 0, ...open.look }));
    const res = await handler(call(path, { ...options, headers: { 'x-avatar': avatar, ...options.headers, ...(cookie && { cookie }) } }));
    for (const line of res.headers.getSetCookie()) {
      const pair = line.split(';')[0];
      jar.set(pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1));
    }
    return res;
  };
  open.look = look;
  open.jar = jar;
  return open;
}

const poll = async (open, headers = {}) => (await open(queue, '/api/queue', { headers })).json();
const doing = (open, body) => open(post, '/api/queue', { method: 'POST', body });
/** How `open` appears to `viewer` among the people present. */
async function seenBy(viewer, open) {
  const mine = (await poll(open)).people.find((one) => one.you).key;
  return (await poll(viewer)).people.find((one) => one.key === mine).avatar;
}
/** The request an egg's route would get from `open`: what finderOf reads. */
function asked(open) {
  const cookie = [...open.jar].map(([key, value]) => `${key}=${value}`).join('; ');
  return call('/api/egg', { headers: { cookie } });
}

beforeEach(() => {
  run += 1;
  process.env.LAVALINK_URL = 'http://lavalink.test:2333';
  process.env.LAVALINK_PASSWORD = 'lava-pass';
  process.env.ACCESS_CODE = CODE;
  process.env.COOLDOWN_SECONDS = '0';
  process.env.ADMIN_CODE_HASHES = hashOf(ADMIN_CODE);
  delete process.env.SECRET;
  for (const name of ['REDIS_URL', 'REDIS_HOST', 'REDIS_PORT', 'REDIS_USER', 'REDIS_PASSWORD', 'REDIS_DB']) delete process.env[name];
  resetRoom();
  resetLineup();
  resetPlaylists();
  resetAudio();
  resetEvents();
  resetPeople();
  resetWardrobe(ITEMS);
  globalThis.fetch = async () => new Response('', { status: 404 });
});

afterEach(() => {
  stopStore();
  resetWardrobe();
});

// --- The registry ----------------------------------------------------------------------

test('the real registry is well formed, and each of its items is drawn in both styles', () => {
  assert.equal(registryProblem(WON_ITEMS), null);
  for (const item of WON_ITEMS) {
    if (item.list === 'color') assert.match(item.value, /^#[0-9a-f]{6}$/i, item.id);
    else {
      assert.equal(typeof item.shape, 'string', item.id);
      assert.ok(Array.isArray(item.pixels?.rows) && item.pixels.rows.length, item.id);
    }
  }
});

test('a registry with a doubled id or number, or a number below 300, is refused', () => {
  assert.equal(registryProblem(ITEMS), null);
  assert.match(registryProblem([HAT, { ...SUIT, id: HAT.id }]), /twice/);
  assert.match(registryProblem([HAT, { ...SUIT, list: 'extra' }]), /number 300 of extra twice/);
  assert.match(registryProblem([{ ...HAT, n: 120 }]), /bad number/);
  assert.match(registryProblem([{ ...HAT, list: 'shoes' }]), /bad list/);
  assert.match(registryProblem([{ ...HAT, name: ' ' }]), /no name/);
  assert.throws(() => resetWardrobe([HAT, HAT]), /not right/);
  resetWardrobe(ITEMS);
  assert.equal(itemCount(), 2);
  assert.equal(WON, 300);
});

// --- Owners ----------------------------------------------------------------------------

test('an owner holds what was granted, once, and nothing the registry does not have', () => {
  const owner = ownerOf('visitor-1');
  assert.equal(owner, 'v:visitor-1');
  assert.equal(ownerOf('visitor-1', 'jordan'), 'p:jordan');
  assert.equal(ownerOf(null), null);
  assert.deepEqual(owns(owner), []);
  assert.equal(grant(owner, 'test-suit'), true);
  assert.equal(grant(owner, 'test-suit'), false);
  assert.equal(grant(owner, 'no-such-thing'), false);
  assert.equal(grant(owner, 'test-hat'), true);
  assert.equal(has(owner, 'test-hat'), true);
  assert.equal(has('v:someone-else', 'test-hat'), false);
  // Extras after bodies: in the order of the lists of a look.
  assert.deepEqual(owns(owner), ['test-suit', 'test-hat']);
  assert.deepEqual(wonNumbers(owner), { style: [], color: [], body: [300], extra: [300] });

  // An item the registry no longer has is no longer theirs to wear; back in it, it is again.
  resetWardrobe([HAT]);
  assert.equal(restoreWardrobe({ v: 1, owners: [[owner, 1, [['test-hat', 1], ['test-suit', 1]]]] }), true);
  assert.deepEqual(owns(owner), ['test-hat']);
  assert.equal(has(owner, 'test-suit'), false);
  resetWardrobe(ITEMS);
  restoreWardrobe({ v: 1, owners: [[owner, 1, [['test-hat', 1], ['test-suit', 1]]]] });
  assert.equal(has(owner, 'test-suit'), true);
});

test('what a browser found as a visitor moves to its person when it comes with their link', () => {
  grant(ownerOf('laptop'), 'test-hat', 10);
  grant(ownerOf('phone'), 'test-suit', 20);
  assert.equal(settleOwner('laptop', 'jordan', 30), 'p:jordan');
  assert.deepEqual(owns('p:jordan'), ['test-hat']);
  assert.deepEqual(owns('v:laptop'), []);
  settleOwner('phone', 'jordan', 40);
  assert.deepEqual(owns('p:jordan'), ['test-suit', 'test-hat']);
  // Without the link again (taken away), the browser has nothing of its own: it is all the person's.
  assert.equal(settleOwner('laptop', null, 50), 'v:laptop');
  assert.deepEqual(owns('v:laptop'), []);
  assert.deepEqual(dumpWardrobe().owners.map(([owner]) => owner), ['p:jordan']);
});

test(`${OWNERS_MAX} owners are kept at most: the one not seen for the longest goes`, () => {
  for (let i = 0; i < OWNERS_MAX; i += 1) grant(`v:owner-${i}`, 'test-hat', i);
  // Owner 0 came back: owner 1 is now the one seen the longest ago.
  settleOwner('owner-0', null, OWNERS_MAX);
  grant('v:newcomer', 'test-hat', OWNERS_MAX + 1);
  assert.equal(dumpWardrobe().owners.length, OWNERS_MAX);
  assert.equal(has('v:owner-0', 'test-hat'), true);
  assert.equal(has('v:owner-1', 'test-hat'), false);
  assert.equal(has('v:owner-2', 'test-hat'), true);
  assert.equal(has('v:newcomer', 'test-hat'), true);
});

// --- What the room sees ------------------------------------------------------------------

test('a won number is passed on for an owner of it only; anyone else gets the first choice', () => {
  const look = { name: 'Zoé', style: 1, color: 2, body: 300, extra: 300 };
  assert.deepEqual(cleanAvatar(look), { ...look, body: 0, extra: 0 });
  assert.deepEqual(cleanAvatar(look, { vip: true, admin: true }), { ...look, body: 0, extra: 0 });
  assert.deepEqual(cleanAvatar(look, { won: { extra: [300] } }), { ...look, body: 0 });
  assert.deepEqual(cleanAvatar(look, { won: { body: [300], extra: [300] } }), look);
  // A number held in one list says nothing of the same number in another.
  assert.deepEqual(cleanAvatar({ color: 300 }, { won: { body: [300] } }).color, 0);
});

test('/api/queue says what this browser owns, and the others see it worn by its owner only', async () => {
  const anne = browser('Anne', { extra: 300 });
  const bob = browser('Bob');
  const anneFirst = await poll(anne);
  assert.equal(anneFirst.owns, undefined);
  // Not hers yet: the others see her with the first accessory, as she does.
  assert.equal((await seenBy(bob, anne)).extra, 0);

  assert.equal(award(finderOf(asked(anne)), 'test-hat').outcome, 'found');
  const anneNow = await poll(anne);
  assert.deepEqual(anneNow.owns, ['test-hat']);
  assert.equal(anneNow.people.find((one) => one.you).avatar.extra, 300);
  assert.equal((await seenBy(bob, anne)).extra, 300);
  assert.equal((await poll(bob)).owns, undefined);

  // Bob forges the number: the server does not take his page's word for it.
  bob.look = { extra: 300, body: 300 };
  const forged = await seenBy(anne, bob);
  assert.equal(forged.extra, 0);
  assert.equal(forged.body, 0);
  // Nor through the chat, which carries the look too.
  assert.equal((await doing(bob, { chat: 'Coucou' })).status, 200);
  assert.equal((await seenBy(anne, bob)).extra, 0);

  // Anne loses it (the item leaves the registry): she is drawn with the first accessory, without an error.
  const kept = dumpWardrobe();
  resetWardrobe([SUIT]);
  assert.equal(restoreWardrobe(kept), true);
  const after = await anne(queue, '/api/queue');
  assert.equal(after.status, 200);
  assert.equal((await after.json()).owns, undefined);
  assert.equal((await seenBy(bob, anne)).extra, 0);
});

test('a person finds things on one browser and wears them on all of theirs', async () => {
  const boss = browser('Arthur');
  assert.equal((await poll(boss, { 'x-admin': encodeURIComponent(ADMIN_CODE) })).admin, true);
  const added = await (await boss(changePeople, '/api/people', { method: 'POST', body: { add: 'Jordan' } })).json();
  const code = new URL(added.link).searchParams.get('k');

  // Found before the link was opened, as a plain visitor.
  const laptop = browser('Jojo', { body: 300 });
  await poll(laptop);
  assert.equal(award(finderOf(asked(laptop)), 'test-suit').outcome, 'found');
  assert.deepEqual((await poll(laptop, { 'x-key': encodeURIComponent(code) })).owns, ['test-suit']);
  // The phone opens the same link: what the laptop found is there.
  const phone = browser('Jojo', { body: 300 });
  const onPhone = await poll(phone, { 'x-key': encodeURIComponent(code) });
  assert.deepEqual(onPhone.owns, ['test-suit']);
  assert.equal(onPhone.people.find((one) => one.you).avatar.body, 300);
  // Found on the phone, it is the person's too.
  assert.equal(award(finderOf(asked(phone)), 'test-hat').outcome, 'found');
  assert.deepEqual((await poll(laptop)).owns, ['test-suit', 'test-hat']);
});

// --- Handing out ---------------------------------------------------------------------------

test('a find goes in the journal with its name, and « rare » when it is; never twice', async () => {
  const anne = browser('Anne');
  await poll(anne);
  const finder = finderOf(asked(anne));
  assert.equal(finder.owner, `v:${finder.visitorId}`);
  assert.equal(finder.guest, false);
  assert.deepEqual(award(finder, 'test-hat'), { outcome: 'found', item: HAT });
  assert.equal(award(finder, 'test-hat').outcome, 'already');
  assert.equal(award(finder, 'test-suit').outcome, 'found');
  assert.equal(award(finder, 'nope').outcome, 'unknown');
  assert.equal(award({ visitorId: null }, 'test-hat').outcome, 'nobody');
  const lines = (await poll(anne)).journal.map((line) => `${line.who?.name} ${line.text}`);
  assert.deepEqual(lines, ['Anne a déniché : Costume test (rare)', 'Anne a déniché : Chapeau test']);
  // Her avatar shows it to the room.
  const me = (await poll(anne)).people.find((one) => one.you);
  assert.ok(me.acts.some((done) => done.kind === 'did' && done.value === 'found'));
});

test('a guest, « sur invitation », is handed nothing', async () => {
  setMode('invite');
  const gus = browser('Gus');
  assert.equal((await poll(gus)).guest, true);
  const finder = finderOf(asked(gus));
  assert.equal(finder.guest, true);
  assert.equal(award(finder, 'test-hat').outcome, 'nobody');
  assert.deepEqual(journalOf(null), []);
});

test('mayTry lets an owner try an egg once in a while, each egg and each owner apart', () => {
  assert.equal(mayTry('v:a', 'well', 60_000, 1_000), true);
  assert.equal(mayTry('v:a', 'well', 60_000, 30_000), false);
  assert.equal(mayTry('v:a', 'tree', 60_000, 30_000), true);
  assert.equal(mayTry('v:b', 'well', 60_000, 30_000), true);
  assert.equal(mayTry('v:a', 'well', 60_000, 60_999), false);
  assert.equal(mayTry('v:a', 'well', 60_000, 61_000), true);
  assert.equal(mayTry(null, 'well', 60_000, 61_000), false);
});

test('draw picks an outcome by its chance, nothing for the rest, on the server’s random', () => {
  const chances = { hat: 0.1, boots: 0.01 };
  assert.equal(draw(chances, () => 0), 'hat');
  assert.equal(draw(chances, () => 0.0999), 'hat');
  assert.equal(draw(chances, () => 0.1), 'boots');
  assert.equal(draw(chances, () => 0.1099), 'boots');
  assert.equal(draw(chances, () => 0.111), null);
  assert.equal(draw(chances, () => 0.9999), null);
  // More than 1 in all: weights.
  assert.equal(draw({ a: 1, b: 3 }, () => 0.2), 'a');
  assert.equal(draw({ a: 1, b: 3 }, () => 0.3), 'b');
  assert.equal(draw({ a: 1, b: 3 }, () => 0.9999), 'b');
  assert.equal(draw({}, () => 0), null);
  assert.equal(draw({ a: -1, b: Number.NaN }, () => 0), null);
  // Over many draws, about as often as said.
  let seed = 1;
  const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const counts = { hat: 0, boots: 0, null: 0 };
  for (let i = 0; i < 100_000; i += 1) counts[draw(chances, random)] += 1;
  assert.ok(Math.abs(counts.hat - 10_000) < 600, JSON.stringify(counts));
  assert.ok(Math.abs(counts.boots - 1_000) < 200, JSON.stringify(counts));
});

// --- Across a restart ----------------------------------------------------------------------

test('who owns what comes back after a restart, through Redis; a bad snapshot is left aside', async (t) => {
  const redis = await fakeRedis();
  t.after(() => redis.close());
  const lines = [];
  assert.equal(await startStore(SNAPSHOTS, { settings: redis.settings, log: (line) => lines.push(line), gatherMs: 10 }), true);
  // Nothing found: nothing written.
  const anne = browser('Anne', { extra: 300 });
  await poll(anne);
  assert.equal(await flushStore(), true);
  assert.equal(redis.data.has('sr:wardrobe'), false);

  assert.equal(award(finderOf(asked(anne)), 'test-hat').outcome, 'found');
  await until(() => redis.data.has('sr:wardrobe'));
  const before = dumpWardrobe();

  // A new server: empty, then its snapshots.
  stopStore();
  resetWardrobe(ITEMS);
  resetRoom();
  assert.equal((await poll(anne)).owns, undefined);
  resetRoom();
  assert.equal(await startStore(SNAPSHOTS, { settings: redis.settings, log: (line) => lines.push(line) }), true);
  assert.match(lines.at(-1), /sr:wardrobe/);
  assert.deepEqual(dumpWardrobe().owners.map(([owner, , finds]) => [owner, finds]), before.owners.map(([owner, , finds]) => [owner, finds]));
  const back = await poll(anne);
  assert.deepEqual(back.owns, ['test-hat']);
  assert.equal(back.people.find((one) => one.you).avatar.extra, 300);

  for (const bad of [null, { v: 2, owners: [] }, { v: 1, owners: [['x:who', 1, []]] }, { v: 1, owners: [['v:a', 1, [['hat', 'then']]]] }]) {
    assert.equal(restoreWardrobe(bad), false);
  }
  assert.deepEqual((await poll(anne)).owns, ['test-hat']);
});

test('what is found before the snapshot is back is kept, merged with it, and written once it is', async (t) => {
  const redis = await fakeRedis();
  t.after(() => redis.close());
  redis.data.set('sr:wardrobe', JSON.stringify({ v: 1, owners: [['v:old-friend', 5, [['test-suit', 5]]]] }));
  await redis.stop();
  assert.equal(await startStore(SNAPSHOTS, { settings: redis.settings, log: () => {}, restoreMs: 200, gatherMs: 10 }), false);
  assert.equal(status().state, 'waiting');

  const anne = browser('Anne');
  await poll(anne);
  assert.equal(award(finderOf(asked(anne)), 'test-hat').outcome, 'found');

  await redis.start();
  await until(() => status().state === 'active', 8000);
  assert.deepEqual(owns('v:old-friend'), ['test-suit']);
  assert.deepEqual((await poll(anne)).owns, ['test-hat']);
  await until(() => JSON.parse(redis.data.get('sr:wardrobe')).owners.length === 2);
});
