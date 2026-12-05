import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

import { enqueue, follow, giveBack, hasWaiting, onAirFor, queued, resetLineup, sentUri, takeNext, turns, withdraw } from '../lib/lineup.js';

beforeEach(resetLineup);

const ask = (uri, by = 'a') => ({ uri, track: { uri, name: uri }, by, avatar: null });
const order = () => queued().map((one) => (one.locked ? `🔒${one.uri}` : one.uri));

test('requests wait in the order they came, and asking again moves one to the head', () => {
  assert.equal(enqueue(ask('x'), 'now'), 'added');
  assert.equal(enqueue(ask('y'), 'now'), 'added');
  assert.equal(enqueue(ask('z'), 'now'), 'added');
  assert.equal(enqueue(ask('z', 'b'), 'now'), 'moved');
  assert.deepEqual(order(), ['z', 'x', 'y']);
  // Moved, it is still the request of whoever asked first.
  assert.equal(queued()[0].by, 'a');
  assert.equal(enqueue(ask('now'), 'now'), 'playing');
});

test('Spotify gets one request at a time, and it is then locked', () => {
  for (const uri of ['x', 'y']) enqueue(ask(uri), 'now');
  assert.equal(takeNext(0).uri, 'x');
  assert.equal(takeNext(0), null);
  assert.deepEqual(order(), ['🔒x', 'y']);
  assert.equal(enqueue(ask('x'), 'now'), 'next');
  assert.equal(withdraw('x'), 'sent');
  assert.equal(withdraw('y').uri, 'y');
  assert.equal(withdraw('y'), null);
  assert.equal(hasWaiting(), false);

  // Refused by Spotify: first in line again.
  follow('x', [], 0, 0);
  enqueue(ask('z'), 'x');
  const sent = takeNext(0);
  assert.equal(sent.uri, 'z');
  giveBack(sent);
  assert.deepEqual(order(), ['z']);
  assert.equal(sentUri(), null);
});

test('the request Spotify has goes on air when it plays, and is forgotten once it has played', () => {
  for (const uri of ['x', 'y']) enqueue(ask(uri), 'now');
  takeNext(0);
  // Not listed yet by Spotify: it takes a moment.
  follow('now', [], 5_000, 5_000);
  assert.equal(sentUri(), 'x');
  follow('x', [], 20_000, 20_000);
  assert.equal(sentUri(), null);
  assert.equal(onAirFor('x').by, 'a');
  follow('other', [], 30_000, 30_000);
  assert.equal(onAirFor('x'), null);

  // Gone from Spotify's queue without being seen playing: it played between two readings.
  takeNext(40_000);
  follow('other', ['y'], 45_000, 45_000);
  assert.equal(sentUri(), 'y');
  follow('other', ['w'], 60_000, 60_000);
  assert.equal(sentUri(), null);
});

test('a waiting track that plays anyway is met', () => {
  enqueue(ask('x'), 'now');
  follow('x', [], 0, 0);
  assert.deepEqual(order(), []);
  assert.equal(onAirFor('x').by, 'a');
});

test('each track that starts is counted, a pause is not', () => {
  assert.equal(turns(), 0);
  follow('x', [], 0, 0);
  assert.equal(turns(), 0);
  follow('y', [], 0, 0);
  assert.equal(turns(), 1);
  // Nothing plays for a while, then the same track goes on.
  follow(null, [], 0, 0);
  follow('y', [], 0, 0);
  assert.equal(turns(), 1);
  follow('z', [], 0, 0);
  assert.equal(turns(), 2);
});

test('the queue holds fifty requests at most', () => {
  for (let i = 0; i < 50; i += 1) assert.equal(enqueue(ask(`t${i}`), 'now'), 'added');
  assert.equal(enqueue(ask('one more'), 'now'), 'full');
});
