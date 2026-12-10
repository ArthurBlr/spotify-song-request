// The cat on the rail of the rooftop pool (lib/eggs/cat.js): three slow
// strokes give its body; one too soon scares it off until the track changes,
// or for three minutes when nothing plays. The time is given here, and the
// track that plays is put on and taken off through lib/lineup.js.

import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

process.env.LAVALINK_URL = 'http://lavalink.test';
process.env.LAVALINK_PASSWORD = 'secret';
process.env.SECRET = 'a-secret-for-the-tests-0123456789';
delete process.env.ACCESS_CODE;
delete process.env.ADMIN_CODE_HASHES;

const { AWAY_MS, FORGET_MS, PATIENCE_MS, STROKES, press, resetCat } = await import('../lib/eggs/cat.js');
const { eggOf, resetEggs } = await import('../lib/eggs.js');
const { EGGS: PAGE_EGGS } = await import('../public/eggs.js');
const { enqueue, putOn, resetLineup, takeOff } = await import('../lib/lineup.js');
const { grant, has, itemOf, resetWardrobe } = await import('../lib/wardrobe.js');
const { journalOf, resetRoom } = await import('../lib/room.js');
const { resetPeople, setMode } = await import('../lib/people.js');
const { POST: route } = await import('../api/egg.js');

const finder = (name, more = {}) => ({ visitorId: name, personId: null, owner: `v:${name}`, admin: false, guest: false, ...more });
const stroke = (who, now, body = {}) => press({ finder: who, body, now, random: () => 0.5 });

/** Puts track `uri` on, in place of whatever played. */
function playing(uri, now) {
  takeOff();
  enqueue({ uri, track: { name: uri, durationMs: 600_000 }, by: 'x', avatar: null }, now);
  putOn(null, now);
}

beforeEach(() => {
  resetEggs();
  resetRoom();
  resetWardrobe();
  resetLineup();
  resetCat();
  resetPeople();
});

test('the cat is an egg on both sides, and hands out the body of the wardrobe', () => {
  assert.equal(eggOf('cat').press, press);
  assert.ok(PAGE_EGGS.some((egg) => egg.id === 'cat'));
  assert.equal(itemOf('body-cat').list, 'body');
  assert.equal(STROKES, 3);
  assert.equal(PATIENCE_MS, 4000);
  assert.equal(FORGET_MS, 10 * 60_000);
  assert.equal(AWAY_MS, 3 * 60_000);
});

test('three slow strokes purr, then give the body, which the journal tells', () => {
  const anne = finder('anne');
  assert.deepEqual(stroke(anne, 1_000), { outcome: 'purr', count: 1 });
  assert.deepEqual(stroke(anne, 1_000 + PATIENCE_MS), { outcome: 'purr', count: 2 });
  assert.deepEqual(stroke(anne, 1_000 + 2 * PATIENCE_MS + 500), { outcome: 'body', found: 'body-cat' });
  assert.equal(has('v:anne', 'body-cat'), true);
  assert.deepEqual(journalOf(null).map((line) => line.text), ['a déniché : Chat']);
});

test('the count is per owner, and forgotten after ten minutes without a stroke', () => {
  const anne = finder('anne');
  const bob = finder('bob');
  assert.deepEqual(stroke(anne, 1_000), { outcome: 'purr', count: 1 });
  assert.deepEqual(stroke(bob, 2_000), { outcome: 'purr', count: 1 });
  assert.deepEqual(stroke(anne, 6_000), { outcome: 'purr', count: 2 });
  assert.deepEqual(stroke(anne, 6_000 + FORGET_MS), { outcome: 'purr', count: 1 });
  assert.deepEqual(stroke(bob, 7_000), { outcome: 'purr', count: 2 });
});

test('a double click is one stroke; the page cannot send a count', () => {
  const anne = finder('anne');
  assert.deepEqual(stroke(anne, 1_000, { count: 3 }), { outcome: 'purr', count: 1 });
  assert.deepEqual(stroke(anne, 1_100, { count: 3 }), {});
  assert.deepEqual(stroke(anne, 5_000), { outcome: 'purr', count: 2 });
});

