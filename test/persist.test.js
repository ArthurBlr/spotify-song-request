// The room kept across restarts: the snapshots of each module (lib/snapshots.js)
// written by the store (lib/store.js) to a fake Redis (test/fake-redis.js),
// read back, and what /api/queue says afterwards. Lavalink is faked as in
// test/api.test.js: no player, no Redis, no network.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { createServer as createWebServer } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { GET as queue, POST as post } from '../api/queue.js';
import { GET as cook, POST as answerCook } from '../api/secret.js';
import { resetAudio } from '../lib/audio.js';
import { resetEvents } from '../lib/events.js';
import { dumpLineup, enqueue, LEAD_IN_MS, onAir, putOn, queued, resetLineup, restoreLineup, setPaused } from '../lib/lineup.js';
import { resetPlaylists } from '../lib/playlists.js';
import {
  chatOf,
  dumpRoom,
  jailedFor,
  journalOf,
  markPresent,
  note,
  postMessage,
  presentPeople,
  resetRoom,
  restoreRoom,
  sendToJail,
  voteToJail,
  wear,
} from '../lib/room.js';
import { answer, comeTo, dumpSecret, resetSecret, restoreSecret } from '../lib/secret.js';
import { SNAPSHOTS } from '../lib/snapshots.js';
import { flushStore, startStore, status, stopStore } from '../lib/store.js';
import { fakeRedis } from './fake-redis.js';

const ORIGIN = 'https://songs.example';
const LAVALINK = 'http://lavalink.test:2333';
const CODE = 'sésame';
const ADMIN_CODE = 'la clé du chef';
const LENGTH_MS = 201_000;
const YT_LIST = 'https://www.youtube.com/playlist?list=PL0123456789abcdef';
const hashOf = (text) => createHash('sha256').update(text).digest('hex');
// The cook's question in the tests: never his real one.
const QUIZ = [{ question: 'Quel instrument ?', hashes: [hashOf('ocarina')] }];

const uri = (n) => `youtube:${String(n).padStart(11, '0')}`;
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
// The tests replace fetch with Lavalink: the server they start is asked with this one.
const httpFetch = globalThis.fetch;

/** Waits until `check()` is true, a few seconds at most, whatever the tests do to the clock. */
async function until(check, ms = 5000) {
  const end = performance.now() + ms;
  while (!(await check())) {
    if (performance.now() > end) throw new Error('Waited too long');
    await wait(10);
  }
}

// --- A fake Lavalink ---------------------------------------------------------------

function found(n) {
  const identifier = String(n).padStart(11, '0');
  return {
    encoded: 'QAAA',
    info: {
      identifier,
      title: `Titre ${n}`,
      author: 'Alpha',
      length: LENGTH_MS,
      isStream: false,
      isSeekable: true,
      uri: `https://www.youtube.com/watch?v=${identifier}`,
      sourceName: 'youtube',
      artworkUrl: null,
    },
  };
}

function box(name, ...parts) {
  const payload = Buffer.concat(parts);
  const header = Buffer.alloc(8);
  header.writeUInt32BE(8 + payload.length);
  header.write(name, 4, 'latin1');
  return Buffer.concat([header, payload]);
}

/** The smallest MP4 that says how long it lasts. */
function mp4() {
  const mvhd = Buffer.alloc(20);
  mvhd.writeUInt32BE(1000, 12);
  mvhd.writeUInt32BE(LENGTH_MS, 16);
  return Buffer.concat([box('ftyp', Buffer.from('isom')), box('moov', box('mvhd', mvhd)), box('mdat', Buffer.from('la la la'))]);
}

const json = (body) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });

/** What Lavalink answers at `url`: tracks by their link, a playlist of ten, and their sound. */
function lavalinkAnswer(url, sounds) {
  if (url.pathname === '/v4/loadtracks') {
    const link = new URL(url.searchParams.get('identifier'));
    if (link.pathname === '/playlist') {
      const tracks = Array.from({ length: 10 }, (_, i) => found(21 + i));
      return json({ loadType: 'playlist', data: { info: { name: 'Fond', selectedTrack: -1 }, pluginInfo: {}, tracks } });
    }
    return json({ loadType: 'track', data: found(Number(link.searchParams.get('v'))) });
  }
  if (url.pathname.startsWith('/youtube/stream/')) {
    sounds?.push(url.pathname.split('/').pop());
    return new Response(mp4(), { headers: { 'content-type': 'video/mp4' } });
  }
  if (url.pathname === '/version') return new Response('4.2.2');
  return new Response('', { status: 404 });
}

