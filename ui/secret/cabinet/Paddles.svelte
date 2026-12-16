<!-- « Duel de raquettes » on the screen of the cabinet: its rules are lib/secret/arcade/duel.js,
     and this draws them, frame after frame. Cabinet.svelte hands it the screen and the keys. -->
<script>
  import * as duel from '../../../lib/secret/arcade/duel.js';
  import { ball, box, clear, H, overScreen, playing, run, text, W } from './screen.js';

  // `ctx` the screen, `held` the keys held down, `bests()` the records of this browser, `keep(name, score)`.
  let { ctx, held, bests, keep } = $props();

  // Its records are kept through the cabinet's own `keep`, whichever it is when a game ends.
  const game = playing(duel, (name, score) => keep(name, score));

  /** A key, or a button under the screen. */
  export function press(action) {
    game.press(action);
  }

  function draw() {
    const s = game.state;
    clear(ctx);
    for (let x = 4; x < W; x += 12) box(ctx, x, H / 2 - 1, 6, 2, '#3a2458');
    text(ctx, String(s.cab.score), W - 14, H / 2 - 18, { size: 16, color: '#ff4fa3', glow: true });
    text(ctx, String(s.me.score), W - 14, H / 2 + 18, { size: 16, color: '#3df0e0', glow: true });
    box(ctx, s.cab.x, 16, duel.PW, 6, '#ff4fa3', 10);
    box(ctx, s.me.x, 300, duel.PW, 6, '#3df0e0', 10);
    ball(ctx, s.ball, '#ffe066');
    if (s.over) overScreen(ctx, s.won ? 'Gagné !' : 'La borne gagne', s.me.score * (s.won ? 2 : 1), bests().duel ?? 0, game.fresh);
  }

  $effect(() => run((dt) => game.step(dt, held), draw));
</script>
