// A long playlist in the background, and its snapshot: `npm test`.
// Bringing, launching and playing playlists through the page is tried in api.test.js.

import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

import { drawNext, dumpPlaylists, keep, launch, resetPlaylists, restorePlaylists } from '../lib/playlists.js';

const uri = (n) => `youtube:${String(n).padStart(11, '0')}`;
const tracks = (count) => Array.from({ length: count }, (_, n) => ({ uri: uri(n), name: `Titre ${n}`, artists: 'Alpha', durationMs: 200_000 }));

beforeEach(() => resetPlaylists());

test('the snapshot of a playlist of ten thousand tracks says which are still to come, and puts them back', async () => {
  const { playlist } = keep({ key: 'youtube:playlist:long', source: 'youtube', name: 'Longue', image: null, tracks: tracks(10_000) });
  launch(playlist.id);
  const drawn = [];
  for (let n = 0; n < 3; n += 1) drawn.push((await drawNext()).uri);

  const dump = dumpPlaylists();
  const { left, last } = dump.background;
  // Every track but the three that were drawn, each one once.
  assert.equal(left.length, 9_997);
  assert.equal(new Set(left).size, 9_997);
  assert.equal(uri(last), drawn[2]);
  for (const one of drawn) assert.ok(!left.includes(Number(one.slice(-11))), one);

  const saved = JSON.parse(JSON.stringify(dump));
  resetPlaylists();
  assert.equal(restorePlaylists(saved), true);
  assert.deepEqual(dumpPlaylists(), saved);
  // The next one is the one that was next.
  assert.equal((await drawNext()).uri, uri(left.at(-1)));
});

test('a track drawn is handed over before anything else can draw the next one', async () => {
  const { playlist } = keep({ key: 'youtube:playlist:short', source: 'youtube', name: 'Courte', image: null, tracks: tracks(5) });
  launch(playlist.id);
  const order = [];
  // What waits on the promise comes a moment later: time enough for another draw to slip in.
  const draw = drawNext(Date.now(), (request) => order.push(`taken ${request.uri}`));
  const other = Promise.resolve()
    .then(() => {})
    .then(() => order.push(drawNext() !== null ? 'another draw' : 'no draw'));
  void draw.then(() => order.push('promise'));
  const request = await draw;
  await other;
  assert.equal(order[0], `taken ${request.uri}`);
  assert.equal(order.length, 3);
});
