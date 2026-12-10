// The synced lyrics: reading the LRC format, cleaning up the titles of YouTube,
// choosing a recording by its length, and asking a fake LRCLIB (global fetch is
// replaced), so that the tests need no network.

import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

import { GET as lyricsRoute } from '../api/lyrics.js';
import { GET as queue } from '../api/queue.js';
import { enqueue, putOn, resetLineup } from '../lib/lineup.js';
import { cleanTrack, closestLines, lyricsOf, parseLrc, resetLyrics } from '../lib/lyrics.js';
import { resetRoom } from '../lib/room.js';

const LRCLIB = 'http://lrclib.test';
const LRC = '[00:12.30] Hello\n[00:15.00]\n[00:17.50] Goodbye';
const LINES = [
  [12_300, 'Hello'],
  [15_000, ''],
  [17_500, 'Goodbye'],
];
const TRACK = { name: 'Song (Official Video)', artists: 'Band', durationMs: 201_000 };

/** A recording as LRCLIB describes it. */
const entry = (duration, synced = LRC, more = {}) => ({
  id: duration,
  trackName: 'Song',
  artistName: 'Band',
  albumName: 'Album',
  duration,
  instrumental: false,
  plainLyrics: 'Hello\nGoodbye',
  syncedLyrics: synced,
  ...more,
});

function reply(status, body) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

const notFound = () => reply(404, { message: 'Failed to find specified track', name: 'TrackNotFound', statusCode: 404 });

let lrclib;

/** Replaces fetch with a scriptable LRCLIB, and records every call made to it. */
function fakeLrclib() {
  const state = {
    calls: [],
    get: () => reply(200, entry(201)),
    search: () => reply(200, []),
  };
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    state.calls.push({ url, headers: init.headers ?? {}, signal: init.signal });
    if (url.pathname === '/api/get') return state.get(url.searchParams);
    if (url.pathname === '/api/search') return state.search(url.searchParams);
    throw new Error(`Unexpected call to ${url}`);
  };
  state.paths = () => state.calls.map((call) => call.url.pathname);
  return state;
}

beforeEach(() => {
  process.env.LRCLIB_URL = `${LRCLIB}/`;
  process.env.LAVALINK_URL = 'http://lavalink.test:2333';
  process.env.LAVALINK_PASSWORD = 'lava-pass';
  delete process.env.LYRICS;
  delete process.env.ACCESS_CODE;
  resetLyrics();
  resetLineup();
  resetRoom();
  lrclib = fakeLrclib();
});

// --- The LRC format -------------------------------------------------------------

test('reads synced lyrics as the moment and the words of each line', () => {
  assert.deepEqual(parseLrc(LRC), LINES);
  // Hundredths, thousandths and tenths of a second; minutes of any length.
  assert.deepEqual(parseLrc('[01:02.03]a\n[01:02.345]b\n[00:09.5]c\n[123:04.00]d\n[02:03]e'), [
    [9_500, 'c'],
    [62_030, 'a'],
    [62_345, 'b'],
    [123_000, 'e'],
    [7_384_000, 'd'],
  ]);
});

test('leaves out what is not a line, and keeps the pauses of the singing', () => {
  const text = [
    '[ar: Band]',
    '[ti: Song]',
    '[length: 03:21]',
    'Words without a moment',
    '',
    '[00:01.00] ♪',
    '[00:02.00]   Spaced    out   ',
    '[00:03.00]',
    '[00:04.00] <00:04.00>Word <00:04.50>by <00:05.00>word',
    '[00:06.00][00:30.00] Chorus',
    '[xx:yy] Not a moment',
    '[00:07.00] ♫ ♪',
  ].join('\r\n');
  assert.deepEqual(parseLrc(text), [
    [1_000, ''],
    [2_000, 'Spaced out'],
    [3_000, ''],
    [4_000, 'Word by word'],
    [6_000, 'Chorus'],
    [7_000, ''],
    [30_000, 'Chorus'],
  ]);
  assert.deepEqual(parseLrc(''), []);
  assert.deepEqual(parseLrc(null), []);
  assert.deepEqual(parseLrc('Plain lyrics\nwith no moment at all'), []);
});

