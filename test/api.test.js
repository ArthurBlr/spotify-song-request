// Exercises the API handlers against a fake Lavalink (global fetch is replaced),
// so the tests need no player and no network: `npm test`.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { beforeEach, test } from 'node:test';

import { GET as cover } from '../api/cover.js';
import { GET as events } from '../api/events.js';
import { GET as queue, POST as post } from '../api/queue.js';
import { GET as search } from '../api/search.js';
import { GET as stream } from '../api/stream.js';
import { keepOnly, resetAudio, soundOf } from '../lib/audio.js';
import { coverOf, resetCovers } from '../lib/covers.js';
import { openStreams, resetEvents } from '../lib/events.js';
import { rateLimit } from '../lib/guard.js';
import { health } from '../lib/health.js';
import { RAW } from '../lib/http.js';
import { resetSeen } from '../lib/lavalink.js';
import { LEAD_IN_MS, resetLineup } from '../lib/lineup.js';
import { REST_MS, resetPlaylists } from '../lib/playlists.js';
import { resetRoom } from '../lib/room.js';
import { resetBoard } from '../lib/board.js';
import { fillBoard } from './pads.js';

const ORIGIN = 'https://songs.example';
const LAVALINK = 'http://lavalink.test:2333';
const CODE = 'sésame 42';
const LENGTH_MS = 201_000;

/** The uri of track `n`: the ids of the tests are numbers. */
const uri = (n) => `youtube:${String(n).padStart(11, '0')}`;

