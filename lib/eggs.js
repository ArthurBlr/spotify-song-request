// The hidden things of the page that hand something out, on the server's side.
//
// Each one is a module of lib/eggs/, listed in EGGS below. The page presses
// one through /api/egg (api/egg.js), and the egg alone decides what comes of
// it, with the server's own dice and its own waits (lib/wardrobe.js: draw,
// mayTry, award): never on the word of the page.
//
// An egg is { id, press }. press({ finder, body, now, random }) is given who
// asks (lib/wardrobe.js finderOf), what the page sent, the time and the dice,
// and returns what the page is told: an object of plain values, such as
// { said: 'Plouf.' } or { found: 'fisher-hat' }. It may be async.

import * as cannon from './eggs/cannon.js';
import * as cat from './eggs/cat.js';
import * as claw from './eggs/claw.js';
import * as dial from './eggs/dial.js';
import * as dispenser from './eggs/dispenser.js';
import * as dryer from './eggs/dryer.js';
import * as fishing from './eggs/fishing.js';
import * as leaves from './eggs/leaves.js';
import * as maneki from './eggs/maneki.js';
import * as mirrorball from './eggs/mirrorball.js';
import * as offering from './eggs/offering.js';
import * as pit from './eggs/pit.js';
import * as saucer from './eggs/saucer.js';
import * as sleeper from './eggs/sleeper.js';
import * as snack from './eggs/snack.js';
import * as traffic from './eggs/traffic.js';
import * as whale from './eggs/whale.js';

export const EGGS = [cannon, cat, claw, dial, dispenser, dryer, fishing, leaves, maneki, mirrorball, offering, pit, saucer, sleeper, snack, traffic, whale];

let eggs = new Map();

/** Puts back the eggs of the server, or `list` in their place: for the tests. */
export function resetEggs(list = EGGS) {
  eggs = new Map(list.map((egg) => [egg.id, egg]));
}
resetEggs();

/** The egg called `id`, or undefined. */
export function eggOf(id) {
  return eggs.get(id);
}
