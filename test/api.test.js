// Exercises the API handlers against a fake Spotify (global fetch is replaced),
// so the tests need no account and no network: `npm test`.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { beforeEach, test } from 'node:test';

import { GET as callback } from '../api/callback.js';
import { GET as login } from '../api/login.js';
import { GET as queue, POST as post } from '../api/queue.js';
import { GET as search } from '../api/search.js';
import { rateLimit } from '../lib/guard.js';
import { resetLineup } from '../lib/lineup.js';
import { resetRoom } from '../lib/room.js';

const ORIGIN = 'https://songs.example';
const CODE = 'sésame 42';

function track(n, name) {
  return {
    type: 'track',
    uri: `spotify:track:${String(n).padStart(22, '0')}`,
    name,
    artists: [{ name: 'Alpha' }, { name: 'Beta' }],
    album: {
      images: [
        { url: 'https://img.example/640', width: 640 },
        { url: 'https://img.example/300', width: 300 },
        { url: 'https://img.example/64', width: 64 },
      ],
    },
    duration_ms: 201_000,
    explicit: n % 2 === 0,
  };
}

function device(fields) {
  return { id: 'device-1', is_active: true, is_restricted: false, supports_volume: true, ...fields };
}

function reply(status, body) {
  const text = body === undefined ? null : typeof body === 'string' ? body : JSON.stringify(body);
  return new Response(status === 204 ? null : text, { status });
}

let spotify;
let run = 0;

/** Replaces fetch with a scriptable Spotify and records every call made to it. */
function fakeSpotify() {
  const state = {
    calls: [],
    token: () => reply(200, { access_token: 'access-1', token_type: 'Bearer', expires_in: 3600 }),
    queue: () => reply(200, { currently_playing: track(1, 'En cours'), queue: [track(2, 'Suivant')] }),
    search: () => reply(200, { tracks: { items: [track(3, 'Trouvé'), track(4, 'Autre')] } }),
    // A track looked up by its id: the ids of the tests are numbers.
    track: ({ url }) => {
      const id = url.pathname.split('/').pop();
      return reply(200, /^\d+$/.test(id) ? track(Number(id), `Titre ${Number(id)}`) : track(5, 'Par lien'));
    },
    add: () => reply(204),
    next: () => reply(204),
    player: () =>
      reply(200, { is_playing: true, progress_ms: 60_000, item: track(1, 'En cours'), device: device({ volume_percent: 40 }) }),
    volume: () => reply(204),
    pause: () => reply(204),
    play: () => reply(204),
  };
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    const method = init.method ?? 'GET';
    const call = { method, url, headers: init.headers ?? {}, body: init.body };
    state.calls.push(call);
    const route = `${method} ${url.host}${url.pathname}`;
    if (route === 'POST accounts.spotify.com/api/token') return state.token(call);
    if (route === 'GET api.spotify.com/v1/me/player/queue') return state.queue(call);
    if (route === 'POST api.spotify.com/v1/me/player/queue') return state.add(call);
    if (route === 'POST api.spotify.com/v1/me/player/next') return state.next(call);
    if (route === 'GET api.spotify.com/v1/me/player') return state.player(call);
    if (route === 'PUT api.spotify.com/v1/me/player/volume') return state.volume(call);
    if (route === 'PUT api.spotify.com/v1/me/player/pause') return state.pause(call);
    if (route === 'PUT api.spotify.com/v1/me/player/play') return state.play(call);
    if (route === 'GET api.spotify.com/v1/search') return state.search(call);
    if (route.startsWith('GET api.spotify.com/v1/tracks/')) return state.track(call);
    throw new Error(`Unexpected call to Spotify: ${route}`);
  };
  state.count = (method, path) =>
    state.calls.filter((c) => c.method === method && c.url.pathname === path).length;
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

const skip = (uri) => ({ method: 'POST', body: { skip: uri } });
const add = (uri) => ({ method: 'POST', body: { add: uri } });
const remove = (uri) => ({ method: 'POST', body: { remove: uri } });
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
const turn = (direction) => ({ method: 'POST', body: { volume: direction } });

/** Gives the fake Spotify a device whose volume can be read and set. */
function speaker(percent, fields = {}) {
  const box = { percent };
  spotify.player = () => reply(200, { is_playing: true, device: device({ volume_percent: box.percent, ...fields }) });
  spotify.volume = ({ url }) => {
    box.percent = Number(url.searchParams.get('volume_percent'));
    return reply(204);
  };
  return box;
}

beforeEach(() => {
  run += 1;
  process.env.SPOTIFY_CLIENT_ID = 'client-id';
  process.env.SPOTIFY_CLIENT_SECRET = 'client-secret';
  // A new token per test starts each one with empty token and queue caches.
  process.env.SPOTIFY_REFRESH_TOKEN = `refresh-${run}`;
  process.env.ACCESS_CODE = CODE;
  delete process.env.COOLDOWN_SECONDS;
  delete process.env.VOLUME_MAX;
  delete process.env.VOLUME_MIN;
  delete process.env.VIP_CODE_HASHES;
  resetRoom();
  resetLineup();
  spotify = fakeSpotify();
});

/**
 * Makes the fake player play track `n`, `left` ms from its end, and starts
 * the next poll with an empty cache. `queue` is Spotify's own queue.
 */
let reading = 0;
function playing(n, { left = 120_000, paused = false, queue = [] } = {}) {
  process.env.SPOTIFY_REFRESH_TOKEN = `refresh-${run}-${(reading += 1)}`;
  spotify.queue = () => reply(200, { currently_playing: track(n, `Titre ${n}`), queue });
  spotify.player = () =>
    reply(200, {
      is_playing: !paused,
      progress_ms: 201_000 - left,
      item: track(n, `Titre ${n}`),
      device: device({ volume_percent: 40 }),
    });
}