/** Track `n` as Lavalink describes it. */
function found(n, title = `Titre ${n}`, info = {}) {
  const identifier = String(n).padStart(11, '0');
  return {
    encoded: 'QAAA',
    info: {
      identifier,
      title,
      author: 'Alpha',
      length: LENGTH_MS,
      isStream: false,
      isSeekable: true,
      uri: `https://www.youtube.com/watch?v=${identifier}`,
      sourceName: 'youtube',
      artworkUrl: `https://img.example/${n}=w1000-h1000`,
      ...info,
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
function mp4(durationMs = LENGTH_MS) {
  const mvhd = Buffer.alloc(20);
  mvhd.writeUInt32BE(1000, 12);
  mvhd.writeUInt32BE(durationMs, 16);
  return Buffer.concat([box('ftyp', Buffer.from('isom')), box('moov', box('mvhd', mvhd)), box('mdat', Buffer.from('la la la'))]);
}

function reply(status, body) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

let lavalink;
let run = 0;

/** Replaces fetch with a scriptable Lavalink and records every call made to it. */
function fakeLavalink() {
  const state = {
    calls: [],
    search: () => reply(200, { loadType: 'search', data: [found(3, 'Trouvé'), found(4, 'Autre')] }),
    // A track looked up by its link.
    track: (id) => reply(200, { loadType: 'track', data: found(Number(id), `Titre ${Number(id)}`, { author: 'Alpha - Topic' }) }),
    sound: () => new Response(mp4(), { headers: { 'content-type': 'video/mp4' } }),
    // What all of YouTube has, asked when YouTube Music lacks a track.
    videos: () => reply(200, { loadType: 'empty', data: {} }),
    // A playlist of YouTube, looked up by its id.
    playlist: () => reply(200, { loadType: 'empty', data: {} }),
    // A picture, asked of YouTube's image server.
    picture: (url) => {
      throw new Error(`Unexpected call to ${url.origin}`);
    },
    // The other music services, by host: each one answers the address it is asked.
    sites: {},
  };
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    state.calls.push({ url, headers: init.headers ?? {} });
    if (state.sites[url.hostname]) return state.sites[url.hostname](url);
    if (url.origin !== LAVALINK) return state.picture(url);
    if (url.pathname === '/v4/loadtracks') {
      const identifier = url.searchParams.get('identifier');
      if (identifier.startsWith('ytmsearch:')) return state.search(identifier.slice('ytmsearch:'.length));
      if (identifier.startsWith('ytsearch:')) return state.videos(identifier.slice('ytsearch:'.length));
      const link = new URL(identifier);
      if (link.pathname === '/playlist') return state.playlist(link.searchParams.get('list'));
      return state.track(link.searchParams.get('v'));
    }
    if (url.pathname.startsWith('/youtube/stream/')) return state.sound(url.pathname.split('/').pop());
    throw new Error(`Unexpected call to Lavalink: ${url.pathname}`);
  };
  state.count = (path) => state.calls.filter((c) => c.url.pathname.startsWith(path)).length;
  return state;
}

function call(path, { method = 'GET', code = CODE, headers = {}, body } = {}) {
  return new Request(ORIGIN + path, {
    method,
    headers: {
      host: 'songs.example',
      'x-forwarded-proto': 'https',
      'x-forwarded-host': 'songs.example',
      'x-forwarded-for': `10.0.0.${run}`,
      ...(code === null ? {} : { 'x-access-code': encodeURIComponent(code) }),
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

/** One visitor's browser: it keeps the cookies the server hands out and sends them back. */
function browser() {
  const jar = new Map();
  return async (handler, path, options = {}) => {
    const cookie = [...jar].map(([name, value]) => `${name}=${value}`).join('; ');
    const res = await handler(call(path, { ...options, headers: { ...options.headers, ...(cookie && { cookie }) } }));
    for (const line of res.headers.getSetCookie()) {
      const pair = line.split(';')[0];
      jar.set(pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1));
    }
    return res;
  };
}

const skip = (track) => ({ method: 'POST', body: { skip: track } });
const add = (track) => ({ method: 'POST', body: { add: track } });
const remove = (track) => ({ method: 'POST', body: { remove: track } });
// The sounds on the board, by name, in the tests that fill it.
/** @type {Record<string, string>} */
let pads = {};
const sound = (name) => ({ method: 'POST', body: { sound: typeof name === 'string' && Object.hasOwn(pads, name) ? pads[name] : name } });
/** A poll that carries an avatar, the way the page sends it. */
const wearing = (value) => ({
  headers: { 'x-avatar': typeof value === 'string' ? value : encodeURIComponent(JSON.stringify(value)) },
});
/** The cookie `name` among those a response sets, as "name=value". */
const cookieOf = (res, name) =>
  res.headers
    .getSetCookie()
    .find((line) => line.startsWith(`${name}=`))
    ?.split(';')[0];

beforeEach(() => {
  run += 1;
  process.env.LAVALINK_URL = `${LAVALINK}/`;
  process.env.LAVALINK_PASSWORD = 'lava-pass';
  process.env.ACCESS_CODE = CODE;
  delete process.env.COOLDOWN_SECONDS;
  delete process.env.VIP_CODE_HASHES;
  resetRoom();
  resetBoard();
  pads = {};
  resetLineup();
  resetAudio();
  resetCovers();
  resetSeen();
  resetPlaylists();
  resetEvents();
  lavalink = fakeLavalink();
});

/** Lets the sound of a track that was just asked for arrive: the fetch runs on its own. */
async function arrived() {
  for (let i = 0; i < 25; i += 1) await new Promise((resolve) => setImmediate(resolve));
}

/** What a poll shows. */
async function seen(open = null, options = {}) {
  const res = open ? await open(queue, '/api/queue', options) : await queue(call('/api/queue', options));
  return res.json();
}

/** Puts track `n` on, asked for by `open`: from then on it plays. */
async function playing(n, open = browser()) {
  const res = await open(post, '/api/queue', add(uri(n)));
  assert.equal(res.status, 200);
  await arrived();
  // Seen by the same browser: another one would count as one more person present.
  assert.equal((await seen(open)).playing?.uri, uri(n));
}

/** The names of the tracks that wait, in order. */
const lineupSeen = async () => (await seen()).next.map((track) => track.name);

/** Stops the clock at now; the tests then move it with `clock.tick`. Timers still run. */
function stopClock(t, now = Date.now()) {
  t.mock.timers.enable({ apis: ['Date'], now });
  return t.mock.timers;
}

test('reports an unfinished installation, naming what is missing', async () => {
  delete process.env.LAVALINK_PASSWORD;
  const res = await queue(call('/api/queue'));
  assert.equal(res.status, 503);
  assert.deepEqual(await res.json(), {
    error: 'not_configured',
    message: "L'installation n'est pas terminée.",
    missing: ['LAVALINK_PASSWORD'],
  });
  assert.equal(lavalink.calls.length, 0);
});

test('refuses a missing or wrong access code on every endpoint', async () => {
  for (const code of [null, 'nope']) {
    assert.equal((await queue(call('/api/queue', { code }))).status, 401);
    assert.equal((await search(call('/api/search?q=abc', { code }))).status, 401);
    const res = await post(call('/api/queue', { ...add(uri(9)), code }));
    assert.equal(res.status, 401);
    assert.equal((await res.json()).error, 'bad_code');
  }
  assert.equal(lavalink.calls.length, 0);
});

test('is open to everyone when no access code is set', async () => {
  delete process.env.ACCESS_CODE;
  assert.equal((await queue(call('/api/queue', { code: null }))).status, 200);
});

test('search asks YouTube Music through Lavalink and returns trimmed tracks', async () => {
  const res = await search(call('/api/search?q=daft%20punk'));
  assert.equal(res.status, 200);
  const { tracks } = await res.json();
  assert.deepEqual(tracks[0], {
    uri: 'youtube:00000000003',
    name: 'Trouvé',
    artists: 'Alpha',
    // The cover comes in the size of the slot it is shown in.
    image: 'https://img.example/3=w160-h160',
    durationMs: LENGTH_MS,
  });
  assert.equal(tracks.length, 2);

  const [sent] = lavalink.calls;
  assert.equal(sent.url.searchParams.get('identifier'), 'ytmsearch:daft punk');
  assert.equal(sent.headers.authorization, 'lava-pass');
});

test('search leaves out what cannot be played here, and shows ten tracks at most', async () => {
  lavalink.search = () =>
    reply(200, {
      loadType: 'search',
      data: [
        found(1, 'En direct', { isStream: true, length: 0 }),
        found(2, 'Une heure de musique', { length: 3_600_000 }),
        found(3, 'Ailleurs', { sourceName: 'soundcloud' }),
        ...Array.from({ length: 14 }, (_, i) => found(10 + i)),
      ],
    });
  const { tracks } = await (await search(call('/api/search?q=abc'))).json();
  assert.deepEqual(tracks.map((track) => track.name), Array.from({ length: 10 }, (_, i) => `Titre ${10 + i}`));

  lavalink.search = () => reply(200, { loadType: 'empty', data: {} });
  assert.deepEqual(await (await search(call('/api/search?q=abc'))).json(), { tracks: [] });
});

test('search skips Lavalink for queries under two characters', async () => {
  const res = await search(call('/api/search?q=%20a%20'));
  assert.deepEqual(await res.json(), { tracks: [] });
  assert.equal(lavalink.calls.length, 0);
});

test('a pasted YouTube link is looked up directly', async () => {
  const id = '00000000005';
  const links = [
    `https://www.youtube.com/watch?v=${id}&list=PLabc`,
    `https://music.youtube.com/watch?feature=share&v=${id}`,
    `https://youtu.be/${id}?si=abc`,
    `https://www.youtube.com/shorts/${id}`,
  ];
  for (const link of links) {
    const res = await search(call(`/api/search?q=${encodeURIComponent(link)}`));
    const { tracks } = await res.json();
    assert.equal(tracks[0]?.uri, `youtube:${id}`, link);
    // The channel YouTube makes for an artist's records is not the artist's name.
    assert.equal(tracks[0].artists, 'Alpha');
  }
  const asked = lavalink.calls.map((c) => c.url.searchParams.get('identifier'));
  assert.deepEqual(asked, links.map(() => `https://www.youtube.com/watch?v=${id}`));

  // A video YouTube does not have, or will not give.
  lavalink.track = () => reply(200, { loadType: 'error', data: { message: 'Something went wrong', severity: 'fault' } });
  const missing = await search(call(`/api/search?q=${encodeURIComponent(links[0])}`));
  assert.deepEqual(await missing.json(), { tracks: [] });
});

test('queue copes with nothing playing', async () => {
  const { people, can, now, ...body } = await seen();
  assert.ok(Math.abs(now - Date.now()) < 5000);
  assert.deepEqual(body, {
    playing: null,
    progress: null,
    requester: null,
    next: [],
    playlists: [],
    loading: false,
    stuck: null,
    cooldown: 0,
    present: 1,
    soundWait: null,
    skip: null,
    pause: null,
    journal: [],
    chat: { messages: [], ids: [] },
    jailed: 0,
    vip: false,
    turn: 0,
  });
  assert.equal(people.length, 1);
  assert.deepEqual(Object.keys(can), ['react', 'move', 'say', 'give', 'sound', 'dare']);
  // No sound on the soundboard but the admin's.
  assert.deepEqual(can.sound, []);
  assert.equal(lavalink.calls.length, 0);
});

test('a request starts the music when nothing plays, once its sound is here', async (t) => {
  const clock = stopClock(t);
  let deliver;
  lavalink.sound = () => new Promise((resolve) => (deliver = resolve));
  const res = await post(call('/api/queue', add(uri(7))));
  assert.deepEqual(await res.json(), { ok: true, moved: false, cooldown: 3 });

  // The sound is on its way.
  const waiting = await seen();
  assert.equal(waiting.playing, null);
  assert.equal(waiting.loading, true);
  assert.equal(waiting.stuck, null);
  assert.deepEqual(waiting.next.map((track) => track.name), ['Titre 7']);

  deliver(new Response(mp4(), { headers: { 'content-type': 'video/mp4' } }));
  await arrived();
  const started = await seen();
  assert.equal(started.loading, false);
  assert.deepEqual(started.next, []);
  const { stream: address, ...track } = started.playing;
  assert.deepEqual(track, { uri: uri(7), name: 'Titre 7', artists: 'Alpha', image: '/api/cover?uri=youtube%3A00000000007', durationMs: LENGTH_MS });
  assert.match(address, /^\/api\/stream\?uri=youtube%3A00000000007&until=\d+&sig=[\w-]+$/);
  // It starts in a moment, for every browser to hear its first note.
  assert.deepEqual(started.progress, { ms: -LEAD_IN_MS, paused: false });
  assert.deepEqual(started.pause, { paused: false });

  clock.tick(LEAD_IN_MS + 60_000);
  assert.deepEqual((await seen()).progress, { ms: 60_000, paused: false });
  assert.equal(lavalink.count('/youtube/stream/'), 1);
});

test('the sound lasts what its file says, not what the search said', async (t) => {
  const clock = stopClock(t);
  lavalink.sound = () => new Response(mp4(199_400), { headers: { 'content-type': 'video/mp4' } });
  await playing(7);
  assert.equal((await seen()).playing.durationMs, 199_400);
  clock.tick(LEAD_IN_MS + 199_400);
  assert.equal((await seen()).playing, null);
});

test('serves the covers of the tracks in the room itself, fetched once from YouTube', async () => {
  const PICTURES = 'https://yt3.googleusercontent.com';
  lavalink.track = (id) =>
    reply(200, { loadType: 'track', data: found(Number(id), `Titre ${Number(id)}`, { artworkUrl: `${PICTURES}/${Number(id)}=w1000-h1000` }) });
  const asked = [];
  lavalink.picture = (url) => {
    asked.push(url.href);
    return new Response(Buffer.from('jpeg'), { headers: { 'content-type': 'image/jpeg' } });
  };
  await playing(1);
  const { image } = (await seen()).playing;
  assert.equal(image, '/api/cover?uri=youtube%3A00000000001');

  // An <img> sends no access code.
  for (let i = 0; i < 2; i += 1) {
    const res = await cover(call(image, { code: null }));
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'image/jpeg');
    assert.equal(Buffer.from(await res.arrayBuffer()).toString(), 'jpeg');
  }
  assert.deepEqual(asked, [`${PICTURES}/1=w160-h160`]);

  // Only the tracks in the room have a cover here.
  assert.equal((await cover(call(`/api/cover?uri=${encodeURIComponent(uri(2))}`, { code: null }))).status, 404);
  assert.deepEqual(asked, [`${PICTURES}/1=w160-h160`]);
});

test('fetches a cover from YouTube only, and does not insist when it does not come', async (t) => {
  let pictures = 0;
  lavalink.picture = () => {
    pictures += 1;
    return new Response('Too many requests', { status: 429 });
  };
  // The fake Lavalink puts its covers at img.example, which is not YouTube.
  await playing(1);
  assert.equal((await cover(call((await seen()).playing.image, { code: null }))).status, 404);
  assert.equal(pictures, 0);

  lavalink.track = (id) =>
    reply(200, { loadType: 'track', data: found(Number(id), 'Refusé', { artworkUrl: 'https://yt3.googleusercontent.com/no=w1000-h1000' }) });
  const clock = stopClock(t);
  assert.equal((await post(call('/api/queue', add(uri(2))))).status, 200);
  const { image } = (await seen()).next[0];
  assert.equal((await cover(call(image, { code: null }))).status, 404);
  assert.equal((await cover(call(image, { code: null }))).status, 404);
  assert.equal(pictures, 1);
  clock.tick(61_000);
  assert.equal((await cover(call(image, { code: null }))).status, 404);
  assert.equal(pictures, 2);
});

test('a request queues the track on the page, then the same browser has to wait', async () => {
  await playing(1);
  const res = await post(call('/api/queue', add(uri(7))));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, moved: false, cooldown: 3 });
  assert.deepEqual(await lineupSeen(), ['Titre 7']);
  const shown = (await seen()).next[0];
  assert.equal(shown.uri, uri(7));
  assert.equal(shown.image, '/api/cover?uri=youtube%3A00000000007');

  const cookie = res.headers.getSetCookie().find((line) => line.startsWith('sr_last='));
  assert.match(cookie, /^sr_last=\d+\.[\w-]+; Path=\/; Max-Age=3; HttpOnly; SameSite=Lax; Secure$/);
  const pair = cookie.split(';')[0];

  const again = await post(call('/api/queue', { ...add(uri(8)), headers: { cookie: pair } }));
  assert.equal(again.status, 429);
  const refused = await again.json();
  assert.equal(refused.error, 'cooldown');
  assert.ok(refused.retryAfter > 0 && refused.retryAfter <= 3);
  assert.deepEqual(await lineupSeen(), ['Titre 7']);

  // The page restores the countdown after a reload.
  assert.ok((await seen(null, { headers: { cookie: pair } })).cooldown > 0);

  // A cookie that was not signed by this server is ignored.
  const forged = await post(call('/api/queue', { ...add(uri(8)), headers: { cookie: `sr_last=${Date.now()}.forged` } }));
  assert.equal(forged.status, 200);
  assert.deepEqual(await lineupSeen(), ['Titre 7', 'Titre 8']);
});

test('the next track starts when the one that plays ends, its sound fetched ahead', async (t) => {
  process.env.COOLDOWN_SECONDS = '0';
  const clock = stopClock(t);
  await playing(7);
  for (const n of [8, 9]) await post(call('/api/queue', add(uri(n))));
  await arrived();

  // The sound of the next one is here, for the browsers to get it ahead; not the one after.
  const during = await seen();
  assert.equal(during.turn, 0);
  assert.deepEqual(during.next.map((track) => [track.name, Boolean(track.stream)]), [['Titre 8', true], ['Titre 9', false]]);
  assert.equal(lavalink.count('/youtube/stream/'), 2);

  clock.tick(LEAD_IN_MS + LENGTH_MS - 1);
  assert.equal((await seen()).playing.uri, uri(7));
  clock.tick(1);
  const after = await seen();
  assert.equal(after.playing.uri, uri(8));
  assert.deepEqual(after.progress, { ms: -LEAD_IN_MS, paused: false });
  // The page changes its scenery with each track that starts.
  assert.equal(after.turn, 1);
  assert.deepEqual(after.next.map((track) => track.name), ['Titre 9']);

  // The sound of the track that ended is let go of.
  await arrived();
  assert.equal((await stream(call(during.playing.stream, { code: null }))).status, 404);
  assert.equal((await stream(call(after.playing.stream, { code: null }))).status, 200);

  // After the last one, silence.
  clock.tick(2 * (LEAD_IN_MS + LENGTH_MS));
  assert.equal((await seen()).playing.uri, uri(9));
  clock.tick(LEAD_IN_MS + LENGTH_MS);
  const over = await seen();
  assert.equal(over.playing, null);
  assert.equal(over.loading, false);
  assert.equal(over.turn, 2);
});

test('a browser reads the sound of the track from the page, whole or from any point', async () => {
  await playing(7);
  const address = (await seen()).playing.stream;
  const bytes = mp4();

  // No access code: the address carries its own pass.
  const whole = await stream(call(address, { code: null }));
  assert.equal(whole.status, 200);
  assert.equal(whole.headers.get('content-type'), 'video/mp4');
  assert.equal(whole.headers.get('accept-ranges'), 'bytes');
  assert.equal(whole.headers.get('content-length'), String(bytes.length));
  assert.deepEqual(Buffer.from(await whole.arrayBuffer()), bytes);

  const ranges = [
    ['bytes=10-19', 10, 19],
    ['bytes=40-', 40, bytes.length - 1],
    ['bytes=-5', bytes.length - 5, bytes.length - 1],
    ['bytes=40-999999', 40, bytes.length - 1],
  ];
  for (const [range, first, last] of ranges) {
    const part = await stream(call(address, { code: null, headers: { range } }));
    assert.equal(part.status, 206, range);
    assert.equal(part.headers.get('content-range'), `bytes ${first}-${last}/${bytes.length}`);
    assert.deepEqual(Buffer.from(await part.arrayBuffer()), bytes.subarray(first, last + 1), range);
  }
  const outside = await stream(call(address, { code: null, headers: { range: `bytes=${bytes.length}-` } }));
  assert.equal(outside.status, 416);
  assert.equal(outside.headers.get('content-range'), `bytes */${bytes.length}`);
});

test('the sound goes out from the memory where it is kept, whole or in part, without a copy', async () => {
  await playing(7);
  const address = (await seen()).playing.stream;
  const kept = soundOf(uri(7)).bytes;
  const parts = [
    [undefined, 0, kept.length - 1],
    ['bytes=10-19', 10, 19],
    ['bytes=40-', 40, kept.length - 1],
    ['bytes=-5', kept.length - 5, kept.length - 1],
    ['bytes=40-999999', 40, kept.length - 1],
  ];
  for (const [range, first, last] of parts) {
    const res = await stream(call(address, { code: null, headers: range ? { range } : {} }));
    // What the server writes is a view of the kept sound: no byte is copied.
    assert.equal(res[RAW].buffer, kept.buffer, range);
    assert.equal(res[RAW].byteOffset, kept.byteOffset + first, range);
    assert.equal(res[RAW].length, last - first + 1, range);
    assert.equal(res.headers.get('content-length'), String(last - first + 1), range);
  }
  // Nothing to write for a range outside the file, nor for a refused address.
  assert.equal((await stream(call(address, { code: null, headers: { range: `bytes=${kept.length}-` } })))[RAW], undefined);
  assert.equal((await stream(call('/api/stream', { code: null })))[RAW], undefined);

  // The track leaves memory while a browser is still downloading it: its bytes stay whole.
  const going = await stream(call(address, { code: null, headers: { range: 'bytes=4-' } }));
  keepOnly([]);
  assert.equal(soundOf(uri(7)), null);
  assert.deepEqual(Buffer.from(going[RAW]), mp4().subarray(4));
  assert.deepEqual(Buffer.from(await going.arrayBuffer()), mp4().subarray(4));
  assert.equal((await stream(call(address, { code: null }))).status, 404);
});

test('a cover goes out from the memory where it is kept, without a copy', async () => {
  const PICTURES = 'https://yt3.googleusercontent.com';
  lavalink.track = (id) =>
    reply(200, { loadType: 'track', data: found(Number(id), `Titre ${Number(id)}`, { artworkUrl: `${PICTURES}/${Number(id)}=w1000-h1000` }) });
  lavalink.picture = () => new Response(Buffer.from('jpeg'), { headers: { 'content-type': 'image/jpeg' } });
  await playing(1);
  const { image } = (await seen()).playing;
  const first = await cover(call(image, { code: null }));
  const kept = (await coverOf(`${PICTURES}/1=w160-h160`)).bytes;
  for (const res of [first, await cover(call(image, { code: null }))]) {
    assert.equal(res[RAW], kept);
    assert.equal(res.headers.get('content-length'), '4');
    assert.equal(Buffer.from(await res.arrayBuffer()).toString(), 'jpeg');
  }
  assert.equal((await cover(call('/api/cover?list=nope', { code: null })))[RAW], undefined);
});

test('the sound is only for the addresses the page handed out', async (t) => {
  // Ten minutes past an hour: the addresses change on the hour.
  const clock = stopClock(t, Math.ceil(Date.now() / 3600_000) * 3600_000 + 600_000);
  await playing(7);
  const address = (await seen()).playing.stream;
  const params = new URL(address, ORIGIN).searchParams;
  const tampered = (changes) => `/api/stream?${new URLSearchParams({ ...Object.fromEntries(params), ...changes })}`;

  for (const bad of [tampered({ sig: 'forged' }), tampered({ uri: uri(8) }), tampered({ until: String(Number(params.get('until')) + 1) }), '/api/stream']) {
    assert.equal((await stream(call(bad))).status, 403, bad);
  }
  // The address stays the same from one poll to the next, for a browser to keep what it fetched.
  clock.tick(60_000);
  assert.equal((await seen()).playing.stream, address);
  // An hour later the page hands out another one, and the first still works for a while.
  await post(call('/api/queue', { method: 'POST', body: { pause: true } }));
  clock.tick(3600_000);
  assert.notEqual((await seen()).playing.stream, address);
  assert.equal((await stream(call(address))).status, 200);
  clock.tick(8 * 3600_000);
  assert.equal((await stream(call(address))).status, 403);
});

test('a page that is off screen follows the music without counting as present', async () => {
  const alice = browser();
  await playing(7, alice);
  const away = await seen(browser(), { headers: { 'x-away': '1' } });
  assert.equal(away.present, 1);
  assert.ok(!away.people.some((person) => person.you));
  assert.equal(away.playing.uri, uri(7));
});

test('a request that waits can be taken out by anyone', async () => {
  process.env.COOLDOWN_SECONDS = '0';
  const alice = browser();
  const bob = browser();
  await alice(queue, '/api/queue', wearing({ name: 'Alice' }));
  await bob(queue, '/api/queue', wearing({ name: 'Bob' }));
  for (const n of [1, 7, 8]) await alice(post, '/api/queue', add(uri(n)));
  await arrived();

  const res = await bob(post, '/api/queue', remove(uri(8)));
  assert.equal(res.status, 200);
  assert.deepEqual(await lineupSeen(), ['Titre 7']);
  const { journal } = await seen(alice);
  assert.equal(journal[0].who.name, 'Bob');
  assert.equal(journal[0].text, 'a retiré « Titre 8 », demandé par Alice');

  const gone = await bob(post, '/api/queue', remove(uri(8)));
  assert.equal(gone.status, 409);
  assert.equal((await gone.json()).error, 'not_queued');

  // The track that plays is not in the queue: it can only be skipped.
  assert.equal((await bob(post, '/api/queue', remove(uri(1)))).status, 409);
  assert.equal((await post(call('/api/queue', remove('youtube:playlist')))).status, 400);
});

test('asking again for a track that waits moves it to the head of the queue', async () => {
  process.env.COOLDOWN_SECONDS = '0';
  await playing(1);
  for (const n of [7, 8, 9]) await post(call('/api/queue', add(uri(n))));
  const res = await post(call('/api/queue', add(uri(9))));
  assert.equal(res.status, 200);
  assert.equal((await res.json()).moved, true);
  assert.deepEqual(await lineupSeen(), ['Titre 9', 'Titre 7', 'Titre 8']);
  // Looked up once only.
  assert.equal(lavalink.count('/v4/loadtracks'), 4);

  // The one that plays: refused.
  const refused = await post(call('/api/queue', add(uri(1))));
  assert.equal(refused.status, 409);
  assert.equal((await refused.json()).error, 'already_queued');
  assert.deepEqual(await lineupSeen(), ['Titre 9', 'Titre 7', 'Titre 8']);
});

test('a track found by the search is queued without asking Lavalink about it again', async () => {
  await search(call('/api/search?q=abc'));
  const res = await post(call('/api/queue', add(uri(3))));
  assert.equal(res.status, 200);
  assert.equal(lavalink.count('/v4/loadtracks'), 1);
  assert.deepEqual((await seen()).next.map((track) => track.name), ['Trouvé']);
});

test('a track YouTube does not know is refused', async () => {
  lavalink.track = () => reply(200, { loadType: 'error', data: { message: 'Something went wrong', severity: 'fault' } });
  const res = await post(call('/api/queue', add(uri(7))));
  assert.equal(res.status, 404);
  assert.equal((await res.json()).error, 'unknown_track');
  assert.deepEqual(await lineupSeen(), []);
});

test('a track YouTube will not give is tried twice, then makes room for the next one', async (t) => {
  process.env.COOLDOWN_SECONDS = '0';
  const clock = stopClock(t);
  lavalink.sound = (id) =>
    id === '00000000007'
      ? reply(500, { status: 500, message: 'This video cannot be loaded' })
      : new Response(mp4(), { headers: { 'content-type': 'video/mp4' } });
  for (const n of [7, 8]) await post(call('/api/queue', add(uri(n))));
  await arrived();

  const first = await seen();
  assert.equal(first.playing, null);
  assert.equal(first.loading, false);
  assert.equal(first.stuck, 'YouTube ne laisse pas lire ce titre pour l’instant.');
  assert.deepEqual(first.next.map((track) => track.name), ['Titre 7', 'Titre 8']);
  // Not asked again at every poll.
  await seen();
  await arrived();
  assert.equal(lavalink.count('/youtube/stream/00000000007'), 1);

  clock.tick(10_000);
  await seen();
  await arrived();
  assert.equal(lavalink.count('/youtube/stream/00000000007'), 2);
  await seen();
  await arrived();
  const after = await seen();
  assert.equal(after.playing.uri, uri(8));
  assert.equal(after.stuck, null);
  assert.equal(after.journal[0].who, null);
  assert.equal(after.journal[0].text, '« Titre 7 » n’a pas pu être lu : YouTube le refuse');
});

test('a download that was cut short is not played', async () => {
  lavalink.sound = () => new Response(mp4().subarray(0, 40), { headers: { 'content-type': 'video/mp4' } });
  await post(call('/api/queue', add(uri(7))));
  await arrived();
  const state = await seen();
  assert.equal(state.playing, null);
  assert.equal(state.stuck, 'YouTube ne laisse pas lire ce titre pour l’instant.');
});

test('while Lavalink does not answer, the request keeps its place and the page says so', async (t) => {
  const clock = stopClock(t);
  const up = lavalink.sound;
  lavalink.sound = () => {
    throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
  };
  // The track was seen in a search: asking for it does not need Lavalink.
  await search(call('/api/search?q=abc'));
  await post(call('/api/queue', add(uri(3))));
  await arrived();
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const state = await seen();
    assert.equal(state.stuck, 'Le lecteur de musique ne répond pas pour l’instant. Réessaie dans un instant.');
    assert.deepEqual(state.next.map((track) => track.name), ['Trouvé']);
    clock.tick(10_000);
    await seen();
    await arrived();
  }

  lavalink.sound = up;
  clock.tick(10_000);
  await seen();
  await arrived();
  const back = await seen();
  assert.equal(back.playing.uri, uri(3));
  assert.equal(back.stuck, null);
});

test('a search says so when Lavalink does not answer, or refuses the password', async () => {
  lavalink.search = () => {
    throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
  };
  const down = await search(call('/api/search?q=abc'));
  assert.equal(down.status, 503);
  assert.equal((await down.json()).error, 'player_unreachable');

  lavalink.search = () => reply(401, { status: 401, error: 'Unauthorized' });
  const refused = await search(call('/api/search?q=abc'));
  assert.equal(refused.status, 503);
  const body = await refused.json();
  assert.equal(body.error, 'player_refused');
  assert.match(body.message, /LAVALINK_PASSWORD/);

  lavalink.search = () => reply(500, { status: 500, message: 'boom' });
  assert.equal((await search(call('/api/search?q=abc'))).status, 502);
});

test('queue counts the browsers that have the page open', async () => {
  const alice = browser();
  const bob = browser();

  const first = await alice(queue, '/api/queue');
  assert.match(
    first.headers.get('set-cookie'),
    /^sr_id=[\w-]+\.[\w-]+; Path=\/; Max-Age=15552000; HttpOnly; SameSite=Lax; Secure$/,
  );
  assert.equal((await first.json()).present, 1);

  // The same browser again is still one person, and keeps its id.
  const again = await alice(queue, '/api/queue');
  assert.equal(again.headers.get('set-cookie'), null);
  assert.equal((await again.json()).present, 1);

  assert.equal((await (await bob(queue, '/api/queue')).json()).present, 2);

  // An id this server did not sign is replaced by a real one.
  const forged = await queue(call('/api/queue', { headers: { cookie: 'sr_id=alice.forged' } }));
  assert.match(forged.headers.get('set-cookie'), /^sr_id=/);
  assert.equal((await forged.json()).present, 3);
});

test('everyone present is listed with the avatar their browser sent', async () => {
  const alice = browser();
  const bob = browser();
  const look = { name: 'Alice', style: 1, color: 2, body: 1, extra: 1 };

  const first = await alice(queue, '/api/queue', wearing(look));
  const id = first.headers.get('set-cookie').match(/^sr_id=([\w-]+)\./)[1];
  const [me] = (await first.json()).people;
  assert.deepEqual(me, { key: me.key, you: true, avatar: look, vip: false, acts: [], jailed: 0, jail: null });
  // The key tells people apart without giving away the id their cookie holds.
  assert.match(me.key, /^[\w-]{10}$/);
  assert.ok(!id.includes(me.key));

  // Someone who has not chosen has no avatar: the page gives them a default one.
  const seen = (await (await bob(queue, '/api/queue')).json()).people;
  assert.deepEqual(seen, [
    { key: me.key, you: false, avatar: look, vip: false, acts: [], jailed: 0, jail: null },
    { key: seen[1].key, you: true, avatar: null, vip: false, acts: [], jailed: 0, jail: null },
  ]);

  // Something that is not an avatar leaves the last one in place.
  for (const junk of ['not json', '%E0%A4%A', encodeURIComponent('"text"'), 'x'.repeat(700)]) {
    const kept = (await (await alice(queue, '/api/queue', wearing(junk))).json()).people;
    assert.deepEqual(kept.find((person) => person.you).avatar, look, junk.slice(0, 20));
  }

  // What was typed comes back as one short line; unknown numbers fall back to the first choice.
  const odd = { name: '  <b>Un pseudo\n bien trop long</b> ', style: 2.5, color: 99, body: -1, extra: 'x', admin: true };
  const cleaned = (await (await alice(queue, '/api/queue', wearing(odd))).json()).people;
  assert.deepEqual(cleaned.find((person) => person.you).avatar, {
    name: '<b>Un pseudo bie',
    style: 0,
    color: 0,
    body: 0,
    extra: 0,
  });
});

test('the reserved avatar choices are for whoever holds a code', async () => {
  const code = 'un code que seul son propriétaire connaît';
  process.env.VIP_CODE_HASHES = ` ${createHash('sha256').update(code).digest('hex').toUpperCase()} , not-a-hash`;
  const showing = (value, look) => ({
    headers: { 'x-vip': encodeURIComponent(value), ...wearing(look).headers },
  });
  const special = { name: 'Vip', style: 0, color: 101, body: 100, extra: 101 };
  const plain = { name: 'Vip', style: 0, color: 0, body: 0, extra: 0 };
  const alice = browser();
  const bob = browser();

  // Without the code, the reserved choices fall back to the first ones.
  const before = await (await alice(queue, '/api/queue', wearing(special))).json();
  assert.equal(before.vip, false);
  assert.deepEqual(before.people[0].avatar, plain);

  // A wrong code changes nothing.
  const wrong = await alice(queue, '/api/queue', showing('pas le bon', special));
  assert.equal((await wrong.json()).vip, false);
  assert.equal(cookieOf(wrong, 'sr_vip'), undefined);

  // The right one is shown once: a cookie signed for this browser then stands for it.
  const shown = await alice(queue, '/api/queue', showing(code, special));
  assert.match(
    shown.headers.getSetCookie().find((line) => line.startsWith('sr_vip=')),
    /^sr_vip=[0-9a-f]{16}\.[\w-]+; Path=\/; Max-Age=15552000; HttpOnly; SameSite=Lax; Secure$/,
  );
  const granted = await shown.json();
  assert.equal(granted.vip, true);
  assert.deepEqual(granted.people[0].avatar, special);
  const later = await alice(queue, '/api/queue', wearing(special));
  assert.equal(cookieOf(later, 'sr_vip'), undefined);
  assert.equal((await later.json()).vip, true);

  // The others see it on that avatar, and cannot wear it themselves, even with the cookie copied.
  const seen = await (await bob(queue, '/api/queue', wearing(special))).json();
  assert.deepEqual(
    seen.people.map((person) => person.avatar),
    [special, plain],
  );
  const mallory = await queue(call('/api/queue'));
  const cookie = `${cookieOf(mallory, 'sr_id')}; ${cookieOf(shown, 'sr_vip')}`;
  const copied = await queue(call('/api/queue', { headers: { cookie, ...wearing(special).headers } }));
  assert.equal((await copied.json()).vip, false);

  // Everyone sees they hold a code, and they play sounds without waiting between two. No
  // crown over their head: that is the host's alone.
  assert.deepEqual(seen.people.map((person) => person.vip), [true, false]);
  assert.deepEqual(seen.people.map((person) => 'host' in person), [false, false]);
  pads = fillBoard();
  for (const name of ['airhorn', 'gong']) {
    const played = await alice(post, '/api/queue', sound(name));
    assert.deepEqual(await played.json(), { ok: true, wait: null }, name);
  }
  // Not the others, even with the cookie copied.
  assert.equal((await bob(post, '/api/queue', sound('airhorn'))).status, 200);
  assert.equal((await bob(post, '/api/queue', sound('gong'))).status, 429);
  const borrowed = call('/api/queue', { ...sound('airhorn'), headers: { cookie } });
  assert.equal((await post(borrowed)).status, 200);
  assert.equal((await post(call('/api/queue', { ...sound('gong'), headers: { cookie } }))).status, 429);

  // Taking the code off the list takes the cookie's worth with it.
  delete process.env.VIP_CODE_HASHES;
  const revoked = await (await alice(queue, '/api/queue', wearing(special))).json();
  assert.equal(revoked.vip, false);
  assert.deepEqual(revoked.people.find((person) => person.you).avatar, plain);
});

test('an avatar reacts, dances, speaks and gives, for the others to see', async () => {
  const doing = (body) => ({ method: 'POST', body });
  const alice = browser();
  const bob = browser();

  // No need for Lavalink, nor to have polled first.
  const said = await alice(post, '/api/queue', doing({ react: '🔥' }));
  assert.equal(said.status, 200);
  assert.match(said.headers.get('set-cookie'), /^sr_id=/);
  assert.equal(lavalink.calls.length, 0);

  const state = await (await bob(queue, '/api/queue')).json();
  // The page builds its buttons from these lists.
  assert.ok(state.can.react.includes('🔥') && state.can.say.length > 0 && state.can.give.length > 0);
  assert.deepEqual(state.can.move, ['spin', 'jump', 'wave']);
  const [her, him] = state.people;
  assert.deepEqual(
    her.acts.map(({ kind, value }) => ({ kind, value })),
    [{ kind: 'emoji', value: '🔥' }],
  );
  assert.ok(Number.isInteger(her.acts[0].at));
  assert.deepEqual(him.acts, []);

  // Everything else an avatar can do, in the order it was done.
  for (const body of [{ react: '🔥' }, { move: 'spin' }, { say: state.can.say[0] }, { gift: '👏', to: him.key }]) {
    assert.equal((await alice(post, '/api/queue', doing(body))).status, 200, JSON.stringify(body));
  }
  const done = (await (await bob(queue, '/api/queue')).json()).people[0].acts;
  assert.deepEqual(
    done.map(({ kind, value, to }) => ({ kind, value, to })),
    [
      { kind: 'emoji', value: '🔥', to: undefined },
      { kind: 'emoji', value: '🔥', to: undefined },
      { kind: 'move', value: 'spin', to: undefined },
      { kind: 'say', value: state.can.say[0], to: undefined },
      { kind: 'gift', value: '👏', to: him.key },
    ],
  );
  // Each can be told from the one before, even the same emoji twice.
  assert.ok(done.every((one, i) => i === 0 || one.at > done[i - 1].at));

  // Only what the lists hold, a gift only for someone else who is here, and only with the access code.
  const dave = browser();
  for (const body of [{ react: '💩' }, { react: 7 }, { react: null }, { move: 'moonwalk' }, { say: '<b>Bonjour</b>' }]) {
    assert.equal((await dave(post, '/api/queue', doing(body))).status, 400, JSON.stringify(body));
  }
  const gifts = [
    { gift: '🔥', to: her.key },
    { gift: '👏', to: him.key },
    { gift: '👏', to: 'nobody' },
    { gift: '👏' },
  ];
  for (const body of gifts) {
    assert.equal((await bob(post, '/api/queue', doing(body))).status, 400, JSON.stringify(body));
  }
  assert.equal((await post(call('/api/queue', { ...doing({ react: '🔥' }), code: null }))).status, 401);

  // Eight in ten seconds for one browser, then it has to slow down.
  const carol = browser();
  for (let i = 0; i < 8; i += 1) assert.equal((await carol(post, '/api/queue', doing({ react: '👏' }))).status, 200);
  const tooMany = await carol(post, '/api/queue', doing({ move: 'jump' }));
  assert.equal(tooMany.status, 429);
  assert.equal((await tooMany.json()).error, 'rate_limited');
});

test('anyone present plays a sound for the whole room, then waits before the next one', async (t) => {
  pads = fillBoard();
  const clock = stopClock(t);
  const alice = browser();
  const bob = browser();
  await bob(queue, '/api/queue');

  // No code needed, nor Lavalink.
  const played = await alice(post, '/api/queue', sound('gong'));
  assert.deepEqual(await played.json(), { ok: true, wait: { seconds: 20, why: 'mine' } });
  assert.equal(lavalink.calls.length, 0);

  // The others get it with their next poll: their page plays it, over the avatar of whoever played it.
  const state = await seen(bob);
  assert.deepEqual(state.can.sound, Object.values(pads));
  const her = state.people.find((person) => !person.you);
  assert.deepEqual(her.acts.map(({ kind, value }) => `${kind}:${value}`), [`sound:${pads.gong}`]);
  assert.equal(state.soundWait, null);

  // Twenty seconds before the next one, whichever it is; the page says how long is left.
  clock.tick(12_000);
  const early = await alice(post, '/api/queue', sound('buzzer'));
  assert.equal(early.status, 429);
  assert.deepEqual(await early.json(), {
    error: 'sound_cooldown',
    message: 'Doucement : prochain son possible dans 8 s.',
    retryAfter: 8,
    wait: { seconds: 8, why: 'mine' },
  });
  assert.deepEqual((await seen(alice)).soundWait, { seconds: 8, why: 'mine' });
  clock.tick(8_000);
  assert.equal((await alice(post, '/api/queue', sound('buzzer'))).status, 200);

  // Only the sounds of the board, and only with the access code: not those the page once had.
  for (const name of ['fart', 'applause', 'constructor', '__proto__', 7, null, ['gong']]) {
    assert.equal((await bob(post, '/api/queue', sound(name))).status, 400, JSON.stringify(name));
  }
  assert.equal((await post(call('/api/queue', { ...sound('gong'), code: null }))).status, 401);
});

test('the room hears four sounds at most in thirty seconds, even from whoever holds a code', async (t) => {
  pads = fillBoard();
  const clock = stopClock(t);
  const code = 'un code que seul son propriétaire connaît';
  process.env.VIP_CODE_HASHES = createHash('sha256').update(code).digest('hex');
  const [alice, bob, chloe, dave, eve, vip] = Array.from({ length: 6 }, browser);
  await vip(queue, '/api/queue', { headers: { 'x-vip': encodeURIComponent(code) } });
  for (const open of [alice, bob, chloe, dave]) {
    clock.tick(1_000);
    assert.equal((await open(post, '/api/queue', sound('tada'))).status, 200);
  }

  // The fifth waits for the first to be thirty seconds old, and the page says so.
  const refused = await eve(post, '/api/queue', sound('boing'));
  assert.equal(refused.status, 429);
  assert.deepEqual(await refused.json(), {
    error: 'room_busy',
    message: 'Assez de bruit pour l’instant : prochain son possible dans 27 s.',
    retryAfter: 27,
    wait: { seconds: 27, why: 'room' },
  });
  assert.deepEqual((await seen(eve)).soundWait, { seconds: 27, why: 'room' });
  assert.equal((await (await vip(post, '/api/queue', sound('boing'))).json()).error, 'room_busy');

  clock.tick(27_000);
  assert.equal((await eve(post, '/api/queue', sound('boing'))).status, 200);
  // A place frees up each time one of the four gets old enough; the one who holds a code
  // takes it without a wait of their own, but no more than the room allows.
  clock.tick(1_000);
  assert.deepEqual(await (await vip(post, '/api/queue', sound('gong'))).json(), { ok: true, wait: { seconds: 1, why: 'room' } });
  assert.equal((await (await vip(post, '/api/queue', sound('gong'))).json()).error, 'room_busy');
  delete process.env.VIP_CODE_HASHES;
});

/** The lines a stream of events brings, waiting `ms` at most for the next one: null when none came. */
function lines(response) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = null;
  return {
    async next(ms = 500) {
      pending ??= reader.read();
      const got = await Promise.race([pending, new Promise((done) => setTimeout(() => done(null), ms))]);
      if (!got) return null;
      pending = null;
      return got.done ? '' : decoder.decode(got.value);
    },
    close: () => reader.cancel(),
  };
}

