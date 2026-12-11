// The marks of the wardrobe (lib/wardrobe.js markOf, setMark): a number an
// owner keeps under a key, written with who owns what, for the counts and the
// days that must outlive a restart.

import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

import { dumpWardrobe, grant, markOf, resetWardrobe, restoreWardrobe, setMark, settleOwner } from '../lib/wardrobe.js';

const ITEMS = [{ id: 'test-hat', list: 'extra', n: 390, name: 'Chapeau de test' }];

beforeEach(() => resetWardrobe(ITEMS));

test('an owner keeps a number under a key; none is null; bad keys and values are refused', () => {
  assert.equal(markOf('v:ada', 'gifts'), null);
  assert.equal(setMark('v:ada', 'gifts', 3), true);
  assert.equal(markOf('v:ada', 'gifts'), 3);
  assert.equal(setMark('v:ada', 'gifts', 4), true);
  assert.equal(markOf('v:ada', 'gifts'), 4);
  assert.equal(markOf('v:bob', 'gifts'), null);
  for (const key of ['', 'Gifts', 'a b', '9lives', 'x'.repeat(33)]) assert.equal(setMark('v:ada', key, 1), false, key);
  for (const value of [NaN, Infinity, '3', null]) assert.equal(setMark('v:ada', 'gifts', value), false, String(value));
  assert.equal(setMark(null, 'gifts', 1), false);
  assert.equal(markOf('v:ada', 'gifts'), 4);
});

test('an owner keeps sixteen marks at most, and may still change those they have', () => {
  for (let n = 0; n < 16; n += 1) assert.equal(setMark('v:ada', `key-${n}`, n), true);
  assert.equal(setMark('v:ada', 'one-more', 1), false);
  assert.equal(setMark('v:ada', 'key-3', 30), true);
  assert.equal(markOf('v:ada', 'key-3'), 30);
});

test('marks come back with the snapshot, beside what is owned; the larger number stays', () => {
  grant('v:ada', 'test-hat', 1000);
  setMark('v:ada', 'gifts', 12, 1000);
  setMark('v:bob', 'day', 20431, 1000);
  const data = JSON.parse(JSON.stringify(dumpWardrobe()));
  assert.deepEqual(data.marks, [
    ['v:ada', [['gifts', 12]]],
    ['v:bob', [['day', 20431]]],
  ]);

  resetWardrobe(ITEMS);
  // What happened here before the snapshot came back.
  setMark('v:ada', 'gifts', 2, 2000);
  setMark('v:bob', 'day', 20432, 2000);
  assert.equal(restoreWardrobe(data), true);
  assert.equal(markOf('v:ada', 'gifts'), 12);
  assert.equal(markOf('v:bob', 'day'), 20432);
  assert.deepEqual(dumpWardrobe().owners.find(([owner]) => owner === 'v:ada')[2], [['test-hat', 1000]]);
});

test('a snapshot from before the marks is read as it was; one with bad marks is left aside', () => {
  grant('v:ada', 'test-hat', 1000);
  const { marks, ...before } = JSON.parse(JSON.stringify(dumpWardrobe()));
  assert.deepEqual(marks, []);
  resetWardrobe(ITEMS);
  assert.equal(restoreWardrobe(before), true);
  assert.equal(markOf('v:ada', 'gifts'), null);
  for (const bad of [[['v:ada', [['Gifts', 1]]]], [['nobody', []]], [['v:ada', [['gifts', 'many']]]], 'none']) {
    assert.equal(restoreWardrobe({ ...before, marks: bad }), false, JSON.stringify(bad));
  }
});

test('the marks of a visitor follow them to their person, the larger number of the two', () => {
  setMark('v:ada', 'gifts', 7, 1000);
  setMark('v:ada', 'day', 5, 1000);
  setMark('p:ada-lovelace', 'gifts', 3, 1000);
  assert.equal(settleOwner('ada', 'ada-lovelace', 2000), 'p:ada-lovelace');
  assert.equal(markOf('p:ada-lovelace', 'gifts'), 7);
  assert.equal(markOf('p:ada-lovelace', 'day'), 5);
  assert.equal(markOf('v:ada', 'gifts'), null);
});