/** The uris Spotify was asked to queue, in order. */
const handed = () =>
  spotify.calls.filter((c) => c.method === 'POST' && c.url.pathname === '/v1/me/player/queue').map((c) => c.url.searchParams.get('uri'));

/** What a poll shows: the requests' names, with a lock on the one Spotify has. */
async function lineupSeen(open = queue) {
  const res = open === queue ? await queue(call('/api/queue')) : await open(queue, '/api/queue');
  return (await res.json()).next.map((t) => (t.locked ? `🔒${t.name}` : t.name));
}

test('reports an unfinished installation with the redirect URI to declare', async () => {
  delete process.env.SPOTIFY_REFRESH_TOKEN;
  const res = await queue(call('/api/queue'));
  assert.equal(res.status, 503);
  assert.deepEqual(await res.json(), {
    error: 'not_configured',
    message: "L'installation n'est pas terminée.",
    missing: ['SPOTIFY_REFRESH_TOKEN'],
    redirectUri: `${ORIGIN}/api/callback`,
  });
  assert.equal(spotify.calls.length, 0);
});

test('refuses a missing or wrong access code on every endpoint', async () => {
  for (const code of [null, 'nope']) {
    assert.equal((await queue(call('/api/queue', { code }))).status, 401);
    assert.equal((await search(call('/api/search?q=abc', { code }))).status, 401);
    const res = await post(call('/api/queue', { ...add(track(9).uri), code }));
    assert.equal(res.status, 401);
    assert.equal((await res.json()).error, 'bad_code');
  }
  assert.equal(spotify.calls.length, 0);
});

test('is open to everyone when no access code is set', async () => {
  delete process.env.ACCESS_CODE;
  assert.equal((await queue(call('/api/queue', { code: null }))).status, 200);
});

test('search returns trimmed tracks and asks Spotify for 10 results', async () => {
  const res = await search(call('/api/search?q=daft%20punk'));
  assert.equal(res.status, 200);
  const { tracks } = await res.json();
  assert.deepEqual(tracks[0], {
    uri: 'spotify:track:0000000000000000000003',
    name: 'Trouvé',
    artists: 'Alpha, Beta',
    image: 'https://img.example/300',
    durationMs: 201_000,
    explicit: false,
  });
  assert.equal(tracks.length, 2);

  const sent = spotify.calls.find((c) => c.url.pathname === '/v1/search');
  assert.equal(sent.url.searchParams.get('q'), 'daft punk');
  assert.equal(sent.url.searchParams.get('type'), 'track');
  assert.equal(sent.url.searchParams.get('limit'), '10');
  assert.equal(sent.headers.authorization, 'Bearer access-1');
});

test('search skips Spotify for queries under two characters', async () => {
  const res = await search(call('/api/search?q=%20a%20'));
  assert.deepEqual(await res.json(), { tracks: [] });
  assert.equal(spotify.calls.length, 0);
});

test('a pasted Spotify link is looked up directly', async () => {
  const id = 'A'.repeat(22);
  const link = `https://open.spotify.com/intl-fr/track/${id}?si=abc`;
  const res = await search(call(`/api/search?q=${encodeURIComponent(link)}`));
  assert.equal((await res.json()).tracks[0].name, 'Par lien');
  assert.equal(spotify.count('GET', `/v1/tracks/${id}`), 1);
  assert.equal(spotify.count('GET', '/v1/search'), 0);

  spotify.track = () => reply(404, { error: { status: 404, message: 'Not found' } });
  const missing = await search(call(`/api/search?q=${encodeURIComponent(link)}`));
  assert.deepEqual(await missing.json(), { tracks: [] });
});

test('queue shows what is playing and what comes next, with one token for all calls', async () => {
  const res = await queue(call('/api/queue'));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.playing.name, 'En cours');
  // Nothing asked for from the page: what comes next is Spotify's own queue.
  assert.deepEqual(body.next, []);
  assert.deepEqual(body.later.map((t) => t.name), ['Suivant']);
  assert.equal(body.cooldown, 0);
  assert.deepEqual(body.volume, { percent: 40, min: 10, max: 50, wait: 0 });
  assert.deepEqual(body.pause, { paused: false });

  await queue(call('/api/queue'));
  await search(call('/api/search?q=abc'));
  assert.equal(spotify.count('POST', '/api/token'), 1);
  // The second /api/queue was served from the short cache.
  assert.equal(spotify.count('GET', '/v1/me/player/queue'), 1);
  assert.equal(spotify.count('GET', '/v1/me/player'), 1);

  const token = spotify.calls.find((c) => c.url.pathname === '/api/token');
  assert.equal(token.headers.authorization, `Basic ${Buffer.from('client-id:client-secret').toString('base64')}`);
  assert.equal(token.body, `grant_type=refresh_token&refresh_token=refresh-${run}`);
});

test('the queue counts the tracks that start, for the page to change its scenery', async () => {
  const seen = async () => (await (await queue(call('/api/queue'))).json()).turn;
  playing(1);
  assert.equal(await seen(), 0);
  // The same track, looked at again, is not a new one.
  playing(1);
  assert.equal(await seen(), 0);
  playing(2);
  assert.equal(await seen(), 1);
  playing(3);
  assert.equal(await seen(), 2);
});

test('queue copes with nothing playing', async () => {
  spotify.queue = () => reply(200, { currently_playing: null, queue: [] });
  spotify.player = () => reply(204);
  const { people, can, now, ...body } = await (await queue(call('/api/queue'))).json();
  assert.ok(Math.abs(now - Date.now()) < 5000);
  assert.deepEqual(body, {
    playing: null,
    progress: null,
    requester: null,
    next: [],
    later: [],
    stuck: null,
    cooldown: 0,
    present: 1,
    skip: null,
    pause: null,
    volume: null,
    journal: [],
    jailed: 0,
    vip: false,
    turn: 0,
  });
  assert.equal(people.length, 1);
  assert.deepEqual(Object.keys(can), ['react', 'move', 'say', 'give', 'sound']);
  assert.deepEqual(can.sound, []);
});

