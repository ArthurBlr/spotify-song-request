// The hidden things of the page that hand something out, on the page's side.
//
// Each one is a module of public/eggs/, listed in EGGS below, with the same id
// as its half on the server (lib/eggs/). An egg is { id, css, spots }:
// - `css` true when it has a sheet of its own, public/eggs/<id>.css, which is
//   loaded with the page: the boxes of its spots are there, and what it draws;
// - spots({ ask, say }) gives the things of the scenery that it answers to, as
//   spots.js takes them. `ask(body)` presses the egg on the server and gives
//   what it answers (it throws when the server refuses, and the press is then
//   dropped without a word); `say(text)` shows a line at the bottom of the page.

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

/** The spots of every egg, for spots.js, and their sheets in the page. */
export function eggSpots({ api, toast }, eggs = EGGS) {
  const spots = [];
  for (const egg of eggs) {
    if (egg.css) {
      const sheet = document.createElement('link');
      sheet.rel = 'stylesheet';
      sheet.href = `/eggs/${egg.id}.css`;
      document.head.append(sheet);
    }
    const ask = (body = {}) =>
      api('/api/egg', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, egg: egg.id }) });
    for (const spot of egg.spots?.({ ask, say: toast }) ?? []) {
      const { onPress } = spot;
      // A press the server refuses, or that fails, stays silent: these things are discreet.
      spots.push(onPress ? { ...spot, onPress: (press) => Promise.resolve().then(() => onPress(press)).catch(() => {}) } : spot);
    }
  }
  return spots;
}
