// @ts-check
// « Bataille navale »: two people, a grid of 8 columns by 8 rows each, and a
// fleet of five ships of 4, 3, 3, 2 and 2 squares, laid straight, side by side
// if one likes but never one over another. Each player's first move is their
// whole fleet: seat 0, who opened the game, places first, then seat 1, then
// seat 0 shoots first. A shot names a square of the other's grid not shot
// before: a hit plays again, a miss passes the turn. A ship hit on every one
// of its squares is sunk; whoever sinks the other's whole fleet wins, and
// there is no draw. The rules only: lib/games/base.js says what a game module
// is. The layouts a player picks from are drawn by the page
// (ui/games/naval/layout.js): chance stays out of here, and every fleet the
// page sends is checked again.

import { GameError } from './base.js';

export const name = 'naval';
export const title = 'Bataille navale';
export const about = 'À deux : chacun cache sa flotte sur une grille de 8 sur 8, puis tire à son tour chez l’autre. Le premier qui coule tout gagne.';
export const launch = 'Lancer une bataille';
export const dare = 'à la bataille navale';
export const seats = 2;
// One time for both kinds of move. Placing is the longest: read the layout drawn, shuffle a
// few times, confirm; a minute is enough for that, and a shot is often much quicker, so
// those who watch never wait long.
export const moveMs = 60_000;

export const COLUMNS = 8;
export const ROWS = 8;
/** The lengths of the ships of a fleet, the longest first. */
export const FLEET = [4, 3, 3, 2, 2];

/**
 * A ship as a page sends it: the square of its bow, at column `col` and row
 * `row` counted from 0 at the top left, its `length`, and which way it lies
 * from there: to the right when `across`, down otherwise.
 * @typedef {{ col: number, row: number, length: number, across: boolean }} Placed
 */

/**
 * @typedef {object} Shot
 * @property {number} seat who fired
 * @property {number} at the square aimed at, in the other's grid: row * 8 + col
 * @property {boolean} hit whether it hit a ship
 * @property {number[]} sunk the squares of the ship it sank, [] when it sank none
 */

/**
 * @typedef {object} NavalState
 * @property {(number[][] | null)[]} fleets the ships of each seat, each the list of its squares from its bow; null until placed
 * @property {number[][]} shots the squares each seat has fired at in the other's grid, in the order fired
 * @property {number} turn the seat whose move it is
 * @property {Shot | null} last the shot fired last
 * @property {number | null} winner the seat that sank the whole fleet of the other
 */

/**
 * The waters of one seat, as one reader may see them.
 * @typedef {object} Waters
 * @property {('hit' | 'miss' | null)[]} shots what each square received, row by row from the top left: null when it was never shot
 * @property {number[][]} sunk the squares of each ship sunk there, in the order they sank
 * @property {number[][] | null} ships every ship of that fleet, afloat or not: only for its owner, and for everyone once the game is over
 */

/**
 * What `view` gives the page.
 * @typedef {object} NavalView
 * @property {number} columns
 * @property {number} rows
 * @property {number[]} fleet the lengths of the ships of a fleet
 * @property {boolean[]} placed whether each seat has placed its fleet
 * @property {Waters[]} waters the grid of each seat, by seat
 * @property {Shot | null} last the shot fired last
 * @property {number[]} line what the page lights up once the game is won: the ship that sank last
 */

/** @returns {NavalState} */
export function start() {
  return { fleets: [null, null], shots: [[], []], turn: 0, last: null, winner: null };
}

/**
 * The winner, and for `line` the squares of the ship whose sinking won, in the
 * grid of the one who lost (row * 8 + col): the page lights them up.
 * @param {NavalState} state
 */
export function outcome(state) {
  if (state.winner === null) return null;
  return { winner: state.winner, line: state.last?.sunk ?? [] };
}

/** @param {NavalState} state */
export function turn(state) {
  return outcome(state) ? null : state.turn;
}

/**
 * The squares of a ship laid as `ship` says, or null when it leaves the grid.
 * @param {Placed} ship
 */
export function squaresOf({ col, row, length, across }) {
  const squares = [];
  for (let i = 0; i < length; i += 1) {
    const x = across ? col + i : col;
    const y = across ? row : row + i;
    if (x < 0 || x >= COLUMNS || y < 0 || y >= ROWS) return null;
    squares.push(y * COLUMNS + x);
  }
  return squares;
}

/**
 * The squares of every ship of `fleet`, once it is checked: the right ships,
 * straight, inside the grid, and none over another. Throws a GameError
 * 'bad_fleet' otherwise.
 * @param {unknown} fleet
 * @returns {number[][]}
 */
