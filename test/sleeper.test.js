// The one who sleeps on the bench (lib/eggs/sleeper.js): each outcome of a
// poke on the server's dice, the wait between two, the blow that leaves the
// poker stuck for a while, and the hat. The dice and the time are given here.

import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';

process.env.LAVALINK_URL = 'http://lavalink.test';
process.env.LAVALINK_PASSWORD = 'secret';
process.env.SECRET = 'a-secret-for-the-tests-0123456789';
process.env.COOLDOWN_SECONDS = '0';
delete process.env.ACCESS_CODE;
delete process.env.ADMIN_CODE_HASHES;

const { POST: pressRoute } = await import('../api/egg.js');
const { GET: queue, POST: post } = await import('../api/queue.js');
const sleeper = await import('../lib/eggs/sleeper.js');
const { resetEggs } = await import('../lib/eggs.js');
const { resetEvents } = await import('../lib/events.js');
const { mishapOf, resetMishaps } = await import('../lib/mishaps.js');
const { resetPeople, setMode } = await import('../lib/people.js');
const { journalOf, resetRoom } = await import('../lib/room.js');
const { finderOf, has, resetWardrobe } = await import('../lib/wardrobe.js');
const { bless } = await import('../lib/luck.js');

const { CHANCES, POKE_EVERY_MS, SHARD_MS, press } = sleeper;
// The dice, for each outcome: CHANCES are drawn in their order, shard then hat.
const SLEEP = () => 0.5;
const SHARD = () => 0.01;
const HAT = () => CHANCES.shard + 0.01;

let address = 0;