test('a request queues the track on the page, then the same browser has to wait', async () => {
  const uri = track(7).uri;
  const res = await post(call('/api/queue', add(uri)));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, moved: false, cooldown: 3 });
  // The track that is playing is far from its end: Spotify does not have it yet.
  assert.deepEqual(handed(), []);
  assert.deepEqual(await lineupSeen(), ['Titre 7']);
  const shown = (await (await queue(call('/api/queue'))).json()).next[0];
  assert.equal(shown.uri, uri);
  assert.equal(shown.locked, false);
  assert.equal(shown.image, 'https://img.example/300');

  const cookie = res.headers.getSetCookie().find((line) => line.startsWith('sr_last='));
  assert.match(cookie, /^sr_last=\d+\.[\w-]+; Path=\/; Max-Age=3; HttpOnly; SameSite=Lax; Secure$/);
  const pair = cookie.split(';')[0];

  const again = await post(call('/api/queue', { ...add(track(8).uri), headers: { cookie: pair } }));
  assert.equal(again.status, 429);
  const refused = await again.json();
  assert.equal(refused.error, 'cooldown');
  assert.ok(refused.retryAfter > 0 && refused.retryAfter <= 3);
  assert.deepEqual(await lineupSeen(), ['Titre 7']);

  // The page restores the countdown after a reload.
  const state = await (await queue(call('/api/queue', { headers: { cookie: pair } }))).json();
  assert.ok(state.cooldown > 0);

  // A cookie that was not signed by this server is ignored.
  const forged = await post(call('/api/queue', { ...add(track(8).uri), headers: { cookie: `sr_last=${Date.now()}.forged` } }));
  assert.equal(forged.status, 200);
  assert.deepEqual(await lineupSeen(), ['Titre 7', 'Titre 8']);
});

test('Spotify gets the next request shortly before the track ends, one at a time', async () => {
  process.env.COOLDOWN_SECONDS = '0';
  for (const n of [7, 8, 9]) await post(call('/api/queue', add(track(n).uri)));
  assert.deepEqual(handed(), []);

  // 25 s left: Spotify gets the first request, and only that one.
  playing(1, { left: 25_000 });
  assert.deepEqual(await lineupSeen(), ['🔒Titre 7', 'Titre 8', 'Titre 9']);
  playing(1, { left: 20_000, queue: [track(7, 'Titre 7')] });
  assert.deepEqual(await lineupSeen(), ['🔒Titre 7', 'Titre 8', 'Titre 9']);
  assert.deepEqual(handed(), [track(7).uri]);

  // It plays: the next one waits for the end of it.
  playing(7, { left: 180_000 });
  assert.deepEqual(await lineupSeen(), ['Titre 8', 'Titre 9']);
  playing(7, { left: 10_000 });
  assert.deepEqual(await lineupSeen(), ['🔒Titre 8', 'Titre 9']);
  assert.deepEqual(handed(), [track(7).uri, track(8).uri]);

  // A request that comes while the track ends goes to Spotify at once, when none waits there.
  playing(8, { left: 5_000 });
  assert.deepEqual(await lineupSeen(), ['🔒Titre 9']);
  await post(call('/api/queue', add(track(10).uri)));
  assert.deepEqual(await lineupSeen(), ['🔒Titre 9', 'Titre 10']);
});

test('a page that is off screen moves the queue on without counting as present', async () => {
  const alice = browser();
  await alice(post, '/api/queue', add(track(7).uri));
  playing(1, { left: 10_000 });
  const away = await (await browser()(queue, '/api/queue', { headers: { 'x-away': '1' } })).json();
  assert.equal(away.present, 1);
  assert.ok(!away.people.some((person) => person.you));
  assert.deepEqual(handed(), [track(7).uri]);
});

test('a request that waits can be taken out by anyone, until Spotify has it', async () => {
  process.env.COOLDOWN_SECONDS = '0';
  const alice = browser();
  const bob = browser();
  await alice(queue, '/api/queue', wearing({ name: 'Alice' }));
  await bob(queue, '/api/queue', wearing({ name: 'Bob' }));
  for (const n of [7, 8]) await alice(post, '/api/queue', add(track(n).uri));

  const res = await bob(post, '/api/queue', remove(track(8).uri));
  assert.equal(res.status, 200);
  assert.deepEqual(await lineupSeen(), ['Titre 7']);
  const { journal } = await (await alice(queue, '/api/queue')).json();
  assert.equal(journal[0].who.name, 'Bob');
  assert.equal(journal[0].text, 'a retiré « Titre 8 », demandé par Alice');

  const gone = await bob(post, '/api/queue', remove(track(8).uri));
  assert.equal(gone.status, 409);
  assert.equal((await gone.json()).error, 'not_queued');

  // Spotify has it: it can only be skipped once it plays.
  playing(1, { left: 10_000 });
  await queue(call('/api/queue'));
  const locked = await bob(post, '/api/queue', remove(track(7).uri));
  assert.equal(locked.status, 409);
  assert.equal((await locked.json()).error, 'locked');
  assert.deepEqual(await lineupSeen(), ['🔒Titre 7']);

  assert.equal((await post(call('/api/queue', remove('spotify:album:0000000000000000000001')))).status, 400);
});

