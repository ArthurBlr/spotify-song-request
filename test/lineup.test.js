import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

import {
  LEAD_IN_MS,
  endIfOver,
  enqueue,
  onAir,
  putOn,
  queued,
  resetLineup,
  setPaused,
  takeOff,
  turns,
  upNext,
  withdraw,
  withdrawBackground,
} from '../lib/lineup.js';

beforeEach(resetLineup);

const LENGTH = 180_000;
const ask = (uri, by = 'a') => ({ uri, track: { uri, name: uri, durationMs: LENGTH }, by, avatar: null });
const order = () => queued().map((one) => one.uri);

test('requests wait in the order they came, and asking again moves one to the head', () => {
  for (const uri of ['x', 'y', 'z']) assert.equal(enqueue(ask(uri), 0), 'added');
  assert.equal(enqueue(ask('z', 'b'), 0), 'moved');
  assert.deepEqual(order(), ['z', 'x', 'y']);
  // Moved, it is still the request of whoever asked first.
  assert.equal(queued()[0].by, 'a');
  assert.equal(upNext().uri, 'z');

  assert.equal(withdraw('x').uri, 'x');
  assert.equal(withdraw('x'), null);
  assert.deepEqual(order(), ['z', 'y']);
});

test('the head of the queue is put on, and starts in a moment', () => {
  assert.equal(putOn(null, 0), null);
  for (const uri of ['x', 'y']) enqueue(ask(uri), 0);
  assert.equal(putOn(null, 1_000).uri, 'x');
  assert.deepEqual(order(), ['y']);
  assert.deepEqual(onAir(1_000), { ...ask('x'), ms: -LEAD_IN_MS, paused: false });
  assert.equal(onAir(1_000 + LEAD_IN_MS + 5_000).ms, 5_000);

  // One track at a time, and the one that is on cannot be asked for again.
  assert.equal(putOn(null, 2_000), null);
  assert.equal(enqueue(ask('x'), 2_000), 'playing');
  assert.equal(withdraw('x'), null);
});

test('a track makes room once it has played to its end, by the length of its sound', () => {
  enqueue(ask('x'), 0);
  // The sound that was fetched is a little shorter than announced.
  putOn(LENGTH - 600, 0);
  assert.equal(onAir(0).track.durationMs, LENGTH - 600);
  assert.equal(endIfOver(LEAD_IN_MS + LENGTH - 601), null);
  assert.equal(endIfOver(LEAD_IN_MS + LENGTH - 600).uri, 'x');
  assert.equal(onAir(LEAD_IN_MS + LENGTH), null);
  assert.equal(endIfOver(LEAD_IN_MS + LENGTH), null);
});

test('a pause holds the music where it is, for as long as it lasts', () => {
  assert.equal(setPaused(true, 0), false);
  enqueue(ask('x'), 0);
  putOn(null, 0);
  const at = LEAD_IN_MS + 30_000;
  assert.equal(setPaused(true, at), true);
  assert.equal(setPaused(true, at), false);
  assert.deepEqual([onAir(at + 3600_000).ms, onAir(at + 3600_000).paused], [30_000, true]);
  assert.equal(endIfOver(at + 3600_000), null);

  assert.equal(setPaused(false, at + 3600_000), true);
  assert.deepEqual([onAir(at + 3600_000 + 1_000).ms, onAir(at + 3600_000 + 1_000).paused], [31_000, false]);
  assert.equal(endIfOver(at + 3600_000 + LENGTH - 30_000).uri, 'x');
});

test('paused before its first note, a track starts from it', () => {
  enqueue(ask('x'), 0);
  putOn(null, 0);
  setPaused(true, 500);
  assert.equal(onAir(60_000).ms, 0);
  setPaused(false, 60_000);
  assert.equal(onAir(61_000).ms, 1_000);
});

test('each track that starts is counted, the first one is not', () => {
  for (const uri of ['x', 'y', 'z']) enqueue(ask(uri), 0);
  assert.equal(turns(), 0);
  putOn(null, 0);
  assert.equal(turns(), 0);
  // Skipped, or over: the next one is another turn.
  assert.equal(takeOff().uri, 'x');
  assert.equal(takeOff(), null);
  putOn(null, 0);
  assert.equal(turns(), 1);
  setPaused(true, 10_000);
  setPaused(false, 20_000);
  assert.equal(turns(), 1);
  takeOff();
  putOn(null, 0);
  assert.equal(turns(), 2);
});

test('the queue holds fifty requests at most', () => {
  for (let i = 0; i < 50; i += 1) assert.equal(enqueue(ask(`t${i}`), 0), 'added');
  assert.equal(enqueue(ask('one more'), 0), 'full');
});

test('what a playlist lines up waits behind every request, whenever it was made', () => {
  const fromList = (uri) => ({ ...ask(uri, null), playlist: { id: 'p', name: 'Soirée' } });
  assert.equal(enqueue(fromList('p1'), 0), 'added');
  for (const uri of ['x', 'y']) assert.equal(enqueue(ask(uri), 0), 'added');
  assert.deepEqual(order(), ['x', 'y', 'p1']);
  // Asked again, a request goes to the head, in front of the playlist still.
  assert.equal(enqueue(ask('y'), 0), 'moved');
  assert.deepEqual(order(), ['y', 'x', 'p1']);

  // The playlist does not line up a track that waits or plays.
  assert.equal(enqueue(fromList('p1'), 0), 'waiting');
  assert.equal(enqueue(fromList('x'), 0), 'waiting');
  putOn(null, 0);
  assert.equal(enqueue(fromList('y'), 0), 'playing');
  assert.deepEqual(order(), ['x', 'p1']);

  // Asked for by someone, its track becomes their request, in its turn.
  assert.equal(enqueue(fromList('p2'), 0), 'added');
  assert.equal(enqueue(ask('p1', 'b'), 0), 'added');
  assert.deepEqual(order(), ['x', 'p1', 'p2']);
  assert.equal(queued()[1].by, 'b');
  assert.equal(queued()[1].playlist, undefined);
  assert.equal(onAir(0).playlist, undefined);

  withdrawBackground();
  assert.deepEqual(order(), ['x', 'p1']);
});

test('what a playlist lines up never keeps a request out of a full queue', () => {
  for (let i = 0; i < 6; i += 1) enqueue({ ...ask(`p${i}`, null), playlist: { id: 'p', name: 'Soirée' } }, 0);
  for (let i = 0; i < 50; i += 1) assert.equal(enqueue(ask(`r${i}`), 0), 'added');
  assert.equal(enqueue(ask('r50'), 0), 'full');
  assert.equal(queued().length, 56);
});
