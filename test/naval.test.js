// The rules of « Bataille navale » (lib/games/naval.js): pure functions,
// played here move by move, and what each one may see of them. Then the
// layouts the page draws (ui/games/naval/layout.js), which the rules must take.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { GameError } from '../lib/games/base.js';
import * as naval from '../lib/games/naval.js';
import { randomFleet } from '../ui/games/naval/layout.js';

/** The square at column `col`, row `row`. */
const at = (col, row) => row * 8 + col;

/** Whether `run` throws a GameError with `code`. */
function refused(run, code) {
  assert.throws(run, (err) => err instanceof GameError && err.code === code && typeof err.message === 'string' && err.message.length > 0);
}

const ship = (col, row, length, across = true) => ({ col, row, length, across });

// Ana (seat 0): every ship along a row, from the left, on rows 0, 2, 4, 6 and 7.
const ANA = [ship(0, 0, 4), ship(0, 2, 3), ship(0, 4, 3), ship(0, 6, 2), ship(6, 7, 2)];
// The same 4 and first 3, and the three others elsewhere: what Ana's opponent may not tell apart from ANA.
const ANA_ELSEWHERE = [ship(0, 0, 4), ship(0, 2, 3), ship(7, 0, 3, false), ship(5, 4, 2, false), ship(3, 7, 2)];
// Bob (seat 1): every ship down a column, from the top, on columns 1, 3, 5, 7 and 6.
const BOB = [ship(1, 0, 4, false), ship(3, 0, 3, false), ship(5, 0, 3, false), ship(7, 0, 2, false), ship(6, 6, 2, false)];

/** A game where both fleets are placed: Ana's `ana`, Bob's `bob`, Ana to shoot. */
function placed(ana = ANA, bob = BOB) {
  const first = naval.move(naval.start(), 0, { fleet: ana });
  return naval.move(first, 1, { fleet: bob });
}

/** Fires `shots`, [col, row] each, in turn as the rules say: whoever's turn it is fires the next. */
function fired(state, shots) {
  return shots.reduce((now, [col, row]) => naval.move(now, now.turn, { col, row }), state);
}

/** Every square of `fleet`. */
const squaresOf = (fleet) => fleet.flatMap((one) => /** @type {number[]} */ (naval.squaresOf(one)));

// --- Placing -------------------------------------------------------------------------------

test('a new game: two empty grids of 8 by 8, seat 0 places first, then seat 1, then seat 0 shoots', () => {
  assert.equal(naval.name, 'naval');
  assert.equal(naval.title, 'Bataille navale');
  assert.equal(naval.seats, 2);
  assert.equal(naval.moveMs, 60_000);
  const state = naval.start();
  assert.equal(naval.turn(state), 0);
  assert.equal(naval.outcome(state), null);
  const view = naval.view(state, 0);
  assert.deepEqual([view.columns, view.rows, view.fleet, view.placed, view.last, view.line], [8, 8, [4, 3, 3, 2, 2], [false, false], null, []]);
  assert.deepEqual(view.waters[0], { shots: Array(64).fill(null), sunk: [], ships: [] });
  assert.deepEqual(view.waters[1], { shots: Array(64).fill(null), sunk: [], ships: null });

  const first = naval.move(state, 0, { fleet: ANA });
  assert.equal(naval.turn(first), 1);
  assert.deepEqual(naval.view(first, 1).placed, [true, false]);
  // The state given is left as it was.
  assert.deepEqual(state.fleets, [null, null]);
  const both = naval.move(first, 1, { fleet: BOB });
  assert.equal(naval.turn(both), 0);
  assert.deepEqual(both.fleets[0], [[0, 1, 2, 3], [16, 17, 18], [32, 33, 34], [48, 49], [62, 63]]);
  assert.deepEqual(both.fleets[1][0], [at(1, 0), at(1, 1), at(1, 2), at(1, 3)]);
});

test('a fleet is the right ships, straight, inside the grid, and none over another: anything else is refused', () => {
  const state = naval.start();
  // Ships may touch, side by side or end to end.
  const touching = [ship(0, 0, 4), ship(4, 0, 3), ship(0, 1, 3), ship(3, 1, 2), ship(5, 1, 2)];
  assert.equal(naval.turn(naval.move(state, 0, { fleet: touching })), 1);
  const wrong = [
    'not a fleet',
    {},
    ANA.slice(1),
    [...ANA, ship(0, 5, 2)],
    [ship(0, 0, 5), ...ANA.slice(1)],
    [ship(0, 0, 3), ...ANA.slice(1)],
    [{ ...ANA[0], across: 'yes' }, ...ANA.slice(1)],
    [{ ...ANA[0], col: 0.5 }, ...ANA.slice(1)],
    [{ ...ANA[0], col: '0' }, ...ANA.slice(1)],
    [null, ...ANA.slice(1)],
    // Off the grid: to the right, below, above.
    [ship(5, 0, 4), ...ANA.slice(1)],
    [ship(0, 5, 4, false), ...ANA.slice(1)],
    [ship(0, -1, 4), ...ANA.slice(1)],
    // Over another, crossing or along.
    [ship(1, 0, 4, false), ...ANA.slice(1)],
    [ship(0, 2, 4), ...ANA.slice(1)],
  ];
  for (const fleet of wrong) refused(() => naval.move(state, 0, { fleet }), 'bad_fleet');
  assert.throws(() => naval.move(state, 0, { fleet: [ship(0, 0, 4), ship(1, 0, 3, false), ...ANA.slice(2)] }), { message: 'Deux navires se chevauchent.' });
  assert.throws(() => naval.move(state, 0, { fleet: [ship(6, 0, 4), ...ANA.slice(1)] }), { message: 'Un navire dépasse de la grille.' });
  assert.throws(() => naval.move(state, 0, { fleet: ANA.slice(1) }), { message: 'Il faut 5 navires, de 4, 3, 3, 2 et 2 cases.' });
});

