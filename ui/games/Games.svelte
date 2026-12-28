<!-- The games of the room: the list of them while the table is free, then the game on it:
     who plays, whose move it is and the time left for it, the board, the result, who watches. -->
<script>
  // @ts-check
  import { getContext } from 'svelte';

  import Picture from '../shared/Picture.svelte';
  import { BOARDS } from './boards.js';
  import { tokenColors } from './colors.js';

  const page = getContext('page');
  const pictureOf = getContext('pictureOf');

  // While it is open, the window asks for the table this often: it then counts among those who watch.
  const REFRESH_MS = 15_000;
  // The player whose move it is hears it once, when this many seconds are left.
  const HURRY_S = 10;

  /**
   * What GET /api/game answers (api/game.js, lib/games.js): the games there are, the table as
   * this browser may see it (null while it is free), and what this browser may do there.
   * @typedef {Pick<import('../../lib/games/base.js').Game, 'name' | 'title' | 'about' | 'launch' | 'seats' | 'moveMs'> & { dare: string | null }} GameInfo
   * @typedef {{ key: string, name: string, you: boolean, avatar: unknown }} Person
   * @typedef {{ how: 'line', winner: number, loser: null, line: number[] }
   *   | { how: 'draw', winner: null, loser: null, line: number[] }
   *   | { how: 'time' | 'gave-up', winner: number | null, loser: number, line: number[] }} Result
   * @typedef {{ v: number, game: string, title: string, players: (Person & { seat: number, gone: boolean })[], you: number | null,
   *   moveMs: number, board: unknown, watchers: Person[], dared: (Person & { left: number, ms: number }) | null }
   *   & ({ phase: 'waiting', turn: null, left: null, result: null, rematch: null }
   *     | { phase: 'playing', turn: number, left: number, result: null, rematch: null }
   *     | { phase: 'over', turn: null, left: null, result: Result, rematch: number })} Table
   * @typedef {{ sit: boolean, open: boolean, clear: boolean, why?: 'guest' | 'jailed' }} May
   * @typedef {{ games: GameInfo[], table: Table | null, may: May }} Answer
   */

  // What the server said last: read, never changed.
  let data = $state.raw(/** @type {Answer | null} */ (null));
  // While an action is on its way.
  let busy = $state(false);
  // The milliseconds left for the move, counted here from what the server said.
  let left = $state(0);
  // The component that draws the game on the table, once it is here.
  /** @type {import('svelte').Component<import('./boards.js').BoardProps<any>> | null} */
  let Board = $state.raw(null);
  let boardOf = '';
  /** @type {HTMLDialogElement} */
  let dialog;
  let refreshTimer = 0;
  let clockTimer = 0;
  let rematchTimer = 0;
  let deadline = 0;
  let loading = null;

  const table = $derived(data?.table ?? null);
  const may = $derived(data?.may ?? { sit: false, open: false, clear: false });
  // The seat of this browser, null when it watches.
  const me = $derived(table?.you ?? null);
  // Still at the table: a player who gave up has left it.
  const seated = $derived(me !== null && !table?.players[me]?.gone);
  const game = $derived(data?.games.find((one) => one.name === table?.game) ?? null);
  const names = $derived(table?.players.map((player) => player.name || 'Anonyme') ?? []);
  // The empty seats of a game that waits for its players.
  const empty = $derived(table && game ? Math.max(0, game.seats - table.players.length) : 0);
  const colors = $derived(table ? tokenColors(table.players.map((player) => pictureOf(`player-${player.seat}`, player).style.color)) : []);
  const seconds = $derived(Math.ceil(left / 1000));
  // The one person a game offered from their character waits for, null when anyone may sit.
  const dared = $derived(table?.phase === 'waiting' ? table.dared : null);
  const dareWords = $derived(game?.dare ?? '');

  /** What is said of the table, on screen and to a screen reader: whose move it is, then the result. */
  const status = $derived.by(() => {
    if (!table) return '';
    if (table.phase === 'waiting' && dared) {
      const name = dared.name || 'Anonyme';
      if (me !== null) return `En attente de ${name}…`;
      return dared.you ? `${names[0]} te défie ${dareWords}.` : `${names[0]} défie ${name} ${dareWords}.`;
    }
    if (table.phase === 'waiting') return me !== null ? 'En attente d’un adversaire…' : `${names[0]} attend un adversaire.`;
    if (table.phase === 'playing') {
      if (table.turn !== me) return `Au tour ${of(names[table.turn])}.`;
      return seconds <= HURRY_S ? `À toi de jouer : plus que ${HURRY_S} secondes !` : 'À toi de jouer.';
    }
    return outcome(table.result);
  });

  /** « de Bob », « d’Ana »: the e goes before a vowel. */
  function of(name) {
    return /^[aeiouyàâäéèêëîïôöûüù]/i.test(name) ? `d’${name}` : `de ${name}`;
  }

  /**
   * The result of a game, as this browser reads it.
   * @param {Result} result
   */
  function outcome({ winner, loser, how }) {
    if (winner === null && loser === null) return 'Match nul !';
    if (how === 'line') return winner === me ? 'Tu gagnes !' : `${names[winner]} gagne !`;
    const wins = winner === null ? '' : winner === me ? 'tu gagnes !' : `${names[winner]} gagne !`;
    const lost = how === 'time' ? (loser === me ? 'Temps écoulé' : `${names[loser]} n’a pas joué à temps`) : loser === me ? 'Tu abandonnes' : `${names[loser]} abandonne`;
    return wins ? `${lost} : ${wins}` : `${lost}.`;
  }

  /** Opens the window over the page, and follows the table while it is open. */
  export function open() {
    if (!dialog.open) dialog.showModal();
    load();
    clearInterval(refreshTimer);
    refreshTimer = setInterval(() => {
      if (document.visibilityState === 'visible') load();
    }, REFRESH_MS);
  }

  export function close() {
    if (dialog.open) dialog.close();
  }

  export function isOpen() {
    return dialog.open;
  }

  /**
   * What the last poll of the page said of the table (/api/queue `game`), null when it is
   * free: the window asks again when the table moved on since it last asked.
   * @param {{ v: number } | null} stamp
   */
  export function follow(stamp) {
    if (!dialog.open || !data) return;
    const want = stamp?.v ?? null;
    const have = table?.v ?? null;
    // A poll older than what an action of this window brought back says nothing new.
    if (want === have || (want !== null && have !== null && want < have)) return;
    load();
  }

  function closed() {
    clearInterval(refreshTimer);
    clearInterval(clockTimer);
    clearTimeout(rematchTimer);
  }

  /**
   * Takes what the server said: the table, and the clock of the move.
   * @param {Answer} next
   */
  function take(next) {
    data = next;
    clearInterval(clockTimer);
    // The time of the move, or the time a game offered to one person waits for them.
    const runs = next.table?.phase === 'playing' ? next.table.left : (next.table?.dared?.left ?? null);
    if (runs !== null) {
      deadline = performance.now() + runs;
      left = runs;
      clockTimer = setInterval(countDown, 250);
    } else {
      left = 0;
    }
    // Once its players had their chance at a rematch, anyone may open the next game: the window asks then.
    clearTimeout(rematchTimer);
    if (next.table?.rematch && next.may.sit && !next.may.open) rematchTimer = setTimeout(load, next.table.rematch + 300);
    if (next.table) fetchBoard(next.table.game);
  }

  /** The time of the move runs out: the server says what comes of it. */
  function countDown() {
    left = Math.max(0, deadline - performance.now());
    if (left > 0) return;
    clearInterval(clockTimer);
    setTimeout(load, 500);
  }

  /** Fetches the component of the game `name`, once. */
  function fetchBoard(name) {
    if (name === boardOf || !BOARDS[name]) return;
    boardOf = name;
    Board = null;
    BOARDS[name]().then(
      (module) => {
        if (boardOf === name) Board = module.default;
      },
      (err) => {
        console.error(err);
        boardOf = '';
        page.toast('Ce jeu n’a pas pu se charger. Réessaie dans un instant.', 'error');
      },
    );
  }

  /** Asks the server for the table, one ask at a time. */
  function load() {
    loading ??= (async () => {
      try {
        take(await page.api('/api/game'));
      } catch (err) {
        if (!page.handleGate(err)) page.toast(err.message, 'error');
      } finally {
        loading = null;
      }
    })();
    return loading;
  }

  /** Sends an action to the table: what it answers is drawn at once. */
  async function send(body) {
    busy = true;
    try {
      const answer = await page.api('/api/game', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      // The buttons that act are drawn from what the server said: it has answered once by then.
      take({ .../** @type {Answer} */ (data), table: answer.table, may: answer.may });
      return true;
    } catch (err) {
      if (!page.handleGate(err)) page.toast(err.message, 'error');
      if (err.data?.may) take({ .../** @type {Answer} */ (data), table: err.data.table, may: err.data.may });
      return false;
    } finally {
      busy = false;
    }
  }

  async function giveUp() {
    const others = names.filter((_, seat) => seat !== me).join(' et ');
    const sure = await page.confirm('Abandonner la partie', `Si tu abandonnes, ${others} gagne.`, 'Abandonner');
    if (sure) await send({ leave: true });
  }

  async function quit() {
    if (await send({ leave: true })) dialog.close();
  }

  async function clearTable() {
    const sure = await page.confirm('Vider la table', 'La partie s’arrête pour tout le monde, sans gagnant.', 'Vider');
    if (sure) await send({ clear: true });
  }
</script>

<dialog class="card dialog games-dialog" aria-labelledby="games-title" bind:this={dialog} onclose={closed}>
  <header class="games-head">
    <h2 id="games-title" class="eyebrow">Jeux</h2>
    <button type="button" class="games-close" aria-label="Fermer" onclick={() => dialog.close()}>✕</button>
  </header>

  {#if data && !table}
    <ul class="games-list" aria-label="Les jeux de la salle">
      {#each data.games as one (one.name)}
        <li class="games-card">
          <h3 class="games-card-title">{one.title}</h3>
          <p class="games-card-about">{one.about}</p>
          <p class="games-card-meta">{one.seats > 1 ? `${one.seats} joueurs` : 'Seul'} · {one.moveMs / 1000} s par coup</p>
          <button class="button" type="button" disabled={!may.open || busy} onclick={() => send({ open: one.name })}>{one.launch}</button>
        </li>
      {/each}
    </ul>
  {:else if table}
    <section class={['games-table', table.phase]} aria-labelledby="games-table-title">
      <h3 id="games-table-title" class="games-table-title">{table.title}</h3>
      <ul class={['games-players', { versus: game?.seats === 2 }]} aria-label="Joueurs">
        {#each table.players as player (player.seat)}
          <li
            class={['games-player', { turn: table.turn === player.seat, won: table.result?.winner === player.seat, gone: player.gone }]}
            style:--token={colors[player.seat]}
          >
            <Picture picture={pictureOf(`player-${player.seat}`, player)} />
            <span class="games-player-name">{names[player.seat]}{player.you ? ' (toi)' : ''}</span>
            {#if table.phase !== 'waiting'}<span class={['games-token', `seat-${player.seat}`]} aria-hidden="true"></span>{/if}
          </li>
        {/each}
        {#each Array(empty) as _, index (index)}
          <li class={['games-player', 'free', { kept: dared && index === 0 }]}>
            <span class="games-player-name">{dared && index === 0 ? `Place de ${dared.name || 'Anonyme'}${dared.you ? ' (toi)' : ''}` : 'Place libre'}</span>
          </li>
        {/each}
      </ul>

      <p class="games-status" role="status">{status}</p>

      {#if dared}
        <div
          class="games-clock dare"
          role="timer"
          aria-label={`Temps pour relever le défi : ${seconds} s`}
          style:--left={left / dared.ms}
          style:--token={colors[0]}
        >
          <span class="games-clock-bar"></span>
          <span class="games-clock-time" aria-hidden="true">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</span>
        </div>
      {:else if table.phase === 'playing'}
        <div
          class={['games-clock', { hurry: seconds <= HURRY_S }]}
          role="timer"
          aria-label={`Temps pour ce coup : ${seconds} s`}
          style:--left={left / table.moveMs}
          style:--token={colors[table.turn]}
        >
          <span class="games-clock-bar"></span>
          <span class="games-clock-time" aria-hidden="true">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</span>
        </div>
      {/if}

      {#if table.board && Board}
        <Board
          board={table.board}
          you={me}
          turn={table.turn}
          over={table.phase === 'over'}
          {colors}
          {names}
          {busy}
          play={(move) => send({ move })}
        />
      {/if}

      <div class="games-actions">
        {#if table.phase === 'waiting'}
          {#if me !== null}
            <button class="ghost" type="button" disabled={busy} onclick={() => send({ leave: true })}>Annuler</button>
          {:else if dared && !dared.you}
            <p class="games-hint">Ce défi est pour {dared.name || 'quelqu’un d’autre'} : toi, tu regardes.</p>
          {:else}
            <button class="button" type="button" disabled={!may.sit || busy} onclick={() => send({ join: true })}>Relever le défi</button>
          {/if}
        {:else if table.phase === 'playing'}
          {#if seated}<button class="ghost" type="button" disabled={busy} onclick={giveUp}>Abandonner</button>{/if}
        {:else if seated}
          <button class="button" type="button" disabled={!may.open || busy} onclick={() => send({ open: table.game })}>Rejouer</button>
          <button class="ghost" type="button" disabled={busy} onclick={quit}>Quitter</button>
        {:else if game}
          <button class="button" type="button" disabled={!may.open || busy} onclick={() => send({ open: game.name })}>{game.launch}</button>
        {/if}
        {#if table.phase === 'over' && !seated && may.sit && !may.open}
          <p class="games-hint">Les joueurs ont la main pour une revanche : encore un instant.</p>
        {/if}
        {#if may.clear}
          <button class="admin-button" type="button" disabled={busy} onclick={clearTable}>Vider la table</button>
        {/if}
      </div>
    </section>
  {/if}

  {#if data && !may.sit}
    <p class="games-note">
      {may.why === 'jailed' ? 'Tu es en prison : tu regardes, sans jouer.' : 'Tu regardes en invité : demande ton lien personnel à l’admin pour jouer.'}
    </p>
  {/if}

  {#if table?.watchers.length}
    <div class="games-watchers">
      <span class="games-watchers-label">Dans le public</span>
      <ul aria-label="Qui regarde">
        {#each table.watchers as one (one.key)}
          <li title={one.name || 'Anonyme'}>
            <Picture picture={pictureOf(`watcher-${one.key}`, one)} /><span class="sr-only">{one.name || 'Anonyme'}{one.you ? ' (toi)' : ''}</span>
          </li>
        {/each}
      </ul>
    </div>
  {/if}
</dialog>
