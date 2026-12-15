// @ts-check
// « Chute de blocs », a game of the cabinet as ../base.js says: blocks fall,
// and a full line goes. Over once one cannot come in at the top.

export const name = 'blocks';
export const title = 'Chute de blocs';
export const hint = '← → pour déplacer, ↑ pour tourner, ↓ pour accélérer, espace pour lâcher.';

export const SHAPES = [
  [[1, 1, 1, 1]],
  [
    [1, 1],
    [1, 1],
  ],
  [
    [0, 1, 0],
    [1, 1, 1],
  ],
  [
    [1, 0, 0],
    [1, 1, 1],
  ],
  [
    [0, 0, 1],
    [1, 1, 1],
  ],
  [
    [0, 1, 1],
    [1, 1, 0],
  ],
  [
    [1, 1, 0],
    [0, 1, 1],
  ],
];

export const COLS = 10;
export const ROWS = 20;

/**
 * @typedef {{ cells: number[][], kind: number, x: number, y: number }} Piece
 * @typedef {object} Blocks
 * @property {(number | null)[][]} grid the kind of the block on each square, row by row from the top
 * @property {Piece | null} piece the one falling
 * @property {Piece | null} next
 * @property {number} score
 * @property {number} lines
 * @property {number} fall the seconds since it last fell one row
 * @property {boolean} over
 * @property {number[]} flash the rows that just went
 * @property {number} flashFor how long they still flash, in seconds
 */

const newGrid = () => Array.from({ length: ROWS }, () => Array(COLS).fill(null));

/** @returns {Piece} */
function randomPiece(random) {
  const kind = Math.floor(random() * SHAPES.length);
  return { cells: SHAPES[kind].map((row) => [...row]), kind, x: 0, y: 0 };
}

/** Whether `cells` fit in `grid` at `x`, `y`: inside its sides and bottom, on free squares. */
export const fits = (grid, cells, x, y) =>
  cells.every((row, r) => row.every((on, c) => !on || (x + c >= 0 && x + c < COLS && y + r < ROWS && (y + r < 0 || grid[y + r][x + c] === null))));

const rotate = (cells) => cells[0].map((_, c) => cells.map((row) => row[c]).reverse());

/** The next piece comes in at the top: the game is over when it cannot. */
function spawn(/** @type {Blocks} */ s, random) {
  const piece = s.next ?? randomPiece(random);
  const next = randomPiece(random);
  const at = { ...piece, x: Math.floor((COLS - piece.cells[0].length) / 2), y: -1 };
  return { ...s, piece: at, next, over: s.over || !fits(s.grid, at.cells, at.x, at.y) };
}

/** @returns {Blocks} */
export function start(random) {
  return spawn({ grid: newGrid(), piece: null, next: null, score: 0, lines: 0, fall: 0, over: false, flash: [], flashFor: 0 }, random);
}

export const level = (/** @type {Blocks} */ s) => Math.floor(s.lines / 10) + 1;
const interval = (/** @type {Blocks} */ s) => Math.max(0.08, 0.7 - (level(s) - 1) * 0.06);

/** The piece stays where it is: the full lines go, and the next one comes. */
function lock(/** @type {Blocks} */ s, random) {
  const { cells, x, y, kind } = /** @type {Piece} */ (s.piece);
  const grid = s.grid.map((row) => [...row]);
  cells.forEach((row, r) => {
    row.forEach((on, c) => {
      if (on && y + r >= 0) grid[y + r][x + c] = kind;
    });
  });
  if (cells.some((row, r) => row.some((on) => on && y + r < 0))) return { ...s, grid, over: true };
  const full = grid.map((row, r) => (row.every((one) => one !== null) ? r : -1)).filter((r) => r >= 0);
  let next = { ...s, grid };
  if (full.length) {
    const kept = grid.filter((_, r) => !full.includes(r));
    while (kept.length < ROWS) kept.unshift(Array(COLS).fill(null));
    const lines = s.lines + full.length;
    next = { ...next, grid: kept, lines, score: s.score + [0, 100, 300, 500, 800][full.length] * level({ ...s, lines }), flash: full, flashFor: 0.15 };
  }
  return spawn(next, random);
}

/** The piece moved by `dx`, `dy`, or null when it cannot go there. */
function moved(/** @type {Blocks} */ s, dx, dy) {
  const p = /** @type {Piece} */ (s.piece);
  if (!fits(s.grid, p.cells, p.x + dx, p.y + dy)) return null;
  return { ...s, piece: { ...p, x: p.x + dx, y: p.y + dy } };
}

/** @returns {Blocks} */
export function press(/** @type {Blocks} */ s, action, random) {
  if (s.over) return action === 'fire' ? start(random) : s;
  if (action === 'left') return moved(s, -1, 0) ?? s;
  if (action === 'right') return moved(s, 1, 0) ?? s;
  if (action === 'down') {
    const down = moved(s, 0, 1);
    return { ...(down ? { ...down, score: down.score + 1 } : lock(s, random)), fall: 0 };
  }
  if (action === 'up') {
    const p = /** @type {Piece} */ (s.piece);
    const turned = rotate(p.cells);
    // Against a wall, it moves aside to turn if it can.
    for (const dx of [0, -1, 1, -2, 2]) {
      if (fits(s.grid, turned, p.x + dx, p.y)) return { ...s, piece: { ...p, cells: turned, x: p.x + dx } };
    }
    return s;
  }
  if (action === 'fire') {
    let dropped = 0;
    let down = s;
    for (let further = moved(down, 0, 1); further; further = moved(down, 0, 1)) {
      down = further;
      dropped += 1;
    }
    return { ...lock({ ...down, score: down.score + dropped * 2 }, random), fall: 0 };
  }
  return s;
}

/** @returns {Blocks} */
export function step(/** @type {Blocks} */ s, dt, _held, random) {
  if (s.over) return s;
  const next = { ...s, flashFor: Math.max(0, s.flashFor - dt), fall: s.fall + dt };
  if (next.fall < interval(next)) return next;
  next.fall = 0;
  return moved(next, 0, 1) ?? lock(next, random);
}

export const outcome = (/** @type {Blocks} */ s) => (s.over ? { score: s.score } : null);
