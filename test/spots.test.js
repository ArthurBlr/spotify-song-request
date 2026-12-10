import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { SPOTS } from '../public/spots.js';

const page = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const sheet = readFileSync(new URL('../public/spots.css', import.meta.url), 'utf8');

test('each spot has its own id, a place of the scenery and a label', () => {
  assert.equal(new Set(SPOTS.map((spot) => spot.id)).size, SPOTS.length);
  for (const spot of SPOTS) {
    assert.match(spot.id, /^[a-z][a-z0-9-]*$/, spot.id);
    assert.ok(page.includes(`data-set="${spot.place}"`), `${spot.id}: no place ${spot.place}`);
    assert.ok(spot.label?.trim(), `${spot.id}: no label`);
  }
});

test('each spot does something, and is placed in spots.css', () => {
  for (const spot of SPOTS) {
    assert.ok(spot.href ? /^https:\/\//.test(spot.href) : typeof spot.onPress === 'function', `${spot.id}: does nothing`);
    assert.ok(sheet.includes(`.scene-spot[data-spot="${spot.id}"]`), `${spot.id}: no box in spots.css`);
  }
});
