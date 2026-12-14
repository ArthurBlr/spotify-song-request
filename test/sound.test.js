// The fetch of a sound that gets stuck: given up early and made once more.
// Run with `npm test`.

import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

import { fetchSound } from '../lib/lavalink.js';

const URI = 'youtube:00000000007';
// Short enough for a test, long enough apart to tell a slow sound from a stuck one.
const TIMES = { startMs: 60, stallMs: 60 };

function box(name, ...parts) {
  const payload = Buffer.concat(parts);
  const header = Buffer.alloc(8);
  header.writeUInt32BE(8 + payload.length);
  header.write(name, 4, 'latin1');
  return Buffer.concat([header, payload]);
}

/** The smallest MP4 that says how long it lasts. */
function mp4(durationMs = 201_000) {
  const mvhd = Buffer.alloc(20);
  mvhd.writeUInt32BE(1000, 12);
  mvhd.writeUInt32BE(durationMs, 16);
  return Buffer.concat([box('ftyp', Buffer.from('isom')), box('moov', box('mvhd', mvhd)), box('mdat', Buffer.from('la la la'))]);
}

const whole = () => new Response(mp4(), { headers: { 'content-type': 'video/mp4' } });

/** An answer that never comes: it ends as a real one does, when the request is given up. */
const silent = (signal) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));

/** A sound that comes a piece at a time, `everyMs` apart, and stops for good after `pieces` of them when given. */
function trickle(signal, { everyMs, pieces = Infinity }) {
  const bytes = mp4();
  let sent = 0;
  let timer;
  const body = new ReadableStream({
    start(controller) {
      signal.addEventListener('abort', () => {
        clearInterval(timer);
        controller.error(signal.reason);
      });
      timer = setInterval(() => {
        if (sent >= pieces) return;
        controller.enqueue(bytes.subarray(sent * 8, (sent + 1) * 8));
        sent += 1;
        if (sent * 8 < bytes.length) return;
        clearInterval(timer);
        controller.close();
      }, everyMs);
    },
  });
  return new Response(body, { headers: { 'content-type': 'video/mp4' } });
}

let calls;

/** Lavalink answers each request for the sound with the next of `answers`. */
function lavalink(...answers) {
  calls = 0;
  globalThis.fetch = async (input, init) => {
    assert.match(String(input), /\/youtube\/stream\/00000000007$/);
    calls += 1;
    return answers[calls - 1](init.signal);
  };
}

beforeEach(() => {
  process.env.LAVALINK_URL = 'http://lavalink.test:2333/';
  process.env.LAVALINK_PASSWORD = 'lava-pass';
});

test('a request that gives nothing is given up early and made again at once', async () => {
  lavalink(silent, whole);
  const started = Date.now();
  const sound = await fetchSound(URI, TIMES);
  assert.equal(calls, 2);
  assert.deepEqual(sound.bytes, mp4());
  assert.equal(sound.type, 'video/mp4');
  assert.equal(sound.durationMs, 201_000);
  // Nowhere near the minute and a half a request is allowed in all.
  assert.ok(Date.now() - started < 2_000);
});

test('a sound that stops coming half way is asked again whole', async () => {
  lavalink((signal) => trickle(signal, { everyMs: 5, pieces: 3 }), whole);
  const sound = await fetchSound(URI, TIMES);
  assert.equal(calls, 2);
  assert.deepEqual(sound.bytes, mp4());
});

test('stuck twice in a row, the player is said not to answer: the track is not held to be refused', async () => {
  lavalink(silent, silent, whole);
  await assert.rejects(fetchSound(URI, TIMES), (err) => {
    assert.equal(err.code, 'player_unreachable');
    assert.equal(err.status, 503);
    return true;
  });
  assert.equal(calls, 2);
});

test('a sound that comes slowly but keeps coming is not cut', async () => {
  // Longer in all than the patience there is between two pieces.
  lavalink((signal) => trickle(signal, { everyMs: 20 }));
  const started = Date.now();
  const sound = await fetchSound(URI, TIMES);
  assert.equal(calls, 1);
  assert.deepEqual(sound.bytes, mp4());
  assert.ok(Date.now() - started > TIMES.stallMs);
});

test('a refusal is not asked again, nor a sound that came cut', async () => {
  lavalink(() => new Response(JSON.stringify({ message: 'This video cannot be loaded' }), { status: 500 }), whole);
  await assert.rejects(fetchSound(URI, TIMES), (err) => err.code === 'unplayable' && err.message === 'This video cannot be loaded');
  assert.equal(calls, 1);

  lavalink(() => new Response(mp4().subarray(0, 40), { headers: { 'content-type': 'video/mp4' } }), whole);
  await assert.rejects(fetchSound(URI, TIMES), (err) => err.code === 'unplayable');
  assert.equal(calls, 1);
});

test('a player that cannot be reached is not asked again either', async () => {
  lavalink(() => {
    throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
  }, whole);
  await assert.rejects(fetchSound(URI, TIMES), (err) => err.code === 'player_unreachable' && err.message === 'ECONNREFUSED');
  assert.equal(calls, 1);
});
