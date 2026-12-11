// The counter of the back room (lib/secret-shop.js, api/secret-shop.js): what it
// sells and at what price, how the pieces are drawn, what it refuses, a purchase
// and what the room is told of it, two purchases at once, and who may buy. The
// cook asks the tests' own question; the handlers are called as the server calls
// them, with the fake Redis of test/fake-redis.js for what is kept.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, test } from 'node:test';

import { POST as changePeople } from '../api/people.js';
import { GET as queue } from '../api/queue.js';
import { GET as cook, POST as answerCook } from '../api/secret.js';
import { GET as lookAt, POST as buyAt } from '../api/secret-shop.js';
import { resetAudio } from '../lib/audio.js';
import { resetEvents } from '../lib/events.js';
import { resetLineup } from '../lib/lineup.js';
import { resetPeople, setMode } from '../lib/people.js';
import { resetPlaylists } from '../lib/playlists.js';
import { journalOf, resetRoom } from '../lib/room.js';
import { hashOf as answerHash, resetSecret } from '../lib/secret.js';
import { buy, CATALOGUE, counterOf } from '../lib/secret-shop.js';
import { chipsOf, credit, dumpPurse, resetPurse, tableOpen } from '../lib/secret-table.js';
import { SNAPSHOTS } from '../lib/snapshots.js';
import { startStore, status, stopStore } from '../lib/store.js';
import { grant, has, itemOf, owns, resetWardrobe } from '../lib/wardrobe.js';
import { WON, WON_ITEMS } from '../public/won.js';
import { fakeRedis } from './fake-redis.js';

const ORIGIN = 'https://songs.example';
const CODE = 'sésame 42';
const ADMIN_CODE = 'la clé du chef';
const sha = (text) => createHash('sha256').update(text).digest('hex');
let run = 0;

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

async function until(check, ms = 5000) {
  const end = performance.now() + ms;
  while (!(await check())) {
    if (performance.now() > end) throw new Error('Waited too long');
    await wait(10);
  }
}

// --- Browsers ------------------------------------------------------------------------------