test('asking again for a track that waits moves it to the head of the queue', async () => {
  process.env.COOLDOWN_SECONDS = '0';
  for (const n of [7, 8, 9]) await post(call('/api/queue', add(track(n).uri)));
  const res = await post(call('/api/queue', add(track(9).uri)));
  assert.equal(res.status, 200);
  assert.equal((await res.json()).moved, true);
  assert.deepEqual(await lineupSeen(), ['Titre 9', 'Titre 7', 'Titre 8']);
  // Looked up once only.
  assert.equal(spotify.calls.filter((c) => c.url.pathname.startsWith('/v1/tracks/')).length, 3);

  // Already with Spotify, or playing: refused.
  playing(1, { left: 10_000 });
  await queue(call('/api/queue'));
  for (const n of [9, 1]) {
    const refused = await post(call('/api/queue', add(track(n).uri)));
    assert.equal(refused.status, 409, `track ${n}`);
    assert.equal((await refused.json()).error, 'already_queued');
  }
  assert.deepEqual(await lineupSeen(), ['🔒Titre 9', 'Titre 7', 'Titre 8']);
});

test('a skip plays the next request rather than what Spotify had queued', async () => {
  const alice = browser();
  await alice(post, '/api/queue', add(track(7).uri));
  playing(1, { left: 120_000 });
  const res = await alice(post, '/api/queue', skip(track(1).uri));
  assert.equal((await res.json()).skipped, true);
  // Queued first, then skipped to.
  const order = spotify.calls
    .filter((c) => c.method === 'POST' && c.url.pathname.startsWith('/v1/me/player/'))
    .map((c) => c.url.pathname);
  assert.deepEqual(order, ['/v1/me/player/queue', '/v1/me/player/next']);
  assert.deepEqual(handed(), [track(7).uri]);
});

