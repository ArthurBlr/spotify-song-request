<!-- The wheel of the back room, brought down from the wall to the cloth: the room
     (secret-room.js) opens it when the old wheel by the dealer is pressed, and takes it
     out of the page when it is closed; secret.css draws it. The server spins it
     (api/secret-roulette.js): this page lays the chips on the cloth, sends them, and
     shows the ball run round and fall into the pocket the server chose. The rules are
     those of lib/secret/roulette.js. -->
<script module>
  import { colorOf, covers, MAX_TOTAL, payoutOf, totalOf, WHEEL } from '../../../lib/secret/roulette.js';

  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const SPIN_MS = 5200;
  const CHIPS = [10, 50, 100, 500];

  const LINES = {
    welcome: 'La vieille roue. Elle tourne encore, et elle ne triche pas.',
    bets: 'Faites vos jeux.',
    empty: 'Pose d’abord un jeton sur le tapis.',
    capped: `Pas plus de ${MAX_TOTAL.toLocaleString('fr-FR')} sur le tapis à la fois.`,
    spinning: 'Rien ne va plus.',
    offline: 'La ligne est coupée là-haut. Réessaie dans un instant.',
    lost: 'Je n’ai pas compris. Réessaie.',
  };

  const NAMES = {
    red: 'Rouge',
    black: 'Noir',
    even: 'Pair',
    odd: 'Impair',
    low: '1 à 18',
    high: '19 à 36',
    'dozen:1': '1re douzaine',
    'dozen:2': '2e douzaine',
    'dozen:3': '3e douzaine',
    'column:1': '1re colonne',
    'column:2': '2e colonne',
    'column:3': '3e colonne',
  };
  const nameOf = (on) => NAMES[on] ?? `le ${on.slice(2)}`;
  const COLOR_NAMES = { red: 'rouge', black: 'noir', green: 'vert' };

  const count = (n) => n.toLocaleString('fr-FR');

  // What the wheel keeps from one time it is brought down to the next: the chips the
  // server last gave, the chip chosen, the last bets, and where the wheel and the ball stand.
  const kept = { chips: null, chip: CHIPS[0], lastBets: [], wheelAngle: 0, ballAngle: 0 };

  // --- The drawing of the wheel ------------------------------------------------------------

  const R = 100; // the wheel, in the units of its drawing
  const SLICE = 360 / WHEEL.length;

  const at = (deg, r) => {
    const rad = ((deg - 90) * Math.PI) / 180;
    return [R + r * Math.cos(rad), R + r * Math.sin(rad)];
  };

  /** Each pocket: its colour, the path of its slice, and where its number is written. */
  const POCKETS = WHEEL.map((n, i) => {
    const [x0, y0] = at((i - 0.5) * SLICE, 78);
    const [x1, y1] = at((i + 0.5) * SLICE, 78);
    const [x2, y2] = at((i + 0.5) * SLICE, 52);
    const [x3, y3] = at((i - 0.5) * SLICE, 52);
    const [tx, ty] = at(i * SLICE, 70);
    return { n, color: colorOf(n), d: `M${x0} ${y0}A78 78 0 0 1 ${x1} ${y1}L${x2} ${y2}A52 52 0 0 0 ${x3} ${y3}z`, tx, ty, turn: `rotate(${i * SLICE} ${tx} ${ty})` };
  });

  // --- The cloth ----------------------------------------------------------------------------

  /** A box of the cloth: what it covers, what it says, its classes. */
  const spot = (on, text, className = '') => ({ on, text, className: `rl-spot ${className}`.trim(), label: `Miser sur ${nameOf(on)}, payé ${payoutOf(on)} pour 1` });

  // Three rows, the top one the third column: the cloth as a croupier faces it.
  const GRID = [3, 2, 1].flatMap((row) => [...Array(12).keys()].map((col) => col * 3 + row)).map((n) => spot(`n:${n}`, String(n), colorOf(n)));
  const COLUMNS = [3, 2, 1].map((c) => spot(`column:${c}`, '2:1', 'outside'));
  const DOZENS = [1, 2, 3].map((d) => spot(`dozen:${d}`, `${d === 1 ? '1re' : `${d}e`} 12`, 'outside'));
  const EVENS = [
    spot('low', '1-18', 'outside'),
    spot('even', 'Pair', 'outside'),
    spot('red', '◆', 'outside red'),
    spot('black', '◆', 'outside black'),
    spot('odd', 'Impair', 'outside'),
    spot('high', '19-36', 'outside'),
  ];

  /** The line for a spin that is over: where the ball stopped, and what came back. */
  function resultLine({ number, color, staked, back, won }) {
    const where = number === 0 ? 'Zéro, vert.' : `${number}, ${COLOR_NAMES[color]}.`;
    if (!back) return `${where} La maison ramasse ${count(staked)}.`;
    const best = won.reduce((a, b) => (b.back > a.back ? b : a));
    const net = back - staked;
    if (net > 0) return `${where} Gagné sur ${nameOf(best.on)} : +${count(net)}. Pas un mot là-haut.`;
    if (net === 0) return `${where} Tu rentres dans tes frais.`;
    return `${where} ${count(back)} reviennent, mais tu en laisses ${count(-net)}.`;
  }

  const easeOut = (t) => 1 - (1 - t) ** 3;
