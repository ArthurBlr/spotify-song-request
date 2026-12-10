// The generous ones (lib/generous.js): the gifts the room accepted are counted
// per owner, one every twenty seconds at most, kept with the wardrobe, and the
// twentieth hands out the bow tie; then nothing is counted any more.

import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

process.env.LAVALINK_URL = 'http://lavalink.test';
process.env.LAVALINK_PASSWORD = 'secret';
process.env.SECRET = 'a-secret-for-the-tests-0123456789';
delete process.env.ACCESS_CODE;
delete process.env.ADMIN_CODE_HASHES;

const { countGift, GIFT_GAP_MS, GIFTS_NEEDED, ITEM } = await import('../lib/generous.js');
const { GET: poll, POST: post } = await import('../api/queue.js');
const { resetPeople } = await import('../lib/people.js');
const { journalOf, resetRoom } = await import('../lib/room.js');
const { dumpWardrobe, has, itemOf, markOf, resetWardrobe, restoreWardrobe } = await import('../lib/wardrobe.js');

const giver = (name, more = {}) => ({ visitorId: name, personId: null, admin: false, guest: false, ...more });

/** Counts `count` gifts of `who`, a gap apart from `from` on, and gives the last answer. */
function gifts(who, count, from = 0) {
  let told;
  for (let i = 0; i < count; i += 1) told = countGift(who, from + i * GIFT_GAP_MS);
  return told;
}

beforeEach(() => {
  resetRoom();
  resetPeople();
  resetWardrobe();
});

test('twenty gifts, twenty seconds apart, give the bow tie, an item that waited to be handed out', () => {
  assert.equal(GIFTS_NEEDED, 20);
  assert.equal(GIFT_GAP_MS, 20_000);
  assert.equal(itemOf(ITEM)?.name, 'Nœud papillon');
  assert.equal(gifts(giver('ada'), 19), 19);
  assert.equal(has('v:ada', ITEM), false);
  assert.equal(markOf('v:ada', 'gifts'), 19);
  assert.equal(countGift(giver('ada'), 19 * GIFT_GAP_MS), 20);
  assert.equal(has('v:ada', ITEM), true);
  const line = journalOf('someone-else').find((one) => one.text.includes('Nœud papillon'));
  assert.equal(line?.text, 'se voit offrir : Nœud papillon');
});

test('a gift too soon after the last one that counted does not count', () => {
  assert.equal(countGift(giver('ada'), 1_000), 1);
  assert.equal(countGift(giver('ada'), 1_000 + GIFT_GAP_MS - 1), null);
  assert.equal(countGift(giver('ada'), 1_000 + GIFT_GAP_MS + 5_000), 2);
  // The wait runs from the gift that counted, not from the one refused.
  assert.equal(countGift(giver('ada'), 1_000 + 2 * GIFT_GAP_MS + 4_000), null);
  assert.equal(countGift(giver('ada'), 1_000 + 2 * GIFT_GAP_MS + 5_000), 3);
  assert.equal(markOf('v:ada', 'gifts'), 3);
  // Each owner waits on their own.
  assert.equal(countGift(giver('bob'), 1_000 + 2 * GIFT_GAP_MS + 5_001), 1);
});

test('once the bow tie is owned, nothing is counted', () => {
  gifts(giver('ada'), GIFTS_NEEDED);
  assert.equal(has('v:ada', ITEM), true);
  assert.equal(countGift(giver('ada'), 100 * GIFT_GAP_MS), null);
  assert.equal(markOf('v:ada', 'gifts'), GIFTS_NEEDED);
  const found = journalOf('x').filter((one) => one.text.includes('Nœud papillon'));
  assert.equal(found.length, 1);
});

test('nothing counts for a guest, nor without a visitor', () => {
  assert.equal(gifts(giver('gus', { guest: true }), GIFTS_NEEDED), null);
  assert.equal(markOf('v:gus', 'gifts'), null);
  assert.equal(has('v:gus', ITEM), false);
  assert.equal(countGift(giver(null), 0), null);
  assert.equal(countGift(null, 0), null);
});

test('the count is kept for the person of a link, and outlives a restart', () => {
  const laptop = giver('laptop', { personId: 'jordan' });
  assert.equal(gifts(laptop, 12), 12);
  assert.equal(markOf('p:jordan', 'gifts'), 12);
  const data = JSON.parse(JSON.stringify(dumpWardrobe()));
  resetWardrobe();
  assert.equal(restoreWardrobe(data), true);
  // Another browser of the same person goes on from there; the wait was in memory and is gone.
  const phone = giver('phone', { personId: 'jordan' });
  assert.equal(countGift(phone, 12 * GIFT_GAP_MS), 13);
  assert.equal(gifts(phone, 7, 13 * GIFT_GAP_MS), 20);
  assert.equal(has('p:jordan', ITEM), true);
});

// --- Through the route --------------------------------------------------------------

/** One visitor's browser: it keeps the cookies the server hands out and sends them back. */
function browser(ip) {
  const jar = new Map();
  return async (handler, body) => {
    const cookie = [...jar].map(([name, value]) => `${name}=${value}`).join('; ');
    const headers = { host: 'songs.example', 'x-forwarded-proto': 'https', 'x-forwarded-for': ip, ...(cookie && { cookie }) };
    if (body) headers['content-type'] = 'application/json';
    const res = await handler(
      new Request('https://songs.example/api/queue', { method: body ? 'POST' : 'GET', headers, body: body && JSON.stringify(body) }),
    );
    for (const line of res.headers.getSetCookie()) {
      const pair = line.split(';')[0];
      jar.set(pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1));
    }
    return res;
  };
}

test('gifts given through the page count, and the twentieth brings the bow tie to the giver', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-02-01T10:00:00Z') });
  const alice = browser('10.9.0.1');
  const bob = browser('10.9.0.2');
  await (await alice(poll)).json();
  const { people } = await (await bob(poll)).json();
  const her = people.find((one) => !one.you);
  const him = people.find((one) => one.you);
  assert.ok(her && him);

  // Two gifts in a row: both are shown to the room, one counts.
  assert.equal((await alice(post, { gift: '👏', to: him.key })).status, 200);
  assert.equal((await alice(post, { gift: '❤️', to: him.key })).status, 200);
  // A gift the room refuses counts for nothing.
  assert.equal((await alice(post, { gift: '👏', to: her.key })).status, 400);
  for (let i = 1; i < GIFTS_NEEDED; i += 1) {
    t.mock.timers.tick(GIFT_GAP_MS);
    // Both stay present: a poll from each.
    await bob(poll);
    const mine = await (await alice(poll)).json();
    assert.equal((mine.owns ?? []).includes(ITEM), false, `before gift ${i + 1}`);
    assert.equal((await alice(post, { gift: '👏', to: him.key })).status, 200);
  }
  const after = await (await alice(poll)).json();
  assert.ok(after.owns.includes(ITEM));
  assert.ok(after.journal.some((line) => line.text === 'se voit offrir : Nœud papillon'));
  // Bob gave nothing: nothing for him.
  assert.equal((await (await bob(poll)).json()).owns?.includes(ITEM) ?? false, false);
});