test('the shift of the LRC format moves every line, never under zero', () => {
  assert.deepEqual(parseLrc('[offset:+500]\n[00:00.20]a\n[00:10.00]b'), [
    [0, 'a'],
    [9_500, 'b'],
  ]);
  assert.deepEqual(parseLrc('[00:10.00]b\n[offset:-250]'), [[10_250, 'b']]);
});

// --- Titles as YouTube writes them ----------------------------------------------

test('cleans up the title and the artist of a video before looking them up', () => {
  const cases = [
    [['Tame Impala - Let It Happen (Official Video)', 'TameImpalaVEVO'], ['Let It Happen', 'Tame Impala']],
    [['Let It Happen', 'Tame Impala'], ['Let It Happen', 'Tame Impala']],
    [['Hey Jude (Remastered 2015)', 'The Beatles - Topic'], ['Hey Jude', 'The Beatles']],
    [['Let It Be - Remastered 2009', 'The Beatles'], ['Let It Be', 'The Beatles']],
    [['Song [Official Audio]', 'Band'], ['Song', 'Band']],
    [['Song (Lyrics) [4K]', 'Band'], ['Song', 'Band']],
    [['Stromae - Alors On Danse (Clip Officiel)', 'Stromae'], ['Alors On Danse', 'Stromae']],
    [['Get Lucky (feat. Pharrell Williams)', 'Daft Punk'], ['Get Lucky', 'Daft Punk']],
    [['Daft Punk - Get Lucky ft. Pharrell Williams [Official Audio]', 'Daft Punk'], ['Get Lucky', 'Daft Punk']],
    [['Song featuring Someone', 'Band feat. Someone'], ['Song', 'Band']],
    [['Bohemian Rhapsody (Official Video Remastered)', 'Queen Official'], ['Bohemian Rhapsody', 'Queen']],
    // "Artist - Title" from a channel that is not the artist's.
    [['Band - Song', 'Some Label Records'], ['Song', 'Band']],
    // A title that holds a word of the uploads is not cut.
    [['The Buggles - Video Killed the Radio Star', 'The Buggles'], ['Video Killed the Radio Star', 'The Buggles']],
    // Another version of the song keeps its name: its length tells it apart.
    [['Song - Live at Wembley', 'Band'], ['Song - Live at Wembley', 'Band']],
    [['Shallow (with Bradley Cooper)', 'Lady Gaga'], ['Shallow (with Bradley Cooper)', 'Lady Gaga']],
    [['"Song"', 'Band'], ['Song', 'Band']],
  ];
  for (const [[name, artists], [title, artist]] of cases) {
    const clean = cleanTrack(name, artists);
    assert.deepEqual([clean.title, clean.artist], [title, artist], name);
  }
  // The first of several artists, for the wider search.
  assert.equal(cleanTrack('Shallow', 'Lady Gaga, Bradley Cooper').lead, 'Lady Gaga');
  assert.equal(cleanTrack('Song', 'Calvin Harris & Dua Lipa').lead, 'Calvin Harris');
  assert.equal(cleanTrack('Song', 'Band').lead, 'Band');
});

// --- Choosing among recordings ----------------------------------------------------

test('takes the synced recording closest in length, two seconds off at most', () => {
  const found = [
    entry(190, '[00:01.00] Short version'),
    entry(202.5, '[00:01.00] Close'),
    entry(201.4, null),
    entry(200.2, '[00:01.00] Closest'),
    entry(260, '[00:01.00] Long version'),
  ];
  assert.deepEqual(closestLines(found, 201), [[1_000, 'Closest']]);
  assert.deepEqual(closestLines([entry(203)], 201), LINES);
  assert.equal(closestLines([entry(203.5), entry(198.9), entry(240)], 201), null);
  // Plain lyrics alone, an instrumental, or lines without words do not count.
  assert.equal(closestLines([entry(201, null), entry(201, '', { instrumental: true }), entry(201, '[00:01.00]\n[00:05.00] ♪')], 201), null);
  // A recording whose lines go on past its end is not the one it says it is.
  assert.equal(closestLines([entry(201, '[00:10.00] a\n[07:45.30] b')], 201), null);
  assert.equal(closestLines('not a list', 201), null);
  assert.equal(closestLines([null, 3, 'x'], 201), null);
});