test('the room has a stream that says at once that something happened, and nothing more', async () => {
  // Not without the access code: nothing is streamed.
  assert.equal((await events(call('/api/events', { code: null }))).status, 401);
  assert.equal(openStreams(), 0);

  const alice = browser();
  const bob = browser();
  await alice(queue, '/api/queue');
  const res = await bob(events, '/api/events');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'text/event-stream; charset=utf-8');
  // Not kept, not compressed, not held back by a proxy.
  assert.equal(res.headers.get('cache-control'), 'no-cache, no-transform');
  assert.equal(res.headers.get('x-accel-buffering'), 'no');
  const stream = lines(res);
  assert.match(await stream.next(), /^retry: \d+\n: open\n\n$/);

  // A sound, then a reaction, a few words, a request: each one is news, and only that.
  pads = fillBoard();
  for (const body of [{ sound: pads.gong }, { react: '🔥' }, { say: 'Encore !' }]) {
    assert.equal((await alice(post, '/api/queue', { method: 'POST', body })).status, 200);
    assert.equal(await stream.next(), 'data: change\n\n', JSON.stringify(body));
    await new Promise((done) => setTimeout(done, 220));
  }
  await alice(post, '/api/queue', add(uri(7)));
  assert.equal(await stream.next(), 'data: change\n\n');
  // A poll changes nothing in the room: no news.
  await new Promise((done) => setTimeout(done, 220));
  await alice(queue, '/api/queue');
  assert.equal(await stream.next(300), null);

  // A browser keeps three at most; one that is closed is forgotten.
  const more = [await bob(events, '/api/events'), await bob(events, '/api/events')];
  const refused = await bob(events, '/api/events');
  assert.equal(refused.status, 429);
  assert.equal((await refused.json()).error, 'too_many_streams');
  assert.equal(openStreams(), 3);
  await stream.close();
  for (const one of more) await one.body.cancel();
  assert.equal(openStreams(), 0);
  assert.equal((await bob(events, '/api/events')).status, 200);
});

