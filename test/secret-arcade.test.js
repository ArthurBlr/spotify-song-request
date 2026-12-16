// The games of the cabinet of the back room (lib/secret/arcade/): their rules
// alone, moved on by hand, with the chance and the time handed in.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import * as blocks from '../lib/secret/arcade/blocks.js';
import * as bricks from '../lib/secret/arcade/bricks.js';
import * as duel from '../lib/secret/arcade/duel.js';
import { CABINET } from '../lib/secret/arcade/index.js';

const none = new Set();
const half = () => 0.5;

test('the cabinet lists its games, each with a name, a title and a hint', () => {
  assert.deepEqual(
    CABINET.map(({ name, title }) => [name, title]),
    [
      ['bricks', 'Casse-briques'],
      ['blocks', 'Chute de blocs'],
      ['duel', 'Duel de raquettes'],
    ],
  );
  for (const game of CABINET) for (const part of ['start', 'press', 'step', 'outcome', 'hint']) assert.ok(game[part], `${game.name} has ${part}`);
});

test('a ball sent off the paddle and missed costs a life, and the third ends the game', () => {
  let s = bricks.start();
  const before = s;
  s = bricks.step(s, 0.01, new Set(['right']));
  assert.equal(before.paddle.x, 98, 'the state given is left as it was');
  assert.ok(s.paddle.x > before.paddle.x);
  assert.equal(s.ball.x, s.paddle.x + s.paddle.w / 2, 'the ball waits on the paddle');
  for (let life = 3; life > 0; life -= 1) {
    s = bricks.press(s, 'fire', half);
    assert.equal(s.stuck, false);
    // Straight down, past the paddle.
    s = { ...s, ball: { ...s.ball, x: 5, y: 300, vx: 0, vy: 300 } };
    while (s.lives === life && !s.over) s = bricks.step(s, 1 / 120, none);
  }
  assert.equal(s.over, true);
  assert.deepEqual(bricks.outcome(s), { score: 0 });
  assert.equal(bricks.outcome(bricks.press(s, 'fire', half)), null);
});

test('a brick hit gives its points and sends the ball back', () => {
  const s = bricks.press(bricks.start(), 'fire', half);
  const lowest = s.wall.at(-1);
  if (!lowest) throw new Error('a wall');
  const hit = bricks.step({ ...s, ball: { x: lowest.x + 13, y: lowest.y + 12, vx: 0, vy: -200, r: 3 } }, 1 / 120, none);
  assert.equal(hit.wall.at(-1)?.alive, false);
  assert.equal(hit.score, 10);
  assert.ok(hit.ball.vy > 0);
  assert.equal(s.wall.at(-1)?.alive, true);
});

test('blocks dropped fill the well until the next one cannot come in', () => {
  let s = blocks.start(half);
  const first = s;
  s = blocks.press(s, 'fire', half);
  assert.equal(first.grid.flat().filter((kind) => kind !== null).length, 0, 'the state given is left as it was');
  assert.equal(s.grid.flat().filter((kind) => kind !== null).length, 4);
  assert.equal(s.score, 2 * 19, 'two points a row dropped');
  while (!s.over) s = blocks.press(s, 'fire', half);
  assert.deepEqual(blocks.outcome(s), { score: s.score });
  assert.equal(blocks.press(s, 'left', half), s);
  assert.equal(blocks.outcome(blocks.press(s, 'fire', half)), null);
});

test('a full line goes, and pays', () => {
  const s = blocks.start(() => 0);
  const grid = s.grid.map((row, r) => (r === blocks.ROWS - 1 ? row.map((_, c) => (c < 3 || c > 6 ? 0 : null)) : row));
  // A bar of four, dropped into the gap of the last line.
  const done = blocks.press({ ...s, grid }, 'fire', () => 0);
  assert.equal(done.lines, 1);
  assert.equal(done.score, 2 * 20 + 100, 'twenty rows dropped, and the line');
  assert.ok(done.grid.at(-1)?.every((kind) => kind === null));
  assert.equal(done.flashFor, 0.15);
});

test('the paddles serve, the cabinet follows, and seven points end the game', () => {
  let s = duel.start(half);
  assert.equal(s.wait, 0.8);
  s = duel.step(s, 0.9, none, half, 0);
  assert.ok(s.wait < 0);
  let points = 0;
  while (!s.over) {
    // Past the cabinet each time.
    s = duel.step({ ...s, ball: { ...s.ball, y: -10, vy: -100 }, wait: 0 }, 1 / 120, none, half, 0);
    points += 1;
  }
  assert.equal(points, 7);
  assert.equal(s.won, true);
  assert.deepEqual(duel.outcome(s), { score: 14 });
  assert.equal(duel.outcome(duel.press(s, 'fire', half)), null);
});