</script>

<script>
  // `page`: { api, chips(n), closed() }: the page's way to the server, what the room does with
  // the chips the server gives (the table and its chip show them too), and what it does when
  // the wheel is closed from its own button.
  let { page } = $props();

  let panel;
  let turning;
  let ball;
  let gone = false;
  let frame = 0;

  let chips = $state(kept.chips);
  let chip = $state(kept.chip);
  let lastBets = $state.raw(kept.lastBets);
  let bets = $state.raw(new Map()); // on -> amount, the chips on the cloth
  let busy = $state(false);
  let spinning = $state(false);
  let line = $state('');
  let shownChips = $state(kept.chips === null ? '…' : count(kept.chips));
  let result = $state({ text: '–', color: '' });
  let history = $state.raw([]); // the last numbers, the latest first: { id, number, color }
  let won = $state.raw(null); // the number the ball last stopped on, for the boxes that won
  let pasts = 0;

  const total = $derived(totalOf([...bets].map(([on, amount]) => ({ on, amount }))));

  function say(words) {
    line = LINES[words] ?? words;
  }

  function showChips(value = chips) {
    if (value === null) return;
    chips = value;
    kept.chips = value;
    shownChips = count(value);
    page.chips?.(value);
  }

  /** Puts the wheel at `wheelDeg` and the ball at `ballDeg` round it, `ballR` from the middle. */
  function place(wheelDeg, ballDeg, ballR) {
    turning.setAttribute('transform', `rotate(${wheelDeg} ${R} ${R})`);
    const [x, y] = at(ballDeg, ballR);
    ball.setAttribute('cx', x.toFixed(2));
    ball.setAttribute('cy', y.toFixed(2));
  }

  /**
   * The ball run: the wheel turns one way, the ball the other along the rim,
   * slows, drops off the rim, bounces over a pocket or two and settles in
   * `pocket`, where it turns with the wheel till they stop together.
   */
  function run(pocket) {
    cancelAnimationFrame(frame);
    const wheelFrom = kept.wheelAngle;
    const wheelTo = wheelFrom + 360 * 2 + Math.random() * 360;
    const target = wheelTo + pocket * SLICE; // where the pocket is once the wheel stops
    const ballFrom = kept.ballAngle;
    // The ball runs the other way, five turns and what it takes to reach the pocket.
    const ballTo = ballFrom - 360 * 5 - ((((ballFrom - target) % 360) + 360) % 360);
    if (still) {
      kept.wheelAngle = wheelTo % 360;
      kept.ballAngle = ballTo % 360;
      place(kept.wheelAngle, kept.ballAngle, 63);
      return Promise.resolve();
    }
    return new Promise((done) => {
      const start = performance.now();
      const step = (now) => {
        if (gone) return done();
        const t = Math.min(1, (now - start) / SPIN_MS);
        const w = wheelFrom + (wheelTo - wheelFrom) * easeOut(t);
        // The ball runs faster at first, and catches the wheel at the end.
        const b = ballFrom + (ballTo - ballFrom) * (1 - (1 - t) ** 4);
        // On the rim till 60%, then down into the pockets with a bounce or two.
        const drop = Math.max(0, (t - 0.6) / 0.4);
        const bounce = drop > 0 ? Math.abs(Math.sin(drop * Math.PI * 3)) * (1 - drop) * 9 : 0;
        const r = 88 - (88 - 63) * Math.min(1, drop * 1.6) + bounce;
        place(w, b, r);
        if (t < 1) {
          frame = requestAnimationFrame(step);
        } else {
          kept.wheelAngle = wheelTo % 360;
          kept.ballAngle = ballTo % 360;
          done();
        }
      };
      frame = requestAnimationFrame(step);
    });
  }

  function lay(on) {
    if (busy) return;
    if (total + chip > MAX_TOTAL) return say('capped');
    if (chips !== null && total + chip > chips) return say(`Il te reste ${count(chips)} jetons, pas de quoi poser ça.`);
    bets = new Map(bets).set(on, (bets.get(on) ?? 0) + chip);
    won = null;
  }

  function clearBets() {
    if (busy) return;
    bets = new Map();
    say('bets');
  }

  function sameAgain() {
    if (busy || !lastBets.length) return;
    bets = new Map(lastBets.map(({ on, amount }) => [on, amount]));
  }

  async function spinNow() {
    if (busy || !bets.size) return say('empty');
    busy = true;
    const sent = [...bets].map(([on, amount]) => ({ on, amount }));
    say('spinning');
    spinning = true;
    let answer;
    try {
      answer = await page.api('/api/secret-roulette', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ bets: sent }) });
    } catch (err) {
      busy = false;
      spinning = false;
      if (gone) return;
      say(err.code === 'network' ? LINES.offline : (err.data?.message ?? LINES.lost));
      if (Number.isSafeInteger(err.data?.chips)) showChips(err.data.chips);
      return;
    }
    const { spin } = answer;
    // The rest of the room learns the count at once; this panel shows it once the ball stops.
    page.chips?.(spin.chips);
    if (gone) return;
    shownChips = count(spin.chips - spin.back);
    await run(spin.pocket);
    if (gone) return;
    spinning = false;
    lastBets = sent;
    kept.lastBets = sent;
    bets = new Map();
    busy = false;
    showChips(spin.chips);
    result = { text: String(spin.number), color: spin.color };
    pasts += 1;
    history = [{ id: pasts, number: spin.number, color: spin.color }, ...history].slice(0, 12);
    won = spin.number;
    say(resultLine(spin));
  }

  function choose(value) {
    chip = value;
    kept.chip = value;
  }

  function fold() {
    page.closed?.();
  }

  $effect(() => {
    panel.show();
    place(kept.wheelAngle, kept.ballAngle, 88);
    say('welcome');
    page
      .api('/api/secret-roulette')
      .then(({ chips: now }) => {
        if (!gone) showChips(now);
      })
      .catch((err) => {
        if (!gone) say(err.code === 'network' ? LINES.offline : (err.data?.message ?? LINES.lost));
      });
    // Closed: a spin on its way still pays, on the server.
    return () => {
      gone = true;
      cancelAnimationFrame(frame);
      panel.close();
    };
  });
