<!-- The arcade cabinet in the corner of the back room: the room opens it when the cabinet
     is pressed, and takes it out of the page when it is closed; secret.css draws its frame.
     Its games run on one canvas, all in this page and none on the server: their rules are
     lib/secret/arcade/, each drawn by a component of its own (games.js). The best score of
     each is kept in this browser.

     Keys: the arrows and space, while the cabinet has the keyboard; on a touch screen, the
     buttons under the screen. Escape goes back to the list of games. -->
<script module>
  import { CABINET } from '../../../lib/secret/arcade/index.js';
  import { GAMES } from './games.js';
  import { H, W } from './screen.js';

  const STORE = 'sr_arcade';

  // Each game's component, once its file is here: fetched with the cabinet's own.
  const components = {};
  for (const [name, load] of Object.entries(GAMES)) load().then((module) => (components[name] = module.default), () => {});

  function bests() {
    try {
      const kept = JSON.parse(localStorage.getItem(STORE) ?? '{}');
      return kept && typeof kept === 'object' ? kept : {};
    } catch {
      return {};
    }
  }

  /** Keeps `score` as the record of `name` when it is one: whether it is. */
  function keep(name, score) {
    const all = bests();
    if (!(score > (all[name] ?? 0))) return false;
    all[name] = score;
    try {
      localStorage.setItem(STORE, JSON.stringify(all));
    } catch {
      // Then it is only this time's.
    }
    return true;
  }

  const KEYS = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', ' ': 'fire', Enter: 'fire', q: 'left', d: 'right', z: 'up', s: 'down', a: 'left', w: 'up' };

  const PADS = [
    ['◀', 'left', 'Gauche'],
    ['▲', 'up', 'Tourner'],
    ['▼', 'down', 'Descendre'],
    ['▶', 'right', 'Droite'],
    ['●', 'fire', 'Action'],
  ];
</script>

<script>
  import { flushSync } from 'svelte';

  // `page`: { closed() }: what the room does when the cabinet is closed from its own button.
  let { page } = $props();

  let panel;
  let canvas;
  let list;
  let ctx = $state.raw(null);
  let game = $state(null); // the game running, by name, or null on the list
  let Game = $state.raw(null);
  let round = $state(0); // each game started is a new one
  let running = $state.raw(null);
  let records = $state.raw(bests());
  const held = new Set(); // 'left', 'right', 'up', 'down', 'fire'

  const chosen = $derived(CABINET.find((one) => one.name === game));

  function press(action) {
    if (action === 'back') return showList();
    running?.press(action);
  }

  function onKey(event) {
    if (event.key === 'Escape' && game) {
      event.preventDefault();
      event.stopPropagation();
      return showList();
    }
    const action = KEYS[event.key];
    if (!action || !game) return;
    // The arrows play here: they neither scroll the page nor reach its shortcuts.
    event.preventDefault();
    event.stopPropagation();
    if (event.type === 'keydown') {
      held.add(action);
      press(action);
    } else {
      held.delete(action);
    }
  }

  /** A button under the screen, for touch: held like a key, repeated like one. */
  function pad(node, action) {
    let repeat = 0;
    const up = () => {
      held.delete(action);
      clearInterval(repeat);
    };
    const down = (event) => {
      event.preventDefault();
      node.setPointerCapture?.(event.pointerId);
      held.add(action);
      press(action);
      clearInterval(repeat);
      if (action !== 'fire' && action !== 'up') repeat = setInterval(() => press(action), 110);
    };
    // A click from the keyboard, Enter or space on the button.
    const click = (event) => {
      if (event.detail === 0) press(action);
    };
    node.addEventListener('pointerdown', down);
    node.addEventListener('pointerup', up);
    node.addEventListener('pointercancel', up);
    node.addEventListener('lostpointercapture', up);
    node.addEventListener('click', click);
    return up;
  }

  async function play(name) {
    held.clear();
    running = null;
    game = name;
    round += 1;
    Game = components[name] ?? null;
    flushSync();
    canvas.focus();
    if (!Game) {
      const { default: loaded } = await GAMES[name]();
      if (game === name) Game = loaded;
    }
  }

  function showList() {
    game = null;
    Game = null;
    running = null;
    held.clear();
    records = bests();
    flushSync();
    list.querySelector('.ar-game')?.focus();
  }

  function close() {
    page.closed?.();
  }

  $effect(() => {
    const screen = canvas.getContext('2d');
    screen.scale(2, 2);
    ctx = screen;
    panel.show();
    list.querySelector('.ar-game')?.focus();
    // Closed: the game in it is left where it was.
    return () => {
      held.clear();
      panel.close();
    };
  });
</script>

<dialog class={['den-arcade-panel', game && 'playing']} aria-label="Borne d’arcade" bind:this={panel} onkeydown={onKey} onkeyup={onKey}>
  <div class="bj-head">
    <p class="eyebrow ar-title">{chosen?.title ?? 'Borne d’arcade'}</p>
    <button type="button" class="bj-fold ar-back" aria-label="Retour aux jeux" hidden={!game} onclick={showList}>←</button>
    <button type="button" class="bj-fold ar-close" aria-label="Fermer la borne" onclick={close}>✕</button>
  </div>
  <div class="ar-list" hidden={Boolean(game)} bind:this={list}>
    {#each CABINET as one (one.name)}
      <button type="button" class="ar-game" data-game={one.name} onclick={() => play(one.name)}
        ><b>{one.title}</b><small>{records[one.name] ? `Record ${records[one.name]}` : 'Pas encore de record'}</small></button
      >
    {/each}
  </div>
  <div class="ar-screen" hidden={!game}><canvas width={W * 2} height={H * 2} tabindex="0" aria-label="L’écran de la borne" bind:this={canvas}></canvas></div>
  <p class="ar-hint">{chosen?.hint ?? 'Choisis un jeu. Les records restent dans ce navigateur.'}</p>
  <div class="ar-pads" hidden={!game}>
    {#each PADS as [label, action, name] (action)}
      <button type="button" class="ar-pad" aria-label={name} {@attach (node) => pad(node, action)}>{label}</button>
    {/each}
  </div>
  {#if Game && ctx}
    {#key round}
      <Game {ctx} {held} {bests} {keep} bind:this={running} />
    {/key}
  {/if}
</dialog>