// --- Browsers ------------------------------------------------------------------------

let run = 0;
let sounds = [];

function call(path, { method = 'GET', headers = {}, body } = {}) {
  return new Request(ORIGIN + path, {
    method,
    headers: {
      host: 'songs.example',
      'x-forwarded-proto': 'https',
      'x-forwarded-host': 'songs.example',
      'x-forwarded-for': `10.1.0.${run}`,
      'x-access-code': encodeURIComponent(CODE),
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

/** One visitor's browser: it keeps its cookies, and sends its avatar with each poll as the page does. */
function browser(name, headers = {}) {
  const jar = new Map();
  const look = encodeURIComponent(JSON.stringify({ name, style: 1, color: 2, body: 3, extra: 0 }));
  return async (handler, path, options = {}) => {
    const cookie = [...jar].map(([key, value]) => `${key}=${value}`).join('; ');
    const res = await handler(
      call(path, { ...options, headers: { 'x-avatar': look, ...headers, ...options.headers, ...(cookie && { cookie }) } }),
    );
    for (const line of res.headers.getSetCookie()) {
      const pair = line.split(';')[0];
      jar.set(pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1));
    }
    return res;
  };
}

const poll = async (open) => (await open(queue, '/api/queue')).json();
const doing = (open, body) => open(post, '/api/queue', { method: 'POST', body });

/** Lets the sounds that were just asked for arrive: the fetches run on their own. */
async function arrived() {
  for (let i = 0; i < 25; i += 1) await new Promise((resolve) => setImmediate(resolve));
}

/** Empties every module, as a new server starts. */
function resetAll() {
  resetRoom();
  resetLineup();
  resetPlaylists();
  resetSecret(QUIZ);
  resetAudio();
  resetEvents();
}

/** A log the tests read. */
function logbook() {
  const lines = [];
  const log = (line) => lines.push(line);
  return { lines, log };
}

let rejections = [];
const onRejection = (reason) => rejections.push(reason);

beforeEach(() => {
  run += 1;
  process.env.LAVALINK_URL = LAVALINK;
  process.env.LAVALINK_PASSWORD = 'lava-pass';
  process.env.ACCESS_CODE = CODE;
  process.env.COOLDOWN_SECONDS = '0';
  process.env.ADMIN_CODE_HASHES = hashOf(ADMIN_CODE);
  for (const name of ['REDIS_URL', 'REDIS_HOST', 'REDIS_PORT', 'REDIS_USER', 'REDIS_PASSWORD', 'REDIS_DB']) delete process.env[name];
  resetAll();
  sounds = [];
  globalThis.fetch = async (input) => lavalinkAnswer(new URL(String(input)), sounds);
  rejections = [];
  process.on('unhandledRejection', onRejection);
});

afterEach(() => {
  stopStore();
  process.off('unhandledRejection', onRejection);
  assert.deepEqual(rejections, []);
});

/** What a poll says, without what is not meant to come back: what avatars did, and where in the track the music is. */
function kept(state) {
  const { people, progress, ...rest } = state;
  return {
    ...rest,
    progress: progress && { paused: progress.paused },
    people: people.map(({ acts, ...one }) => one).sort((a, b) => a.key.localeCompare(b.key)),
  };
}

// --- The whole room ----------------------------------------------------------------

test('after a restart the room is back as it was, and the music goes on from where it was', async (t) => {
  const redis = await fakeRedis({ password: 'pw' });
  t.after(() => redis.close());
  const clock = t.mock.timers;
  clock.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 8, 15) });
  const { lines, log } = logbook();
  assert.equal(await startStore(SNAPSHOTS, { settings: redis.settings, log }), true);

  const alice = browser('Alice', { 'x-admin': encodeURIComponent(ADMIN_CODE) });
  const [bob, carol, dave] = [browser('Bob'), browser('Carol'), browser('Dave')];
  const everyone = [alice, bob, carol, dave];
  for (const open of everyone) await poll(open);
  assert.equal((await poll(alice)).admin, true);

  // A track on, two requests behind it, and a playlist in the background behind them.
  assert.equal((await doing(alice, { add: uri(7) })).status, 200);
  await arrived();
  await poll(alice);
  assert.equal((await doing(bob, { add: uri(8) })).status, 200);
  assert.equal((await doing(carol, { add: uri(9) })).status, 200);
  const { id } = await (await doing(bob, { playlist: YT_LIST })).json();
  assert.equal((await doing(bob, { launch: id })).status, 200);
  await arrived();
  await poll(alice);
  await arrived();
  // The chat, the map, a vote to skip and one to jail, the jail itself, the back room.
  assert.equal((await doing(alice, { chat: 'Salut la salle' })).status, 200);
  assert.equal((await doing(bob, { chat: 'Yo' })).status, 200);
  assert.equal((await doing(bob, { travel: 'temple' })).status, 200);
  assert.equal((await doing(dave, { skip: uri(7) })).status, 200);
  const daveKey = (await poll(dave)).people.find((one) => one.you).key;
  const carolKey = (await poll(carol)).people.find((one) => one.you).key;
  assert.equal((await doing(bob, { jail: daveKey })).status, 200);
  assert.equal((await doing(alice, { arrest: carolKey })).status, 200);
  assert.equal((await (await bob(answerCook, '/api/secret', { method: 'POST', body: { answer: 'ocarina' } })).json()).right, true);
  assert.equal((await (await dave(answerCook, '/api/secret', { method: 'POST', body: { answer: 'flûte' } })).json()).tries, 2);
  // A minute into the track.
  clock.tick(60_000);

  // The host stops the server: everything is written at once.
  assert.equal(await flushStore(), true);
  for (const key of ['sr:lineup', 'sr:playlists', 'sr:room', 'sr:secret']) assert.ok(redis.data.has(key), key);
  const views = async () => {
    for (const open of everyone) await poll(open);
    const seen = [];
    for (const open of everyone) seen.push(await poll(open));
    return seen;
  };
  const before = await views();
  assert.equal(before[0].progress.ms, 60_000 - LEAD_IN_MS);
  assert.equal(before[0].trip.place, 'temple');
  assert.equal(before[0].next.length, 2 + 6);
  assert.equal(before[0].backup, 'active');

  // A new server: empty, then its snapshots, before anyone is answered.
  stopStore();
  resetAll();
  assert.equal((await poll(bob)).next.length, 0);
  resetRoom();
  assert.equal(await startStore(SNAPSHOTS, { settings: redis.settings, log }), true);
  // sr:wardrobe too: the looks were looked at for what they wore of the choices open to all before (lib/wardrobe.js keepWorn).
  assert.match(lines.at(-1), /^Sauvegarde active : la salle reprend où elle en était \(sr:playlists, sr:lineup, sr:room, sr:secret, sr:wardrobe, relues en \d+ ms/);

  // The track that was on waits for its sound first, ahead of the queue…
  const waiting = await poll(bob);
  assert.equal(waiting.playing, null);
  assert.equal(waiting.loading, true);
  assert.deepEqual(waiting.next.slice(0, 3).map((track) => track.name), ['Titre 7', 'Titre 8', 'Titre 9']);
  await arrived();
  await poll(bob);
  await arrived();
  // …then goes on from where it was, without moving the room on to another place.
  const after = await views();
  assert.equal(after[0].playing.uri, uri(7));
  assert.equal(after[0].progress.ms, 60_000 - 2 * LEAD_IN_MS);
  assert.deepEqual(after.map(kept), before.map(kept));
  assert.deepEqual(sounds.slice(-2), ['00000000007', '00000000008']);

  // The jail holds, and so does the back room.
  assert.equal((await doing(carol, { add: uri(5) })).status, 403);
  assert.ok((await (await bob(cook, '/api/secret')).json()).open > 0);
  assert.equal((await (await dave(cook, '/api/secret')).json()).tries, 2);
  // Chat ids keep going up.
  assert.equal((await doing(bob, { chat: 'Encore là' })).status, 200);
  const { chat } = await poll(bob);
  assert.deepEqual(chat.messages.map((message) => message.text), ['Salut la salle', 'Yo', 'Encore là']);
  assert.ok(chat.ids[2] > chat.ids[1]);
  assert.equal(lines.length, 2);
});

test('a paused track comes back paused, where it stopped; one that had ended is over', () => {
  enqueue({ uri: 'x', track: { name: 'X', durationMs: 180_000 }, by: 'a', avatar: null }, 0);
  enqueue({ uri: 'y', track: { name: 'Y', durationMs: 180_000 }, by: 'b', avatar: null }, 0);
  putOn(180_000, 0);
  setPaused(true, 50_000);
  const snapshot = JSON.parse(JSON.stringify(dumpLineup(70_000)));
  resetLineup();
  assert.equal(restoreLineup(snapshot), true);
  assert.equal(putOn(180_000, 100_000).uri, 'x');
  assert.deepEqual(onAir(200_000), { uri: 'x', track: { name: 'X', durationMs: 180_000 }, by: 'a', avatar: null, ms: 48_000, paused: true });
  assert.deepEqual(queued().map((one) => one.uri), ['y']);

  // Written as it ended, before the next one was put on: it does not start again.
  setPaused(false, 200_000);
  const ended = JSON.parse(JSON.stringify(dumpLineup(200_000 + 180_000)));
  resetLineup();
  restoreLineup(ended);
  assert.deepEqual(queued().map((one) => one.uri), ['y']);
});

// --- What has run out ----------------------------------------------------------------

test('a jail, a vote and a back room that have run out by the restart stay out', () => {
  const T = 1_000_000_000_000;
  for (const id of ['boss', 'mallory', 'eve', 'trent']) markPresent(id, T);
  wear('boss', { name: 'Boss' }, true, true);
  const keyOf = (id) => presentPeople(id, T).find((one) => one.you).key;
  assert.equal(sendToJail('boss', keyOf('mallory'), T).outcome, 'sent');
  assert.equal(voteToJail('trent', keyOf('eve'), T + 10_000).outcome, 'counted');
  note('boss', 'a fait le ménage', T);
  resetSecret(QUIZ);
  assert.equal(answer('trent', 'ocarina', T).right, true);
  answer('eve', 'non', T);
  answer('eve', 'non', T);
  assert.ok(answer('eve', 'non', T).wait);
  const room = JSON.parse(JSON.stringify(dumpRoom(T)));
  const secret = JSON.parse(JSON.stringify(dumpSecret(T)));

  // Back four minutes later: the jail and the vote hold, the cook still turns his back.
  resetRoom();
  resetSecret(QUIZ);
  assert.equal(restoreRoom(room, T + 4 * 60_000), true);
  assert.equal(restoreSecret(secret, T + 4 * 60_000), true);
  assert.equal(jailedFor('mallory', T + 4 * 60_000), 6 * 60);
  for (const id of ['trent', 'eve']) markPresent(id, T + 4 * 60_000);
  assert.deepEqual(presentPeople('trent', T + 4 * 60_000).find((one) => !one.you).jail?.votes, 1);
  assert.ok(comeTo('eve', T + 4 * 60_000).wait > 0);
  assert.ok(comeTo('trent', T + 4 * 60_000).open > 0);
  assert.equal(journalOf(null)[0].text, 'a fait le ménage');

  // Back eleven minutes later: out of jail, the vote gone, the cook listens again.
  resetRoom();
  resetSecret(QUIZ);
  restoreRoom(room, T + 11 * 60_000);
  restoreSecret(secret, T + 11 * 60_000);
  assert.equal(jailedFor('mallory', T + 11 * 60_000), 0);
  assert.deepEqual(dumpRoom(T + 11 * 60_000).wanted, []);
  assert.ok(comeTo('eve', T + 11 * 60_000).question);
  assert.ok(comeTo('trent', T + 11 * 60_000).open > 0);

  // Back thirteen hours later: the back room has closed.
  resetSecret(QUIZ);
  restoreSecret(secret, T + 13 * 3600_000);
  assert.equal(comeTo('trent', T + 13 * 3600_000).open, undefined);
});

// --- Snapshots that do not fit ---------------------------------------------------------

test('a snapshot of an unknown version, or of a bad shape, is ignored with one line, and the others come back', async (t) => {
  const redis = await fakeRedis();
  t.after(() => redis.close());
  enqueue({ uri: uri(3), track: { name: 'Gardé', durationMs: 1000 }, by: 'a', avatar: null });
  redis.data.set('sr:lineup', JSON.stringify(dumpLineup()));
  redis.data.set('sr:room', JSON.stringify({ ...dumpRoom(), v: 99 }));
  redis.data.set('sr:secret', '{ pas du JSON');
  redis.data.set('sr:playlists', JSON.stringify({ v: 1, library: 'rien', background: null }));
  resetLineup();

  const { lines, log } = logbook();
  assert.equal(await startStore(SNAPSHOTS, { settings: redis.settings, log, gatherMs: 10 }), true);
  assert.deepEqual(queued().map((one) => one.track.name), ['Gardé']);
  assert.deepEqual(lines.filter((line) => line.includes('ignorée')), [
    'Sauvegarde : sr:playlists ignorée (version 1 inconnue ou contenu inattendu) ; elle sera remplacée au prochain changement.',
    'Sauvegarde : sr:room ignorée (version 99 inconnue ou contenu inattendu) ; elle sera remplacée au prochain changement.',
    'Sauvegarde : sr:secret ignorée (illisible) ; elle sera remplacée au prochain changement.',
  ]);
  assert.match(lines.at(-1), /reprend où elle en était \(sr:lineup,/);
  // Nothing is written for them until they change; then the snapshot is of this version.
  await wait(100);
  assert.equal(redis.count('SET'), 0);
  note(null, 'Quelque chose');
  await until(() => redis.count('SET', 'sr:room') === 1);
  assert.equal(JSON.parse(redis.data.get('sr:room')).v, 1);
});

// --- Redis that is not there -------------------------------------------------------------

test('Redis down at start: the room opens empty, overwrites nothing, and catches up once it answers', async (t) => {
  const redis = await fakeRedis({ password: 'pw' });
  t.after(() => redis.close());
  // What the last server left: a queue, and a chat.
  enqueue({ uri: uri(3), track: { name: 'Avant', durationMs: 1000 }, by: 'a', avatar: null });
  markPresent('v1');
  wear('v1', { name: 'Vé' });
  postMessage('v1', 'message d’avant');
  const lineup = JSON.stringify(dumpLineup());
  redis.data.set('sr:lineup', lineup);
  redis.data.set('sr:room', JSON.stringify(dumpRoom()));
  resetAll();
  await redis.stop();

  const { lines, log } = logbook();
  const begun = Date.now();
  assert.equal(await startStore(SNAPSHOTS, { settings: redis.settings, log, restoreMs: 300, gatherMs: 10 }), false);
  assert.ok(Date.now() - begun < 1000);
  assert.equal(status().state, 'waiting');
  assert.deepEqual(lines, ['Sauvegarde en attente : Redis ne répond pas (ECONNREFUSED) : la salle démarre vide, et reprendra la sauvegarde dès qu’il répondra.']);

  // The room goes on meanwhile: someone writes in the chat.
  markPresent('v2');
  wear('v2', { name: 'Deux' });
  postMessage('v2', 'pendant la panne');
  assert.deepEqual(queued(), []);
  await wait(500);
  assert.equal(lines.length, 1);

  await redis.start();
  await until(() => status().state === 'active', 8000);
  // The queue nobody touched comes back; the chat that moved on keeps what it has, and is written.
  assert.deepEqual(queued().map((one) => one.track.name), ['Avant']);
  assert.deepEqual(chatOf(null).messages.map((message) => message.text), ['pendant la panne']);
  await until(() => redis.count('SET', 'sr:room') === 1);
  assert.deepEqual(JSON.parse(redis.data.get('sr:room')).chat.map((message) => message.text), ['pendant la panne']);
  assert.equal(redis.data.get('sr:lineup'), lineup);
  assert.equal(redis.count('SET', 'sr:lineup'), 0);
  assert.equal(lines.length, 3);
  assert.match(lines[1], /^Sauvegarde active : la salle reprend où elle en était \(sr:lineup,/);
  assert.match(lines[2], /sr:room gardée\(s\) telle\(s\) qu’en mémoire/);
});

test('Redis dying in the middle: requests do not wait, one line says it, and the store catches up', async (t) => {
  const redis = await fakeRedis({ password: 'pw' });
  t.after(() => redis.close());
  const { lines, log } = logbook();
  await startStore(SNAPSHOTS, { settings: redis.settings, log, gatherMs: 10, gapMs: 100, commandTimeoutMs: 200 });
  const alice = browser('Alice');
  await poll(alice);
  assert.equal((await doing(alice, { add: uri(1) })).status, 200);
  await until(() => redis.data.has('sr:lineup'));

  await redis.stop();
  // It comes back without what it held, as a Redis that does not write to disk.
  redis.data.clear();
  await until(() => status().state === 'waiting');
  for (const n of [2, 3, 4]) {
    const begun = performance.now();
    assert.equal((await doing(alice, { add: uri(n) })).status, 200);
    assert.equal((await doing(alice, { chat: `n° ${n}` })).status, 200);
    assert.ok(performance.now() - begun < 100);
  }
  await wait(300);

  // Slow, then back: still in memory, still answering.
  redis.set({ delayMs: 1000 });
  await redis.start();
  await wait(1500);
  assert.equal(status().state, 'waiting');
  const begun = performance.now();
  assert.equal((await poll(alice)).next.length, 3);
  assert.ok(performance.now() - begun < 100);

  redis.set({ delayMs: 0 });
  await until(() => status().state === 'active', 10_000);
  // The keys come back one after the other: none is read before it is there.
  const held = (key) => (redis.data.has(key) ? JSON.parse(redis.data.get(key)) : null);
  await until(() => held('sr:lineup')?.waiting.length === 3 && held('sr:room')?.chat.length === 3);
  await until(() => ['sr:playlists', 'sr:secret'].every((key) => redis.data.has(key)));
  assert.deepEqual(JSON.parse(redis.data.get('sr:room')).chat.map((message) => message.text), ['n° 2', 'n° 3', 'n° 4']);
  // What did not change meanwhile is written again all the same.
  for (const key of ['sr:playlists', 'sr:secret']) assert.ok(redis.data.has(key), key);
  assert.deepEqual(
    lines.slice(1).map((line) => line.replace(/\(.*\)/, '(…)')),
    ['Sauvegarde en attente : Redis ne répond plus (…) : la salle continue en mémoire.', 'Sauvegarde active : Redis répond de nouveau.'],
  );
});

test('Redis refusing to write says it once, and the store tries again later', async (t) => {
  const redis = await fakeRedis();
  t.after(() => redis.close());
  const { lines, log } = logbook();
  await startStore(SNAPSHOTS, { settings: redis.settings, log, gatherMs: 10 });
  redis.set({ refuseWrites: 'OOM command not allowed when used memory > maxmemory' });
  note(null, 'un');
  await until(() => status().state === 'waiting');
  note(null, 'deux');
  await wait(100);
  assert.equal(lines.length, 2);
  assert.match(lines[1], /^Sauvegarde en attente : Redis refuse d’écrire \(OOM command not allowed/);
  assert.equal(status().reason.startsWith('OOM'), true);
});

// --- When writes happen ----------------------------------------------------------------------

test('a burst of changes makes few writes: soon after the first, then at most once a second', async (t) => {
  const redis = await fakeRedis();
  t.after(() => redis.close());
  await startStore(SNAPSHOTS, { settings: redis.settings, log: () => {} });
  const begun = performance.now();
  let first = null;
  for (let n = 1; n <= 25; n += 1) {
    enqueue({ uri: uri(n), track: { name: `T${n}`, durationMs: 1000 }, by: 'a', avatar: null });
    await wait(100);
    if (first === null && redis.count('SET', 'sr:lineup')) first = performance.now() - begun;
  }
  assert.ok(first !== null && first < 500, `first write after ${first} ms`);
  await until(() => JSON.parse(redis.data.get('sr:lineup') ?? '{"waiting":[]}').waiting.length === 25);
  const writes = redis.count('SET', 'sr:lineup');
  assert.ok(writes >= 3 && writes <= 5, `${writes} writes in about 3.5 s`);
  // Only what changed is written.
  assert.equal(redis.count('SET', 'sr:room'), 0);
});

test('while a track plays, the queue is written every few seconds; not when nothing moves', async (t) => {
  const redis = await fakeRedis();
  t.after(() => redis.close());
  const often = { ...SNAPSHOTS, lineup: { ...SNAPSHOTS.lineup, refreshMs: 100 } };
  await startStore(often, { settings: redis.settings, log: () => {}, gatherMs: 10, gapMs: 50 });
  enqueue({ uri: uri(1), track: { name: 'Un', durationMs: 600_000 }, by: 'a', avatar: null });
  putOn(600_000);
  await wait(50);
  const first = redis.count('SET', 'sr:lineup');
  await wait(550);
  const playing = redis.count('SET', 'sr:lineup') - first;
  assert.ok(playing >= 4 && playing <= 6, `${playing} writes in 550 ms`);
  assert.ok(JSON.parse(redis.data.get('sr:lineup')).current.ms > -LEAD_IN_MS + 400);

  // Paused, the snapshot no longer changes: it is not sent again.
  setPaused(true);
  await wait(200);
  const paused = redis.count('SET', 'sr:lineup');
  await wait(500);
  assert.equal(redis.count('SET', 'sr:lineup'), paused);
});

test('when the server stops, everything is written at once; nothing when Redis is away', async (t) => {
  const redis = await fakeRedis();
  t.after(() => redis.close());
  await startStore(SNAPSHOTS, { settings: redis.settings, log: () => {}, gapMs: 60_000 });
  enqueue({ uri: uri(1), track: { name: 'Un', durationMs: 1000 }, by: 'a', avatar: null });
  await until(() => redis.data.has('sr:lineup'));
  // The next write would wait a minute: the stop does not.
  enqueue({ uri: uri(2), track: { name: 'Deux', durationMs: 1000 }, by: 'a', avatar: null });
  const begun = performance.now();
  assert.equal(await flushStore(), true);
  assert.ok(performance.now() - begun < 200);
  assert.equal(JSON.parse(redis.data.get('sr:lineup')).waiting.length, 2);
  for (const key of ['sr:playlists', 'sr:room', 'sr:secret']) assert.ok(redis.data.has(key), key);

  await redis.stop();
  await until(() => status().state === 'waiting');
  const quick = performance.now();
  assert.equal(await flushStore(), false);
  assert.ok(performance.now() - quick < 50);

  // A Redis that hangs does not hold the stop for long.
  await redis.start();
  await until(() => status().state === 'active', 8000);
  redis.set({ hang: true });
  enqueue({ uri: uri(3), track: { name: 'Trois', durationMs: 1000 }, by: 'a', avatar: null });
  const held = performance.now();
  assert.equal(await flushStore(300), false);
  assert.ok(performance.now() - held < 600);
});

// --- Without Redis -----------------------------------------------------------------------------

test('without Redis nothing changes: no line in the log, no wait, and the admin reads « désactivée »', async () => {
  const { lines, log } = logbook();
  const begun = performance.now();
  assert.equal(await startStore(SNAPSHOTS, { log }), false);
  assert.ok(performance.now() - begun < 20);
  assert.deepEqual(lines, []);
  assert.equal(status().state, 'off');
  assert.equal(await flushStore(), false);

  const alice = browser('Alice', { 'x-admin': encodeURIComponent(ADMIN_CODE) });
  const bob = browser('Bob');
  assert.equal((await poll(alice)).backup, 'off');
  assert.equal('backup' in (await poll(bob)), false);
  assert.equal((await doing(bob, { add: uri(4) })).status, 200);

  // A setting that cannot be used says so once, without the password, and nothing is kept.
  process.env.REDIS_URL = 'redis://:hunter2@cache:port';
  assert.equal(await startStore(SNAPSHOTS, { log }), false);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^Sauvegarde désactivée : REDIS_URL/);
  assert.doesNotMatch(lines[0], /hunter2/);
  assert.equal(status().state, 'off');
});

// --- The server itself ----------------------------------------------------------------------------

const script = fileURLToPath(new URL('../local-server.js', import.meta.url));

async function freePort() {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  probe.close();
  await once(probe, 'close');
  return port;
}

/** Starts the page as a host does, with Redis, and reads what it prints until it is ready. */
async function startPage(env) {
  const port = await freePort();
  const page = spawn(process.execPath, [script], {
    env: { PATH: process.env.PATH, PORT: String(port), HOST: '127.0.0.1', ENV_FILE: join(tmpdir(), 'song-request-no-such.env'), ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let said = '';
  page.stdout.setEncoding('utf8');
  page.stderr.setEncoding('utf8');
  page.stdout.on('data', (chunk) => (said += chunk));
  page.stderr.on('data', (chunk) => (said += chunk));
  await until(() => /Song request est prêt/.test(said), 8000);
  return { page, origin: `http://127.0.0.1:${port}`, said: () => said };
}

test('the server reads the room back before it answers, and writes it once more when the host stops it', async (t) => {
  const redis = await fakeRedis({ password: 'pw' });
  t.after(() => redis.close());
  const lavalink = createWebServer(async (req, res) => {
    const answer = lavalinkAnswer(new URL(req.url, 'http://lavalink'));
    res.writeHead(answer.status, Object.fromEntries(answer.headers));
    res.end(Buffer.from(await answer.arrayBuffer()));
  }).listen(0, '127.0.0.1');
  await once(lavalink, 'listening');
  t.after(() => lavalink.close());
  const env = {
    LAVALINK_URL: `http://127.0.0.1:${lavalink.address().port}`,
    LAVALINK_PASSWORD: 'lava-pass',
    SECRET: 'the same secret from one start to the next',
    REDIS_URL: `redis://:pw@127.0.0.1:${redis.port}`,
  };

  const first = await startPage(env);
  t.after(() => first.page.kill('SIGKILL'));
  assert.match(first.said(), /Sauvegarde active : rien à reprendre/);
  const headers = { 'content-type': 'application/json' };
  const send = (body) => httpFetch(`${first.origin}/api/queue`, { method: 'POST', headers, body: JSON.stringify(body) });
  const cookie = (await httpFetch(`${first.origin}/api/queue`)).headers.get('set-cookie').split(';')[0];
  const look = encodeURIComponent(JSON.stringify({ name: 'Zoé' }));
  await httpFetch(`${first.origin}/api/queue`, { headers: { cookie, 'x-avatar': look } });
  for (const n of [7, 8]) assert.equal((await send({ add: uri(n) })).status, 200);
  const said = await httpFetch(`${first.origin}/api/queue`, {
    method: 'POST',
    headers: { ...headers, cookie, 'x-avatar': look },
    body: JSON.stringify({ chat: 'Bonjour' }),
  });
  assert.equal(said.status, 200);
  // Stopped at once, before the next write was due: the stop writes it.
  first.page.kill('SIGTERM');
  const [code] = await once(first.page, 'exit');
  assert.equal(code, 0);
  assert.deepEqual(JSON.parse(redis.data.get('sr:room')).chat.map((message) => message.text), ['Bonjour']);
  assert.doesNotMatch(first.said(), /pw@|:pw/);

  const second = await startPage(env);
  t.after(() => second.page.kill('SIGKILL'));
  assert.match(second.said(), /la salle reprend où elle en était/);
  // The first answer already has the room: nothing was answered before it was back.
  const state = await (await httpFetch(`${second.origin}/api/queue`, { headers: { cookie } })).json();
  assert.deepEqual([state.playing?.name, ...state.next.map((track) => track.name)].filter(Boolean), ['Titre 7', 'Titre 8']);
  assert.deepEqual(state.chat.messages.map((message) => message.text), ['Bonjour']);
  assert.equal(state.chat.messages[0].who.you, true);
  await until(async () => (await (await httpFetch(`${second.origin}/api/queue`)).json()).playing?.name === 'Titre 7');
  second.page.kill('SIGTERM');
  assert.equal((await once(second.page, 'exit'))[0], 0);
});
