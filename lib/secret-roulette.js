// The wheel of the back room, spun by the server: the rules are those of
// lib/secret/roulette.js; here is the ball drawn, and the chips,
// which are the purse of the table (lib/secret-table.js). Each player spins
// their own wheel: there is no round to wait for. api/secret-roulette.js lets
// a browser play, once the back room is open to it.
//
// A spin takes the bets from the purse, stops the ball and pays what won, in
// one go: nothing runs in between, so that no other request can spend the same
// chips twice. A spin refused changes nothing.

import * as wheel from './secret/roulette.js';
import { chipsOf, credit, debit, settlePurse, tableOpen } from './secret-table.js';

let random = Math.random;

/** "1 000": a count of chips as the page writes its numbers. */
const count = (chips) => chips.toLocaleString('fr-FR');

/** What the croupier of the wheel says when he does not spin: the page shows it as his line. */
const REFUSALS = {
  bad_bet: () => `Des jetons de 10, ${count(wheel.MAX_TOTAL)} au plus sur le tapis, et sur des cases qui existent.`,
  short: (missing) => `Il te manque ${count(missing)} jetons. La table est juste là.`,
  counting: () => 'Le croupier recompte la caisse. Reviens dans un instant.',
  unknown: () => 'Je ne sais pas qui tu es. Remonte et redescends.',
};

const refused = (error, missing) => ({ error, message: REFUSALS[error](missing) });

/**
 * Spins the wheel for the browser `player` stands for, { visitorId, personId },
 * with `bets`, [{ on, amount }] as lib/secret/roulette.js takes them. Returns
 * { spin: { number, color, pocket, staked, back, won, chips } } once it is done,
 * `pocket` being where the number lies round the wheel, `won` the bets that
 * won, `chips` what the purse holds after; or { error, message } when it is
 * not, and then nothing has changed: `bad_bet`, `short`, `counting`, `unknown`.
 */
export function spin(player, bets, now = Date.now()) {
  if (!tableOpen()) return refused('counting');
  const clean = wheel.cleanBets(bets);
  if (!clean) return refused('bad_bet');
  const { visitorId, personId = null } = player ?? {};
  const owner = settlePurse(visitorId, personId, now);
  if (!owner) return refused('unknown');
  const staked = wheel.totalOf(clean);
  const chips = chipsOf(owner);
  if (chips < staked) return refused('short', staked - chips);
  if (!debit(owner, staked, 'la roulette', now)) return refused(tableOpen() ? 'short' : 'counting', staked);
  const pocket = Math.min(wheel.WHEEL.length - 1, Math.floor(random() * wheel.WHEEL.length));
  const { number, color, won, back } = /** @type {any} */ (wheel.outcome(wheel.move(wheel.start(), owner, { bets: clean, pocket })));
  if (back > 0) credit(owner, back, 'la roulette paie', now);
  return { spin: { number, color, pocket, staked, back, won, chips: chipsOf(owner) } };
}

/** The chips `player` may spin with, the purse of the table. */
export function chipsFor(player, now = Date.now()) {
  const owner = settlePurse(player?.visitorId, player?.personId ?? null, now);
  return owner ? chipsOf(owner) : 0;
}

/** For tests: where the ball stops is drawn from `random` from now on. */
export function resetRoulette({ random: draw = Math.random } = {}) {
  random = draw;
}