test('a track Spotify does not know is refused', async () => {
  spotify.track = () => reply(404, { error: { status: 404, message: 'Not found' } });
  const res = await post(call('/api/queue', add(track(7).uri)));
  assert.equal(res.status, 404);
  assert.equal((await res.json()).error, 'unknown_track');
  assert.deepEqual(await lineupSeen(), []);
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

  // No need for Spotify, nor to have polled first.
  const said = await alice(post, '/api/queue', doing({ react: '🔥' }));
  assert.equal(said.status, 200);
  assert.match(said.headers.get('set-cookie'), /^sr_id=/);
  assert.equal(spotify.calls.length, 0);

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

test('an avatar shows what its owner just did: a vote, a track added, the volume', async () => {
  playing(1);
  const alice = browser();
  const bob = browser();
  await alice(queue, '/api/queue');
  await bob(queue, '/api/queue');
  const deeds = async () =>
    (await (await bob(queue, '/api/queue')).json()).people[0].acts.map(({ kind, value }) => `${kind}:${value}`);

  await alice(post, '/api/queue', skip(track(1).uri));
  assert.deepEqual(await deeds(), ['did:skip']);

  await alice(post, '/api/queue', turn('down'));
  assert.deepEqual(await deeds(), ['did:skip', 'did:quieter']);

  await alice(post, '/api/queue', add(track(7).uri));
  assert.deepEqual(await deeds(), ['did:skip', 'did:quieter', 'did:add']);

  await alice(post, '/api/queue', remove(track(7).uri));
  assert.deepEqual(await deeds(), ['did:skip', 'did:quieter', 'did:add', 'did:remove']);

  // A visitor cannot make these up.
  assert.equal((await alice(post, '/api/queue', { method: 'POST', body: { did: 'add' } })).status, 400);
});

test('the page says who asked for each track, and for the one that is playing, for that one play', async () => {
  const alice = browser();
  const bob = browser();
  const avatar = { name: 'Alice', style: 0, color: 1, body: 2, extra: 3 };
  const look = wearing(avatar);
  const me = (await (await alice(queue, '/api/queue', look)).json()).people[0];
  await alice(post, '/api/queue', add(track(7).uri));

  // Queued, not playing yet: the queue says whose it is.
  const queued = await (await bob(queue, '/api/queue')).json();
  assert.equal(queued.requester, null);
  assert.deepEqual(queued.next[0].requester, { key: me.key, name: 'Alice', you: false, avatar });
  assert.equal((await (await alice(queue, '/api/queue', look)).json()).next[0].requester.you, true);

  playing(1, { left: 10_000 });
  await bob(queue, '/api/queue');
  playing(7);
  assert.deepEqual((await (await alice(queue, '/api/queue', look)).json()).requester, {
    key: me.key,
    name: 'Alice',
    you: true,
    avatar,
  });
  assert.equal((await (await bob(queue, '/api/queue')).json()).requester.you, false);

  // The track has gone by; if it comes back on its own, it is nobody's.
  playing(1);
  assert.equal((await (await alice(queue, '/api/queue', look)).json()).requester, null);
  playing(7);
  assert.equal((await (await alice(queue, '/api/queue', look)).json()).requester, null);
});

test('the journal says who did what, the latest first', async () => {
  speaker(40);
  const alice = browser();
  await alice(queue, '/api/queue', wearing({ name: 'Alice' }));
  await alice(post, '/api/queue', turn('down'));
  await post(call('/api/queue', add(track(7).uri)));

  const { journal } = await (await alice(queue, '/api/queue')).json();
  assert.deepEqual(
    journal.map(({ who, text }) => [who?.name ?? null, who?.you ?? null, text]),
    [
      ['', false, 'a ajouté « Titre 7 »'],
      ['Alice', true, 'a baissé le volume à 30 %'],
    ],
  );
  assert.ok(journal.every(({ at }) => Math.abs(at - Date.now()) < 5000));
});

test('anyone can pause the music and start it again, at once', async () => {
  const state = { paused: false };
  spotify.player = () =>
    reply(200, { is_playing: !state.paused, progress_ms: 60_000, item: track(1, 'En cours'), device: device({ volume_percent: 40 }) });
  spotify.pause = () => {
    state.paused = true;
    return reply(204);
  };
  spotify.play = () => {
    state.paused = false;
    return reply(204);
  };
  const alice = browser();
  const bob = browser();
  await alice(queue, '/api/queue');

  const res = await alice(post, '/api/queue', { method: 'POST', body: { pause: true } });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { paused: true, changed: true });
  assert.equal(spotify.count('PUT', '/v1/me/player/pause'), 1);
  // Shown at once, even before Spotify reports it.
  const seen = await (await alice(queue, '/api/queue')).json();
  assert.deepEqual(seen.pause, { paused: true });
  assert.equal(seen.progress.paused, true);

  // No wait: the same browser starts it again right away.
  const again = await alice(post, '/api/queue', { method: 'POST', body: { pause: false } });
  assert.deepEqual(await again.json(), { paused: false, changed: true });
  assert.equal(spotify.count('PUT', '/v1/me/player/play'), 1);

  // Already playing: nothing to do.
  const twice = await bob(post, '/api/queue', { method: 'POST', body: { pause: false } });
  assert.deepEqual(await twice.json(), { paused: false, changed: false });
  assert.equal(spotify.count('PUT', '/v1/me/player/play'), 1);

  assert.equal((await post(call('/api/queue', { method: 'POST', body: { pause: 'yes' } }))).status, 400);
  spotify.player = () => reply(204);
  const nothing = await browser()(post, '/api/queue', { method: 'POST', body: { pause: true } });
  assert.equal(nothing.status, 409);
});

test('more than half of the people present send someone to jail, where they can do nothing', async () => {
  const [alice, bob, chloe] = [browser(), browser(), browser()];
  await alice(queue, '/api/queue', wearing({ name: 'Alice' }));
  await bob(queue, '/api/queue', wearing({ name: 'Bob' }));
  const people = (await (await chloe(queue, '/api/queue', wearing({ name: 'Chloé' }))).json()).people;
  const bobKey = people.find((person) => person.avatar?.name === 'Bob').key;
  const jail = (key) => ({ method: 'POST', body: { jail: key } });

  const first = await alice(post, '/api/queue', jail(bobKey));
  assert.deepEqual(await first.json(), { jailed: false, name: 'Bob', vote: { votes: 1, needed: 2, voted: true } });
  const wanted = (await (await chloe(queue, '/api/queue')).json()).people.find((person) => person.key === bobKey);
  assert.deepEqual(wanted.jail, { votes: 1, needed: 2, voted: false });
  assert.equal(wanted.jailed, 0);

  const second = await chloe(post, '/api/queue', jail(bobKey));
  assert.equal((await second.json()).jailed, true);

  // Bob sees the page, and touches nothing.
  const seen = await (await bob(queue, '/api/queue')).json();
  assert.ok(seen.jailed > 590 && seen.jailed <= 600);
  const me = seen.people.find((person) => person.you);
  assert.equal(me.jailed, seen.jailed);
  // Everyone sees them taken away, and hears it.
  assert.deepEqual(me.acts.map(({ kind, value }) => `${kind}:${value}`), ['did:jailed']);
  for (const body of [{ add: track(7).uri }, { react: '🔥' }, { volume: 'down' }, { skip: track(1).uri }, { pause: true }]) {
    const res = await bob(post, '/api/queue', { method: 'POST', body });
    assert.equal(res.status, 403, JSON.stringify(body));
    assert.equal((await res.json()).error, 'jailed');
  }
  const { journal } = seen;
  assert.equal(journal[0].who.name, 'Bob');
  assert.equal(journal[0].text, 'part en prison pour 10 min');
  assert.equal(journal[1].text, 'a voté pour envoyer Bob en prison (2/2)');

  // Not twice, not oneself, not someone who is not here.
  assert.equal((await alice(post, '/api/queue', jail(bobKey))).status, 409);
  const aliceKey = people.find((person) => person.avatar?.name === 'Alice').key;
  assert.equal((await alice(post, '/api/queue', jail(aliceKey))).status, 400);
  assert.equal((await alice(post, '/api/queue', jail('nobody'))).status, 404);
});

test('a new visitor gets their id even when Spotify fails', async () => {
  spotify.queue = () => reply(500, { error: { status: 500, message: 'Server error' } });
  const res = await queue(call('/api/queue'));
  assert.equal(res.status, 502);
  assert.match(res.headers.get('set-cookie'), /^sr_id=/);
});

test('the track is skipped once more than half of the people present have voted', async () => {
  const [alice, bob, chloe] = [browser(), browser(), browser()];
  for (const open of [alice, bob, chloe]) await open(queue, '/api/queue');
  const uri = track(1).uri;

  const first = await alice(post, '/api/queue', skip(uri));
  assert.equal(first.status, 200);
  assert.deepEqual(await first.json(), {
    skipped: false,
    present: 3,
    skip: { votes: 1, needed: 2, voted: true },
  });

  // Voting twice does not count twice.
  const twice = await alice(post, '/api/queue', skip(uri));
  assert.equal((await twice.json()).skip.votes, 1);
  assert.equal(spotify.count('POST', '/v1/me/player/next'), 0);

  // The others see where the vote stands.
  const seen = await (await bob(queue, '/api/queue')).json();
  assert.deepEqual(seen.skip, { votes: 1, needed: 2, voted: false });

  const second = await bob(post, '/api/queue', skip(uri));
  assert.deepEqual(await second.json(), { skipped: true, present: 3, skip: null });
  assert.equal(spotify.count('POST', '/v1/me/player/next'), 1);

  // Spotify still reports the old track for a moment: no second skip, no new vote.
  const late = await chloe(post, '/api/queue', skip(uri));
  assert.equal((await late.json()).skipped, true);
  assert.equal((await (await chloe(queue, '/api/queue')).json()).skip, null);
  assert.equal(spotify.count('POST', '/v1/me/player/next'), 1);
});

test('a vote only counts for the track that is playing', async () => {
  const alice = browser();
  const res = await alice(post, '/api/queue', skip(track(2).uri));
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error, 'track_changed');

  // The page was a few seconds late: the voted track ended in the meantime.
  await alice(queue, '/api/queue');
  spotify.queue = () => reply(200, { currently_playing: track(2, 'Suivant'), queue: [] });
  const ended = await alice(post, '/api/queue', skip(track(1).uri));
  assert.equal(ended.status, 200);
  assert.equal(spotify.count('POST', '/v1/me/player/next'), 0);
});