test('the soundboard stops a browser that keeps trying, and one with no id', async () => {
  pads = fillBoard();
  const alice = browser();
  assert.equal((await alice(post, '/api/queue', sound('gong'))).status, 200);
  // A try that has to wait counts as well: ten in ten seconds at most.
  for (let i = 0; i < 9; i += 1) {
    assert.equal((await (await alice(post, '/api/queue', sound('gong'))).json()).error, 'sound_cooldown');
  }
  const stopped = await alice(post, '/api/queue', sound('gong'));
  assert.equal(stopped.status, 429);
  assert.equal((await stopped.json()).error, 'rate_limited');

  // An address that asked for too many ids gets none, and plays nothing.
  for (let i = 0; i < 30; i += 1) await queue(call('/api/queue'));
  const nameless = await post(call('/api/queue', sound('tada')));
  assert.equal(nameless.status, 429);
  assert.equal((await nameless.json()).error, 'rate_limited');
});

test('an avatar shows what its owner just did: a vote, a track added, a pause', async () => {
  const alice = browser();
  const bob = browser();
  await playing(1, alice);
  await bob(queue, '/api/queue');
  const deeds = async () => (await seen(bob)).people[0].acts.map(({ kind, value }) => `${kind}:${value}`);
  assert.deepEqual(await deeds(), ['did:add']);

  await alice(post, '/api/queue', skip(uri(1)));
  assert.deepEqual(await deeds(), ['did:add', 'did:skip']);

  await alice(post, '/api/queue', { method: 'POST', body: { pause: true } });
  assert.deepEqual(await deeds(), ['did:add', 'did:skip', 'did:pause']);

  await new Promise((resolve) => setTimeout(resolve, 3100));
  await alice(post, '/api/queue', add(uri(7)));
  await alice(post, '/api/queue', remove(uri(7)));
  assert.deepEqual(await deeds(), ['did:add', 'did:skip', 'did:pause', 'did:add', 'did:remove']);

  // A visitor cannot make these up.
  assert.equal((await alice(post, '/api/queue', { method: 'POST', body: { did: 'add' } })).status, 400);
});

test('the page says who asked for each track, and for the one that is playing', async (t) => {
  process.env.COOLDOWN_SECONDS = '0';
  const clock = stopClock(t);
  const alice = browser();
  const bob = browser();
  const avatar = { name: 'Alice', style: 0, color: 1, body: 1, extra: 1 };
  const look = wearing(avatar);
  const me = (await seen(alice, look)).people[0];
  await playing(1, bob);
  await alice(post, '/api/queue', add(uri(7)));
  await arrived();

  // Queued, not playing yet: the queue says whose it is.
  const queued = await seen(bob);
  assert.equal(queued.requester.you, true);
  assert.deepEqual(queued.next[0].requester, { key: me.key, name: 'Alice', you: false, avatar });
  assert.equal((await seen(alice, look)).next[0].requester.you, true);

  clock.tick(LEAD_IN_MS + LENGTH_MS);
  assert.deepEqual((await seen(alice, look)).requester, { key: me.key, name: 'Alice', you: true, avatar });
  assert.equal((await seen(bob)).requester.you, false);
});

test('the journal says who did what, the latest first', async () => {
  const alice = browser();
  await alice(queue, '/api/queue', wearing({ name: 'Alice' }));
  await playing(1, alice);
  await post(call('/api/queue', add(uri(7))));

  const { journal } = await seen(alice);
  assert.deepEqual(
    journal.map(({ who, text }) => [who?.name ?? null, who?.you ?? null, text]),
    [
      ['', false, 'a ajouté « Titre 7 »'],
      ['Alice', true, 'a ajouté « Titre 1 »'],
    ],
  );
  assert.ok(journal.every(({ at }) => Math.abs(at - Date.now()) < 5000));
});

test('anyone can pause the music for everyone and start it again, where it stopped', async (t) => {
  const clock = stopClock(t);
  const alice = browser();
  const bob = browser();
  const pause = (paused) => ({ method: 'POST', body: { pause: paused } });

  // Nothing plays: nothing to pause.
  assert.equal((await alice(post, '/api/queue', pause(true))).status, 409);

  await playing(1, alice);
  clock.tick(LEAD_IN_MS + 60_000);
  const res = await alice(post, '/api/queue', pause(true));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { paused: true, changed: true });

  // It stays where it is, for as long as it takes.
  clock.tick(3600_000);
  const held = await seen(bob);
  assert.deepEqual(held.pause, { paused: true });
  assert.deepEqual(held.progress, { ms: 60_000, paused: true });
  assert.equal(held.playing.uri, uri(1));

  // No wait: anyone starts it again right away, from there.
  assert.deepEqual(await (await bob(post, '/api/queue', pause(false))).json(), { paused: false, changed: true });
  clock.tick(5_000);
  assert.deepEqual((await seen(bob)).progress, { ms: 65_000, paused: false });

  // Already playing: nothing to do.
  assert.deepEqual(await (await alice(post, '/api/queue', pause(false))).json(), { paused: false, changed: false });
  assert.equal((await post(call('/api/queue', pause('yes')))).status, 400);
  const { journal } = await seen(alice);
  assert.deepEqual(journal.slice(0, 2).map(({ text }) => text), ['a relancé la musique', 'a mis la musique en pause']);
});

test('more than half of the people present send someone to jail, where they can do nothing', async () => {
  const [alice, bob, chloe] = [browser(), browser(), browser()];
  await alice(queue, '/api/queue', wearing({ name: 'Alice' }));
  await bob(queue, '/api/queue', wearing({ name: 'Bob' }));
  const people = (await seen(chloe, wearing({ name: 'Chloé' }))).people;
  const bobKey = people.find((person) => person.avatar?.name === 'Bob').key;
  const jail = (key) => ({ method: 'POST', body: { jail: key } });

  const first = await alice(post, '/api/queue', jail(bobKey));
  assert.deepEqual(await first.json(), { jailed: false, name: 'Bob', vote: { votes: 1, needed: 2, voted: true } });
  const wanted = (await seen(chloe)).people.find((person) => person.key === bobKey);
  assert.deepEqual(wanted.jail, { votes: 1, needed: 2, voted: false });
  assert.equal(wanted.jailed, 0);

  const second = await chloe(post, '/api/queue', jail(bobKey));
  assert.equal((await second.json()).jailed, true);

  // Bob sees the page, and touches nothing.
  const state = await seen(bob);
  assert.ok(state.jailed > 590 && state.jailed <= 600);
  const me = state.people.find((person) => person.you);
  assert.equal(me.jailed, state.jailed);
  // Everyone sees them taken away, and hears it.
  assert.deepEqual(me.acts.map(({ kind, value }) => `${kind}:${value}`), ['did:jailed']);
  for (const body of [{ add: uri(7) }, { react: '🔥' }, { sound: 'gong' }, { remove: uri(7) }, { skip: uri(1) }, { pause: true }]) {
    const res = await bob(post, '/api/queue', { method: 'POST', body });
    assert.equal(res.status, 403, JSON.stringify(body));
    assert.equal((await res.json()).error, 'jailed');
  }
  const { journal } = state;
  assert.equal(journal[0].who.name, 'Bob');
  assert.equal(journal[0].text, 'part en prison pour 10 min');
  assert.equal(journal[1].text, 'a voté pour envoyer Bob en prison (2/2)');

  // Not twice, not oneself, not someone who is not here.
  assert.equal((await alice(post, '/api/queue', jail(bobKey))).status, 409);
  const aliceKey = people.find((person) => person.avatar?.name === 'Alice').key;
  assert.equal((await alice(post, '/api/queue', jail(aliceKey))).status, 400);
  assert.equal((await alice(post, '/api/queue', jail('nobody'))).status, 404);
});

test('the track is skipped once more than half of the people present have voted', async () => {
  process.env.COOLDOWN_SECONDS = '0';
  const [alice, bob, chloe] = [browser(), browser(), browser()];
  for (const open of [alice, bob, chloe]) await open(queue, '/api/queue');
  await playing(1, alice);
  await alice(post, '/api/queue', add(uri(7)));
  await arrived();

  const first = await alice(post, '/api/queue', skip(uri(1)));
  assert.equal(first.status, 200);
  assert.deepEqual(await first.json(), {
    skipped: false,
    present: 3,
    skip: { votes: 1, needed: 2, voted: true },
  });

  // Voting twice does not count twice.
  const twice = await alice(post, '/api/queue', skip(uri(1)));
  assert.equal((await twice.json()).skip.votes, 1);
  assert.equal((await seen(alice)).playing.uri, uri(1));

  // The others see where the vote stands.
  assert.deepEqual((await seen(bob)).skip, { votes: 1, needed: 2, voted: false });

  const second = await bob(post, '/api/queue', skip(uri(1)));
  assert.deepEqual(await second.json(), { skipped: true, present: 3, skip: null });

  // The next request plays at once, and the votes start from none for it.
  const after = await seen(chloe);
  assert.equal(after.playing.uri, uri(7));
  assert.deepEqual(after.skip, { votes: 0, needed: 2, voted: false });
  assert.equal(after.journal[0].text, '« Titre 1 » a été passé');

  // A vote for the track that was skipped arrives a moment late: it is not for this one.
  const late = await chloe(post, '/api/queue', skip(uri(1)));
  assert.equal(late.status, 409);
  assert.equal((await late.json()).error, 'track_changed');
});

test('a vote only counts for the track that is playing', async () => {
  const alice = browser();
  const nothing = await alice(post, '/api/queue', skip(uri(2)));
  assert.equal(nothing.status, 409);
  assert.equal((await nothing.json()).error, 'track_changed');

  await playing(1, alice);
  const other = await alice(post, '/api/queue', skip(uri(2)));
  assert.equal(other.status, 409);
  assert.equal((await seen(alice)).playing.uri, uri(1));
});

test('one address cannot collect visitor ids, and so votes, without end', async () => {
  for (let i = 0; i < 30; i += 1) await queue(call('/api/queue'));
  const res = await queue(call('/api/queue'));
  assert.equal(res.headers.get('set-cookie'), null);
  assert.equal((await res.json()).present, 30);

  const refused = await post(call('/api/queue', skip(uri(1))));
  assert.equal(refused.status, 429);
});

test('a vote needs the access code and a JSON body naming the track', async () => {
  assert.equal((await post(call('/api/queue', { ...skip(uri(1)), code: null }))).status, 401);
  assert.equal((await post(call('/api/queue', { ...skip(uri(1)), headers: { 'content-type': 'text/plain' } }))).status, 415);
  assert.equal((await post(call('/api/queue', { method: 'POST', body: {} }))).status, 400);
  assert.equal(lavalink.calls.length, 0);
});

test('COOLDOWN_SECONDS=0 removes the wait', async () => {
  process.env.COOLDOWN_SECONDS = '0';
  const res = await post(call('/api/queue', add(uri(7))));
  assert.equal(res.status, 200);
  assert.equal(cookieOf(res, 'sr_last'), undefined);
});

test('rejects anything that is not a JSON body with a track of the page', async () => {
  const bad = ['spotify:track:0000000000000000000001', 'youtube:short', 'youtube:000000000070', 'https://youtu.be/00000000007', '', 42, null];
  for (const track of bad) {
    const res = await post(call('/api/queue', add(track)));
    assert.equal(res.status, 400, `track ${track}`);
  }
  const form = await post(call('/api/queue', { ...add(uri(7)), headers: { 'content-type': 'text/plain' } }));
  assert.equal(form.status, 415);
  assert.equal(lavalink.calls.length, 0);
});

test('rateLimit allows a burst, then blocks until the window slides', () => {
  const key = `unit-${run}`;
  const start = 1_000_000;
  for (let i = 0; i < 3; i += 1) assert.equal(rateLimit(key, 3, 10_000, start + i), 0);
  assert.equal(rateLimit(key, 3, 10_000, start + 5_000), 5);
  assert.equal(rateLimit(key, 3, 10_000, start + 10_001), 0);
});

test('requests from one address are capped', async () => {
  process.env.COOLDOWN_SECONDS = '0';
  let last;
  for (let i = 0; i < 31; i += 1) last = await post(call('/api/queue', add(uri(100 + i))));
  assert.equal(last.status, 429);
  assert.equal((await last.json()).error, 'rate_limited');
  // One of the thirty plays, the others wait.
  await arrived();
  const state = await seen();
  assert.equal(state.next.length + (state.playing ? 1 : 0), 30);
});

// --- Playlists -----------------------------------------------------------------

const YT_LIST = 'https://music.youtube.com/playlist?list=PL0123456789abcdef';
const bring = (link) => ({ method: 'POST', body: { playlist: link } });
const launch = (id) => ({ method: 'POST', body: { launch: id } });
const drop = (id) => ({ method: 'POST', body: { drop: id } });

/** A playlist of YouTube as Lavalink gives it, made of the tracks `numbers`. */
function youtubeList(name, numbers, info = {}) {
  return () =>
    reply(200, {
      loadType: 'playlist',
      data: { info: { name, selectedTrack: -1 }, pluginInfo: {}, tracks: numbers.map((n) => found(n, `Titre ${n}`, info)) },
    });
}

/** Brings the playlist at `link` and returns its id. */
async function brought(link, open = browser()) {
  const res = await open(post, '/api/queue', bring(link));
  assert.equal(res.status, 200);
  return (await res.json()).id;
}

test('a playlist of YouTube is read from its link, and kept for everyone to see', async () => {
  const PICTURES = 'https://i.ytimg.com';
  lavalink.playlist = youtubeList('Soirée', [21, 22, 23], { artworkUrl: `${PICTURES}/vi/first/mqdefault.jpg` });
  lavalink.picture = () => new Response(Buffer.from('jpeg'), { headers: { 'content-type': 'image/jpeg' } });
  const alice = browser();
  await alice(queue, '/api/queue', wearing({ name: 'Alice' }));

  const res = await alice(post, '/api/queue', bring(` ${YT_LIST}&si=xyz `));
  const { id, ...answer } = await res.json();
  assert.deepEqual(answer, { ok: true, name: 'Soirée', count: 3, updated: false });
  const [asked] = lavalink.calls.filter((one) => one.url.pathname === '/v4/loadtracks');
  assert.equal(asked.url.searchParams.get('identifier'), 'https://www.youtube.com/playlist?list=PL0123456789abcdef');

  const state = await seen();
  const [{ by, ...playlist }] = state.playlists;
  assert.deepEqual(playlist, { id, name: 'Soirée', source: 'youtube', count: 3, image: `/api/cover?list=${id}`, on: false });
  assert.equal(by.avatar.name, 'Alice');
  assert.equal(state.journal[0].text, 'a ajouté la playlist « Soirée » (3 titres)');
  // Nothing plays for that: a playlist waits to be launched.
  assert.equal(state.playing, null);
  assert.deepEqual(state.next, []);

  // Its cover is the one of its first track, and comes through the page.
  const picture = await cover(call(playlist.image, { code: null }));
  assert.equal(picture.status, 200);
  assert.equal((await cover(call('/api/cover?list=nope', { code: null }))).status, 404);

  // Brought again, it is read again and stays one playlist.
  lavalink.playlist = youtubeList('Soirée', [21, 22, 23, 24]);
  const again = await (await post(call('/api/queue', bring(YT_LIST)))).json();
  assert.deepEqual(again, { ok: true, id, name: 'Soirée', count: 4, updated: true });
  assert.deepEqual((await seen()).playlists.map((one) => one.count), [4]);
});