// --- Asking LRCLIB --------------------------------------------------------------

test('asks LRCLIB for the cleaned up title, its artist and its length, and nothing else', async () => {
  assert.deepEqual(await lyricsOf(TRACK), LINES);
  assert.deepEqual(lrclib.paths(), ['/api/get']);
  const [{ url, headers }] = lrclib.calls;
  assert.equal(url.origin, LRCLIB);
  assert.deepEqual(Object.fromEntries(url.searchParams), { track_name: 'Song', artist_name: 'Band', duration: '201' });
  // Who runs the page is said nowhere: a User-Agent that names the program, and no other header.
  assert.deepEqual(headers, { accept: 'application/json', 'user-agent': 'song-request/1.0' });
  // A service that does not answer is not waited for long.
  assert.ok(lrclib.calls[0].signal instanceof AbortSignal);
});

test('searches wider when the exact lookup finds nothing, and keeps the closest recording', async () => {
  lrclib.get = notFound;
  lrclib.search = () => reply(200, [entry(195, '[00:01.00] Radio edit'), entry(201.8), entry(230, '[00:01.00] Extended')]);
  assert.deepEqual(await lyricsOf({ name: 'Song', artists: 'Band, Guest', durationMs: 201_000 }), LINES);
  assert.deepEqual(lrclib.paths(), ['/api/get', '/api/search']);
  assert.deepEqual(Object.fromEntries(lrclib.calls[1].url.searchParams), { track_name: 'Song', artist_name: 'Band' });
});

test('an exact answer of another length, or without synced lines, sends to the search', async () => {
  for (const exact of [entry(206), entry(201, null)]) {
    resetLyrics();
    lrclib.calls.length = 0;
    lrclib.get = () => reply(200, exact);
    lrclib.search = () => reply(200, [entry(207, '[00:01.00] Video edit')]);
    assert.equal(await lyricsOf(TRACK), null);
    assert.deepEqual(lrclib.paths(), ['/api/get', '/api/search']);
  }
});

test('an instrumental has no lyrics, and is not searched further', async () => {
  lrclib.get = () => reply(200, entry(201, null, { instrumental: true, plainLyrics: null }));
  assert.equal(await lyricsOf(TRACK), null);
  assert.deepEqual(lrclib.paths(), ['/api/get']);
});

test('without an artist, only the search is made', async () => {
  lrclib.search = () => reply(200, [entry(201)]);
  assert.deepEqual(await lyricsOf({ name: 'Song', artists: '', durationMs: 201_000 }), LINES);
  assert.deepEqual(lrclib.paths(), ['/api/search']);
  assert.deepEqual(Object.fromEntries(lrclib.calls[0].url.searchParams), { track_name: 'Song' });
});

test('asks once per track, whatever the answer, and once at a time', async () => {
  const [first, second] = await Promise.all([lyricsOf(TRACK), lyricsOf(TRACK)]);
  assert.deepEqual(first, LINES);
  assert.equal(second, first);
  assert.deepEqual(await lyricsOf(TRACK), LINES);
  assert.equal(lrclib.calls.length, 1);

  // "None" is kept too.
  lrclib.get = notFound;
  const other = { ...TRACK, name: 'Other song' };
  assert.equal(await lyricsOf(other), null);
  assert.equal(await lyricsOf(other), null);
  assert.deepEqual(lrclib.paths(), ['/api/get', '/api/get', '/api/search']);
});

test('keeps a hundred tracks at most, the least recently asked for going first', async () => {
  const track = (n) => ({ ...TRACK, name: `Song ${n}` });
  for (let n = 0; n < 101; n += 1) await lyricsOf(track(n));
  assert.equal(lrclib.calls.length, 101);
  // Song 0 went to make room; Song 1 is still there.
  await lyricsOf(track(1));
  assert.equal(lrclib.calls.length, 101);
  await lyricsOf(track(0));
  assert.equal(lrclib.calls.length, 102);
});

