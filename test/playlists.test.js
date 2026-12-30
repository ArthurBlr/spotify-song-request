// A long playlist in the background, and its snapshot: `npm test`.
// Bringing, launching and playing playlists through the page is tried in api.test.js.

import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

import { drawNext, dumpPlaylists, giveBack, inBackground, keep, launch, mix, remember, resetPlaylists, restorePlaylists, stop, unmix, variety } from '../lib/playlists.js';

const uri = (n) => `youtube:${String(n).padStart(11, '0')}`;
const tracks = (count) => Array.from({ length: count }, (_, n) => ({ uri: uri(n), name: `Titre ${n}`, artists: 'Alpha', durationMs: 200_000 }));

beforeEach(() => resetPlaylists());

const bring = (key, listed) =>
  keep({ key: `youtube:playlist:${key}`, source: 'youtube', name: key, image: null, tracks: listed }).playlist;
const draw = async (count) => {
  const drawn = [];
  for (let n = 0; n < count; n += 1) drawn.push((await drawNext()).uri);
  return drawn;
};
/** The fewest tracks that came between two times the same. */
const nearest = (drawn) => {
  const last = new Map();
  let least = Number.POSITIVE_INFINITY;
  drawn.forEach((one, n) => {
    if (last.has(one)) least = Math.min(least, n - last.get(one) - 1);
    last.set(one, n);
  });
  return least;
};

test('the snapshot of a playlist of ten thousand tracks says which were heard, and puts them back', async () => {
  launch(bring('long', tracks(10_000)).id);
  const drawn = await draw(3);
  const heard = (dump) => dump.library[0].tracks.filter((track) => track.heard).sort((a, b) => a.heard - b.heard);
  assert.deepEqual(heard(dumpPlaylists()).map((track) => track.uri), drawn);

  const saved = JSON.parse(JSON.stringify(dumpPlaylists()));
  resetPlaylists();
  assert.equal(restorePlaylists(saved), true);
  assert.deepEqual(dumpPlaylists(), saved);
  // The three that were heard have had their turn.
  assert.equal(new Set([...drawn, ...(await draw(200))]).size, 203);
});

test('a snapshot from before what was heard was kept: the tracks still to come are the ones that come', async () => {
  const { id } = bring('old', tracks(6));
  const { library } = JSON.parse(JSON.stringify(dumpPlaylists()));
  resetPlaylists();
  assert.equal(restorePlaylists({ v: 1, library, background: { id, left: [4, 1], last: 0, missed: 0 } }), true);
  assert.deepEqual((await draw(2)).sort(), [uri(1), uri(4)]);
});

test('every track plays once before any plays again, and half the playlist comes between two times the same', async () => {
  for (const count of [2, 3, 7, 10, 100]) {
    resetPlaylists();
    launch(bring('one', tracks(count)).id);
    const drawn = await draw(count * 12);
    for (let turn = 0; turn < 12; turn += 1) {
      assert.equal(new Set(drawn.slice(turn * count, (turn + 1) * count)).size, count, `${count} tracks, turn ${turn}`);
    }
    assert.ok(nearest(drawn) >= Math.floor(count / 2), `${count} tracks: ${nearest(drawn)} between two times the same`);
  }
});

test('any track may come first, and none more than another', async () => {
  const first = new Map();
  for (let n = 0; n < 4000; n += 1) {
    resetPlaylists();
    launch(bring('one', tracks(8)).id);
    const [one] = await draw(1);
    first.set(one, (first.get(one) ?? 0) + 1);
  }
  // 500 each, give or take: six times the usual gap is 126.
  assert.equal(first.size, 8);
  for (const [one, times] of first) assert.ok(Math.abs(times - 500) < 126, `${one}: ${times}`);
});

test('a playlist that is stopped, launched or read again goes on: what was heard is not heard again', async () => {
  const { id } = bring('one', tracks(20));
  launch(id);
  const drawn = await draw(5);
  stop();
  launch(id);
  drawn.push(...(await draw(5)));
  bring('one', tracks(20));
  drawn.push(...(await draw(10)));
  assert.equal(new Set(drawn).size, 20);
});