test('a playlist of Deezer, Spotify or Apple Music is read from what each one shows of it', async () => {
  const page = (html) => new Response(html, { headers: { 'content-type': 'text/html' } });
  const asked = [];
  lavalink.sites['api.deezer.com'] = (url) => {
    asked.push(url.href);
    return reply(200, {
      title: 'Années 60',
      picture_medium: 'https://cdn-images.dzcdn.net/images/playlist/abc/250x250.jpg',
      tracks: { data: [{ title: 'Hey Jude (Remastered)', title_short: 'Hey Jude', duration: 201, artist: { name: 'Alpha' } }, { title: '' }] },
    });
  };
  lavalink.sites['open.spotify.com'] = (url) => {
    asked.push(url.href);
    const entity = {
      name: 'All Out 80s',
      coverArt: { sources: [{ url: 'https://i.scdn.co/image/abc' }] },
      trackList: [
        { title: 'Rio - 2009 Remaster', subtitle: 'Duran Duran', duration: 337_000 },
        { title: 'Take on Me', subtitle: 'a-ha', duration: 225_000 },
      ],
    };
    return page(`<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { state: { data: { entity } } } } })}</script></html>`);
  };
  lavalink.sites['music.apple.com'] = (url) => {
    asked.push(url.href);
    const header = { id: 'playlist-detail-header - pl.f4d106fed2bd41149aaacabb233eb5eb', title: 'Tubes du moment', trackCount: 3 };
    const rows = [1, 2, 3].map((n) => ({ id: `track-lockup - ${n}`, title: `Tube ${n}`, artistName: 'Gamma & Delta', duration: 180_000 + n }));
    const data = { data: [{ data: { sections: [{ items: [header] }, { items: rows }, { header: { item: { title: 'Artistes en vedette' } } }] } }] };
    return page(
      '<meta property="og:image" content="https://is1-ssl.mzstatic.com/image/thumb/abc/1200x630SC.jpg?l=fr-FR">' +
        `<script type="application/json" id="serialized-server-data">${JSON.stringify(data)}</script>`,
    );
  };

  const links = [
    'https://www.deezer.com/fr/playlist/908622995',
    'https://open.spotify.com/intl-fr/playlist/37i9dQZF1DX4UtSsGT1Sbe?si=abc',
    'https://music.apple.com/fr/playlist/tubes-du-moment/pl.f4d106fed2bd41149aaacabb233eb5eb',
  ];
  for (const link of links) await brought(link);
  assert.deepEqual(asked, [
    'https://api.deezer.com/playlist/908622995?limit=500',
    'https://open.spotify.com/embed/playlist/37i9dQZF1DX4UtSsGT1Sbe',
    'https://music.apple.com/fr/playlist/pl.f4d106fed2bd41149aaacabb233eb5eb',
  ]);
  // The latest first. A track without a name is left out.
  assert.deepEqual(
    (await seen()).playlists.map(({ name, source, count }) => [name, source, count]),
    [['Tubes du moment', 'apple', 3], ['All Out 80s', 'spotify', 2], ['Années 60', 'deezer', 1]],
  );
  // Nothing was asked of YouTube yet: a track is looked for when its turn comes.
  assert.equal(lavalink.count('/v4/loadtracks'), 0);
});

/** Deezer as it answers for a playlist of `count` tracks: the first page with what it is, then the others. */
function deezerList(count, asked = []) {
  const rows = (from, limit) =>
    Array.from({ length: Math.max(0, Math.min(limit, count - from)) }, (_, n) => ({
      title_short: `Piste ${from + n + 1}`,
      duration: 200,
      artist: { name: 'Alpha' },
    }));
  return (url) => {
    asked.push(`${url.pathname}${url.search}`);
    const limit = Number(url.searchParams.get('limit'));
    if (url.pathname.endsWith('/tracks')) return reply(200, { data: rows(Number(url.searchParams.get('index')), limit), total: count });
    return reply(200, { title: 'Longue', nb_tracks: count, tracks: { data: rows(0, limit) } });
  };
}

test('a long playlist of Deezer is read whole, a page after the other', async () => {
  const asked = [];
  lavalink.sites['api.deezer.com'] = deezerList(1203, asked);
  const res = await post(call('/api/queue', bring('https://www.deezer.com/playlist/7')));
  assert.equal((await res.json()).count, 1203);
  assert.deepEqual(asked, ['/playlist/7?limit=500', '/playlist/7/tracks?index=500&limit=500', '/playlist/7/tracks?index=1000&limit=500']);

  // A page that does not come: no half playlist, and the one that was here stays as it was.
  const pages = deezerList(1700);
  lavalink.sites['api.deezer.com'] = (url) => (url.searchParams.get('index') === '1000' ? reply(200, { error: { code: 4 } }) : pages(url));
  const failed = await post(call('/api/queue', bring('https://www.deezer.com/playlist/7')));
  assert.equal(failed.status, 503);
  assert.equal((await failed.json()).error, 'source_unreachable');
  assert.deepEqual((await seen()).playlists.map((one) => one.count), [1203]);
});

test('a playlist keeps ten thousand tracks, and all of them together fifty thousand', async () => {
  const asked = [];
  lavalink.sites['api.deezer.com'] = deezerList(12_000, asked);
  for (let n = 1; n <= 5; n += 1) {
    const res = await post(call('/api/queue', bring(`https://www.deezer.com/playlist/${n}`)));
    assert.equal((await res.json()).count, 10_000);
  }
  // Nothing is asked past the ten thousandth track.
  assert.equal(asked.length, 5 * 20);

  lavalink.sites['api.deezer.com'] = deezerList(1);
  const refused = await post(call('/api/queue', bring('https://www.deezer.com/playlist/6')));
  assert.equal(refused.status, 409);
  assert.equal((await refused.json()).error, 'library_heavy');
  // One of them read again is no heavier, and a shorter one makes room.
  const again = await post(call('/api/queue', bring('https://www.deezer.com/playlist/5')));
  assert.deepEqual((await again.json()).count, 1);
  assert.equal((await post(call('/api/queue', bring('https://www.deezer.com/playlist/6')))).status, 200);
  assert.deepEqual((await seen()).playlists.map((one) => one.count), [1, 1, 10_000, 10_000, 10_000, 10_000]);
});

test('a track of a playlist from elsewhere is found on YouTube Music when its turn comes', async () => {
  lavalink.sites['api.deezer.com'] = () =>
    reply(200, { title: 'Années 60', tracks: { data: [{ title_short: 'Hey Jude', duration: 201, artist: { name: 'Alpha' } }] } });
  const searched = [];
  lavalink.search = (query) => {
    searched.push(query);
    return reply(200, {
      loadType: 'search',
      data: [
        found(31, 'Autre chose', { author: 'Alpha' }),
        found(32, 'Hey Jude (Live)', { author: 'Alpha', length: 420_000 }),
        found(33, 'Hey Jude', { author: 'Beta' }),
        found(34, 'Hey Jude (Remastered)', { author: 'Alpha' }),
      ],
    });
  };
  const id = await brought('deezer.com/album/302127');
  assert.equal((await post(call('/api/queue', launch(id)))).status, 200);
  await arrived();

  // The same title by the same artist, in the take that lasts as long.
  const state = await seen();
  assert.equal(state.playing.uri, uri(34));
  assert.equal(state.playing.playlist, 'Années 60');
  assert.deepEqual(searched, ['Alpha Hey Jude']);
});

test('a track YouTube Music lacks is looked for on all of YouTube', async () => {
  lavalink.sites['api.deezer.com'] = () =>
    reply(200, { title: 'Clips', tracks: { data: [{ title_short: 'Au DD', duration: 201, artist: { name: '-Alpha-' } }] } });
  const asked = [];
  lavalink.search = (query) => {
    asked.push(`music: ${query}`);
    return reply(200, { loadType: 'search', data: [found(41, 'Simba', { author: 'Alpha' })] });
  };
  lavalink.videos = (query) => {
    asked.push(`videos: ${query}`);
    return reply(200, { loadType: 'search', data: [found(42, 'Alpha - Au DD [Clip Officiel]', { author: 'Alpha' })] });
  };
  const id = await brought('https://www.deezer.com/playlist/7');
  await post(call('/api/queue', launch(id)));
  await arrived();
  assert.equal((await seen()).playing.uri, uri(42));
  // The dashes around a name would tell the search to leave it out.
  assert.deepEqual(asked, ['music: Alpha Au DD', 'videos: Alpha Au DD']);
});

test('a launched playlist plays in the background, and every request goes first', async (t) => {
  process.env.COOLDOWN_SECONDS = '0';
  const clock = stopClock(t);
  lavalink.playlist = youtubeList('Soirée', [21, 22, 23]);
  const alice = browser();
  await alice(queue, '/api/queue', wearing({ name: 'Alice' }));
  const id = await brought(YT_LIST, alice);

  const res = await alice(post, '/api/queue', launch(id));
  assert.deepEqual(await res.json(), { ok: true, name: 'Soirée' });
  assert.equal((await alice(post, '/api/queue', launch(id))).status, 409);
  await arrived();

  // One of its tracks plays, which nobody asked for, and the others wait, the next one with its sound.
  const first = await seen(alice);
  const listed = [uri(21), uri(22), uri(23)];
  assert.ok(listed.includes(first.playing.uri));
  assert.equal(first.playing.playlist, 'Soirée');
  assert.equal(first.requester, null);
  assert.deepEqual(first.playlists.map((one) => one.on), [true]);
  assert.equal(first.journal[0].text, 'a lancé la playlist « Soirée » en fond');
  assert.deepEqual(first.next.map((track) => [track.playlist, track.requester, Boolean(track.stream)]), [['Soirée', null, true], ['Soirée', null, false]]);
  assert.deepEqual([first.playing.uri, ...first.next.map((track) => track.uri)].sort(), listed);

  // Two requests: they play before what the playlist had lined up.
  for (const n of [8, 9]) assert.equal((await alice(post, '/api/queue', add(uri(n)))).status, 200);
  const asked = await seen(alice);
  assert.deepEqual(asked.next.map((track) => [track.uri, track.playlist]), [
    [uri(8), undefined],
    [uri(9), undefined],
    [first.next[0].uri, 'Soirée'],
    [first.next[1].uri, 'Soirée'],
  ]);

  // Asked for by someone, the track the playlist had lined up is their request.
  await alice(post, '/api/queue', add(first.next[0].uri));
  const taken = await seen(alice);
  assert.deepEqual(taken.next.map((track) => track.uri), [uri(8), uri(9), first.next[0].uri, first.next[1].uri]);
  assert.equal(taken.next[2].playlist, undefined);
  assert.equal(taken.next[2].requester.avatar.name, 'Alice');

  // Then the playlist goes on by itself: every track of it plays before one plays again.
  const heard = [first.playing.uri];
  for (let i = 0; i < 6; i += 1) {
    await arrived();
    clock.tick(LEAD_IN_MS + LENGTH_MS);
    await seen(alice);
    await arrived();
    heard.push((await seen(alice)).playing.uri);
  }
  assert.deepEqual(heard.slice(1, 4), [uri(8), uri(9), first.next[0].uri]);
  assert.deepEqual([heard[0], heard[3], heard[4]].sort(), listed);
  // Dealt again, the pile does not start with the track that just played.
  assert.ok(listed.includes(heard[5]) && heard[5] !== heard[4]);
  assert.ok(listed.includes(heard[6]));
});

test('the queue shows the six tracks to come of the playlist, behind the requests', async () => {
  process.env.COOLDOWN_SECONDS = '0';
  const numbers = Array.from({ length: 12 }, (_, i) => 60 + i);
  lavalink.playlist = youtubeList('Longue', numbers);
  const id = await brought(YT_LIST);
  await post(call('/api/queue', launch(id)));
  await arrived();

  const first = await seen();
  assert.equal(first.next.length, 6);
  assert.ok(first.next.every((track) => track.playlist === 'Longue'));
  // Twelve tracks, each one once: none comes back before the others have played.
  assert.equal(new Set([first.playing.uri, ...first.next.map((track) => track.uri)]).size, 7);
  // Only the sound of the next one is fetched ahead.
  assert.deepEqual(first.next.map((track) => Boolean(track.stream)), [true, false, false, false, false, false]);
  assert.equal(lavalink.count('/youtube/stream/'), 2);

  // A request goes in front of the six; one of them taken out, another follows at the end.
  await post(call('/api/queue', add(uri(8))));
  await post(call('/api/queue', remove(first.next[2].uri)));
  await arrived();
  const after = await seen();
  assert.deepEqual(after.next.map((track) => track.playlist), [undefined, ...Array(6).fill('Longue')]);
  assert.deepEqual(
    after.next.slice(1, 6).map((track) => track.uri),
    first.next.filter((_, index) => index !== 2).map((track) => track.uri),
  );
});

test('anyone stops the playlist: the track that plays goes on, and silence follows', async (t) => {
  const clock = stopClock(t);
  lavalink.playlist = youtubeList('Soirée', [21, 22, 23]);
  const id = await brought(YT_LIST);
  await post(call('/api/queue', launch(id)));
  await arrived();
  const before = await seen();
  assert.equal(before.next.length, 2);

  const bob = browser();
  await bob(queue, '/api/queue', wearing({ name: 'Bob' }));
  assert.equal((await bob(post, '/api/queue', launch(null))).status, 200);
  const after = await seen(bob);
  assert.equal(after.playing.uri, before.playing.uri);
  assert.deepEqual(after.next, []);
  assert.deepEqual(after.playlists.map((one) => one.on), [false]);
  assert.equal(after.journal[0].who.name, 'Bob');
  assert.equal(after.journal[0].text, 'a arrêté la playlist « Soirée »');
  assert.equal((await bob(post, '/api/queue', launch(null))).status, 409);
  assert.equal((await bob(post, '/api/queue', launch('nope'))).status, 404);

  clock.tick(LEAD_IN_MS + LENGTH_MS);
  await seen(bob);
  await arrived();
  assert.equal((await seen(bob)).playing, null);
});