test('a service that fails means no lyrics, said nowhere, and asked again ten minutes later', async (t) => {
  const failures = [
    () => {
      throw new TypeError('fetch failed');
    },
    () => reply(500, { message: 'down' }),
    () => reply(429, { message: 'slow down' }),
    () => new Response('<html>Bad gateway</html>', { status: 200, headers: { 'content-type': 'text/html' } }),
  ];
  const errors = t.mock.method(console, 'error');
  const logs = t.mock.method(console, 'log');
  for (const [n, failure] of failures.entries()) {
    const track = { ...TRACK, name: `Song ${n}` };
    lrclib.get = failure;
    assert.equal(await lyricsOf(track, 1_000_000), null);
    const asked = lrclib.calls.length;
    assert.equal(await lyricsOf(track, 1_000_000 + 9 * 60_000), null);
    assert.equal(lrclib.calls.length, asked, 'not asked again so soon');
    lrclib.get = () => reply(200, entry(201));
    assert.deepEqual(await lyricsOf(track, 1_000_000 + 10 * 60_000), LINES);
  }
  assert.equal(errors.mock.callCount(), 0);
  assert.equal(logs.mock.callCount(), 0);
});

test('LYRICS=off goes without, and asks nothing', async () => {
  for (const off of ['off', 'OFF', '0', 'false']) {
    process.env.LYRICS = off;
    assert.equal(await lyricsOf(TRACK), null);
  }
  process.env.LYRICS = 'on';
  assert.deepEqual(await lyricsOf(TRACK), LINES);
  assert.equal(lrclib.calls.length, 1);
});

test('LRCLIB is at lrclib.net unless LRCLIB_URL says otherwise; a track without a length is not looked up', async () => {
  delete process.env.LRCLIB_URL;
  await lyricsOf(TRACK);
  assert.equal(lrclib.calls[0].url.origin, 'https://lrclib.net');
  assert.equal(await lyricsOf({ ...TRACK, durationMs: 0 }), null);
  assert.equal(await lyricsOf({ ...TRACK, name: '' }), null);
  assert.equal(await lyricsOf(null), null);
  assert.equal(lrclib.calls.length, 1);
});

// --- GET /api/lyrics ---------------------------------------------------------------

const URI = 'youtube:00000000001';

function call(code = null) {
  return new Request('http://localhost/api/lyrics', { headers: code === null ? {} : { 'x-access-code': encodeURIComponent(code) } });
}

/** Puts a track on, as the queue does once its sound is here. */
function onAir(track = TRACK) {
  assert.equal(enqueue({ uri: URI, track: { uri: URI, ...track }, by: null, avatar: null }), 'added');
  assert.ok(putOn(track.durationMs));
}

test('the route gives the lyrics of the track that plays, with its id', async () => {
  assert.deepEqual(await (await lyricsRoute(call())).json(), { id: null, lines: null });
  assert.equal(lrclib.calls.length, 0);

  onAir();
  const res = await lyricsRoute(call());
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await res.json(), { id: URI, lines: LINES });

  // The queue says what plays, and stays without the lyrics.
  const seen = await (await queue(call())).json();
  assert.equal(seen.playing.uri, URI);
  assert.ok(!JSON.stringify(seen).includes('Goodbye'));
});

test('the route answers "none" for a track without lyrics, and when LYRICS=off', async () => {
  lrclib.get = notFound;
  onAir();
  assert.deepEqual(await (await lyricsRoute(call())).json(), { id: URI, lines: null });
  process.env.LYRICS = 'off';
  resetLyrics();
  lrclib.get = () => reply(200, entry(201));
  assert.deepEqual(await (await lyricsRoute(call())).json(), { id: URI, lines: null });
});

test('the route asks for the access code, as /api/queue does', async () => {
  process.env.ACCESS_CODE = 'sésame';
  onAir();
  for (const code of [null, 'nope']) {
    const res = await lyricsRoute(call(code));
    assert.equal(res.status, 401);
    assert.equal((await res.json()).error, 'bad_code');
  }
  assert.equal(lrclib.calls.length, 0);
  assert.deepEqual(await (await lyricsRoute(call('sésame'))).json(), { id: URI, lines: LINES });
});