test('placing out of turn, a shot before placing, or a fleet once placed is refused, and changes nothing', () => {
  const state = naval.start();
  refused(() => naval.move(state, 1, { fleet: BOB }), 'not_your_turn');
  for (const move of [{ col: 0, row: 0 }, null, 'a1', []]) refused(() => naval.move(state, 0, move), 'bad_move');
  const first = naval.move(state, 0, { fleet: ANA });
  const before = structuredClone(first);
  refused(() => naval.move(first, 0, { fleet: ANA }), 'not_your_turn');
  refused(() => naval.move(first, 1, { col: 0, row: 0 }), 'bad_move');
  const both = naval.move(first, 1, { fleet: BOB });
  refused(() => naval.move(both, 0, { fleet: ANA }), 'bad_move');
  assert.deepEqual(first, before);
});

// --- Shooting ------------------------------------------------------------------------------

test('a miss passes the turn, a hit plays again', () => {
  const state = placed();
  // Bob has nothing on column 0.
  const missed = naval.move(state, 0, { col: 0, row: 0 });
  assert.equal(naval.turn(missed), 1);
  assert.deepEqual(missed.last, { seat: 0, at: 0, hit: false, sunk: [] });
  // Ana has her 4 along row 0.
  const hit = naval.move(missed, 1, { col: 2, row: 0 });
  assert.equal(naval.turn(hit), 1);
  assert.deepEqual(hit.last, { seat: 1, at: 2, hit: true, sunk: [] });
  const again = naval.move(hit, 1, { col: 7, row: 5 });
  assert.equal(naval.turn(again), 0);
  const view = naval.view(again, null);
  assert.equal(view.waters[0].shots[at(2, 0)], 'hit');
  assert.equal(view.waters[0].shots[at(7, 5)], 'miss');
  assert.equal(view.waters[1].shots[at(0, 0)], 'miss');
  assert.equal(view.waters[0].shots.filter(Boolean).length, 2);
});

test('a ship hit on every square is sunk, and shown sunk to everyone', () => {
  // Ana sinks Bob's 2 down column 7.
  const state = fired(placed(), [[7, 0], [7, 1]]);
  assert.deepEqual(state.last, { seat: 0, at: at(7, 1), hit: true, sunk: [at(7, 0), at(7, 1)] });
  assert.equal(naval.turn(state), 0);
  for (const seat of [0, 1, null]) assert.deepEqual(naval.view(state, seat).waters[1].sunk, [[at(7, 0), at(7, 1)]]);
  assert.equal(naval.outcome(state), null);
});

test('sinking the whole fleet of the other wins: the last ship sunk is what the page lights up', () => {
  // Ana misses once; Bob then sinks every ship of hers without missing, the 2 of row 7 last.
  const all = squaresOf(ANA);
  const state = fired(placed(), [[0, 0], ...all.map((square) => [square % 8, Math.floor(square / 8)])]);
  assert.deepEqual(naval.outcome(state), { winner: 1, line: [at(6, 7), at(7, 7)] });
  assert.equal(naval.turn(state), null);
  assert.deepEqual(naval.view(state, null).line, [at(6, 7), at(7, 7)]);
  assert.equal(naval.view(state, null).waters[0].sunk.length, 5);
  refused(() => naval.move(state, 1, { col: 0, row: 1 }), 'game_over');
  refused(() => naval.move(state, 0, { col: 0, row: 1 }), 'game_over');
});

test('a square shot before, a shot out of turn, off the grid or not a shot at all is refused, and changes nothing', () => {
  const state = fired(placed(), [[0, 0], [7, 5]]);
  assert.equal(naval.turn(state), 0);
  const before = structuredClone(state);
  refused(() => naval.move(state, 1, { col: 1, row: 1 }), 'not_your_turn');
  refused(() => naval.move(state, 0, { col: 0, row: 0 }), 'already_shot');
  // The same square of the other grid is still free for Bob: each seat has its own shots.
  for (const move of [{ col: 8, row: 0 }, { col: 0, row: -1 }, { col: 1.5, row: 0 }, { col: '1', row: 0 }, {}, null, 'a1', [1, 2]]) {
    refused(() => naval.move(state, 0, move), 'bad_move');
  }
  assert.deepEqual(state, before);
});

