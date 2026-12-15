// @ts-check
// The games of the cabinet of the back room, in the order it lists them: each
// a game of the cabinet as ../base.js says. A new game adds its line here, and
// its component in ui/secret/cabinet/games.js.

import * as blocks from './blocks.js';
import * as bricks from './bricks.js';
import * as duel from './duel.js';

/** @type {import('../base.js').CabinetGame[]} */
export const CABINET = [bricks, blocks, duel];