export function fleetOf(fleet) {
  const wrong = (message) => new GameError('bad_fleet', message);
  if (!Array.isArray(fleet)) throw wrong('Flotte invalide.');
  const ships = fleet.map((ship) => {
    const { col, row, length, across } = /** @type {any} */ (ship ?? {});
    if (![col, row, length].every(Number.isInteger) || typeof across !== 'boolean') throw wrong('Navire invalide.');
    return { col, row, length, across };
  });
  const lengths = ships.map((ship) => ship.length).sort((a, b) => b - a);
  if (lengths.join() !== FLEET.join()) throw wrong(`Il faut ${FLEET.length} navires, de ${FLEET.join(', ').replace(/, (\d+)$/, ' et $1')} cases.`);
  const taken = new Set();
  return ships.map((ship) => {
    const squares = squaresOf(ship);
    if (!squares) throw wrong('Un navire dépasse de la grille.');
    for (const square of squares) {
      if (taken.has(square)) throw wrong('Deux navires se chevauchent.');
      taken.add(square);
    }
    return squares;
  });
}

/**
 * `seat` plays: their first move is their whole fleet, { fleet: [Placed, …] },
 * then each move is a shot at the square at column `col` and row `row` of the
 * other's grid, { col, row }.
 * @param {NavalState} state
 * @param {number} seat
 * @param {unknown} move
 * @returns {NavalState}
 */
export function move(state, seat, move) {
  if (outcome(state)) throw new GameError('game_over', 'La partie est finie.');
  if (seat !== state.turn) throw new GameError('not_your_turn', 'Ce n’est pas ton tour.');
  const given = /** @type {any} */ (move ?? {});
  if (state.fleets[seat] === null) {
    if (given.fleet === undefined) throw new GameError('bad_move', 'Place d’abord ta flotte.');
    const fleets = state.fleets.with(seat, fleetOf(given.fleet));
    return { ...state, fleets, turn: 1 - seat };
  }
  const { col, row } = given;
  if (!Number.isInteger(col) || !Number.isInteger(row) || col < 0 || col >= COLUMNS || row < 0 || row >= ROWS) {
    throw new GameError('bad_move', 'Tir invalide.');
  }
  const at = row * COLUMNS + col;
  if (state.shots[seat].includes(at)) throw new GameError('already_shot', 'Tu as déjà tiré sur cette case.');
  const fired = [...state.shots[seat], at];
  const target = /** @type {number[][]} */ (state.fleets[1 - seat]);
  const ship = target.find((squares) => squares.includes(at));
  const sunk = ship?.every((square) => fired.includes(square)) ? ship : [];
  const won = target.every((squares) => squares.every((square) => fired.includes(square)));
  return {
    ...state,
    shots: state.shots.with(seat, fired),
    turn: ship ? seat : 1 - seat,
    last: { seat, at, hit: Boolean(ship), sunk },
    winner: won ? seat : null,
  };
}

/**
 * The grid of `owner` as `reader` may see it: the shots it received, hit or
 * missed, and the ships sunk there; its ships afloat only for its owner, or
 * for everyone once `open`.
 * @param {NavalState} state
 * @param {number} owner
 * @param {number | null} reader
 * @param {boolean} open
 * @returns {Waters}
 */
function watersOf(state, owner, reader, open) {
  const ships = state.fleets[owner] ?? [];
  const fired = state.shots[1 - owner];
  const shots = Array(COLUMNS * ROWS).fill(null);
  for (const at of fired) shots[at] = ships.some((squares) => squares.includes(at)) ? 'hit' : 'miss';
  // In the order they sank: the order of the shot that finished each.
  const sunk = ships
    .filter((squares) => squares.every((square) => fired.includes(square)))
    .sort((a, b) => Math.max(...a.map((square) => fired.indexOf(square))) - Math.max(...b.map((square) => fired.indexOf(square))));
  return { shots, sunk, ships: open || reader === owner ? ships : null };
}

/**
 * What `seat` may see: their own fleet whole, and of the other's grid only
 * the shots and the ships sunk. Someone who watches (null) sees both grids
 * that way. Once the game is over, its own way or at the table (`over`: time
 * ran out, someone gave up), every ship is shown to everyone.
 * @param {NavalState} state
 * @param {number | null} seat
 * @param {boolean} [over]
 * @returns {NavalView}
 */
export function view(state, seat, over = false) {
  const open = over || state.winner !== null;
  return {
    columns: COLUMNS,
    rows: ROWS,
    fleet: FLEET,
    placed: state.fleets.map((fleet) => fleet !== null),
    waters: [0, 1].map((owner) => watersOf(state, owner, seat, open)),
    last: state.last,
    line: outcome(state)?.line ?? [],
  };
}