test('a skip refused by Spotify can be voted again', async () => {
  const alice = browser();
  spotify.next = () =>
    reply(403, { error: { status: 403, message: 'Player command failed: Restriction violated', reason: 'UNKNOWN' } });
  const refused = await alice(post, '/api/queue', skip(track(1).uri));
  assert.equal(refused.status, 403);
  assert.equal((await refused.json()).error, 'forbidden');

  spotify.next = () => reply(204);
  const retried = await alice(post, '/api/queue', skip(track(1).uri));
  assert.equal((await retried.json()).skipped, true);
  assert.equal(spotify.count('POST', '/v1/me/player/next'), 2);
});

test('one address cannot collect visitor ids, and so votes, without end', async () => {
  for (let i = 0; i < 30; i += 1) await queue(call('/api/queue'));
  const res = await queue(call('/api/queue'));
  assert.equal(res.headers.get('set-cookie'), null);
  assert.equal((await res.json()).present, 30);

  const refused = await post(call('/api/queue', skip(track(1).uri)));
  assert.equal(refused.status, 429);
  assert.equal(spotify.count('POST', '/v1/me/player/next'), 0);
});

test('a vote needs the access code and a JSON body naming the track', async () => {
  const uri = track(1).uri;
  assert.equal((await post(call('/api/queue', { ...skip(uri), code: null }))).status, 401);
  assert.equal((await post(call('/api/queue', { ...skip(uri), headers: { 'content-type': 'text/plain' } }))).status, 415);
  assert.equal((await post(call('/api/queue', { method: 'POST', body: {} }))).status, 400);
  assert.equal(spotify.calls.length, 0);
});

test('queue says how far into the track the player is', async () => {
  const state = { is_playing: true, progress_ms: 60_000, item: track(1, 'En cours'), device: device({ volume_percent: 40 }) };
  spotify.player = () => reply(200, state);
  const first = (await (await queue(call('/api/queue'))).json()).progress;
  assert.equal(first.paused, false);
  assert.ok(first.ms >= 60_000 && first.ms < 61_000);

  // Between two readings of Spotify the position keeps moving on its own.
  await new Promise((resolve) => setTimeout(resolve, 30));
  const later = (await (await queue(call('/api/queue'))).json()).progress;
  assert.ok(later.ms > first.ms && later.ms < 61_000);
  assert.equal(spotify.count('GET', '/v1/me/player'), 1);

  // Paused: it stays where it is.
  process.env.SPOTIFY_REFRESH_TOKEN = `refresh-${run}-paused`;
  Object.assign(state, { is_playing: false, progress_ms: 90_000 });
  assert.deepEqual((await (await queue(call('/api/queue'))).json()).progress, { ms: 90_000, paused: true });

  // Read for another track than the one the queue reports: better nothing than a wrong bar.
  process.env.SPOTIFY_REFRESH_TOKEN = `refresh-${run}-other`;
  state.item = track(2, 'Suivant');
  assert.equal((await (await queue(call('/api/queue'))).json()).progress, null);
});

test('the end of the track is not held back by the cache', async () => {
  // 201 s long, and the player is 400 ms from the end.
  spotify.player = () =>
    reply(200, { is_playing: true, progress_ms: 200_600, item: track(1, 'En cours'), device: device({ volume_percent: 40 }) });
  await queue(call('/api/queue'));
  await queue(call('/api/queue'));
  assert.equal(spotify.count('GET', '/v1/me/player/queue'), 1);

  await new Promise((resolve) => setTimeout(resolve, 1100));
  spotify.queue = () => reply(200, { currently_playing: track(2, 'Suivant'), queue: [] });
  spotify.player = () =>
    reply(200, { is_playing: true, progress_ms: 300, item: track(2, 'Suivant'), device: device({ volume_percent: 40 }) });
  const body = await (await queue(call('/api/queue'))).json();
  assert.equal(body.playing.name, 'Suivant');
  assert.ok(body.progress.ms < 2_000);
});

test('no volume control when the device cannot be set from elsewhere', async () => {
  const devices = [{ supports_volume: false }, { is_restricted: true }, { volume_percent: null }];
  for (const [i, fields] of devices.entries()) {
    process.env.SPOTIFY_REFRESH_TOKEN = `refresh-${run}-${i}`; // a new token starts with an empty cache
    speaker(40, fields);
    const body = await (await queue(call('/api/queue'))).json();
    assert.equal(body.volume, null, JSON.stringify(fields));
    assert.equal(body.playing.name, 'En cours');
  }

  // The rest of the page does not depend on the volume being readable.
  process.env.SPOTIFY_REFRESH_TOKEN = `refresh-${run}-failing`;
  spotify.player = () => reply(500, { error: { status: 500, message: 'Server error' } });
  const res = await queue(call('/api/queue'));
  assert.equal(res.status, 200);
  assert.equal((await res.json()).volume, null);
});

test('a visitor turns the volume down one step, then has to wait', async () => {
  const box = speaker(40);
  const alice = browser();
  const res = await alice(post, '/api/queue', turn('down'));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { volume: { percent: 30, min: 10, max: 50, wait: 10 } });
  assert.equal(box.percent, 30);
  assert.match(
    res.headers.getSetCookie().find((line) => line.startsWith('sr_vol=')),
    /^sr_vol=\d+\.[\w-]+; Path=\/; Max-Age=10; HttpOnly; SameSite=Lax; Secure$/,
  );

  const again = await alice(post, '/api/queue', turn('down'));
  assert.equal(again.status, 429);
  const refused = await again.json();
  assert.equal(refused.error, 'volume_wait');
  assert.ok(refused.retryAfter > 0 && refused.retryAfter <= 10);
  assert.equal(spotify.count('PUT', '/v1/me/player/volume'), 1);

  // The page restores the wait after a reload.
  const state = await (await alice(queue, '/api/queue')).json();
  assert.equal(state.volume.percent, 30);
  assert.ok(state.volume.wait > 0 && state.volume.wait <= 10);

  // Someone else does not have to wait.
  const bob = browser();
  assert.equal((await (await bob(post, '/api/queue', turn('down'))).json()).volume.percent, 20);
});