/** One browser that keeps its cookies and polls as the page does. */
function browser(name) {
  const jar = new Map();
  address += 1;
  const open = async (handler, path, body) => {
    const cookie = [...jar].map(([key, value]) => `${key}=${value}`).join('; ');
    const res = await handler(
      new Request(`http://localhost${path}`, {
        method: body ? 'POST' : 'GET',
        headers: {
          'x-forwarded-for': `10.7.0.${address}`,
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
  open.jar = jar;
  return open;
}

/** Who `open` is to an egg, once its page has polled: what the route would read from its cookies. */
async function finderFor(open) {
  await open(queue, '/api/queue');
  const cookie = [...open.jar].map(([key, value]) => `${key}=${value}`).join('; ');
  return finderOf(new Request('http://localhost/api/egg', { headers: { cookie } }));
}

beforeEach(() => {
  resetRoom();
  resetPeople();
  resetEvents();
  resetEggs();
  resetMishaps();
  resetWardrobe();
});

afterEach(() => resetWardrobe());

test('the chances and the waits are those said', () => {
  assert.deepEqual(CHANCES, { shard: 0.17, hat: 0.03 });
  assert.equal(POKE_EVERY_MS, 20_000);
  assert.equal(SHARD_MS, 120_000);
});

test('most of the time they sleep on; a poke during the wait only gets a snore', async () => {
  const finder = await finderFor(browser('Anne'));
  assert.deepEqual(press({ finder, now: 1_000, random: SLEEP }), { outcome: 'sleep' });
  assert.deepEqual(press({ finder, now: 20_999, random: SHARD }), { outcome: 'snore' });
  assert.equal(mishapOf(finder.visitorId, 21_000), null);
  assert.deepEqual(press({ finder, now: 21_000, random: SLEEP }), { outcome: 'sleep' });
  assert.deepEqual(journalOf(null), []);
});

test('a blow leaves the poker stuck with the shard, for everyone, and says so in one line', async () => {
  const anne = browser('Anne');
  const bob = browser('Bob');
  await bob(queue, '/api/queue');
  const finder = await finderFor(anne);
  const now = Date.now();
  assert.deepEqual(press({ finder, now, random: SHARD }), { outcome: 'shard', seconds: 120 });
  assert.deepEqual(mishapOf(finder.visitorId, now + 1), { kind: 'shard', at: now, until: now + SHARD_MS, stuck: true });
  const seen = (await (await bob(queue, '/api/queue')).json()).people.find((one) => !one.you);
  assert.equal(seen.mishap.kind, 'shard');
  assert.ok(seen.mishap.left > 110 && seen.mishap.left <= 120);
  const lines = journalOf(null).map((line) => `${line.who.name} ${line.text}`);
  assert.deepEqual(lines, ['Anne s’est pris un coup de tesson sur le crâne']);

  // While it lasts, the pokes are refused with why, even once the wait is over.
  assert.deepEqual(press({ finder, now: now + 30_000, random: HAT }), { outcome: 'stuck', seconds: 90 });
  assert.deepEqual(press({ finder, now: now + SHARD_MS, random: SLEEP }), { outcome: 'sleep' });
});

test('while stuck, the avatar may not dance, but may still speak and chat; after, it dances again', async () => {
  const anne = browser('Anne');
  const finder = await finderFor(anne);
  // A blow that began long ago: it ends in 80 ms.
  press({ finder, now: Date.now() - SHARD_MS + 80, random: SHARD });
  const refused = await anne(post, '/api/queue', { move: 'spin' });
  assert.equal(refused.status, 409);
  const said = await refused.json();
  assert.equal(said.error, 'stuck');
  assert.match(said.message, /sonné/);
  assert.equal((await anne(post, '/api/queue', { say: 'Encore !' })).status, 200);
  assert.equal((await anne(post, '/api/queue', { chat: 'Aïe.' })).status, 200);
  await new Promise((done) => setTimeout(done, 100));
  assert.equal((await anne(post, '/api/queue', { move: 'spin' })).status, 200);
});

test('now and then they hand over the hat; someone who has it gets a shrug', async () => {
  const finder = await finderFor(browser('Anne'));
  assert.deepEqual(press({ finder, now: 1_000, random: HAT }), { outcome: 'hat', found: 'note-hat' });
  assert.equal(has(finder.owner, 'note-hat'), true);
  assert.deepEqual(journalOf(null).map((line) => line.text), ['a déniché : Chapeau note de musique (rare)']);
  assert.deepEqual(press({ finder, now: 30_000, random: HAT }), { outcome: 'shrug' });
  assert.equal(journalOf(null).length, 1);
});

test('nothing for a guest, nor for a request without a visitor', async () => {
  setMode('invite');
  const gus = browser('Gus');
  const finder = await finderFor(gus);
  assert.equal(finder.guest, true);
  assert.deepEqual(press({ finder, now: 1_000, random: HAT }), {});
  assert.deepEqual(press({ finder: { visitorId: null, owner: null }, now: 1_000, random: HAT }), {});
  assert.equal((await gus(pressRoute, '/api/egg', { egg: 'sleeper' })).status, 403);
  assert.deepEqual(journalOf(null), []);
});

test('the route presses it, for someone present', async () => {
  const anne = browser('Anne');
  await anne(queue, '/api/queue');
  const res = await anne(pressRoute, '/api/egg', { egg: 'sleeper' });
  assert.equal(res.status, 200);
  assert.ok(['sleep', 'shard', 'hat'].includes((await res.json()).outcome));
  // The next one, right after, is a snore whatever the dice.
  const next = await (await anne(pressRoute, '/api/egg', { egg: 'sleeper' })).json();
  assert.ok(['snore', 'stuck'].includes(next.outcome));
});

test('luck doubles the chance of the hat, never that of a blow, for whoever made an offering only', async () => {
  const anne = await finderFor(browser('Anne'));
  const bob = await finderFor(browser('Bob'));
  bless(anne.owner, 1_000);
  // Past the hat's three in a hundred, within its six.
  const roll = () => CHANCES.shard + 0.04;
  assert.deepEqual(press({ finder: anne, now: 1_000, random: roll }), { outcome: 'hat', found: 'note-hat' });
  assert.deepEqual(press({ finder: bob, now: 1_000, random: roll }), { outcome: 'sleep' });
  // The blow keeps its 17 in a hundred, lucky or not.
  assert.equal(press({ finder: anne, now: 30_000, random: () => CHANCES.shard - 0.01 }).outcome, 'shard');
});
