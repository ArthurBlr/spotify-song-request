// What /api/health says of the page, and when it answers 503: `npm test`.

import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';

import { GET as healthRoute } from '../api/health.js';
import { fetchAhead, resetAudio } from '../lib/audio.js';
import { startCopies, stopCopies } from '../lib/copies.js';
import { health, SAVE_LATE_MS, TRIES_BEFORE_DOWN } from '../lib/health.js';
import { enqueue, putOn, resetLineup } from '../lib/lineup.js';
import { SNAPSHOTS } from '../lib/snapshots.js';
import { startStore, status, stopStore } from '../lib/store.js';
import { fakeRedis } from './fake-redis.js';

const uri = (n) => `youtube:${String(n).padStart(11, '0')}`;
const ask = (n) => enqueue({ uri: uri(n), track: { name: `Titre ${n}`, durationMs: 200_000 }, by: 'a', avatar: null });
const httpFetch = globalThis.fetch;

function box(name, ...parts) {
  const payload = Buffer.concat(parts);
  const header = Buffer.alloc(8);
  header.writeUInt32BE(8 + payload.length);
  header.write(name, 4, 'latin1');
  return Buffer.concat([header, payload]);
}

/** The smallest MP4 that says how long it lasts. */
function mp4(durationMs = 200_000) {
  const mvhd = Buffer.alloc(20);
  mvhd.writeUInt32BE(1000, 12);
  mvhd.writeUInt32BE(durationMs, 16);
  return Buffer.concat([box('ftyp', Buffer.from('isom')), box('moov', box('mvhd', mvhd)), box('mdat', Buffer.from('la la la'))]);
}

beforeEach(() => {
  process.env.LAVALINK_URL = 'http://lavalink.test:2333';
  process.env.LAVALINK_PASSWORD = 'lava-pass';
  process.env.SECRET = 'a secret long enough for the tests 0123456789';
  delete process.env.ACCESS_CODE;
  resetLineup();
  resetAudio();
  stopStore();
  stopCopies();
});

afterEach(() => {
  globalThis.fetch = httpFetch;
  stopStore();
  stopCopies();
});

test('a quiet page is well: 200, with no access code asked, and nothing kept by a browser', async () => {
  process.env.ACCESS_CODE = 'sésame';
  const res = await healthRoute(new Request('https://songs.example/api/health'));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const state = await res.json();
  assert.deepEqual(Object.keys(state), ['ok', 'since', 'music', 'saved', 'copy', 'settings']);
  assert.deepEqual({ ...state, since: null }, { ok: true, since: null, music: 'silent', saved: 'off', copy: 'off', settings: true });
  // When this server started: the same at every call, and a date.
  assert.equal(state.since, health().since);
  assert.ok(Date.now() - Date.parse(state.since) < 60_000);
});

test('the music is waiting, then playing', () => {
  ask(1);
  assert.equal(health().music, 'waiting');
  putOn(200_000);
  assert.equal(health().music, 'playing');
  assert.equal(health().ok, true);
});

test('a sound that has not come for two minutes makes it 503, and a sound that comes makes it well again', async () => {
  let lavalink = () => {
    throw new TypeError('fetch failed');
  };
  globalThis.fetch = async (...args) => lavalink(...args);
  ask(1);
  for (let n = 1; n < TRIES_BEFORE_DOWN; n += 1) assert.equal(await fetchAhead(uri(1)), false);
  // Late is not down: Lavalink may be restarting.
  assert.deepEqual([health().music, health().ok], ['waiting', true]);
  assert.equal(await fetchAhead(uri(1)), false);
  assert.deepEqual([health().music, health().ok], ['down', false]);
  const res = await healthRoute(new Request('https://songs.example/api/health'));
  assert.equal(res.status, 503);
  assert.equal((await res.json()).music, 'down');

  // What plays goes on meanwhile, and the page is still not well: the next track will not come.
  putOn(200_000);
  ask(2);
  for (let n = 0; n < TRIES_BEFORE_DOWN; n += 1) await fetchAhead(uri(2));
  assert.equal(health().music, 'down');

  // Its sound comes at last.
  lavalink = () => new Response(mp4(), { headers: { 'content-type': 'video/mp4' } });
  assert.equal(await fetchAhead(uri(2)), true);
  assert.deepEqual([health().music, health().ok], ['playing', true]);
  assert.equal((await healthRoute(new Request('https://songs.example/api/health'))).status, 200);
});

test('a missing setting makes it 503', async () => {
  delete process.env.LAVALINK_URL;
  const res = await healthRoute(new Request('https://songs.example/api/health'));
  assert.equal(res.status, 503);
  assert.deepEqual([(await res.json()).settings, health().ok], [false, false]);
});

test('Redis away is late after two minutes, and on again once it answers', async (t) => {
  const redis = await fakeRedis({ password: 'pw' });
  t.after(() => redis.close());
  await startStore(SNAPSHOTS, { settings: redis.settings, log: () => {}, restoreMs: 300, gatherMs: 10 });
  assert.equal(health().saved, 'on');

  await redis.stop();
  const deadline = Date.now() + 5000;
  while (status().state === 'active' && Date.now() < deadline) await new Promise((done) => setTimeout(done, 20));
  assert.equal(status().state, 'waiting');
  const since = status().since;
  assert.deepEqual([health(since + SAVE_LATE_MS - 1).saved, health(since + SAVE_LATE_MS - 1).ok], ['waiting', true]);
  assert.deepEqual([health(since + SAVE_LATE_MS).saved, health(since + SAVE_LATE_MS).ok], ['late', false]);

  await redis.start();
  while (status().state !== 'active' && Date.now() < deadline + 8000) await new Promise((done) => setTimeout(done, 20));
  assert.equal(health().saved, 'on');
});

test('copies of the room that fail are said, and two days without one make it 503', async () => {
  const DAY = 24 * 3600_000;
  const clock = { at: Date.parse('2026-12-14T03:00:00Z') };
  const settings = { endpoint: 'https://s3.example.org', bucket: 'salle', keyId: 'KEYID', secret: 'shh', region: 'auto', keep: 30, restore: null };
  // A bucket that holds one copy of the day before, then refuses everything.
  let refusing = false;
  const fetch = async () =>
    refusing
      ? new Response('<Error><Code>AccessDenied</Code></Error>', { status: 403 })
      : new Response('<ListBucketResult><Contents><Key>salle/2026-12-13T03-00-00Z.json.gz</Key><Size>10</Size></Contents></ListBucketResult>');
  await startCopies({}, { settings, fetch, log: () => {}, now: () => clock.at, firstLookMs: 5, lookMs: 10 });
  assert.deepEqual([health().copy, health().ok], ['on', true]);

  refusing = true;
  const deadline = Date.now() + 3000;
  while (health().copy !== 'failing' && Date.now() < deadline) await new Promise((done) => setTimeout(done, 5));
  // One day missed is trouble to look at, not yet an alarm.
  assert.deepEqual([health().copy, health().ok], ['failing', true]);
  clock.at += DAY;
  assert.deepEqual([health().copy, health().ok], ['late', false]);
  assert.equal((await healthRoute(new Request('https://songs.example/api/health'))).status, 503);
});
