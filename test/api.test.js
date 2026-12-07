// Exercises the API handlers against a fake Lavalink (global fetch is replaced),
// so the tests need no player and no network: `npm test`.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { beforeEach, test } from 'node:test';

import { GET as cover } from '../api/cover.js';
import { GET as queue, POST as post } from '../api/queue.js';
import { GET as search } from '../api/search.js';
import { GET as stream } from '../api/stream.js';
import { resetAudio } from '../lib/audio.js';
import { resetCovers } from '../lib/covers.js';
import { rateLimit } from '../lib/guard.js';
import { resetSeen } from '../lib/lavalink.js';
import { LEAD_IN_MS, resetLineup } from '../lib/lineup.js';
import { resetRoom } from '../lib/room.js';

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
    // A picture, asked of YouTube's image server.
    picture: (url) => {
      throw new Error(`Unexpected call to ${url.origin}`);
    },
  };
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    state.calls.push({ url, headers: init.headers ?? {} });
    if (url.origin !== LAVALINK) return state.picture(url);
    if (url.pathname === '/v4/loadtracks') {
      const identifier = url.searchParams.get('identifier');
      if (identifier.startsWith('ytmsearch:')) return state.search(identifier.slice('ytmsearch:'.length));
      return state.track(new URL(identifier).searchParams.get('v'));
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
  resetLineup();
  resetAudio();
  resetCovers();
  resetSeen();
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
    loading: false,
    stuck: null,
    cooldown: 0,
    present: 1,
    skip: null,
    pause: null,
    journal: [],
    jailed: 0,
    vip: false,
    turn: 0,
  });
  assert.equal(people.length, 1);
  assert.deepEqual(Object.keys(can), ['react', 'move', 'say', 'give', 'sound']);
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
  const look = { name: 'Alice', style: 1, color: 2, body: 3, extra: 1 };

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

  // They wear a crown, for everyone to see, and get the mixing desk.
  assert.deepEqual(seen.people.map((person) => person.vip), [true, false]);
  assert.ok(granted.can.sound.includes('airhorn'));
  assert.deepEqual(seen.can.sound, []);
  const played = await alice(post, '/api/queue', { method: 'POST', body: { sound: 'airhorn' } });
  assert.equal(played.status, 200);
  const heard = (await (await bob(queue, '/api/queue')).json()).people.find((person) => person.vip).acts;
  assert.deepEqual(heard.map(({ kind, value }) => `${kind}:${value}`), ['sound:airhorn']);
  assert.equal((await alice(post, '/api/queue', { method: 'POST', body: { sound: 'fart' } })).status, 400);
  // Not for the others, even with the cookie copied.
  const refused = await bob(post, '/api/queue', { method: 'POST', body: { sound: 'airhorn' } });
  assert.equal(refused.status, 403);
  assert.equal((await refused.json()).error, 'vip_only');
  const borrowed = await post(call('/api/queue', { method: 'POST', body: { sound: 'airhorn' }, headers: { cookie } }));
  assert.equal(borrowed.status, 403);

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
  const avatar = { name: 'Alice', style: 0, color: 1, body: 2, extra: 3 };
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
  for (const body of [{ add: uri(7) }, { react: '🔥' }, { remove: uri(7) }, { skip: uri(1) }, { pause: true }]) {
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
