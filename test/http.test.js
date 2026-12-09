// The helpers of lib/http.js that decide how a body goes out: which content
// coding a browser gets, and bytes kept in memory sent without a copy.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { chooseEncoding, heldBytes, RAW } from '../lib/http.js';

test('the content coding follows what the browser accepts, q=0 included', () => {
  const cases = [
    // Chrome, Firefox and Safari send these.
    ['gzip, deflate, br, zstd', 'br'],
    ['gzip, deflate, br', 'br'],
    // curl --compressed, and Node's fetch over http.
    ['deflate, gzip', 'gzip'],
    ['gzip, deflate', 'gzip'],
    ['', null],
    [undefined, null],
    ['identity', null],
    ['deflate', null],
    // q=0 refuses a coding; a higher q wins over the server's preference.
    ['br;q=0, gzip', 'gzip'],
    ['gzip;q=0', null],
    ['br;q=0, gzip;q=0', null],
    ['gzip;q=1.0, br;q=0.5', 'gzip'],
    ['gzip;q=0.5, br;q=0.5', 'br'],
    ['GZIP ; Q=0.8 , BR ; q=0.9', 'br'],
    ['br; q=0.000', null],
    // * stands for the codings not named.
    ['*', 'br'],
    ['*;q=0', null],
    ['br;q=0, *', 'gzip'],
    ['gzip, *;q=0', 'gzip'],
    // A browser that prefers the bytes as they are gets them.
    ['identity;q=1, gzip;q=0.5', null],
    ['gzip, identity;q=0.5', 'gzip'],
    // Nonsense is not an acceptance.
    ['gzip;q=abc', null],
    [',,;q=1, br', 'br'],
  ];
  for (const [header, expected] of cases) {
    assert.equal(chooseEncoding(header, ['br', 'gzip']), expected, String(header));
  }
  // Only what is offered is chosen: a file whose Brotli copy is not ready yet.
  assert.equal(chooseEncoding('gzip, deflate, br', ['gzip']), 'gzip');
  assert.equal(chooseEncoding('br', ['gzip']), null);
  assert.equal(chooseEncoding('gzip, br', []), null);
});

test('bytes kept in memory go out without a copy, and read like any body', async () => {
  const kept = Buffer.from('0123456789abcdef');
  const part = kept.subarray(4, 10);
  const response = heldBytes(part, { status: 206, headers: { 'content-type': 'video/mp4', 'content-length': '6' } });
  assert.equal(response.status, 206);
  assert.equal(response.headers.get('content-type'), 'video/mp4');
  // What the server writes is the very memory where the bytes are kept.
  assert.equal(response[RAW], part);
  assert.equal(response[RAW].buffer, kept.buffer);
  // Read the standard way, the body is the same bytes, and the kept ones are untouched.
  assert.equal(Buffer.from(await response.arrayBuffer()).toString(), '456789');
  assert.equal(kept.toString(), '0123456789abcdef');
  assert.equal(part.length, 6);
  // A plain Response carries no such bytes.
  assert.equal(new Response('x')[RAW], undefined);
});
