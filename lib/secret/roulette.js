// @ts-check
// The rules of the wheel of the back room: a single-zero wheel, its numbers in
// the order they go round, their colours, the bets it takes and what each one
// pays. The server spins it (lib/secret-roulette.js) and the page draws it
// (ui/secret/wheel/), both with these same rules; nothing here is random. A
// game of the house, as ./base.js says: a spin is a move, with the pocket the
// server drew.
//
// A bet is { on, amount }: `on` names what it covers, `amount` the chips put
// on it. What `on` may be:
// - 'n:<0-36>'               one number, paid 35 to 1;
// - 'red', 'black'           a colour, paid 1 to 1;
// - 'even', 'odd'            even or odd, paid 1 to 1 (0 is neither);
// - 'low', 'high'            1 to 18 or 19 to 36, paid 1 to 1;
// - 'dozen:<1-3>'            1-12, 13-24 or 25-36, paid 2 to 1;
// - 'column:<1-3>'           the numbers of one column of the cloth, paid 2 to 1.
// 0 is only won by a bet on 'n:0'.

import { GameError } from './base.js';

export const name = 'roulette';
export const title = 'La roulette';

// The numbers as they go round the wheel, clockwise, 0 at the top.
export const WHEEL = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
export const REDS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

// A chip on the cloth is worth this at least, and a spin takes this much at most, all bets together.
export const MIN_STAKE = 10;
export const MAX_TOTAL = 1000;
// The most bets one spin takes.
export const MAX_BETS = 40;

/** 'green', 'red' or 'black': the colour of the pocket of `n`. */
export const colorOf = (n) => (n === 0 ? 'green' : REDS.has(n) ? 'red' : 'black');

const PLAIN = { red: 1, black: 1, even: 1, odd: 1, low: 1, high: 1 };

/** What a bet on `on` pays for each chip on it, 35 for a number; null for what the wheel does not take. */
export function payoutOf(on) {
  if (typeof on !== 'string') return null;
  if (Object.hasOwn(PLAIN, on)) return PLAIN[on];
  const [kind, value, ...rest] = on.split(':');
  const n = Number(value);
  if (rest.length || value === undefined || !/^\d{1,2}$/.test(value)) return null;
  if (kind === 'n' && n >= 0 && n <= 36) return 35;
  if ((kind === 'dozen' || kind === 'column') && n >= 1 && n <= 3) return 2;
  return null;
}

/** Whether a bet on `on` wins when the ball stops on `n`. */
export function covers(on, n) {
  if (payoutOf(on) === null) return false;
  if (on.startsWith('n:')) return Number(on.slice(2)) === n;
  if (n === 0) return false;
  if (on === 'red' || on === 'black') return colorOf(n) === on;
  if (on === 'even') return n % 2 === 0;
  if (on === 'odd') return n % 2 === 1;
  if (on === 'low') return n <= 18;
  if (on === 'high') return n >= 19;
  const which = Number(on.split(':')[1]);
  if (on.startsWith('dozen:')) return Math.ceil(n / 12) === which;
  return ((n - 1) % 3) + 1 === which;
}

/** Whether `amount` may lie on the cloth: whole chips of MIN_STAKE. */
export const isStake = (amount) => Number.isSafeInteger(amount) && amount >= MIN_STAKE && amount % MIN_STAKE === 0;

/**
 * The bets of one spin, checked: [{ on, amount }] with two bets on the same
 * thing put together, or null when one is not a bet the wheel takes, when
 * there is none or more than MAX_BETS, or when they come to more than MAX_TOTAL.
 */
export function cleanBets(bets) {
  if (!Array.isArray(bets) || bets.length === 0 || bets.length > MAX_BETS) return null;
  const merged = new Map();
  for (const bet of bets) {
    if (!bet || typeof bet !== 'object' || payoutOf(bet.on) === null || !isStake(bet.amount)) return null;
    merged.set(bet.on, (merged.get(bet.on) ?? 0) + bet.amount);
  }
  const clean = [...merged].map(([on, amount]) => ({ on, amount }));
  return totalOf(clean) <= MAX_TOTAL ? clean : null;
}

/** The chips on the cloth, all bets together. */
export const totalOf = (bets) => bets.reduce((sum, { amount }) => sum + amount, 0);

/** What comes back when the ball stops on `n`: each winning bet with its stake and its win. */
export function settle(bets, n) {
  const won = bets.filter(({ on }) => covers(on, n)).map(({ on, amount }) => ({ on, amount, back: amount * (payoutOf(on) + 1) }));
  return { won, back: won.reduce((sum, { back }) => sum + back, 0) };
}

/**
 * @typedef {object} Spin
 * @property {{ on: string, amount: number }[]} bets the bets on the cloth, as cleanBets gives them
 * @property {number | null} pocket where the ball stopped round the wheel, null before the spin
 * @property {number | null} number the number of that pocket
 */

/** @returns {Spin} The cloth before a spin: no bet, and no ball in a pocket. */
export function start() {
  return { bets: [], pocket: null, number: null };
}

/**
 * The ball is sent with `move.bets` on the cloth, and stops in `move.pocket`,
 * which the caller drew: a whole number from 0 to WHEEL.length - 1. Throws
 * `bad_bet` for bets the wheel does not take, and `game_over` once it spun.
 * @param {Spin} state
 * @param {unknown} _player who spins: each player spins their own wheel
 * @param {{ bets: unknown, pocket: number }} move
 * @returns {Spin}
 */
export function move(state, _player, { bets, pocket }) {
  if (state.number !== null) throw new GameError('game_over', 'La bille est déjà tombée.');
  const clean = cleanBets(bets);
  if (!clean) throw new GameError('bad_bet', 'Mise invalide.');
  if (!Number.isInteger(pocket) || pocket < 0 || pocket >= WHEEL.length) throw new GameError('bad_move', 'Case invalide.');
  return { bets: clean, pocket, number: WHEEL[pocket] };
}

/**
 * Null before the spin; then { number, color, staked, won, back }: each bet
 * that won with its stake and its win, and all that comes back.
 * @param {Spin} state
 */
export function outcome(state) {
  if (state.number === null) return null;
  return { number: state.number, color: colorOf(state.number), staked: totalOf(state.bets), ...settle(state.bets, state.number) };
}
