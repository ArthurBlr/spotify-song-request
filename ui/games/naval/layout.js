// @ts-check
// The layouts a player of « Bataille navale » is offered: a fleet laid at
// random, a new one at each « Mélanger ». Drawn here, by the page, so that the
// rules (lib/games/naval.js) hold no chance; they check whatever is sent.

import { COLUMNS, FLEET, ROWS, squaresOf } from '../../../lib/games/naval.js';

/** @typedef {import('../../../lib/games/naval.js').Placed} Placed */

/**
 * A fleet laid at random: the ships of FLEET, the longest first, each where
 * it fits, straight and over none of the others. `random` gives a number in
 * [0, 1), Math.random unless a test gives its own.
 * @returns {Placed[]}
 */
export function randomFleet(random = Math.random) {
  const pick = (count) => Math.floor(random() * count);
  for (;;) {
    const taken = new Set();
    /** @type {Placed[]} */
    const fleet = [];
    for (const length of FLEET) {
      // Every place where this ship fits, then one of them: no endless search on a crowded grid.
      const fits = [];
      for (const across of [true, false]) {
        for (let row = 0; row < ROWS; row += 1) {
          for (let col = 0; col < COLUMNS; col += 1) {
            const squares = squaresOf({ col, row, length, across });
            if (squares?.every((square) => !taken.has(square))) fits.push({ col, row, length, across, squares });
          }
        }
      }
      // A grid of 8 by 8 always has room for these five; the loop starts over if it ever had not.
      if (!fits.length) break;
      const { squares, ...ship } = fits[pick(fits.length)];
      for (const square of squares) taken.add(square);
      fleet.push(ship);
    }
    if (fleet.length === FLEET.length) return fleet;
  }
}
