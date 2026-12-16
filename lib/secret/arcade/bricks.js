// @ts-check
// « Casse-briques », a game of the cabinet as ../base.js says: a wall of
// bricks to knock down with a ball, sent back with a paddle. Three balls, and
// a new wall, a little faster, once one is down.

import { H, W } from './screen.js';

export const name = 'bricks';
export const title = 'Casse-briques';
export const hint = '← → pour la raquette, espace pour lancer la balle.';

export const COLS = 8;
export const ROWS = 6;
export const BW = 26;
export const BH = 10;
const TOP = 44;

/**
 * @typedef {object} Bricks
 * @property {number} score
 * @property {number} lives
 * @property {number} level
 * @property {{ x: number, y: number, alive: boolean, row: number }[]} wall
 * @property {{ x: number, w: number }} paddle
 * @property {{ x: number, y: number, vx: number, vy: number, r: number }} ball
 * @property {boolean} stuck whether the ball waits on the paddle
 * @property {boolean} over
 */

function newWall() {
  const wall = [];
  for (let r = 0; r < ROWS; r += 1) {
    for (let c = 0; c < COLS; c += 1) wall.push({ x: 8 + c * (BW + 2), y: TOP + r * (BH + 3), alive: true, row: r });
  }
  return wall;
}

const newBall = () => ({ x: 0, y: 0, vx: 0, vy: 0, r: 3 });

const speed = (/** @type {Bricks} */ s) => 150 + s.level * 18;

/** @returns {Bricks} */
export function start() {
  return { score: 0, lives: 3, level: 1, wall: newWall(), paddle: { x: W / 2 - 22, w: 44 }, ball: newBall(), stuck: true, over: false };
}

/** Space sends the ball off the paddle, or starts again once the game is over. */
export function press(/** @type {Bricks} */ s, action, random) {
  if (s.over && action === 'fire') return { ...s, score: 0, lives: 3, level: 1, over: false, wall: newWall(), ball: newBall(), stuck: true };
  if (s.stuck && action === 'fire') {
    const angle = -Math.PI / 2 + (random() - 0.5) * 0.8;
    return { ...s, stuck: false, ball: { ...s.ball, vx: Math.cos(angle) * speed(s), vy: Math.sin(angle) * speed(s) } };
  }
  return s;
}

/** @returns {Bricks} */
export function step(/** @type {Bricks} */ s, dt, held) {
  if (s.over) return s;
  const p = { ...s.paddle };
  if (held.has('left')) p.x -= 220 * dt;
  if (held.has('right')) p.x += 220 * dt;
  p.x = Math.max(4, Math.min(W - 4 - p.w, p.x));
  const b = { ...s.ball };
  if (s.stuck) {
    b.x = p.x + p.w / 2;
    b.y = 296 - b.r;
    return { ...s, paddle: p, ball: b };
  }
  b.x += b.vx * dt;
  b.y += b.vy * dt;
  if (b.x < 4 + b.r) [b.x, b.vx] = [4 + b.r, Math.abs(b.vx)];
  if (b.x > W - 4 - b.r) [b.x, b.vx] = [W - 4 - b.r, -Math.abs(b.vx)];
  if (b.y < 28 + b.r) [b.y, b.vy] = [28 + b.r, Math.abs(b.vy)];
  // The paddle sends the ball off at an angle that follows where it hit.
  if (b.vy > 0 && b.y + b.r >= 296 && b.y + b.r <= 304 && b.x >= p.x - 2 && b.x <= p.x + p.w + 2) {
    const hit = (b.x - (p.x + p.w / 2)) / (p.w / 2);
    const angle = -Math.PI / 2 + hit * 1.05;
    const v = Math.hypot(b.vx, b.vy);
    b.vx = Math.cos(angle) * v;
    b.vy = Math.sin(angle) * v;
    b.y = 296 - b.r;
  }
  let { wall, score } = s;
  for (const [i, brick] of wall.entries()) {
    if (!brick.alive) continue;
    if (b.x + b.r < brick.x || b.x - b.r > brick.x + BW || b.y + b.r < brick.y || b.y - b.r > brick.y + BH) continue;
    wall = wall.with(i, { ...brick, alive: false });
    score += (ROWS - brick.row) * 10;
    // Off the side it came through least deep.
    const overX = Math.min(b.x + b.r - brick.x, brick.x + BW - (b.x - b.r));
    const overY = Math.min(b.y + b.r - brick.y, brick.y + BH - (b.y - b.r));
    if (overX < overY) b.vx = -b.vx;
    else b.vy = -b.vy;
    const v = Math.hypot(b.vx, b.vy);
    const faster = Math.min(v * 1.01, 360) / v;
    b.vx *= faster;
    b.vy *= faster;
    break;
  }
  let next = { ...s, paddle: p, ball: b, wall, score };
  if (wall.every((brick) => !brick.alive)) next = { ...next, level: next.level + 1, wall: newWall(), ball: newBall(), stuck: true };
  // The ball that went under the paddle, even when the wall was just cleared.
  if (b.y > H + 10) {
    const lives = next.lives - 1;
    next = lives <= 0 ? { ...next, lives, over: true } : { ...next, lives, ball: newBall(), stuck: true };
  }
  return next;
}

export const outcome = (/** @type {Bricks} */ s) => (s.over ? { score: s.score } : null);