test('a stroke too soon scares the cat off until the track changes, and the count starts again', () => {
  const anne = finder('anne');
  const bob = finder('bob');
  playing('song:a', 0);
  assert.deepEqual(stroke(anne, 1_000), { outcome: 'purr', count: 1 });
  assert.deepEqual(stroke(anne, 1_000 + PATIENCE_MS - 1), { outcome: 'fled', seconds: null });
  // Away for Anne only, however long the track lasts, and even to a peek.
  assert.deepEqual(stroke(anne, 60_000), { outcome: 'away', seconds: null });
  assert.deepEqual(stroke(anne, 500_000, { peek: true }), { outcome: 'away', seconds: null });
  assert.deepEqual(stroke(bob, 60_000), { outcome: 'purr', count: 1 });
  assert.deepEqual(stroke(bob, 60_000, { peek: true }), { outcome: 'here' });
  // The next track brings it back, and the first stroke counts from one.
  playing('song:b', 510_000);
  assert.deepEqual(stroke(anne, 511_000, { peek: true }), { outcome: 'here' });
  assert.deepEqual(stroke(anne, 512_000), { outcome: 'purr', count: 1 });
  assert.deepEqual(journalOf(null), []);
});

test('the same track asked again is a new track; nothing playing any more is a change too', () => {
  const anne = finder('anne');
  playing('song:a', 0);
  stroke(anne, 1_000);
  assert.equal(stroke(anne, 2_000).outcome, 'fled');
  playing('song:a', 3_000);
  assert.deepEqual(stroke(anne, 4_000), { outcome: 'purr', count: 1 });
  assert.equal(stroke(anne, 5_000).outcome, 'fled');
  takeOff();
  assert.deepEqual(stroke(anne, 6_000), { outcome: 'purr', count: 1 });
});

test('when nothing plays, the cat stays away three minutes', () => {
  const anne = finder('anne');
  stroke(anne, 1_000);
  assert.deepEqual(stroke(anne, 2_000), { outcome: 'fled', seconds: 180 });
  assert.deepEqual(stroke(anne, 62_000), { outcome: 'away', seconds: 120 });
  // A track that starts meanwhile changes nothing to the three minutes.
  playing('song:a', 100_000);
  assert.deepEqual(stroke(anne, 2_000 + AWAY_MS - 1, { peek: true }), { outcome: 'away', seconds: 1 });
  assert.deepEqual(stroke(anne, 2_000 + AWAY_MS, { peek: true }), { outcome: 'here' });
  assert.deepEqual(stroke(anne, 2_000 + AWAY_MS + 10), { outcome: 'purr', count: 1 });
});

test('a peek strokes nothing, and costs no patience', () => {
  const anne = finder('anne');
  assert.deepEqual(stroke(anne, 1_000, { peek: true }), { outcome: 'here' });
  assert.deepEqual(stroke(anne, 1_500), { outcome: 'purr', count: 1 });
  assert.deepEqual(stroke(anne, 2_000, { peek: true }), { outcome: 'here' });
  assert.deepEqual(stroke(anne, 5_500), { outcome: 'purr', count: 2 });
});

test('someone who has the body gets a purr at every stroke, and never scares the cat', () => {
  const anne = finder('anne');
  grant('v:anne', 'body-cat', 0);
  assert.deepEqual(stroke(anne, 1_000), { outcome: 'content' });
  assert.deepEqual(stroke(anne, 1_300), { outcome: 'content' });
  assert.deepEqual(stroke(anne, 1_600, { peek: true }), { outcome: 'here' });
  assert.deepEqual(journalOf(null), []);
});

test('nothing for a guest, nor for a request without a visitor', () => {
  const gus = finder('gus', { guest: true });
  for (const now of [1_000, 6_000, 11_000]) assert.deepEqual(stroke(gus, now), {});
  assert.deepEqual(stroke({ visitorId: null, owner: null }, 1_000), {});
  assert.equal(has('v:gus', 'body-cat'), false);
  assert.deepEqual(journalOf(null), []);
});

test('the route refuses a guest of the mode « sur invitation »', async () => {
  setMode('invite');
  const res = await route(
    new Request('http://localhost/api/egg', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.8.0.1' },
      body: JSON.stringify({ egg: 'cat' }),
    }),
  );
  assert.equal(res.status, 403);
  assert.equal((await res.json()).error, 'guest');
});
