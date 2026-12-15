// @ts-check
// The games of the back room are games of the room as lib/games/base.js
// says, in their rules: modules of pure functions, with no clock, no network
// and no randomness of their own. They do not fit the table of the room,
// played in turn and won by a seat, so here are the two small contracts they
// keep beside it. The server keeps its state, its routes and its checks
// (lib/secret-table.js, lib/secret-roulette.js); the page draws each game
// with a component of its own (ui/secret/).
//
// A game of the house is played for chips against the house: blackjack.js,
// roulette.js. What it exports, beside the helpers of its rules:
//   name      its short name, a-z
//   title     its name on screen
//   start(…)                        -> the state of a new round
//   move(state, player, move, …)    -> the state after `player` played `move`: a new object, the one
//                                      given is left as it is. What chance decides comes from the
//                                      caller (a shoe, a pocket): nothing is drawn here. Throws a
//                                      GameError (lib/games/base.js) when the move is not allowed
//   outcome(state)                  -> null while the round goes on, then what it pays
//
// A game of the cabinet is played alone, on a screen, and kept in the browser:
// arcade/*.js. What it exports:
//   name      its short name, a-z: the one its best score is kept under
//   title     its name on screen
//   hint      how it is played, one sentence
//   start(random)                   -> a new game; `random()` is the caller's, as for press and step
//   press(state, action, random)    -> the state after a key: 'left', 'right', 'up', 'down' or 'fire'
//   step(state, dt, held, random, now)
//                                   -> the state `dt` seconds later, `held` the set of the keys held
//                                      down, `now` the time in milliseconds
//   outcome(state)                  -> null while the game goes on, then { score }: what its record counts
// Each returns a new state, and leaves the one given as it is.

/**
 * @typedef {object} HouseGame
 * @property {string} name
 * @property {string} title
 * @property {(...args: any[]) => any} start
 * @property {(state: any, player: any, move: any, ...args: any[]) => any} move
 * @property {(state: any) => any} outcome
 */

/**
 * @typedef {object} CabinetGame
 * @property {string} name
 * @property {string} title
 * @property {string} hint
 * @property {(random: () => number) => any} start
 * @property {(state: any, action: string, random: () => number) => any} press
 * @property {(state: any, dt: number, held: Set<string>, random: () => number, now: number) => any} step
 * @property {(state: any) => null | { score: number }} outcome
 */

export { GameError } from '../games/base.js';