test('playlists are mixed one after the other, and taken out one by one', async () => {
  process.env.COOLDOWN_SECONDS = '0';
  lavalink.playlist = youtubeList('Soirée', [21, 22, 23]);
  const bob = browser();
  await bob(queue, '/api/queue', wearing({ name: 'Bob' }));
  const first = await brought(YT_LIST, bob);
  lavalink.playlist = youtubeList('Matinée', [31, 32]);
  const second = await brought(`${YT_LIST}2`, bob);
  const mix = (id) => bob(post, '/api/queue', { method: 'POST', body: { mix: id } });
  const unmix = (id) => bob(post, '/api/queue', { method: 'POST', body: { unmix: id } });

  // With nothing in the background, the first one is launched.
  assert.equal((await unmix(first)).status, 409);
  assert.deepEqual(await (await mix(first)).json(), { ok: true, name: 'Soirée' });
  assert.equal((await seen(bob)).journal[0].text, 'a lancé la playlist « Soirée » en fond');
  await arrived();
  assert.deepEqual(await (await mix(second)).json(), { ok: true, name: 'Matinée' });
  assert.equal((await mix(second)).status, 409);
  assert.equal((await mix('nope')).status, 404);
  assert.equal((await mix(5)).status, 400);
  await arrived();

  // Both on, and the five tracks between them: one plays, the others wait, each with the name of its own.
  const mixed = await seen(bob);
  assert.deepEqual(mixed.playlists.map((one) => one.on), [true, true]);
  assert.equal(mixed.journal[0].text, 'a mélangé la playlist « Matinée » à ce qui joue en fond');
  const from = new Map([mixed.playing, ...mixed.next].map((track) => [track.uri, track.playlist]));
  assert.deepEqual([...from.keys()].sort(), [21, 22, 23, 31, 32].map(uri));
  for (const [at, name] of from) assert.equal(name, [uri(31), uri(32)].includes(at) ? 'Matinée' : 'Soirée');

  // One taken out: only what it had lined up leaves the queue.
  assert.equal((await unmix(second)).status, 200);
  const left = await seen(bob);
  assert.deepEqual(left.playlists.map((one) => one.on), [false, true]);
  assert.equal(left.journal[0].text, 'a retiré la playlist « Matinée » du mélange');
  assert.deepEqual(left.next.map((track) => track.uri), mixed.next.filter((track) => track.playlist === 'Soirée').map((track) => track.uri));

  // Launched, one plays alone again; stopped, all of them do.
  await mix(second);
  assert.equal((await bob(post, '/api/queue', launch(first))).status, 200);
  assert.deepEqual((await seen(bob)).playlists.map((one) => one.on), [false, true]);
  await mix(second);
  assert.equal((await bob(post, '/api/queue', launch(null))).status, 200);
  const silent = await seen(bob);
  assert.deepEqual(silent.playlists.map((one) => one.on), [false, false]);
  assert.deepEqual(silent.next, []);
  assert.equal(silent.journal[0].text, 'a arrêté les playlists « Soirée », « Matinée »');
});

test('taking a playlist away is for whoever holds a code', async () => {
  const code = 'un code que seul son propriétaire connaît';
  process.env.VIP_CODE_HASHES = createHash('sha256').update(code).digest('hex');
  lavalink.playlist = youtubeList('Soirée', [21, 22, 23]);
  const bob = browser();
  const id = await brought(YT_LIST, bob);
  await bob(post, '/api/queue', launch(id));
  await arrived();

  // Not even whoever brought it.
  const refused = await bob(post, '/api/queue', drop(id));
  assert.equal(refused.status, 403);
  assert.equal((await refused.json()).error, 'vip_only');
  assert.equal((await seen(bob)).playlists.length, 1);

  const alice = browser();
  await alice(queue, '/api/queue', { headers: { 'x-vip': encodeURIComponent(code), ...wearing({ name: 'Alice' }).headers } });
  assert.equal((await alice(post, '/api/queue', drop('nope'))).status, 404);
  assert.deepEqual(await (await alice(post, '/api/queue', drop(id))).json(), { ok: true, name: 'Soirée' });

  // It played in the background: it stops, and what it had lined up leaves.
  const state = await seen(alice);
  assert.deepEqual(state.playlists, []);
  assert.deepEqual(state.next, []);
  assert.ok(state.playing);
  assert.equal(state.journal[0].text, 'a supprimé la playlist « Soirée »');
  delete process.env.VIP_CODE_HASHES;
});

test('a link that is not the one of a playlist is refused', async () => {
  const errorOf = async (link) => {
    const res = await post(call('/api/queue', bring(link)));
    return [res.status, (await res.json()).error];
  };
  for (const link of ['', 42, 'Daft Punk', 'https://example.com/playlist/1', 'https://www.youtube.com/watch?v=00000000007', 'https://open.spotify.com/track/37i9dQZF1DX4UtSsGT1Sbe']) {
    const [status, error] = await errorOf(link);
    assert.equal(status, 400, `link ${link}`);
    assert.ok(['bad_request', 'unknown_link'].includes(error));
  }
  assert.equal(lavalink.calls.length, 0);
});

test('a playlist that is private, empty or not readable any more is refused, and the page says why', async () => {
  const errorOf = async (link) => {
    const res = await post(call('/api/queue', bring(link)));
    return [res.status, (await res.json()).error];
  };
  // Private, or not there: YouTube finds nothing, Deezer says so in its answer, Spotify has no playlist in its page.
  lavalink.sites['api.deezer.com'] = () => reply(200, { error: { type: 'DataException', message: 'no data', code: 800 } });
  lavalink.sites['open.spotify.com'] = () =>
    new Response('<script id="__NEXT_DATA__" type="application/json">{"props":{"pageProps":{"status":404}}}</script>');
  lavalink.sites['music.apple.com'] = () => new Response('Not found', { status: 404 });
  const gone = [YT_LIST, 'https://www.deezer.com/playlist/1', 'https://open.spotify.com/playlist/0000000000000000000000', 'https://music.apple.com/fr/album/x/1'];
  for (const link of gone) assert.deepEqual(await errorOf(link), [404, 'not_found'], link);

  // Only tracks the page cannot play.
  lavalink.playlist = youtubeList('Podcasts', [1, 2], { length: 3_600_000 });
  assert.deepEqual(await errorOf(YT_LIST), [404, 'empty']);

  // A page that is no longer made the way it was.
  lavalink.sites['open.spotify.com'] = () => new Response('<html>Nouveau site</html>');
  assert.deepEqual(await errorOf(gone[2]), [502, 'source_changed']);
  lavalink.sites['music.apple.com'] = () => {
    throw new TypeError('fetch failed');
  };
  assert.deepEqual(await errorOf(gone[3]), [503, 'source_unreachable']);
  assert.deepEqual((await seen()).playlists, []);
});

test('a playlist whose tracks are not found stops by itself', async (t) => {
  const clock = stopClock(t);
  lavalink.sites['api.deezer.com'] = () =>
    reply(200, { title: 'Introuvables', tracks: { data: [1, 2, 3].map((n) => ({ title: `Rare ${n}`, duration: 200, artist: { name: 'Inconnu' } })) } });
  lavalink.search = () => reply(200, { loadType: 'empty', data: {} });
  const id = await brought('https://www.deezer.com/playlist/7');
  await post(call('/api/queue', launch(id)));
  for (let i = 0; i < 4; i += 1) {
    await arrived();
    assert.deepEqual((await seen()).playlists.map((one) => one.on), [true], `poll ${i}`);
  }
  await arrived();
  const state = await seen();
  assert.deepEqual(state.playlists.map((one) => one.on), [false]);
  assert.equal(state.playing, null);
  assert.equal(state.loading, false);
  assert.equal(state.journal[0].who, null);
  assert.equal(state.journal[0].text, 'La playlist « Introuvables » s’arrête : ses titres ne peuvent pas être lus pour l’instant');
  assert.equal(lavalink.count('/v4/loadtracks'), 10);

  // While Lavalink does not answer, the playlist waits instead of giving up.
  lavalink.search = () => {
    throw new TypeError('fetch failed');
  };
  await post(call('/api/queue', launch(id)));
  for (let i = 0; i < 8; i += 1) {
    await arrived();
    await seen();
  }
  assert.equal(lavalink.count('/v4/loadtracks'), 11);
  clock.tick(10_000);
  await seen();
  await arrived();
  assert.equal(lavalink.count('/v4/loadtracks'), 12);
  assert.deepEqual((await seen()).playlists.map((one) => one.on), [true]);
});

test('a playlist whose sounds do not come waits for the player instead of stopping, and goes on by itself', async (t) => {
  process.env.COOLDOWN_SECONDS = '0';
  const clock = stopClock(t);
  lavalink.playlist = youtubeList('Soirée', Array.from({ length: 20 }, (_, i) => 21 + i));
  const well = lavalink.sound;
  // Lavalink out of memory: it answers, and the sound is cut.
  lavalink.sound = () => new Response(mp4().subarray(0, 40), { headers: { 'content-type': 'video/mp4' } });
  const tries = () => lavalink.count('/youtube/stream/');
  const pass = async (ms) => {
    clock.tick(ms);
    await seen();
    await arrived();
  };
  const id = await brought(YT_LIST);
  await post(call('/api/queue', launch(id)));
  await arrived();
  // Five tracks, two tries each, ten seconds apart.
  for (let i = 0; i < 5; i += 1) await pass(10_000);
  assert.equal(tries(), 10);

  const state = await seen();
  assert.deepEqual(state.playlists.map((one) => one.on), [true]);
  assert.equal(state.loading, false);
  assert.equal(state.stuck, 'Le lecteur de musique ne donne aucun son pour l’instant : la playlist réessaie toutes les deux minutes.');
  assert.equal(state.journal[0].text, 'La playlist « Soirée » attend : aucun son n’arrive pour l’instant. Nouvel essai toutes les deux minutes');
  assert.ok(state.next.length > 0);
  assert.equal(health().music, 'down');

  // It rests, then one track is tried, and it rests again without another word in the journal.
  await pass(REST_MS - 1000);
  assert.equal(tries(), 10);
  await pass(1000);
  assert.equal(tries(), 11);
  await pass(10_000);
  await pass(10_000);
  assert.equal(tries(), 12);
  assert.equal((await seen()).journal.filter((line) => line.text.includes('attend')).length, 1);

  // The player is well again: the next try plays.
  lavalink.sound = well;
  await pass(REST_MS);
  const back = await seen();
  assert.equal(back.playing.playlist, 'Soirée');
  assert.equal(back.stuck, null);
  assert.equal(health().music, 'playing');
});

test('a request is tried at once while the playlist waits for the player, and wakes it', async (t) => {
  process.env.COOLDOWN_SECONDS = '0';
  const clock = stopClock(t);
  lavalink.playlist = youtubeList('Soirée', Array.from({ length: 20 }, (_, i) => 21 + i));
  const well = lavalink.sound;
  lavalink.sound = () => reply(500, { status: 500, message: 'Async processing failed' });
  const id = await brought(YT_LIST);
  await post(call('/api/queue', launch(id)));
  await arrived();
  for (let i = 0; i < 5; i += 1) {
    clock.tick(10_000);
    await seen();
    await arrived();
  }
  assert.equal(health().music, 'down');

  lavalink.sound = well;
  await post(call('/api/queue', add(uri(7))));
  await arrived();
  assert.equal((await seen()).playing.uri, uri(7));
  await arrived();
  // The sound of the playlist's next track is fetched without waiting for the end of the rest.
  assert.ok((await seen()).next[0].stream);
  assert.equal(health().music, 'playing');
});

test('someone in jail neither brings nor launches a playlist', async () => {
  lavalink.playlist = youtubeList('Soirée', [21, 22, 23]);
  const [alice, bob, chloe] = [browser(), browser(), browser()];
  await alice(queue, '/api/queue');
  await chloe(queue, '/api/queue');
  const people = (await seen(bob, wearing({ name: 'Bob' }))).people;
  const bobKey = people.find((person) => person.avatar?.name === 'Bob').key;
  const id = await brought(YT_LIST, alice);
  for (const voter of [alice, chloe]) await voter(post, '/api/queue', { method: 'POST', body: { jail: bobKey } });

  for (const body of [{ playlist: YT_LIST }, { launch: id }, { launch: null }, { mix: id }, { unmix: id }, { drop: id }]) {
    const res = await bob(post, '/api/queue', { method: 'POST', body });
    assert.equal(res.status, 403, JSON.stringify(body));
    assert.equal((await res.json()).error, 'jailed');
  }
});

// --- The admin -------------------------------------------------------------------

const ADMIN_CODE = 'la clé du chef';
const hashOf = (code) => createHash('sha256').update(code).digest('hex');
/** A poll that shows the admin code, the way the page does after /?admin=…, with a look. */
const asAdmin = (look = {}, code = ADMIN_CODE) => ({
  headers: { 'x-admin': encodeURIComponent(code), ...wearing(look).headers },
});
const doing = (body) => ({ method: 'POST', body });

/** The names of the track that plays and of those that wait. */
const heldSeen = async () => {
  const state = await seen();
  return [state.playing, ...state.next].filter(Boolean).map((track) => track.name);
};

// No admin unless a test sets one.
beforeEach(() => {
  delete process.env.ADMIN_CODE_HASHES;
});

/** A browser that has shown the admin code once: from then on its cookie stands for it. */
async function admin(name = 'Arthur') {
  process.env.ADMIN_CODE_HASHES = hashOf(ADMIN_CODE);
  const open = browser();
  const state = await seen(open, asAdmin({ name }));
  assert.equal(state.admin, true);
  return open;
}

test('the admin code is shown once, a wrong one counts for nothing, and taking its hash off ends it', async () => {
  process.env.ADMIN_CODE_HASHES = `${hashOf('un autre code')}, ${hashOf(ADMIN_CODE).toUpperCase()}`;
  // Neither a code holder's code nor a wrong one.
  process.env.VIP_CODE_HASHES = hashOf('vip');
  const arthur = browser();

  const wrong = await arthur(queue, '/api/queue', asAdmin({}, 'vip'));
  const refused = await wrong.json();
  assert.equal(refused.admin, undefined);
  assert.equal(refused.adminRefused, 'wrong');
  assert.equal(cookieOf(wrong, 'sr_admin'), undefined);

  const shown = await arthur(queue, '/api/queue', asAdmin({ name: 'Arthur' }));
  assert.match(
    shown.headers.getSetCookie().find((line) => line.startsWith('sr_admin=')),
    /^sr_admin=[0-9a-f]{16}\.[\w-]+; Path=\/; Max-Age=15552000; HttpOnly; SameSite=Lax; Secure$/,
  );
  const granted = await shown.json();
  assert.equal(granted.admin, true);
  assert.equal(granted.adminRefused, undefined);
  // The admin holds every code: the mixing desk, and everyone sees it is the admin. Not the
  // crown: this code is not the first of the list, the host's.
  assert.equal(granted.vip, true);
  assert.equal(granted.host, undefined);
  assert.deepEqual(granted.people.map(({ vip, admin, host }) => ({ vip, admin, host })), [{ vip: true, admin: true, host: undefined }]);
  // The others see who runs the page; they themselves read as they always did.
  const bob = browser();
  const seenByBob = await seen(bob);
  assert.equal(seenByBob.admin, undefined);
  assert.deepEqual(seenByBob.people.map((person) => 'admin' in person), [true, false]);

  // The cookie stands for the code from then on, for this browser only.
  const later = await arthur(queue, '/api/queue');
  assert.equal(cookieOf(later, 'sr_admin'), undefined);
  assert.equal((await later.json()).admin, true);
  const mallory = await queue(call('/api/queue'));
  const copied = `${cookieOf(mallory, 'sr_id')}; ${cookieOf(shown, 'sr_admin')}`;
  assert.equal((await (await queue(call('/api/queue', { headers: { cookie: copied } }))).json()).admin, undefined);

  // The page cannot claim it: only the cookie counts, checked at every action. For
  // anyone else, the admin's fields are not there: the body is read as it always was.
  await arthur(post, '/api/queue', add(uri(7)));
  for (const body of [{ pass: uri(1) }, { bump: uri(7) }, { clear: true }, { arrest: 'x' }, { release: 'x' }, { admin: true }]) {
    for (const open of [bob, (handler, path, options) => handler(call(path, { ...options, headers: { cookie: copied } }))]) {
      const res = await open(post, '/api/queue', doing(body));
      assert.deepEqual([res.status, await res.json()], [400, { error: 'bad_request', message: 'Vote invalide.' }], JSON.stringify(body));
    }
  }
  assert.deepEqual(await heldSeen(), ['Titre 7']);

  // Taking the hash off the list takes the power away at once.
  process.env.ADMIN_CODE_HASHES = hashOf('un autre code');
  assert.equal((await (await arthur(queue, '/api/queue')).json()).admin, undefined);
  const gone = await arthur(post, '/api/queue', doing({ clear: true }));
  assert.equal(gone.status, 400);
  assert.deepEqual(await heldSeen(), ['Titre 7']);
  delete process.env.VIP_CODE_HASHES;
});