test('what was lined up and never played keeps its turn', async () => {
  const { id } = bring('one', tracks(20));
  launch(id);
  const drawn = await draw(8);
  stop();
  giveBack(drawn.slice(2).map((one) => ({ uri: one, name: '', artists: '' })));
  launch(id);
  const after = await draw(18);
  assert.equal(new Set([...drawn.slice(0, 2), ...after]).size, 20);
});

test('a track someone asked for, or another playlist played, has had its turn', async () => {
  const { id } = bring('one', tracks(10));
  // Elsewhere the same titles come without their video, and written another way.
  const elsewhere = tracks(10).map(({ name }) => ({ name: name.toUpperCase(), artists: 'Álpha', durationMs: 1 }));
  remember({ uri: uri(3), name: 'Titre 3 (clip officiel)', artists: 'Alpha' });
  remember({ uri: 'youtube:another-one', name: 'titre 4', artists: 'alpha' });
  launch(id);
  const drawn = await draw(8);
  assert.equal(new Set([...drawn, uri(3), uri(4)]).size, 10);
  // A playlist brought later knows what was heard: the titles go on as far apart as in one playlist.
  const other = bring('other', elsewhere);
  other.tracks.forEach((track, n) => {
    track.found = { uri: uri(n), name: track.name, artists: 'Alpha' };
  });
  launch(other.id);
  assert.ok(nearest([uri(3), uri(4), ...drawn, ...(await draw(10))]) >= 5);
});

/** `count` tracks of their own, from number `from` on. */
const others = (from, count) => tracks(from + count).slice(from);

test('playlists mixed play as one: every track of them all once, a big one more often than a small one', async () => {
  const [small, big] = [bring('small', tracks(5)), bring('big', others(100, 45))];
  launch(small.id);
  mix(big.id);
  assert.deepEqual(inBackground().map((one) => one.key), [small.key, big.key]);
  const drawn = await draw(150);
  for (let turn = 0; turn < 3; turn += 1) assert.equal(new Set(drawn.slice(turn * 50, (turn + 1) * 50)).size, 50, `turn ${turn}`);
  assert.ok(nearest(drawn) >= 25, `${nearest(drawn)} between two times the same`);
});

test('each track says which playlist it comes from, and one that is in two of them comes once', async () => {
  const [one, two] = [bring('one', tracks(6)), bring('two', tracks(9).slice(3))];
  mix(one.id);
  mix(two.id);
  // Launched twice over, a playlist does not count twice.
  mix(two.id);
  assert.equal(variety(100), 9);
  assert.equal(variety(4), 4);
  const requests = [];
  for (let n = 0; n < 9; n += 1) requests.push(await drawNext());
  assert.equal(new Set(requests.map((request) => request.uri)).size, 9);
  for (const { uri: drawn, playlist } of requests) {
    assert.ok([one, two].find((list) => list.id === playlist.id)?.tracks.some((track) => track.uri === drawn), `${drawn} from ${playlist.name}`);
  }
});

test('a playlist taken out of the mix leaves the others on, and comes back where it was', async () => {
  const [one, two] = [bring('one', tracks(10)), bring('two', others(100, 10))];
  launch(one.id);
  const before = await draw(4);
  mix(two.id);
  assert.equal(unmix(one.id), one);
  assert.equal(unmix(one.id), null);
  assert.ok((await draw(10)).every((drawn) => two.tracks.some((track) => track.uri === drawn)));
  // The last one out, nothing plays any more.
  unmix(two.id);
  assert.deepEqual(inBackground(), []);
  assert.equal(drawNext(), null);
  launch(one.id);
  assert.equal(new Set([...before, ...(await draw(6))]).size, 10);
});

test('the snapshot keeps the mix, one that an older server reads as its first playlist', () => {
  const [one, two] = [bring('one', tracks(3)), bring('two', others(100, 3))];
  mix(two.id);
  mix(one.id);
  const saved = JSON.parse(JSON.stringify(dumpPlaylists()));
  assert.equal(saved.background.id, two.id);
  resetPlaylists();
  assert.equal(restorePlaylists(saved), true);
  assert.deepEqual(inBackground().map((list) => list.id), [two.id, one.id]);

  // One that names a playlist which is not there, or none, is no snapshot.
  for (const ids of [[two.id, 'gone'], [], [two.id, two.id], 'x']) {
    assert.equal(restorePlaylists({ ...saved, background: { ...saved.background, ids } }), false);
  }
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