// --- What each one sees --------------------------------------------------------------------

test('a player sees their own fleet and the shots received; of the other, their own shots and the ships sunk', () => {
  // Ana misses, Bob hits Ana's 4 and sinks it, hits her first 3 once, then misses.
  const state = fired(placed(), [[0, 0], [0, 0], [1, 0], [2, 0], [3, 0], [0, 2], [6, 3]]);
  assert.equal(naval.turn(state), 0);
  const ana = naval.view(state, 0);
  assert.deepEqual(ana.waters[0].ships, state.fleets[0]);
  assert.deepEqual(ana.waters[0].sunk, [[0, 1, 2, 3]]);
  assert.equal(ana.waters[0].shots[at(0, 2)], 'hit');
  assert.equal(ana.waters[0].shots[at(6, 3)], 'miss');
  assert.equal(ana.waters[1].ships, null);
  assert.deepEqual(ana.waters[1].shots.flatMap((shot, square) => (shot ? [[square, shot]] : [])), [[0, 'miss']]);
  const bob = naval.view(state, 1);
  assert.equal(bob.waters[0].ships, null);
  assert.deepEqual(bob.waters[1].ships, state.fleets[1]);
  const watcher = naval.view(state, null);
  assert.equal(watcher.waters[0].ships, null);
  assert.equal(watcher.waters[1].ships, null);
});

test('what the opponent and the public are given holds no square of a ship afloat: it is the same wherever those ships are', () => {
  // The same shots on two fleets of Ana's that differ only by the ships nobody has hit:
  // a sunk 4, a 3 hit once, misses on squares that are water in both.
  const shots = [[0, 0], [0, 0], [1, 0], [2, 0], [3, 0], [0, 2], [5, 6], [6, 3]];
  const here = fired(placed(ANA), shots);
  const there = fired(placed(ANA_ELSEWHERE), shots);
  assert.notDeepEqual(here.fleets[0], there.fleets[0]);
  for (const seat of [1, null]) {
    assert.equal(JSON.stringify(naval.view(here, seat)), JSON.stringify(naval.view(there, seat)), `seen by ${seat}`);
  }
  // Ana's own page tells them apart, as it shows her fleet.
  assert.notEqual(JSON.stringify(naval.view(here, 0)), JSON.stringify(naval.view(there, 0)));

  // And in so many words: no square of a ship afloat and not hit is anywhere in what Bob and the public get.
  const hidden = squaresOf(ANA).filter((square) => !here.shots[1].includes(square));
  for (const seat of [1, null]) {
    const seen = naval.view(here, seat).waters[0];
    assert.equal(seen.ships, null);
    for (const square of hidden) {
      assert.equal(seen.shots[square], null);
      assert.ok(!seen.sunk.flat().includes(square));
    }
  }

  // Before a shot too, while Bob places: Ana's fleet is hers alone.
  const first = naval.move(naval.start(), 0, { fleet: ANA });
  const firstElsewhere = naval.move(naval.start(), 0, { fleet: ANA_ELSEWHERE });
  for (const seat of [1, null]) assert.equal(JSON.stringify(naval.view(first, seat)), JSON.stringify(naval.view(firstElsewhere, seat)));
});

test('once the game is over, its own way or at the table, every ship is shown to everyone', () => {
  const won = fired(placed(), [[0, 0], ...squaresOf(ANA).map((square) => [square % 8, Math.floor(square / 8)])]);
  for (const seat of [0, 1, null]) {
    assert.deepEqual(
      naval.view(won, seat).waters.map((waters) => waters.ships),
      won.fleets,
    );
  }
  // A game given up or lost on time is over at the table, not for its rules: the table says so.
  const going = fired(placed(), [[0, 0]]);
  assert.equal(naval.view(going, null).waters[0].ships, null);
  for (const seat of [0, 1, null]) assert.deepEqual(naval.view(going, seat, true).waters.map((waters) => waters.ships), going.fleets);
});

// --- The layouts of the page ---------------------------------------------------------------

test('every layout the page draws is a fleet the rules take, and they differ', () => {
  // A seeded generator: the same layouts at every run.
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const seen = new Set();
  for (let i = 0; i < 500; i += 1) {
    const fleet = randomFleet(random);
    assert.deepEqual(fleet.map((one) => one.length), [4, 3, 3, 2, 2]);
    assert.equal(naval.turn(naval.move(naval.start(), 0, { fleet })), 1);
    seen.add(JSON.stringify(fleet));
  }
  assert.ok(seen.size > 490, `${seen.size} different layouts out of 500`);
  // Math.random by default.
  assert.equal(naval.fleetOf(randomFleet()).length, 5);
});