test('the page shows the volume that was just set, even while Spotify still reports the old one', async () => {
  speaker(40);
  await queue(call('/api/queue'));
  spotify.volume = () => reply(204); // accepted, but not reflected yet in what Spotify reports
  await post(call('/api/queue', turn('down')));
  assert.equal((await (await queue(call('/api/queue'))).json()).volume.percent, 30);
});

test('a wait cookie only counts for the action it was signed for', async () => {
  speaker(40);
  const requested = await post(call('/api/queue', add(track(7).uri)));
  const signed = cookieOf(requested, 'sr_last').replace('sr_last=', '');
  for (const cookie of [`sr_vol=${signed}`, `sr_vol=${Date.now()}.forged`]) {
    const res = await post(call('/api/queue', { ...turn('down'), headers: { cookie } }));
    assert.equal(res.status, 200, cookie);
  }
});

test('the volume never goes above the ceiling from the page', async () => {
  const box = speaker(45);
  const up = await post(call('/api/queue', turn('up')));
  assert.equal((await up.json()).volume.percent, 50);
  assert.equal(box.percent, 50);

  const refused = await post(call('/api/queue', turn('up')));
  assert.equal(refused.status, 409);
  assert.equal(cookieOf(refused, 'sr_vol'), undefined);
  const body = await refused.json();
  assert.equal(body.error, 'volume_limit');
  assert.deepEqual(body.volume, { percent: 50, min: 10, max: 50, wait: 0 });
  assert.equal(spotify.count('PUT', '/v1/me/player/volume'), 1);

  // The owner went louder from Spotify itself: the page can only bring it down.
  box.percent = 80;
  assert.equal((await post(call('/api/queue', turn('up')))).status, 409);
  assert.equal(box.percent, 80);
  assert.equal((await (await post(call('/api/queue', turn('down')))).json()).volume.percent, 70);
});

test('the volume does not go under the floor', async () => {
  const box = speaker(15);
  assert.equal((await (await post(call('/api/queue', turn('down')))).json()).volume.percent, 10);
  const refused = await post(call('/api/queue', turn('down')));
  assert.equal(refused.status, 409);
  assert.equal((await refused.json()).error, 'volume_limit');
  assert.equal(box.percent, 10);
});

test('VOLUME_MAX and VOLUME_MIN move the limits, and VOLUME_MAX=0 takes the control away', async () => {
  process.env.VOLUME_MAX = '30';
  process.env.VOLUME_MIN = '20';
  const box = speaker(25);
  assert.deepEqual((await (await post(call('/api/queue', turn('up')))).json()).volume, {
    percent: 30,
    min: 20,
    max: 30,
    wait: 10,
  });
  assert.equal((await post(call('/api/queue', turn('up')))).status, 409);
  assert.equal((await (await post(call('/api/queue', turn('down')))).json()).volume.percent, 20);
  assert.equal((await post(call('/api/queue', turn('down')))).status, 409);

  process.env.VOLUME_MAX = '0';
  process.env.SPOTIFY_REFRESH_TOKEN = `refresh-${run}-off`;
  spotify.calls.length = 0;
  assert.equal((await (await queue(call('/api/queue'))).json()).volume, null);
  const refused = await post(call('/api/queue', turn('down')));
  assert.equal(refused.status, 403);
  assert.equal((await refused.json()).error, 'volume_off');
  assert.equal(box.percent, 20);
});

test('a volume change needs a known direction and a device that accepts it', async () => {
  for (const volume of ['loud', 5, null, '']) {
    assert.equal((await post(call('/api/queue', { method: 'POST', body: { volume } }))).status, 400);
  }
  assert.equal((await post(call('/api/queue', { ...turn('down'), code: null }))).status, 401);
  assert.equal(spotify.calls.length, 0);

  spotify.volume = () =>
    reply(403, {
      error: { status: 403, message: 'Player command failed: Cannot control device volume', reason: 'VOLUME_CONTROL_DISALLOW' },
    });
  const refused = await post(call('/api/queue', turn('down')));
  assert.equal(refused.status, 409);
  assert.equal((await refused.json()).error, 'volume_unavailable');
  assert.equal(cookieOf(refused, 'sr_vol'), undefined);

  spotify.player = () => reply(204);
  const idle = await post(call('/api/queue', turn('down')));
  assert.equal(idle.status, 409);
  assert.equal((await idle.json()).error, 'volume_unavailable');
});

test('volume changes from one address are capped', async () => {
  const box = speaker(30);
  let last;
  for (let i = 0; i < 61; i += 1) last = await post(call('/api/queue', turn(i % 2 ? 'up' : 'down')));
  assert.equal(last.status, 429);
  assert.equal((await last.json()).error, 'rate_limited');
  assert.equal(spotify.count('PUT', '/v1/me/player/volume'), 60);
  assert.equal(box.percent, 30);
});

test('COOLDOWN_SECONDS=0 removes the wait', async () => {
  process.env.COOLDOWN_SECONDS = '0';
  const res = await post(call('/api/queue', add(track(7).uri)));
  assert.equal(res.status, 200);
  assert.equal(cookieOf(res, 'sr_last'), undefined);
});

test('the track that is playing is not queued again', async () => {
  const res = await post(call('/api/queue', add(track(1).uri)));
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error, 'already_queued');
  assert.deepEqual(await lineupSeen(), []);
});