</script>

{#snippet box(one)}
  {@const amount = bets.get(one.on) ?? 0}
  <button
    class={[one.className, amount > 0 && 'staked', won !== null && covers(one.on, won) && 'won']}
    type="button"
    data-on={one.on}
    aria-label={one.label}
    onclick={() => lay(one.on)}
  >
    <span class="rl-label">{one.text}</span><b class="rl-stake">{amount ? count(amount) : ''}</b>
  </button>
{/snippet}

<dialog class={['den-roulette', spinning && 'spinning']} aria-label="La roulette" bind:this={panel}>
  <div class="bj-head">
    <p class="eyebrow">La roulette</p>
    <p class="bj-chips rl-chips">Jetons <b>{shownChips}</b></p>
    <button class="bj-fold" type="button" aria-label="Fermer la roulette" onclick={fold}>✕</button>
  </div>
  <div class="rl-stage">
    <svg viewBox="0 0 {R * 2} {R * 2}" class="rl-wheel" role="img" aria-label="La roue">
      <circle cx={R} cy={R} r={R - 1} class="rl-rim" />
      <circle cx={R} cy={R} r={R - 9} class="rl-track" />
      <g class="rl-turning" bind:this={turning}>
        {#each POCKETS as pocket (pocket.n)}
          <path d={pocket.d} class="rl-pocket {pocket.color}" />
          <text x={pocket.tx} y={pocket.ty} transform={pocket.turn} class="rl-number">{pocket.n}</text>
        {/each}
        <circle cx={R} cy={R} r="52" class="rl-cone" />
        <circle cx={R} cy={R} r="14" class="rl-hub" />
        <path d="M{R} {R - 30}V{R + 30}M{R - 30} {R}H{R + 30}" class="rl-spokes" />
      </g>
      <circle cx={R} cy={R - 88} r="4.2" class="rl-ball" bind:this={ball} />
    </svg>
    <div class="rl-side">
      <span class={result.color ? `rl-result ${result.color}` : 'rl-result'}>{result.text}</span>
      <div class="rl-history">
        {#each history as past (past.id)}<span class="rl-past {past.color}">{past.number}</span>{/each}
      </div>
      <p class="rl-line" role="status">{line}</p>
    </div>
  </div>
  <div class="rl-cloth">
    {@render box(spot('n:0', '0', 'green zero'))}
    <div class="rl-grid">
      {#each GRID as one (one.on)}{@render box(one)}{/each}
    </div>
    <div class="rl-columns">
      {#each COLUMNS as one (one.on)}{@render box(one)}{/each}
    </div>
    <div class="rl-dozens">
      {#each DOZENS as one (one.on)}{@render box(one)}{/each}
    </div>
    <div class="rl-evens">
      {#each EVENS as one (one.on)}{@render box(one)}{/each}
    </div>
  </div>
  <div class="rl-controls">
    <div class="rl-pick" role="radiogroup" aria-label="Valeur du jeton">
      {#each CHIPS as value (value)}
        <button class="rl-chip" type="button" role="radio" aria-checked={String(value === chip)} onclick={() => choose(value)}>{value}</button>
      {/each}
    </div>
    <span class="rl-total">{total ? `${count(total)} sur le tapis` : ''}</span>
    <div class="rl-actions">
      <button class="ghost rl-clear" type="button" disabled={busy || total === 0} onclick={clearBets}>Effacer</button>
      <button class="ghost rl-again" type="button" disabled={busy || lastBets.length === 0} onclick={sameAgain}>Même mise</button>
      <button class="button rl-spin" type="button" disabled={busy || total === 0} onclick={spinNow}>Lancer la bille</button>
    </div>
  </div>
</dialog>
