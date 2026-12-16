// @ts-check
// « Duel de raquettes », a game of the cabinet as ../base.js says: a paddle
// each, the player's at the bottom, the cabinet's at the top, which follows
// the ball a little late. The first to 7 wins.

import { H, W } from './screen.js';

export const name = 'duel';
export const title = 'Duel de raquettes';
export const hint = '← → pour la raquette du bas. Le premier à 7 gagne.';

const TO_WIN = 7;
export const PW = 40;

/**
 * @typedef {object} Paddles
 * @property {{ x: number, score: number }} me
 * @property {{ x: number, score: number }} cab the cabinet's
 * @property {{ x: number, y: number, vx: number, vy: number, r: number }} ball
 * @property {number} wait the seconds before the ball serves
 * @property {boolean} over
 * @property {boolean} won
 * @property {number} rally
 */

/** The ball from the middle, towards the player (1) or the cabinet (-1). */
function serve(/** @type {Paddles} */ s, towards, random) {
  const angle = (random() - 0.5) * 0.9;
  const v = 170;
  return { ...s, ball: { x: W / 2, y: H / 2, vx: Math.sin(angle) * v, vy: Math.cos(angle) * v * towards, r: 3 }, wait: 0.8, rally: 0 };
}

/** @returns {Paddles} */
export function start(random) {
  const middle = W / 2 - PW / 2;
  return serve({ me: { x: middle, score: 0 }, cab: { x: middle, score: 0 }, ball: { x: 0, y: 0, vx: 0, vy: 0, r: 3 }, wait: 1, over: false, won: false, rally: 0 }, 1, random);
}

/** @returns {Paddles} */
export function press(/** @type {Paddles} */ s, action, random) {
  if (!s.over || action !== 'fire') return s;
  return serve({ ...s, over: false, won: false, me: { ...s.me, score: 0 }, cab: { ...s.cab, score: 0 } }, 1, random);
}

/** The ball off `paddle`, at an angle that follows where it hit, a little faster. */
function bounce(ball, paddle, towards) {
  const hit = (ball.x - (paddle.x + PW / 2)) / (PW / 2);
  const v = Math.min(Math.hypot(ball.vx, ball.vy) * 1.05, 380);
  const angle = hit * 1.0;
  ball.vx = Math.sin(angle) * v;
  ball.vy = Math.cos(angle) * v * towards;
}

/** @returns {Paddles} */
export function step(/** @type {Paddles} */ s, dt, held, random, now) {
  if (s.over) return s;
  const me = { ...s.me };
  const cab = { ...s.cab };
  if (held.has('left')) me.x -= 230 * dt;
  if (held.has('right')) me.x += 230 * dt;
  me.x = Math.max(2, Math.min(W - 2 - PW, me.x));
  const b = { ...s.ball };
  // The cabinet follows the ball, a little late and never too fast.
  const aim = (b.vy < 0 ? b.x : W / 2) - PW / 2 + Math.sin(now / 700) * 8;
  const reach = (110 + me.score * 8) * dt;
  cab.x += Math.max(-reach, Math.min(reach, aim - cab.x));
  cab.x = Math.max(2, Math.min(W - 2 - PW, cab.x));
  if (s.wait > 0) return { ...s, me, cab, wait: s.wait - dt };
  let { rally } = s;
  b.x += b.vx * dt;
  b.y += b.vy * dt;
  if (b.x < 2 + b.r) [b.x, b.vx] = [2 + b.r, Math.abs(b.vx)];
  if (b.x > W - 2 - b.r) [b.x, b.vx] = [W - 2 - b.r, -Math.abs(b.vx)];
  if (b.vy > 0 && b.y + b.r >= 300 && b.y + b.r <= 308 && b.x >= me.x - 3 && b.x <= me.x + PW + 3) {
    b.y = 300 - b.r;
    bounce(b, me, -1);
    rally += 1;
  }
  if (b.vy < 0 && b.y - b.r <= 24 && b.y - b.r >= 16 && b.x >= cab.x - 3 && b.x <= cab.x + PW + 3) {
    b.y = 24 + b.r;
    bounce(b, cab, 1);
    rally += 1;
  }
  const next = { ...s, me, cab, ball: b, rally };
  if (b.y > H + 8 || b.y < -8) {
    const mine = b.y < 0;
    (mine ? me : cab).score += 1;
    if (me.score >= TO_WIN || cab.score >= TO_WIN) return { ...next, over: true, won: me.score > cab.score };
    return serve(next, mine ? -1 : 1, random);
  }
  return next;
}

/** The record is the points taken off the cabinet, and a win counts double. */
export const outcome = (/** @type {Paddles} */ s) => (s.over ? { score: s.me.score * (s.won ? 2 : 1) } : null);
