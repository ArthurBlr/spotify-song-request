// The sheets of the scenery: scenery.css, which every place shares, and one
// sheet per place, scenery/<name>.css, which scenery.js loads only when the
// page goes there. A place's sheet must hold nothing another place or the
// shared sheet needs, since it may never be loaded.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (path) => readFileSync(new URL(`../public/${path}`, import.meta.url), 'utf8');
const scenery = read('scenery.js');
const listed = (name) => JSON.parse(scenery.match(new RegExp(`const ${name} = (\\[[^\\]]*\\])`))[1].replace(/'/g, '"').replace(/,\s*\]/, ']'));
const PLACES = listed('PLACES');
const SHEETS = listed('SHEETS');
const shared = read('scenery.css');
const sheets = new Map(SHEETS.map((name) => [name, read(`scenery/${name}.css`)]));

/** The text of a sheet without its comments and strings, where names are looked for. */
const bare = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, '""');
const keyframes = (css) => [...bare(css).matchAll(/@keyframes\s+([\w-]+)/g)].map((m) => m[1]);
/** The names that animation and animation-name give, keyframes or not. */
const animated = (css) => new Set([...bare(css).matchAll(/animation(?:-name)?\s*:([^;}]*)/g)].flatMap((m) => m[1].match(/[a-z][\w-]*/gi) ?? []));
const properties = (css) => [...bare(css).matchAll(/@property\s+(--[\w-]+)/g)].map((m) => m[1]);

test('every place has a sheet, and every sheet a place', () => {
  assert.deepEqual([...SHEETS].sort(), [...PLACES].sort());
  assert.deepEqual(readdirSync(new URL('../public/scenery/', import.meta.url)).sort(), SHEETS.map((name) => `${name}.css`).sort());
});

test('the sheets are whole: every brace closed, every comment ended', () => {
  for (const [name, css] of [['scenery.css', shared], ...sheets]) {
    const text = bare(css);
    assert.ok(!text.includes('/*') && !text.includes('*/'), name);
    let depth = 0;
    for (const char of text) {
      depth += char === '{' ? 1 : char === '}' ? -1 : 0;
      assert.ok(depth >= 0, name);
    }
    assert.equal(depth, 0, name);
  }
});

test('a place sheet names no other place', () => {
  for (const [name, css] of sheets) {
    for (const [, other] of bare(css).matchAll(/\[data-(?:place|set)=["']?([a-z]+)["']?\]/g)) assert.equal(other, name, `scenery/${name}.css`);
  }
});

test('each animation finds its keyframes in its own sheet or in scenery.css, and no keyframes are defined twice', () => {
  const where = new Map();
  for (const [name, css] of [['scenery.css', shared], ...[...sheets].map(([place, text]) => [`scenery/${place}.css`, text])]) {
    for (const frames of keyframes(css)) {
      assert.ok(!where.has(frames), `@keyframes ${frames} in ${where.get(frames)} and ${name}`);
      where.set(frames, name);
    }
  }
  for (const [name, css] of [['scenery.css', shared], ...[...sheets].map(([place, text]) => [`scenery/${place}.css`, text])]) {
    for (const used of animated(css)) {
      const home = where.get(used);
      if (home) assert.ok(home === name || home === 'scenery.css', `${name} runs ${used}, of ${home}`);
    }
  }
});

test('a custom property a place sheet registers is used in that sheet only', () => {
  for (const [name, css] of sheets) {
    for (const property of properties(css)) {
      const used = new RegExp(`${property}(?![\\w-])`);
      assert.ok(!used.test(shared), `${property} of scenery/${name}.css in scenery.css`);
      for (const [other, text] of sheets) if (other !== name) assert.ok(!used.test(text), `${property} of scenery/${name}.css in scenery/${other}.css`);
    }
  }
});

test('index.html loads the shared sheet, asks early for the first place\'s, and shows no place before its sheet', () => {
  const html = read('index.html');
  assert.match(html, /<link rel="stylesheet" href="\/scenery\.css">/);
  assert.doesNotMatch(html, /href="\/scenery\//);
  assert.doesNotMatch(html, /class="set on"/);
  // The sheet asked for early is that of a place scenery.js knows.
  assert.deepEqual(html.match(/const places = '([^']*)'/)[1].split(' '), PLACES);
});