test('nothing playing: the request waits for the music to start', async () => {
  spotify.queue = () => reply(200, { currently_playing: null, queue: [] });
  spotify.player = () => reply(204);
  const res = await post(call('/api/queue', add(track(7).uri)));
  assert.equal(res.status, 200);
  assert.deepEqual(handed(), []);
  assert.deepEqual(await lineupSeen(), ['Titre 7']);

  playing(1, { left: 10_000 });
  assert.deepEqual(await lineupSeen(), ['🔒Titre 7']);
});

test('when Spotify refuses the next request, the page says why and the request keeps its place', async () => {
  spotify.add = () =>
    reply(403, { error: { status: 403, message: 'Player command failed: Premium required', reason: 'PREMIUM_REQUIRED' } });
  await post(call('/api/queue', add(track(7).uri)));
  playing(1, { left: 10_000 });
  const body = await (await queue(call('/api/queue'))).json();
  assert.equal(body.stuck, 'Le compte Spotify relié à cette page doit être Premium.');
  assert.deepEqual(body.next.map((t) => [t.name, t.locked]), [['Titre 7', false]]);

  // Not asked again at every poll.
  await queue(call('/api/queue'));
  assert.equal(handed().length, 1);
});

test('rejects anything that is not a JSON body with a track URI', async () => {
  const bad = ['spotify:album:0000000000000000000001', 'spotify:track:short', '', 42, null];
  for (const uri of bad) {
    const res = await post(call('/api/queue', add(uri)));
    assert.equal(res.status, 400, `uri ${uri}`);
  }
  const form = await post(call('/api/queue', { ...add(track(7).uri), headers: { 'content-type': 'text/plain' } }));
  assert.equal(form.status, 415);
  assert.equal(spotify.calls.length, 0);
});

test('an expired refresh token asks the owner to log in again', async () => {
  spotify.token = () => reply(400, { error: 'invalid_grant', error_description: 'Refresh token revoked' });
  const res = await queue(call('/api/queue'));
  assert.equal(res.status, 503);
  const body = await res.json();
  assert.equal(body.error, 'reauth_required');
  assert.match(body.message, /\/api\/login/);
});

test('an access token rejected by Spotify is renewed once and the call retried', async () => {
  let tokens = 0;
  spotify.token = () => reply(200, { access_token: `access-${(tokens += 1)}`, expires_in: 3600 });
  spotify.search = ({ headers }) =>
    headers.authorization === 'Bearer access-1'
      ? reply(401, { error: { status: 401, message: 'The access token expired' } })
      : reply(200, { tracks: { items: [track(3, 'Trouvé')] } });
  const res = await search(call('/api/search?q=abc'));
  assert.equal(res.status, 200);
  assert.equal(tokens, 2);
  assert.equal(spotify.count('GET', '/v1/search'), 2);
});

test('Spotify rate limiting is passed on with its delay', async () => {
  spotify.search = () =>
    new Response(JSON.stringify({ error: { status: 429, message: 'API rate limit exceeded' } }), {
      status: 429,
      headers: { 'retry-after': '7' },
    });
  const res = await search(call('/api/search?q=abc'));
  assert.equal(res.status, 503);
  assert.deepEqual(
    { error: 'spotify_busy', retryAfter: 7 },
    (({ error, retryAfter }) => ({ error, retryAfter }))(await res.json()),
  );
});

test('login redirects to Spotify, and the callback shows the refresh token', async () => {
  const redirect = login(call('/api/login', { code: null }));
  assert.equal(redirect.status, 302);
  const target = new URL(redirect.headers.get('location'));
  assert.equal(target.origin + target.pathname, 'https://accounts.spotify.com/authorize');
  assert.equal(target.searchParams.get('client_id'), 'client-id');
  assert.equal(target.searchParams.get('response_type'), 'code');
  assert.equal(target.searchParams.get('redirect_uri'), `${ORIGIN}/api/callback`);
  assert.equal(
    target.searchParams.get('scope'),
    'user-modify-playback-state user-read-playback-state user-read-currently-playing',
  );
  const state = target.searchParams.get('state');
  const cookie = redirect.headers.get('set-cookie').split(';')[0];
  assert.equal(cookie, `sr_state=${state}`);

  spotify.token = () =>
    reply(200, { access_token: 'access-1', expires_in: 3600, refresh_token: 'AQD<fresh&token>' });
  const done = await callback(
    call(`/api/callback?code=auth-code&state=${state}`, { code: null, headers: { cookie } }),
  );
  assert.equal(done.status, 200);
  const html = await done.text();
  assert.ok(html.includes('AQD&lt;fresh&amp;token&gt;'), 'token is shown, HTML-escaped');
  assert.equal(
    spotify.calls[0].body,
    `grant_type=authorization_code&code=auth-code&redirect_uri=${encodeURIComponent(`${ORIGIN}/api/callback`)}`,
  );
});

test('the callback refuses a state it did not issue', async () => {
  const res = await callback(
    call('/api/callback?code=auth-code&state=abc', { code: null, headers: { cookie: 'sr_state=other' } }),
  );
  assert.equal(res.status, 400);
  assert.equal(spotify.calls.length, 0);

  const denied = await callback(call('/api/callback?error=access_denied&state=abc', { code: null }));
  assert.equal(denied.status, 400);
  assert.match(await denied.text(), /access_denied/);
});

test('login explains what is missing before the Spotify keys are set', async () => {
  delete process.env.SPOTIFY_CLIENT_SECRET;
  const res = login(call('/api/login', { code: null }));
  assert.equal(res.status, 503);
  assert.match(await res.text(), /SPOTIFY_CLIENT_SECRET/);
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
  for (let i = 0; i < 31; i += 1) last = await post(call('/api/queue', add(track(100 + i).uri)));
  assert.equal(last.status, 429);
  assert.equal((await last.json()).error, 'rate_limited');
  assert.equal((await lineupSeen()).length, 30);
});
