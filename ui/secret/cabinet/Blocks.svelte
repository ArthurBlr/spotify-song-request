<!-- « Chute de blocs » on the screen of the cabinet: its rules are lib/secret/arcade/blocks.js,
     and this draws them, frame after frame. Cabinet.svelte hands it the screen and the keys. -->
<script>
  import * as blocks from '../../../lib/secret/arcade/blocks.js';
  import { box, clear, NEON, overScreen, playing, run, text } from './screen.js';

  // `ctx` the screen, `held` the keys held down, `bests()` the records of this browser, `keep(name, score)`.
  let { ctx, held, bests, keep } = $props();

  const CELL = 14;
  const LEFT = 12;
  const TOP = 26;
  const { COLS, ROWS } = blocks;

  // Its records are kept through the cabinet's own `keep`, whichever it is when a game ends.
  const game = playing(blocks, (name, score) => keep(name, score));

  /** A key, or a button under the screen. */
  export function press(action) {
    game.press(action);
  }

  function draw() {
    const s = game.state;
    clear(ctx);
    box(ctx, LEFT - 2, TOP - 2, COLS * CELL + 4, ROWS * CELL + 4, '#3a2458');
    box(ctx, LEFT, TOP, COLS * CELL, ROWS * CELL, '#0b0618');
    const cell = (x, y, color) => box(ctx, LEFT + x * CELL + 1, TOP + y * CELL + 1, CELL - 2, CELL - 2, color, 4);
    s.grid.forEach((row, r) => {
      row.forEach((kind, c) => {
        if (kind !== null) cell(c, r, NEON[kind]);
      });
    });
    const piece = s.piece;
    if (piece && !s.over) {
      // Where it would land, as a shadow.
      let ghost = piece.y;
      while (blocks.fits(s.grid, piece.cells, piece.x, ghost + 1)) ghost += 1;
      piece.cells.forEach((row, r) => {
        row.forEach((on, c) => {
          if (on && ghost + r >= 0) box(ctx, LEFT + (piece.x + c) * CELL + 1, TOP + (ghost + r) * CELL + 1, CELL - 2, CELL - 2, 'rgb(255 255 255 / 0.08)');
        });
      });
      piece.cells.forEach((row, r) => {
        row.forEach((on, c) => {
          if (on && piece.y + r >= 0) cell(piece.x + c, piece.y + r, NEON[piece.kind]);
        });
      });
    }
    if (s.flashFor > 0) box(ctx, LEFT, TOP, COLS * CELL, ROWS * CELL, `rgb(255 255 255 / ${s.flashFor * 2})`);
    const sideX = LEFT + COLS * CELL + 12;
    text(ctx, 'Suivant', sideX, 34, { align: 'left', size: 9, color: '#8f84c4' });
    s.next?.cells.forEach((row, r) => {
      row.forEach((on, c) => {
        if (on) box(ctx, sideX + c * 10, 46 + r * 10, 9, 9, NEON[s.next.kind], 4);
      });
    });
    text(ctx, 'Score', sideX, 92, { align: 'left', size: 9, color: '#8f84c4' });
    text(ctx, String(s.score), sideX, 106, { align: 'left', size: 12, color: '#ffe066' });
    text(ctx, 'Lignes', sideX, 128, { align: 'left', size: 9, color: '#8f84c4' });
    text(ctx, String(s.lines), sideX, 142, { align: 'left', size: 12 });
    text(ctx, 'Niveau', sideX, 164, { align: 'left', size: 9, color: '#8f84c4' });
    text(ctx, String(blocks.level(s)), sideX, 178, { align: 'left', size: 12 });
    text(ctx, 'Record', sideX, 200, { align: 'left', size: 9, color: '#8f84c4' });
    text(ctx, String(bests().blocks ?? 0), sideX, 214, { align: 'left', size: 12, color: '#ff4fa3' });
    if (s.over) overScreen(ctx, 'Plus de place', s.score, bests().blocks ?? s.score, game.fresh);
  }

  $effect(() => run((dt) => game.step(dt, held), draw));
</script>