test('the first admin code is the host’s: they alone wear the crown, over the head and as an accessory', async () => {
  const SECOND = 'la clé de l’adjoint';
  process.env.VIP_CODE_HASHES = hashOf('vip');
  // A cookie issued while the host's code was the only one is worth the same once a second one is added.
  process.env.ADMIN_CODE_HASHES = hashOf(ADMIN_CODE);
  const host = browser();
  assert.equal((await seen(host, asAdmin({ name: 'Arthur' }))).host, true);
  process.env.ADMIN_CODE_HASHES = `${hashOf(ADMIN_CODE)},${hashOf(SECOND)}`;

  const crowned = { name: 'X', style: 0, color: 0, body: 0, extra: 4 };
  const deputy = browser();
  const deputyFirst = await seen(deputy, asAdmin({ ...crowned, name: 'Adjoint' }, SECOND));
  assert.equal(deputyFirst.admin, true);
  assert.equal(deputyFirst.host, undefined);
  const vip = browser();
  await seen(vip, { headers: { 'x-vip': encodeURIComponent('vip'), ...wearing({ ...crowned, name: 'Vip' }).headers } });
  const plain = browser();
  await seen(plain, wearing({ ...crowned, name: 'Simple' }));

  // The host's cookie still stands for the host, with no code shown again.
  const atHost = await seen(host, wearing({ ...crowned, name: 'Arthur' }));
  assert.equal(atHost.admin, true);
  assert.equal(atHost.host, true);
  /** Each person present as `open` sees them, by name: whether they wear the crown over the head, and their accessory. */
  const crownsSeenBy = async (open) =>
    Object.fromEntries((await seen(open)).people.map((one) => [one.avatar.name, [one.host === true, one.avatar.extra]]));
  for (const open of [host, deputy, vip, plain]) {
    // Everyone sees the crown over the host's head only, and the accessory on the host only.
    assert.deepEqual(await crownsSeenBy(open), {
      Arthur: [true, 4],
      Adjoint: [false, 0],
      Vip: [false, 0],
      Simple: [false, 0],
    });
  }
  // The second admin is an admin in every other respect: the admin's fields, the robot, the desk.
  const atDeputy = await seen(deputy, wearing({ name: 'Adjoint', style: 0, color: 0, body: 200, extra: 0 }));
  assert.equal(atDeputy.admin, true);
  assert.equal(atDeputy.people.find((one) => one.you).avatar.body, 200);
  // An empty queue to clear: the answer of the admin's action, not the others' 400.
  assert.equal((await deputy(post, '/api/queue', doing({ clear: true }))).status, 409);
  // Nor through the chat, which carries the look too.
  const chatting = (name) => ({ ...doing({ chat: 'Salut' }), ...wearing({ ...crowned, name }) });
  assert.equal((await deputy(post, '/api/queue', chatting('Adjoint'))).status, 200);
  assert.equal((await host(post, '/api/queue', chatting('Arthur'))).status, 200);
  assert.deepEqual((await crownsSeenBy(plain)).Adjoint, [false, 0]);
  assert.deepEqual((await crownsSeenBy(plain)).Arthur, [true, 4]);

  // The host's code taken off the list: an admin no more, nor a host.
  process.env.ADMIN_CODE_HASHES = hashOf(SECOND);
  const gone = await seen(host, wearing(crowned));
  assert.equal(gone.admin, undefined);
  assert.equal(gone.host, undefined);
  assert.equal(gone.people.find((one) => one.you).avatar.extra, 0);
  // The second code first now: its admin is the host.
  assert.equal((await seen(deputy)).host, true);
  delete process.env.VIP_CODE_HASHES;
});

test('an address that shows wrong admin codes is not listened to for a while', async (t) => {
  const clock = stopClock(t);
  process.env.ADMIN_CODE_HASHES = hashOf(ADMIN_CODE);
  const mallory = browser();
  for (let i = 0; i < 5; i += 1) {
    assert.equal((await seen(mallory, asAdmin({}, `essai ${i}`))).adminRefused, 'wrong');
  }
  // Even the right code is not looked at now, from this address.
  const blocked = await seen(mallory, asAdmin());
  assert.equal(blocked.admin, undefined);
  assert.equal(blocked.adminRefused, 'wait');
  // A poll without a code is not held up.
  assert.equal((await seen(mallory)).adminRefused, undefined);

  clock.tick(10 * 60_000);
  assert.equal((await seen(mallory, asAdmin())).admin, true);
});

test('the admin skips at once, moves any request to the head, takes any out, and empties the queue', async () => {
  process.env.COOLDOWN_SECONDS = '0';
  const arthur = await admin();
  const bob = browser();
  await seen(bob, wearing({ name: 'Bob' }));
  await playing(1, bob);
  for (const n of [7, 8, 9]) await bob(post, '/api/queue', add(uri(n)));
  await arrived();

  // Bob cannot skip at once.
  assert.equal((await bob(post, '/api/queue', doing({ pass: uri(1) }))).status, 400);
  assert.equal((await seen(bob)).playing.uri, uri(1));

  // Any request to the head.
  const bumped = await arthur(post, '/api/queue', doing({ bump: uri(9) }));
  assert.deepEqual(await bumped.json(), { ok: true, name: 'Titre 9' });
  assert.deepEqual(await lineupSeen(), ['Titre 9', 'Titre 7', 'Titre 8']);
  assert.equal((await arthur(post, '/api/queue', doing({ bump: uri(2) }))).status, 409);
  assert.equal((await arthur(post, '/api/queue', doing({ bump: 'youtube:nope' }))).status, 400);

  // Any request out.
  assert.equal((await arthur(post, '/api/queue', remove(uri(7)))).status, 200);
  assert.deepEqual(await lineupSeen(), ['Titre 9', 'Titre 8']);

  // The track that plays, at once and without a vote: the next one starts.
  assert.equal((await arthur(post, '/api/queue', doing({ pass: uri(2) }))).status, 409);
  const passed = await arthur(post, '/api/queue', doing({ pass: uri(1) }));
  assert.deepEqual(await passed.json(), { skipped: true, name: 'Titre 1' });
  await arrived();
  const after = await seen(bob);
  assert.equal(after.playing.uri, uri(9));
  assert.deepEqual(after.next.map((track) => track.name), ['Titre 8']);

  // Then the whole queue; once empty, there is nothing more to empty.
  await bob(post, '/api/queue', add(uri(10)));
  const cleared = await arthur(post, '/api/queue', doing({ clear: true }));
  assert.deepEqual(await cleared.json(), { ok: true, count: 2 });
  assert.deepEqual(await lineupSeen(), []);
  assert.equal((await seen(bob)).playing.uri, uri(9));
  assert.equal((await arthur(post, '/api/queue', doing({ clear: true }))).status, 409);
  assert.equal((await arthur(post, '/api/queue', doing({ clear: 'yes' }))).status, 400);

  // Each goes to the journal, under the admin's name and mark, for everyone to see.
  const { journal } = await seen(bob);
  const byAdmin = journal.filter((line) => line.admin);
  assert.deepEqual(
    byAdmin.map(({ who, text }) => `${who.name}: ${text}`),
    [
      'Arthur: a vidé la file (2 titres)',
      'Arthur: a passé « Titre 1 »',
      'Arthur: a retiré « Titre 7 », demandé par Bob',
      'Arthur: a remonté « Titre 9 » en tête de la file, demandé par Bob',
    ],
  );
  assert.ok(journal.filter((line) => line.who?.name === 'Bob').every((line) => !('admin' in line)));
  // And their avatar shows it.
  const deeds = (await seen(bob)).people.find((person) => person.admin).acts.map(({ value }) => value);
  assert.deepEqual(deeds.slice(-4), ['bump', 'remove', 'pass', 'clear']);
});

test('the admin has no wait between requests, and runs the playlists', async () => {
  lavalink.playlist = youtubeList('Soirée', [21, 22, 23]);
  const arthur = await admin();
  for (const n of [7, 8, 9]) {
    const res = await arthur(post, '/api/queue', add(uri(n)));
    assert.equal(res.status, 200);
    assert.equal((await res.json()).cooldown, 0);
    assert.equal(cookieOf(res, 'sr_last'), undefined);
  }
  assert.equal((await seen(arthur)).cooldown, 0);

  // A playlist someone launched: the admin moves one of its tracks to the head, stops it, then deletes it.
  const bob = browser();
  const id = await brought(YT_LIST, bob);
  await bob(post, '/api/queue', launch(id));
  await arrived();
  const lined = (await seen(bob)).next.find((track) => track.playlist);
  await arthur(post, '/api/queue', doing({ bump: lined.uri }));
  const head = (await seen(bob)).next[0];
  // It is the admin's request now: it goes before every other one.
  assert.equal(head.uri, lined.uri);
  assert.equal(head.playlist, undefined);
  assert.equal(head.requester.name, 'Arthur');

  assert.equal((await arthur(post, '/api/queue', launch(null))).status, 200);
  assert.deepEqual((await seen(bob)).playlists.map((one) => one.on), [false]);
  // No code holder's code needed: the admin holds them all.
  assert.deepEqual(await (await arthur(post, '/api/queue', drop(id))).json(), { ok: true, name: 'Soirée' });
  const { journal, playlists } = await seen(bob);
  assert.deepEqual(playlists, []);
  assert.deepEqual(
    journal.slice(0, 2).map(({ text, admin }) => [text, admin]),
    [
      ['a supprimé la playlist « Soirée »', true],
      ['a arrêté la playlist « Soirée »', true],
    ],
  );
});

test('the admin sends to jail and lets out without a vote, and is never jailed', async () => {
  const arthur = await admin();
  const [bob, chloe] = [browser(), browser()];
  await seen(bob, wearing({ name: 'Bob' }));
  const people = (await seen(chloe, wearing({ name: 'Chloé' }))).people;
  const keyOf = (name) => people.find((person) => person.avatar?.name === name).key;

  // One word from the admin is enough.
  const sent = await arthur(post, '/api/queue', doing({ arrest: keyOf('Bob') }));
  assert.deepEqual(await sent.json(), { jailed: true, name: 'Bob' });
  const inside = await seen(bob);
  assert.ok(inside.jailed > 590);
  assert.equal((await bob(post, '/api/queue', add(uri(7)))).status, 403);
  assert.deepEqual(inside.people.find((person) => person.you).acts.map(({ value }) => value), ['jailed']);
  assert.equal((await arthur(post, '/api/queue', doing({ arrest: keyOf('Bob') }))).status, 409);
  assert.equal((await arthur(post, '/api/queue', doing({ arrest: 'nobody' }))).status, 404);

  // And to let them out.
  const freed = await arthur(post, '/api/queue', doing({ release: keyOf('Bob') }));
  assert.deepEqual(await freed.json(), { freed: true, name: 'Bob' });
  assert.equal((await seen(bob)).jailed, 0);
  assert.equal((await bob(post, '/api/queue', doing({ react: '🔥' }))).status, 200);
  assert.equal((await arthur(post, '/api/queue', doing({ release: keyOf('Bob') }))).status, 409);

  const { journal } = await seen(chloe);
  assert.deepEqual(journal.slice(0, 2).map(({ who, text, admin }) => [who.name, text, admin]), [
    ['Arthur', 'a libéré Bob', true],
    ['Arthur', 'a envoyé Bob en prison pour 10 min', true],
  ]);

  // Nobody sends the admin there: not by a vote, not another admin, not oneself.
  const arthurKey = (await seen(arthur)).people.find((person) => person.you).key;
  const vote = await bob(post, '/api/queue', { method: 'POST', body: { jail: arthurKey } });
  assert.equal(vote.status, 403);
  assert.equal((await vote.json()).error, 'untouchable');
  assert.equal((await arthur(post, '/api/queue', doing({ arrest: arthurKey }))).status, 400);
  const other = browser();
  await seen(other, asAdmin({ name: 'Zoé' }));
  assert.equal((await other(post, '/api/queue', doing({ arrest: arthurKey }))).status, 403);

  // Someone in jail who shows the admin code is out at once.
  await bob(post, '/api/queue', { method: 'POST', body: { jail: keyOf('Chloé') } });
  await arthur(post, '/api/queue', doing({ arrest: keyOf('Chloé') }));
  assert.ok((await seen(chloe)).jailed > 0);
  assert.equal((await seen(chloe, asAdmin({ name: 'Chloé' }))).jailed, 0);
  assert.equal((await chloe(post, '/api/queue', doing({ react: '🔥' }))).status, 200);
});

test('the robot is for the admin only: neither the others nor the code holders get it', async () => {
  process.env.VIP_CODE_HASHES = hashOf('vip');
  const robot = { name: 'R', style: 1, color: 2, body: 200, extra: 0 };
  const lookOf = async (open, options) => (await seen(open, options)).people.find((person) => person.you).avatar;

  assert.equal((await lookOf(browser(), wearing(robot))).body, 0);
  const vip = browser();
  const crowned = { headers: { 'x-vip': encodeURIComponent('vip'), ...wearing({ ...robot, color: 100 }).headers } };
  assert.deepEqual(await lookOf(vip, crowned), { ...robot, color: 100, body: 0 });
  // A wrong admin code changes nothing either.
  process.env.ADMIN_CODE_HASHES = hashOf(ADMIN_CODE);
  assert.equal((await lookOf(browser(), asAdmin(robot, 'faux'))).body, 0);

  const arthur = await admin();
  assert.deepEqual(await lookOf(arthur, wearing(robot)), robot);
  // The admin also wears the code holders' choices.
  assert.equal((await lookOf(arthur, wearing({ ...robot, extra: 100 }))).extra, 100);
  delete process.env.VIP_CODE_HASHES;
});

test('with no admin code set, the page answers exactly as it did, whatever a browser shows', async () => {
  process.env.COOLDOWN_SECONDS = '0';
  const fields = ['playing', 'progress', 'requester', 'next', 'playlists', 'loading', 'stuck', 'cooldown', 'present',
    'people', 'can', 'soundWait', 'skip', 'pause', 'journal', 'chat', 'jailed', 'vip', 'turn', 'now'];
  const person = ['key', 'you', 'avatar', 'vip', 'acts', 'jailed', 'jail'];
  for (const hashes of [undefined, '', ' , pas-une-empreinte']) {
    if (hashes === undefined) delete process.env.ADMIN_CODE_HASHES;
    else process.env.ADMIN_CODE_HASHES = hashes;
    const open = browser();
    // /?admin=… does nothing: the code is not looked at, no cookie, nothing more in the answer.
    const res = await open(queue, '/api/queue', asAdmin({ name: 'Arthur', body: 200 }));
    assert.equal(cookieOf(res, 'sr_admin'), undefined);
    const state = await res.json();
    assert.deepEqual(Object.keys(state), fields);
    assert.ok(state.people.every((one) => JSON.stringify(Object.keys(one)) === JSON.stringify(person)));
    assert.equal(state.people.find((one) => one.you).avatar.body, 0);
    // The admin's fields are read as they always were: not a vote.
    await open(post, '/api/queue', add(uri(7)));
    const res2 = await open(post, '/api/queue', { method: 'POST', body: { clear: true }, headers: asAdmin().headers });
    assert.equal(res2.status, 400);
    assert.deepEqual(await heldSeen(), ['Titre 7']);
    resetLineup();
  }
  // Wrong codes shown then were not counted against the address.
  process.env.ADMIN_CODE_HASHES = hashOf(ADMIN_CODE);
  assert.equal((await seen(browser(), asAdmin())).admin, true);
});

