// The rules of « Duel » (lib/games/duel.js): pure functions, played here move by move.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { GameError } from '../lib/games/base.js';
import * as duel from '../lib/games/duel.js';

/** Plays `moves`, [col, row] each, the seats taking turns from seat 0. */
function played(moves, state = duel.start()) {
  return moves.reduce((now, [col, row]) => duel.move(now, now.turn, { col, row }), state);
}

/** The square at column `col`, row `row`. */
const at = (col, row) => row * 6 + col;

/** Whether `run` throws a GameError with `code`. */
function refused(run, code) {
  assert.throws(run, (err) => err instanceof GameError && err.code === code && typeof err.message === 'string' && err.message.length > 0);
}

test('a new duel is an empty grid of 6 by 6, and seat 0 plays first', () => {
  const state = duel.start();
  assert.equal(state.cells.length, 36);
  assert.ok(state.cells.every((cell) => cell === null));
  assert.equal(duel.turn(state), 0);
  assert.equal(duel.outcome(state), null);
  assert.deepEqual(duel.view(state), { columns: 6, rows: 6, cells: state.cells, last: null, line: [] });
  assert.equal(duel.seats, 2);
  assert.equal(duel.moveMs, 45_000);
  assert.equal(duel.title, 'Duel');
});

test('a token goes on any free square, and the turn passes; the state given is left as it was', () => {
  const start = duel.start();
  const next = duel.move(start, 0, { col: 5, row: 5 });
  assert.equal(next.cells[at(5, 5)], 0);
  assert.equal(next.last, at(5, 5));
  assert.equal(duel.turn(next), 1);
  assert.ok(start.cells.every((cell) => cell === null));
  assert.equal(start.turn, 0);
  // Anywhere: nothing falls, the top row is as good as the bottom one.
  const after = duel.move(next, 1, { col: 2, row: 0 });
  assert.equal(after.cells[at(2, 0)], 1);
  assert.equal(duel.turn(after), 0);
});

test('four in a row win', () => {
  // Seat 0 along row 3, seat 1 along row 0.
  const state = played([[0, 3], [0, 0], [1, 3], [1, 0], [2, 3], [2, 0], [3, 3]]);
  assert.deepEqual(duel.outcome(state), { winner: 0, line: [at(0, 3), at(1, 3), at(2, 3), at(3, 3)] });
  assert.equal(duel.turn(state), null);
});

test('four in a column win, for the second player too', () => {
  const state = played([[0, 0], [4, 1], [1, 0], [4, 2], [5, 5], [4, 3], [0, 5], [4, 4]]);
  assert.deepEqual(duel.outcome(state), { winner: 1, line: [at(4, 1), at(4, 2), at(4, 3), at(4, 4)] });
});

test('four on a diagonal win, both ways', () => {
  const down = played([[1, 1], [0, 5], [2, 2], [1, 5], [3, 3], [2, 5], [4, 4]]);
  assert.deepEqual(duel.outcome(down), { winner: 0, line: [at(1, 1), at(2, 2), at(3, 3), at(4, 4)] });
  const up = played([[0, 5], [5, 0], [1, 4], [5, 1], [2, 3], [5, 2], [3, 2]]);
  assert.deepEqual(duel.outcome(up), { winner: 0, line: [at(3, 2), at(2, 3), at(1, 4), at(0, 5)] });
});

test('the square that closes a gap wins, and a line of five is lit whole', () => {
  // Seat 0 has 0, 1, 3 and 4 of row 2: the middle square makes five.
  const state = played([[0, 2], [0, 0], [1, 2], [1, 0], [3, 2], [5, 0], [4, 2], [5, 5], [2, 2]]);
  assert.deepEqual(duel.outcome(state), { winner: 0, line: [at(0, 2), at(1, 2), at(2, 2), at(3, 2), at(4, 2)] });
  // Three are not enough.
  assert.equal(duel.outcome(played([[0, 2], [0, 0], [1, 2], [1, 0], [2, 2]])), null);
});

test('a full grid without a line is a draw', () => {
  // Rows AABBAA and BBAABB in turn: no four alike in any direction.
  const pattern = ['AABBAA', 'BBAABB', 'AABBAA', 'BBAABB', 'AABBAA', 'BBAABB'];
  const of = (letter) => pattern.flatMap((row, r) => [...row].flatMap((cell, c) => (cell === letter ? [[c, r]] : [])));
  const [first, second] = [of('A'), of('B')];
  const moves = first.flatMap((move, i) => [move, second[i]]);
  const state = played(moves.slice(0, -1));
  assert.equal(duel.outcome(state), null);
  const full = duel.move(state, 1, { col: moves[35][0], row: moves[35][1] });
  assert.deepEqual(duel.outcome(full), { winner: null, line: [] });
  assert.equal(duel.turn(full), null);
});

test('a move out of turn, on a taken square, off the grid or not a move at all is refused, and changes nothing', () => {
  const state = played([[2, 2]]);
  const before = structuredClone(state);
  refused(() => duel.move(state, 0, { col: 3, row: 3 }), 'not_your_turn');
  refused(() => duel.move(state, 1, { col: 2, row: 2 }), 'taken');
  for (const move of [{ col: 6, row: 0 }, { col: 0, row: -1 }, { col: 1.5, row: 0 }, { col: '1', row: 0 }, {}, null, 'a1', [1, 2]]) {
    refused(() => duel.move(state, 1, move), 'bad_move');
  }
  assert.deepEqual(state, before);
});

test('nothing more is played once the game is over', () => {
  const won = played([[0, 0], [0, 1], [1, 0], [1, 1], [2, 0], [2, 1], [3, 0]]);
  refused(() => duel.move(won, 1, { col: 5, row: 5 }), 'game_over');
  refused(() => duel.move(won, 0, { col: 5, row: 5 }), 'game_over');
});