function call(path, { method = 'GET', headers = {}, body } = {}) {
  return new Request(ORIGIN + path, {
    method,
    headers: {
      host: 'songs.example',
      'x-forwarded-proto': 'https',
      'x-forwarded-host': 'songs.example',
      'x-forwarded-for': `10.8.0.${run % 250}`,
      'x-access-code': encodeURIComponent(CODE),
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

/** One visitor's browser, named `name`: it keeps its cookies, sends its look as the page does, and reads each answer as JSON. */
function browser(name = 'Anne') {
  const jar = new Map();
  const open = async (handler, path, options = {}) => {
    const cookie = [...jar].map(([key, value]) => `${key}=${value}`).join('; ');
    const avatar = encodeURIComponent(JSON.stringify({ name, style: 0, color: 0, body: 0, extra: 0 }));
    const res = await handler(call(path, { ...options, headers: { 'x-avatar': avatar, ...options.headers, ...(cookie && { cookie }) } }));
    for (const line of res.headers.getSetCookie()) {
      const pair = line.split(';')[0];
      jar.set(pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1));
    }
    return { status: res.status, ...(await res.json()) };
  };
  open.jar = jar;
  return open;
}

/** Lets `open` down to the back room: the cook's question, answered right. */
async function letDown(open) {
  await open(cook, '/api/secret');
  assert.equal((await open(answerCook, '/api/secret', { method: 'POST', body: { answer: 'test' } })).right, true);
  return open;
}

/** A browser the cook let down, seen once in the room. */
async function downstairs(name) {
  run += 1;
  const open = browser(name);
  await open(queue, '/api/queue');
  return letDown(open);
}

const counter = (open) => open(lookAt, '/api/secret-shop');
const buying = (open, id) => open(buyAt, '/api/secret-shop', { method: 'POST', body: { buy: id } });
/** The owner `open` buys for, as a plain visitor: its visitor id, from the cookie the server gave it. */
const visitorOf = (open) => `v:${open.jar.get('sr_id').split('.')[0]}`;
const piece = (shop, id) => shop.pieces.find((one) => one.id === id);

beforeEach(() => {
  run += 1;
  process.env.LAVALINK_URL = 'http://lavalink.test:2333';
  process.env.LAVALINK_PASSWORD = 'lava-pass';
  process.env.ACCESS_CODE = CODE;
  process.env.COOLDOWN_SECONDS = '0';
  process.env.ADMIN_CODE_HASHES = sha(ADMIN_CODE);
  delete process.env.SECRET;
  for (const name of ['REDIS_URL', 'REDIS_HOST', 'REDIS_PORT', 'REDIS_USER', 'REDIS_PASSWORD', 'REDIS_DB']) delete process.env[name];
  resetRoom();
  resetLineup();
  resetPlaylists();
  resetAudio();
  resetEvents();
  resetPeople();
  resetWardrobe();
  resetSecret([{ question: 'Test ?', hashes: [answerHash('test')] }]);
  resetPurse();
  globalThis.fetch = async () => new Response('', { status: 404 });
});

afterEach(() => {
  stopStore();
  resetPurse();
});

// --- What it sells ---------------------------------------------------------------------------

test('the catalogue sells registered items, once each, at whole prices, the grail last', () => {
  assert.deepEqual(
    CATALOGUE.map(({ id, price }) => [id, price]),
    [
      ['color-orange', 400],
      ['color-violet', 400],
      ['color-green', 400],
      ['color-blue', 400],
      ['color-white', 400],
      ['extra-hat', 800],
      ['extra-visor', 1500],
      ['extra-fan', 3000],
      ['extra-chain', 5000],
      ['body-chip', 5000],
      ['body-card', 8000],
      ['body-slot', 12000],
      ['color-jackpot', 25000],
    ],
  );
  assert.equal(new Set(CATALOGUE.map(({ id }) => id)).size, CATALOGUE.length);
  for (const { id, price } of CATALOGUE) {
    assert.ok(itemOf(id), `${id} is an item`);
    assert.ok(Number.isSafeInteger(price) && price > 0, `${id} has a price`);
  }
  // What is found elsewhere is not for sale.
  for (const id of ['body-ghost', 'body-cat', 'body-bear', 'extra-shades', 'extra-antennas', 'extra-bowtie']) {
    assert.equal(CATALOGUE.some((one) => one.id === id), false, id);
  }
});

test('the pieces made for the counter take their numbers, and are drawn in both styles', () => {
  const made = WON_ITEMS.filter((item) => item.n >= WON && CATALOGUE.some(({ id }) => id === item.id));
  assert.deepEqual(
    made.map((item) => [item.id, item.list, item.n, item.rare]),
    [
      ['extra-visor', 'extra', 310, false],
      ['extra-fan', 'extra', 311, false],
      ['extra-chain', 'extra', 312, false],
      ['body-chip', 'body', 310, false],
      ['body-card', 'body', 311, false],
      ['body-slot', 'body', 312, false],
      ['color-jackpot', 'color', 310, true],
    ],
  );
  const styles = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
  for (const item of made) {
    assert.ok(item.name.trim(), item.id);
    if (item.list === 'color') {
      assert.match(item.value, /^#[0-9a-f]{6}$/i);
      // Its effect is played by the style sheet that every page loads.
      assert.ok(styles.includes(`[data-effect="${item.effect}"]`), item.effect);
      continue;
    }
    assert.ok(item.shape.length > 20, item.id);
    assert.ok(item.pixels.rows.length > 0, item.id);
    const width = 12 - 2 * (item.pixels.left ?? 0);
    for (const row of item.pixels.rows) assert.match(row, new RegExp(`^[.#cokweyrgd]{${width}}$`), item.id);
    if (item.list === 'body') {
      assert.equal(item.pixels.rows.length, 14, item.id);
      assert.ok(Number.isInteger(item.top) && Number.isInteger(item.pixels.top) && Number.isInteger(item.pixels.eye), item.id);
    } else {
      assert.equal(typeof item.onHead, 'boolean', item.id);
    }
  }
});

// --- Buying ------------------------------------------------------------------------------------

test('a purchase takes the price, hands the piece over, and the room reads it in the journal', async () => {
  const open = await downstairs('Anne');
  let { shop } = await counter(open);
  assert.equal(shop.chips, 0);
  assert.equal(shop.pieces.length, CATALOGUE.length);
  assert.deepEqual(piece(shop, 'body-chip'), { id: 'body-chip', list: 'body', n: 310, name: 'Jeton', rare: false, price: 5000, owned: false });

  credit(visitorOf(open), 30_000, 'test');
  const bought = await buying(open, 'body-chip');
  assert.equal(bought.status, 200);
  assert.deepEqual(bought.bought, { id: 'body-chip', name: 'Jeton', rare: false });
  assert.equal(bought.shop.chips, 25_000);
  assert.equal(piece(bought.shop, 'body-chip').owned, true);
  assert.equal(has(visitorOf(open), 'body-chip'), true);

  const grail = await buying(open, 'color-jackpot');
  assert.equal(grail.status, 200);
  assert.equal(grail.shop.chips, 0);
  assert.deepEqual(owns(visitorOf(open)), ['color-jackpot', 'body-chip']);

  // The room is told who treated themselves to what, and never where.
  const lines = journalOf(null).map((line) => `${line.who?.name} ${line.text}`);
  assert.deepEqual(lines.slice(0, 2), ['Anne s’est offert : Jackpot (rare)', 'Anne s’est offert : Jeton']);
  assert.ok(lines.every((line) => !/comptoir|cuistot|jeton/i.test(line.replace('Jeton', ''))));
  // Her page sees it at its next poll: the editor offers it.
  const polled = await open(queue, '/api/queue');
  assert.deepEqual(polled.owns, ['color-jackpot', 'body-chip']);
  ({ shop } = await counter(open));
  assert.equal(shop.chips, 0);
});

test('a purchase that cannot be made is refused, and changes nothing', async () => {
  const open = await downstairs('Bob');
  await counter(open);
  const owner = visitorOf(open);
  credit(owner, 1000, 'test');
  grant(owner, 'extra-hat');
  await wait(300);
  const same = async (id, error, status = 409) => {
    const before = [chipsOf(owner), owns(owner).join(), journalOf(null).length];
    const answer = await buying(open, id);
    assert.deepEqual([answer.status, answer.error], [status, error], String(id));
    assert.ok(answer.message);
    assert.deepEqual([chipsOf(owner), owns(owner).join(), journalOf(null).length], before, String(id));
    assert.equal(answer.shop.chips, chipsOf(owner));
    await wait(300);
    return answer;
  };
  // Not for sale, or no piece at all.
  for (const id of ['nope', 'body-ghost', 'extra-bowtie', '', 42, null, ['color-blue']]) await same(id, 'unknown');
  // Owned: refused before any chip is taken, even with the chips there.
  await same('extra-hat', 'owned');
  // Too dear: what is missing is said.
  const short = await same('extra-visor', 'short');
  assert.match(short.message, /500/);
  // A cheap one goes through.
  assert.equal((await buying(open, 'color-blue')).status, 200);
  assert.equal(chipsOf(owner), 600);
  await wait(260);
  await same('color-blue', 'owned');
  // At the library's level too: an owner without a chip who owns the piece hears « owned ».
  assert.equal(buy({ visitorId: 'nobody-here' }, 'color-white').error, 'short');
  grant('v:nobody-here', 'color-white');
  assert.equal(buy({ visitorId: 'nobody-here' }, 'color-white').error, 'owned');
  assert.equal(buy({ visitorId: null }, 'color-white').error, 'unknown');
});

test('two purchases at once of the same piece, from one browser or two of the same person, pay once', async () => {
  // A double click.
  const open = await downstairs('Cleo');
  await counter(open);
  const owner = visitorOf(open);
  credit(owner, 2000, 'test');
  const answers = await Promise.all([buying(open, 'extra-visor'), buying(open, 'extra-visor')]);
  assert.deepEqual(answers.map((one) => one.status).sort(), [200, 409]);
  assert.equal(answers.find((one) => one.status === 409).error, 'owned');
  assert.equal(chipsOf(owner), 500);
  assert.equal(journalOf(null).filter((line) => line.text.includes('Visière')).length, 1);

  // Two browsers of one person, each let down, buying at the same time.
  run += 1;
  const boss = browser('Boss');
  assert.equal((await boss(queue, '/api/queue', { headers: { 'x-admin': encodeURIComponent(ADMIN_CODE) } })).admin, true);
  const added = await boss(changePeople, '/api/people', { method: 'POST', body: { add: 'Dana' } });
  const key = new URL(added.link).searchParams.get('k');
  const [laptop, phone] = [browser('Dana'), browser('Dana')];
  for (const one of [laptop, phone]) {
    await one(queue, '/api/queue', { headers: { 'x-key': encodeURIComponent(key) } });
    await letDown(one);
  }
  assert.equal((await counter(laptop)).shop.chips, 0);
  const person = `p:${added.person.id}`;
  credit(person, 8000, 'test');
  assert.equal((await counter(phone)).shop.chips, 8000);
  const both = await Promise.all([buying(laptop, 'body-card'), buying(phone, 'body-card')]);
  assert.deepEqual(both.map((one) => one.status).sort(), [200, 409]);
  assert.equal(chipsOf(person), 0);
  assert.deepEqual(owns(person), ['body-card']);
  // And two different pieces at once, with the chips for one only: one goes through.
  credit(person, 5000, 'test');
  await wait(1100);
  const two = await Promise.all([buying(laptop, 'extra-chain'), buying(phone, 'body-chip')]);
  assert.deepEqual(two.map((one) => one.status).sort(), [200, 409]);
  assert.equal(two.find((one) => one.status === 409).error, 'short');
  assert.equal(chipsOf(person), 0);
  assert.equal(owns(person).length, 2);
});

test('what a visitor bought goes with its chips to their person when the browser opens the link', async () => {
  const open = await downstairs('Eve');
  await counter(open);
  credit(visitorOf(open), 1200, 'test');
  assert.equal((await buying(open, 'extra-hat')).status, 200);

  const boss = browser('Boss');
  await boss(queue, '/api/queue', { headers: { 'x-admin': encodeURIComponent(ADMIN_CODE) } });
  const added = await boss(changePeople, '/api/people', { method: 'POST', body: { add: 'Eve' } });
  const key = new URL(added.link).searchParams.get('k');
  await open(queue, '/api/queue', { headers: { 'x-key': encodeURIComponent(key) } });
  await wait(260);
  const { shop } = await counter(open);
  assert.equal(shop.chips, 400);
  assert.equal(piece(shop, 'extra-hat').owned, true);
  const person = `p:${added.person.id}`;
  assert.equal(has(person, 'extra-hat'), true);
  assert.equal(chipsOf(person), 400);
  // Bought again from the person's side: refused, as owned.
  assert.equal((await buying(open, 'extra-hat')).error, 'owned');
});

// --- Who may buy -------------------------------------------------------------------------------

test('the counter is for a browser the back room is open to, as JSON, a few requests a second', async () => {
  run += 1;
  const stranger = browser('Gus');
  await stranger(queue, '/api/queue');
  for (const answer of [await counter(stranger), await buying(stranger, 'color-blue')]) {
    assert.deepEqual([answer.status, answer.error, answer.shop], [403, 'closed', undefined]);
  }
  assert.equal(dumpPurse(), null);

  const open = await downstairs('Hana');
  assert.equal((await counter(open)).status, 200);
  const form = await open(buyAt, '/api/secret-shop', { method: 'POST', headers: { 'content-type': 'text/plain' } });
  assert.equal(form.status, 415);
  let limited = null;
  for (let i = 0; i < 8 && !limited; i += 1) {
    const answer = await counter(open);
    if (answer.status === 429) limited = answer;
  }
  assert.equal(limited?.error, 'rate_limited');
  await wait(1100);
  assert.equal((await counter(open)).status, 200);

  // « Sur invitation », a guest is turned back, even with the room open to them.
  assert.equal(setMode('invite').outcome, 'done');
  const guest = await buying(open, 'color-blue');
  assert.deepEqual([guest.status, guest.error], [403, 'guest']);
});

test('until the purses are back from the store, nothing is sold', async (t) => {
  const redis = await fakeRedis();
  t.after(() => redis.close());
  redis.data.set('sr:purse', JSON.stringify({ v: 1, owners: [['v:regular', 5, 9000, true, null, []]] }));
  await redis.stop();
  assert.equal(await startStore(SNAPSHOTS, { settings: redis.settings, log: () => {}, restoreMs: 200, gatherMs: 10 }), false);
  assert.equal(status().state, 'waiting');
  assert.equal(tableOpen(), false);
  assert.equal(buy({ visitorId: 'regular' }, 'color-blue').error, 'counting');
  assert.equal(has('v:regular', 'color-blue'), false);

  const open = await downstairs('Ivy');
  const waiting = await buying(open, 'color-blue');
  assert.deepEqual([waiting.status, waiting.error], [503, 'counting']);

  await redis.start();
  await until(() => status().state === 'active', 8000);
  assert.equal(buy({ visitorId: 'regular' }, 'color-blue').item.id, 'color-blue');
  assert.equal(chipsOf('v:regular'), 8600);
  assert.equal(counterOf('v:regular').pieces.find((one) => one.id === 'color-blue').owned, true);
});