// --- The map -------------------------------------------------------------------
// Anyone takes the whole room to a place of the scenery; then nobody does for
// two minutes, except the admin.

const go = (place) => ({ method: 'POST', body: { travel: place } });

test('the map takes the whole room to a place, and the tracks go on from there', async (t) => {
  process.env.COOLDOWN_SECONDS = '0';
  const clock = stopClock(t);
  const [alice, bob] = [browser(), browser()];
  await seen(alice, wearing({ name: 'Alice' }));
  await seen(bob, wearing({ name: 'Bob' }));
  await playing(7, alice);
  for (const n of [8, 9]) await alice(post, '/api/queue', add(uri(n)));
  await arrived();
  // Until someone uses it, the page answers as it always did.
  assert.equal((await seen(bob)).trip, undefined);

  const res = await alice(post, '/api/queue', go('temple'));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, place: 'temple', stop: 15, trips: 1, wait: 120 });
  // Everyone is there at once, whatever the track: Bob's page follows.
  const there = await seen(bob);
  assert.deepEqual(there.trip, { place: 'temple', stop: 15, trips: 1, wait: 120 });
  assert.equal(there.turn, 0);
  assert.equal(there.playing.uri, uri(7));
  const line = there.journal[0];
  assert.deepEqual([line.who.name, line.text, line.admin], ['Alice', 'a emmené tout le monde au temple', undefined]);
  assert.deepEqual(there.people.find((person) => !person.you).acts.map(({ value }) => value).at(-1), 'travel');

  // The next track goes on from the temple, round to the road, then the laundromat.
  clock.tick(LEAD_IN_MS + LENGTH_MS);
  const next = await seen(bob);
  assert.equal(next.playing.uri, uri(8));
  assert.equal(next.turn, 1);
  assert.deepEqual(next.trip, { place: 'grid', stop: 16, trips: 1, wait: 0 });
  clock.tick(LEAD_IN_MS + LENGTH_MS);
  assert.deepEqual((await seen(bob)).trip, { place: 'laundry', stop: 17, trips: 1, wait: 0 });

  // A trip moves on, never back: from the laundromat to the seafront is the next place.
  const sea = await bob(post, '/api/queue', go('sea'));
  assert.deepEqual(await sea.json(), { ok: true, place: 'sea', stop: 18, trips: 2, wait: 120 });
});

test('after a trip, nobody travels for two minutes, and the page says how long to wait', async (t) => {
  const clock = stopClock(t);
  const [alice, bob] = [browser(), browser()];
  assert.equal((await alice(post, '/api/queue', go('ski'))).status, 200);

  clock.tick(25_000);
  const refused = await bob(post, '/api/queue', go('metro'));
  assert.equal(refused.status, 429);
  assert.deepEqual(await refused.json(), {
    error: 'cooldown',
    message: 'On vient de voyager : prochain départ dans 1 min 35 s.',
    retryAfter: 95,
  });
  assert.equal((await seen(bob)).trip.wait, 95);
  clock.tick(60_000);
  assert.equal((await (await alice(post, '/api/queue', go('metro'))).json()).message, 'On vient de voyager : prochain départ dans 35 s.');
  // Nothing moved meanwhile.
  assert.equal((await seen()).trip.place, 'ski');

  clock.tick(35_000);
  const after = await bob(post, '/api/queue', go('metro'));
  assert.equal(after.status, 200);
  assert.equal((await after.json()).place, 'metro');
});

test('the admin is not bound by the wait, and their trips carry the mark of the admin', async (t) => {
  stopClock(t);
  const arthur = await admin();
  const bob = browser();
  await seen(bob, wearing({ name: 'Bob' }));
  assert.equal((await bob(post, '/api/queue', go('roof'))).status, 200);
  // Bob has just travelled: the admin goes all the same.
  const res = await arthur(post, '/api/queue', doing({ travel: 'desert' }));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, place: 'desert', stop: 10, trips: 2, wait: 120 });
  assert.equal((await arthur(post, '/api/queue', doing({ travel: 'space' }))).status, 200);
  // And the others wait from the admin's trip.
  assert.equal((await bob(post, '/api/queue', go('garage'))).status, 429);

  const { journal, trip } = await seen(bob);
  assert.equal(trip.place, 'space');
  assert.deepEqual(journal.slice(0, 3).map(({ who, text, admin }) => [who.name, text, admin]), [
    ['Arthur', 'a emmené tout le monde sur la lune', true],
    ['Arthur', 'a emmené tout le monde au drive-in du désert', true],
    ['Bob', 'a emmené tout le monde à la piscine du toit', undefined],
  ]);
});

test('someone in jail does not travel, nor anyone to a place that is not on the map', async () => {
  const [alice, bob, chloe] = [browser(), browser(), browser()];
  await seen(alice, wearing({ name: 'Alice' }));
  await seen(bob, wearing({ name: 'Bob' }));
  const people = (await seen(chloe, wearing({ name: 'Chloé' }))).people;
  const bobKey = people.find((person) => person.avatar?.name === 'Bob').key;
  for (const voter of [alice, chloe]) await voter(post, '/api/queue', { method: 'POST', body: { jail: bobKey } });

  const jailed = await bob(post, '/api/queue', go('temple'));
  assert.equal(jailed.status, 403);
  assert.equal((await jailed.json()).error, 'jailed');
  assert.equal((await seen(alice)).trip, undefined);

  for (const place of ['atlantis', '', 'constructor', 3, null, ['temple']]) {
    const res = await alice(post, '/api/queue', go(place));
    assert.equal(res.status, 404, JSON.stringify(place));
    assert.deepEqual(await res.json(), { error: 'unknown_place', message: 'Ce lieu n’est pas sur la carte.' });
  }
  // Where the room is already, there is no trip to make: the room starts on the road.
  const here = await alice(post, '/api/queue', go('grid'));
  assert.equal(here.status, 409);
  assert.equal((await here.json()).error, 'already_there');
  assert.equal((await seen(alice)).trip, undefined);
});

// --- The chat ------------------------------------------------------------------
// Anyone present with a name writes one line for the room; the admin takes a
// line out.

const say = (text) => ({ method: 'POST', body: { chat: text } });
/** What a browser reads of the chat, written after the message whose id is `since`. */
const chatSeen = async (open, since) => {
  const res = await open(queue, since === undefined ? '/api/queue' : `/api/queue?since=${encodeURIComponent(since)}`);
  return (await res.json()).chat;
};

test('anyone with a name writes in the chat, and everyone reads it at once', async () => {
  const [alice, bob] = [browser(), browser()];
  await seen(alice, wearing({ name: 'Alice', color: 2 }));
  await seen(bob, wearing({ name: 'Bob' }));
  const res = await bob(events, '/api/events');
  const stream = lines(res);
  await stream.next();

  const sent = await alice(post, '/api/queue', say('  Salut\n tout   le monde !  '));
  assert.equal(sent.status, 200);
  const { ok, id } = await sent.json();
  assert.equal(ok, true);
  // The others are told at once, and read it with their next look.
  assert.equal(await stream.next(), 'data: change\n\n');
  await stream.close();

  const { messages, ids } = await chatSeen(bob);
  assert.deepEqual(ids, [id]);
  assert.equal(messages.length, 1);
  const [message] = messages;
  assert.deepEqual(Object.keys(message), ['id', 'at', 'who', 'text']);
  assert.equal(message.text, 'Salut tout le monde !');
  assert.ok(Math.abs(message.at - Date.now()) < 5000);
  assert.deepEqual(
    { name: message.who.name, you: message.who.you, color: message.who.avatar.color },
    { name: 'Alice', you: false, color: 2 },
  );
  assert.equal((await chatSeen(alice)).messages[0].who.you, true);

  // A page that has it already gets only what is new, and the ids of all that is kept.
  assert.deepEqual(await chatSeen(bob, id), { messages: [], ids: [id] });
  await new Promise((done) => setTimeout(done, 2));
  const second = await (await bob(post, '/api/queue', say('Yo'))).json();
  const fresh = await chatSeen(alice, id);
  assert.deepEqual(fresh.messages.map(({ text }) => text), ['Yo']);
  assert.deepEqual(fresh.ids, [id, second.id]);
  // A cursor that is not a number reads as none.
  assert.equal((await chatSeen(alice, 'abc')).messages.length, 2);

  // A name chosen a moment ago, sent along with the message, counts at once.
  const chloe = browser();
  await seen(chloe);
  const named = await chloe(post, '/api/queue', { ...say('Me voilà'), headers: wearing({ name: 'Chloé' }).headers });
  assert.equal(named.status, 200);
  assert.equal((await chatSeen(bob)).messages.at(-1).who.name, 'Chloé');
  // A message is not news for the journal.
  assert.deepEqual((await seen(bob)).journal, []);
});

test('the chat refuses whoever has no name, and a message empty or too long', async () => {
  const anonymous = browser();
  await seen(anonymous);
  for (const look of [null, { name: '' }, { name: '   ' }, { name: '‮⁦' }]) {
    const res = await anonymous(post, '/api/queue', { ...say('Coucou'), ...(look && { headers: wearing(look).headers }) });
    assert.deepEqual(
      [res.status, await res.json()],
      [400, { error: 'no_name', message: 'Choisis d’abord un pseudo pour écrire dans le chat.' }],
      JSON.stringify(look),
    );
  }

  // The admin, who has no wait between two messages.
  const arthur = await admin();
  for (const text of ['', '   ', '\n\t', '\u0007‮']) {
    const res = await arthur(post, '/api/queue', say(text));
    assert.deepEqual([res.status, (await res.json()).error], [400, 'empty_message'], JSON.stringify(text));
  }
  for (const text of [42, null, ['Salut'], { text: 'Salut' }, 'x'.repeat(2001)]) {
    const res = await arthur(post, '/api/queue', say(text));
    assert.deepEqual([res.status, (await res.json()).error], [400, 'bad_request'], JSON.stringify(text).slice(0, 40));
  }
  const long = await arthur(post, '/api/queue', say('a'.repeat(201)));
  assert.deepEqual(
    [long.status, await long.json()],
    [400, { error: 'too_long', message: 'Message trop long : 200 caractères au plus.' }],
  );
  // 200 characters, counted as the eye sees them, and what the cleaning takes off does not count.
  for (const text of ['a'.repeat(200), '😀'.repeat(200), `  ${'b'.repeat(200)}\n  `]) {
    assert.equal((await arthur(post, '/api/queue', say(text))).status, 200);
  }
  assert.deepEqual((await chatSeen(arthur)).messages.map(({ text }) => [...text].length), [200, 200, 200]);
});

test('the chat keeps one line of plain text, and the fifty latest messages', async () => {
  const arthur = await admin();
  await arthur(post, '/api/queue', say('<b>gras</b>\r\n<script>x</script>‮à l’envers\u0000 & co'));
  const [kept] = (await chatSeen(arthur)).messages;
  // Plain text: the page shows it as such, and never reads it as markup.
  assert.equal(kept.text, '<b>gras</b> <script>x</script>à l’envers & co');
  // What the admin writes carries their mark.
  assert.equal(kept.admin, true);

  for (let i = 1; i <= 55; i += 1) await arthur(post, '/api/queue', say(`Message ${i}`));
  const { messages, ids } = await chatSeen(arthur);
  assert.equal(ids.length, 50);
  assert.equal(messages[0].text, 'Message 6');
  assert.equal(messages.at(-1).text, 'Message 55');
  // Each one comes after the one before.
  assert.ok(ids.every((id, i) => i === 0 || id > ids[i - 1]));
});

test('someone in jail does not write in the chat', async () => {
  const [alice, bob, chloe] = [browser(), browser(), browser()];
  await seen(alice, wearing({ name: 'Alice' }));
  await seen(bob, wearing({ name: 'Bob' }));
  const people = (await seen(chloe, wearing({ name: 'Chloé' }))).people;
  const bobKey = people.find((person) => person.avatar?.name === 'Bob').key;
  for (const voter of [alice, chloe]) await voter(post, '/api/queue', { method: 'POST', body: { jail: bobKey } });

  const res = await bob(post, '/api/queue', say('Libérez-moi'));
  assert.equal(res.status, 403);
  assert.equal((await res.json()).error, 'jailed');
  assert.deepEqual((await chatSeen(alice)).messages, []);
});

test('a browser writes five messages in ten seconds, an address its share in ten minutes, and the admin is not held back', async (t) => {
  const clock = stopClock(t);
  const alice = browser();
  await seen(alice, wearing({ name: 'Alice' }));
  for (let i = 0; i < 5; i += 1) assert.equal((await alice(post, '/api/queue', say(`${i}`))).status, 200);
  const held = await alice(post, '/api/queue', say('encore'));
  assert.deepEqual(
    [held.status, await held.json()],
    [429, { error: 'rate_limited', message: 'Doucement sur le chat : attends quelques secondes.' }],
  );
  clock.tick(10_000);
  assert.equal((await alice(post, '/api/queue', say('encore'))).status, 200);

  // From one address, 120 in ten minutes, whoever writes.
  for (let i = 7; i <= 120; i += 1) {
    clock.tick(2_001);
    assert.equal((await alice(post, '/api/queue', say(`${i}`))).status, 200, `message ${i}`);
  }
  clock.tick(2_001);
  const busy = await alice(post, '/api/queue', say('121'));
  assert.equal(busy.status, 429);
  assert.match((await busy.json()).message, /Beaucoup de messages/);

  // The admin writes as much as they like in a row, counted apart.
  const arthur = await admin();
  for (let i = 0; i < 12; i += 1) assert.equal((await arthur(post, '/api/queue', say(`chef ${i}`))).status, 200);
});

test('the admin takes a message out of the chat, and nobody else can', async () => {
  const arthur = await admin();
  const [bob, chloe] = [browser(), browser()];
  await seen(bob, wearing({ name: 'Bob' }));
  await seen(chloe, wearing({ name: 'Chloé' }));
  const { id } = await (await bob(post, '/api/queue', say('Un mot de trop'))).json();
  await new Promise((done) => setTimeout(done, 2));
  const { id: other } = await (await chloe(post, '/api/queue', say('Bien dit'))).json();

  // Not the others, not even the one who wrote it.
  for (const open of [bob, chloe]) {
    const res = await open(post, '/api/queue', doing({ erase: id }));
    assert.deepEqual(
      [res.status, await res.json()],
      [403, { error: 'admin_only', message: 'Effacer un message est réservé à l’admin.' }],
    );
  }
  assert.deepEqual((await chatSeen(chloe)).ids, [id, other]);

  const erased = await arthur(post, '/api/queue', doing({ erase: id }));
  assert.deepEqual([erased.status, await erased.json()], [200, { ok: true }]);
  // Gone for everyone: a page that showed it reads that it is no longer kept.
  assert.deepEqual(await chatSeen(chloe, other), { messages: [], ids: [other] });
  assert.equal((await arthur(post, '/api/queue', doing({ erase: id }))).status, 404);
  for (const value of ['x', String(other), 1.5, null]) {
    assert.equal((await arthur(post, '/api/queue', doing({ erase: value }))).status, 400, JSON.stringify(value));
  }
  const { journal } = await seen(chloe);
  assert.deepEqual([journal[0].who.name, journal[0].text, journal[0].admin], ['Arthur', 'a effacé un message de Bob', true]);
});
