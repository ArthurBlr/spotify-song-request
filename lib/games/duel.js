// @ts-check
// « Duel »: two people, a grid of 6 columns by 6 rows. Each in turn puts one
// token on any free square; the first to align 4 of theirs, in a row, a
// column or a diagonal, wins. A full grid without a line is a draw. Seat 0,
// who opened the challenge, plays first. The rules only: lib/games/base.js
// says what a game module is.

import { GameError } from './base.js';

export const name = 'duel';
export const title = 'Duel';
export const about = 'À deux, chacun son tour : le premier qui aligne 4 jetons sur la grille gagne.';
export const launch = 'Lancer un duel';
export const dare = 'en duel';
export const seats = 2;
export const moveMs = 45_000;

const COLUMNS = 6;
const ROWS = 6;
const ALIGN = 4;
// Right, down, and the two diagonals: each line is looked for both ways from a square.
const DIRECTIONS = [
  [1, 0],
  [0, 1],
  [1, 1],
  [1, -1],
];

/**
 * @typedef {object} DuelState
 * @property {(number | null)[]} cells the seat whose token is on each square, row by row from the top left; null when free
 * @property {number} turn the seat whose move it is
 * @property {number | null} last the square played last
 * @property {number | null} winner the seat that aligned 4
 * @property {number[]} line the squares of the winning line, or lines: all that align, 4 or more
 */

/** @returns {DuelState} */
export function start() {
  return { cells: Array(COLUMNS * ROWS).fill(null), turn: 0, last: null, winner: null, line: [] };
}

/** @param {DuelState} state */
export function outcome(state) {
  if (state.winner !== null) return { winner: state.winner, line: state.line };
  if (state.cells.every((cell) => cell !== null)) return { winner: null, line: [] };
  return null;
}

/** @param {DuelState} state */
export function turn(state) {
  return outcome(state) ? null : state.turn;
}

/** The squares of `seat` that align with square `at` in a line of 4 or more, `at` included; [] when there is none. */
function linesThrough(cells, at, seat) {
  const col = at % COLUMNS;
  const row = Math.floor(at / COLUMNS);
  const lit = new Set();
  for (const [dx, dy] of DIRECTIONS) {
    const run = [at];
    for (const way of [1, -1]) {
      for (let x = col + dx * way, y = row + dy * way; x >= 0 && x < COLUMNS && y >= 0 && y < ROWS; x += dx * way, y += dy * way) {
        if (cells[y * COLUMNS + x] !== seat) break;
        run.push(y * COLUMNS + x);
      }
    }
    if (run.length >= ALIGN) for (const square of run) lit.add(square);
  }
  return [...lit].sort((a, b) => a - b);
}

/**
 * `seat` puts a token on the square at column `col` and row `row`, both
 * counted from 0 at the top left.
 * @param {DuelState} state
 * @param {number} seat
 * @param {unknown} move { col, row }
 * @returns {DuelState}
 */
export function move(state, seat, move) {
  if (outcome(state)) throw new GameError('game_over', 'La partie est finie.');
  if (seat !== state.turn) throw new GameError('not_your_turn', 'Ce n’est pas ton tour.');
  const { col, row } = /** @type {any} */ (move ?? {});
  if (!Number.isInteger(col) || !Number.isInteger(row) || col < 0 || col >= COLUMNS || row < 0 || row >= ROWS) {
    throw new GameError('bad_move', 'Coup invalide.');
  }
  const at = row * COLUMNS + col;
  if (state.cells[at] !== null) throw new GameError('taken', 'Cette case est déjà prise.');
  const cells = state.cells.with(at, seat);
  const line = linesThrough(cells, at, seat);
  return { cells, turn: 1 - seat, last: at, winner: line.length ? seat : null, line };
}

/**
 * What the page draws: the whole grid, which hides nothing, the same for the
 * players and for those who watch.
 * @param {DuelState} state
 */
export function view(state) {
  return { columns: COLUMNS, rows: ROWS, cells: state.cells, last: state.last, line: state.line };
}
