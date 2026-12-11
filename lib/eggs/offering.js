// The censer of the temple, on the server's side: an offering of OFFERING
// chips there brings luck for a while (lib/luck.js), and the room sees a curl
// of incense over the avatar of whoever made it.
//
// The chips are taken from the owner's purse (lib/secret-table.js debit),
// never on the word of the page. Someone short of them, or a press while the
// purses are not back after a restart, gets a line and nothing else. Someone
// still lucky is told how long it holds, and nothing is taken. The page is
// told { outcome }:
// - 'blessed': the offering was made, with `minutes` of luck; the journal says so;
// - 'lucky': the luck of a former offering still holds, for `minutes`;
// - 'short': nothing was taken, with the line to show, `said`.

import { bless, LUCK_MS, luckLeft, showLuck } from '../luck.js';
import { note } from '../room.js';
import { debit, settlePurse } from '../secret-table.js';

export const id = 'offering';

// What an offering costs.
export const OFFERING = 500;
export const SHORT_LINE = 'Il te faudrait 500 jetons pour une offrande.';

// The purse the chips come from: lib/secret-table.js, or what a test puts in its place.
let purse = { debit, settlePurse };

/** Puts `given` ({ debit, settlePurse }) in place of the purse, or the real one back: for the tests. */
export function usePurse(given = { debit, settlePurse }) {
  purse = given;
}

/** Whole minutes in `ms`, rounded up, at least one. */
function minutes(ms) {
  return Math.max(1, Math.ceil(ms / 60_000));
}

/** An offering at the censer by `finder`: luck for whoever can pay, while they have none. */
export function press({ finder, now = Date.now() }) {
  const owner = finder?.owner;
  if (!owner || finder.guest) return {};
  const left = luckLeft(owner, now);
  if (left) {
    showLuck(finder, now);
    return { outcome: 'lucky', minutes: minutes(left) };
  }
  const holder = purse.settlePurse(finder.visitorId, finder.personId ?? null);
  if (!holder || !purse.debit(holder, OFFERING, 'offrande')) return { outcome: 'short', said: SHORT_LINE };
  bless(owner, now);
  showLuck(finder, now);
  note(finder.visitorId, 'a les faveurs des esprits', now, Boolean(finder.admin));
  return { outcome: 'blessed', minutes: minutes(LUCK_MS) };
}
