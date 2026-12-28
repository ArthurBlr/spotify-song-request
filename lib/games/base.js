// @ts-check
// What every game of the room shares (lib/games.js keeps the list). A game is
// a module of this folder that exports its rules, and only them: pure
// functions of a state, with no clock, no network, and no idea of who is in
// the room. The table of the room (lib/games.js) seats people, keeps the
// time, and says what happened; the page draws each game with a component of
// its own (ui/games/<name>/).
//
// What a game module exports:
//   name      its short name, a-z: the one the page and the API use
//   title     its name on screen
//   about     one sentence for the list of games
//   launch    the words on the button that opens a game of it
//   dare      optional, for a game of two or more: the words that follow « défier » when it is
//             offered to one person from their character, « en duel »; without them, « à « <title> » »
//   seats     how many people play it: the game starts once they all sat down
//   moveMs    how long a player has for a move, before the move, and the game, are lost
//   start(seats)             -> the state of a new game for that many players
//   turn(state)              -> the seat whose move it is, null once the game is over
//   move(state, seat, move)  -> the state after `seat` played `move`: a new object, the
//                               one given is left as it is. Throws a GameError when the
//                               move is not allowed
//   view(state, seat, over)  -> what `seat` may see of the state, null for someone who watches;
//                               `over` once the game ended, its own way or at the table (time
//                               ran out, someone gave up): a game that hides things may show all
//   outcome(state)           -> null while the game goes on, then { winner, line }: the seat
//                               that won, null for a draw, and what the page lights up

/**
 * @typedef {object} Game
 * @property {string} name
 * @property {string} title
 * @property {string} about
 * @property {string} launch
 * @property {string} [dare]
 * @property {number} seats
 * @property {number} moveMs
 * @property {(seats: number) => any} start
 * @property {(state: any) => number | null} turn
 * @property {(state: any, seat: number, move: unknown) => any} move
 * @property {(state: any, seat: number | null, over?: boolean) => any} view
 * @property {(state: any) => null | { winner: number | null, line: number[] }} outcome
 */

/** A move, or an action at the table, that is not allowed: `code` for the page, `message` in French. */
export class GameError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   */
  constructor(code, message) {
    super(message);
    this.name = 'GameError';
    this.code = code;
  }
}
