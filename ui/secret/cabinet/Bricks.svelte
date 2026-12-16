<!-- « Casse-briques » on the screen of the cabinet: its rules are lib/secret/arcade/bricks.js,
     and this draws them, frame after frame. Cabinet.svelte hands it the screen and the keys. -->
<script>
  import * as bricks from '../../../lib/secret/arcade/bricks.js';
  import { ball, box, clear, NEON, overScreen, playing, run, text, W } from './screen.js';

  // `ctx` the screen, `held` the keys held down, `bests()` the records of this browser, `keep(name, score)`.
  let { ctx, held, bests, keep } = $props();

  // Its records are kept through the cabinet's own `keep`, whichever it is when a game ends.
  const game = playing(bricks, (name, score) => keep(name, score));

  /** A key, or a button under the screen. */
  export function press(action) {
    game.press(action);
  }

  function draw() {
    const s = game.state;
    clear(ctx);
    text(ctx, `${s.score}`, 8, 14, { align: 'left', size: 12, color: '#ffe066' });
    text(ctx, `Niv. ${s.level}`, W / 2, 14, { size: 10, color: '#8f84c4' });
    text(ctx, '●'.repeat(s.lives), W - 8, 14, { align: 'right', size: 10, color: '#ff4fa3' });
    box(ctx, 0, 26, W, 2, '#3a2458');
    for (const brick of s.wall) if (brick.alive) box(ctx, brick.x, brick.y, bricks.BW, bricks.BH, NEON[brick.row % NEON.length], 6);
    box(ctx, s.paddle.x, 296, s.paddle.w, 6, '#3df0e0', 10);
    ball(ctx, s.ball, '#fff');
    if (s.stuck && !s.over) text(ctx, 'Espace pour lancer', W / 2, 250, { size: 10, color: '#3df0e0' });
    if (s.over) overScreen(ctx, 'Perdu', s.score, bests().bricks ?? s.score, game.fresh);
  }

  $effect(() => run((dt) => game.step(dt, held), draw));
</script>
