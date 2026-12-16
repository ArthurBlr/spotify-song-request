// What the games of the cabinet draw with, on its canvas (Cabinet.svelte): its
// colours, a few shapes, the screen at the end of a game, and the loop that
// moves a game on and draws it, frame after frame.

import { H, W } from '../../../lib/secret/arcade/screen.js';

export { H, W };

export const NEON = ['#ff4fa3', '#ffe066', '#3df0e0', '#8f84c4', '#ff6a55', '#2fbf85', '#ffffff'];

export function clear(ctx) {
  ctx.fillStyle = '#05030c';
  ctx.fillRect(0, 0, W, H);
}

export function text(ctx, words, x, y, { size = 12, color = '#eaffd6', align = 'center', glow = false } = {}) {
  ctx.font = `700 ${size}px ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.shadowColor = glow ? color : 'transparent';
  ctx.shadowBlur = glow ? 8 : 0;
  ctx.fillText(words, x, y);
  ctx.shadowBlur = 0;
}

export function box(ctx, x, y, w, h, color, glow = 0) {
  ctx.fillStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = glow;
  ctx.fillRect(x, y, w, h);
  ctx.shadowBlur = 0;
}

/** A ball of `color`, glowing. */
export function ball(ctx, { x, y, r }, color) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = 8;
  ctx.fill();
  ctx.shadowBlur = 0;
}

/** The screen at the end of a game: the score, the best, and how to play again. */
export function overScreen(ctx, title, score, best, fresh) {
  ctx.fillStyle = 'rgb(5 3 12 / 0.78)';
  ctx.fillRect(0, 0, W, H);
  text(ctx, title, W / 2, H / 2 - 40, { size: 18, color: '#ff4fa3', glow: true });
  text(ctx, `Score ${score}`, W / 2, H / 2 - 8, { size: 13 });
  text(ctx, fresh ? 'Nouveau record !' : `Record ${best}`, W / 2, H / 2 + 14, { size: 11, color: '#ffe066' });
  text(ctx, 'Espace pour rejouer', W / 2, H / 2 + 46, { size: 10, color: '#3df0e0' });
}

/**
 * Moves a game on with `step(dt)` and draws it with `draw()`, every frame,
 * until the function it returns is called.
 */
export function run(step, draw) {
  let frame = 0;
  let last = performance.now();
  const tick = (now) => {
    // Long pauses (a hidden tab) do not throw the ball through the walls.
    let dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    // Small steps, so that a fast ball does not jump over a brick.
    while (dt > 0) {
      const one = Math.min(dt, 1 / 120);
      step(one);
      dt -= one;
    }
    draw();
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(frame);
}

/**
 * The state of a game of the cabinet, `rules`, as its component keeps it:
 * `press` and `step` move it on, and the end of a game keeps its score with
 * `keep(name, score)`, which says whether it is a new record (`fresh`).
 */
export function playing(rules, keep) {
  const game = { state: rules.start(Math.random), fresh: false };
  const moved = (after) => {
    const before = rules.outcome(game.state);
    const now = rules.outcome(after);
    if (!before && now) game.fresh = keep(rules.name, now.score);
    else if (before && !now) game.fresh = false;
    game.state = after;
  };
  game.press = (action) => moved(rules.press(game.state, action, Math.random));
  game.step = (dt, held) => moved(rules.step(game.state, dt, held, Math.random, performance.now()));
  return game;
}
