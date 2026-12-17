<!-- « Bataille navale »: the two grids of 8 by 8, in the port of the megapolis. A player first
     lays their fleet (a layout drawn here, « Mélanger » for another, « Prêt » to send it), then
     shoots at the other's grid, whose squares are buttons: the arrows move between them, Entrée
     or Espace fires. Each square says where it is and what it holds; a line says, in words, what
     the last shot did. Those who watch see both grids, the shots and the ships sunk only. -->
<script>
  // @ts-check
  import { randomFleet } from './layout.js';
  import { squaresOf } from '../../../lib/games/naval.js';

  /** @type {import('../boards.js').BoardProps<import('../../../lib/games/naval.js').NavalView>} */
  let { board, you, turn, over, colors, names, busy, play } = $props();

  const LETTERS = 'ABCDEFGH';

  // The layout this browser offers to send, until its fleet is placed.
  let proposal = $state.raw(randomFleet());
  // Where the keyboard is in the grid to shoot at: the one square that Tab reaches.
  let focused = $state(0);

  const columns = $derived([...Array(board.columns).keys()]);
  const rows = $derived([...Array(board.rows).keys()]);
  const placing = $derived(!board.placed.every(Boolean));
  // Whose fleet is being placed, while one is.
  const placer = $derived(board.placed[0] ? 1 : 0);
  // The grids, by the seat that owns them: for a player, the one to shoot at first, then their own.
  const seas = $derived(you === null ? [0, 1] : placing ? [you] : [1 - you, you]);
  // This browser may fire now.
  const aiming = $derived(!over && !placing && you !== null && turn === you);
  // This browser lays its fleet now, or may prepare it while the other lays theirs.
  const laying = $derived(!over && you !== null && !board.placed[you]);
  // The winning ship, in the grid of the one who lost.
  const lit = $derived(new Set(board.line));
  const loser = $derived(board.line.length && board.last ? 1 - board.last.seat : null);

  /** « de Bob », « d’Ana »: the e goes before a vowel. */
  function of(name) {
    return /^[aeiouyàâäéèêëîïôöûüù]/i.test(name) ? `d’${name}` : `de ${name}`;
  }

  /** « B4 »: the column by its letter, the row by its number from 1. */
  function where(square) {
    return `${LETTERS[square % board.columns]}${Math.floor(square / board.columns) + 1}`;
  }

  /**
   * The ships to draw in the grid of `owner`: their own fleet, or the layout offered while they
   * lay it; for the others, only the ships sunk, until the game is over.
   * @param {number} owner
   */
  function shipsOf(owner) {
    const waters = board.waters[owner];
    if (owner === you && laying) return proposal.map((ship) => /** @type {number[]} */ (squaresOf(ship)));
    return waters.ships ?? waters.sunk;
  }

  /**
   * Each square of the grid of `owner`, as it is drawn and said.
   * @param {number} owner
   */
  function squaresIn(owner) {
    const waters = board.waters[owner];
    const sunk = new Set(waters.sunk.flat());
    /** @type {Map<number, { bow: boolean, stern: boolean, across: boolean }>} */
    const hull = new Map();
    for (const ship of shipsOf(owner)) {
      for (const [i, square] of ship.entries()) {
        hull.set(square, { bow: i === 0, stern: i === ship.length - 1, across: ship[1] - ship[0] === 1 });
      }
    }
    return rows.map((row) =>
      columns.map((col) => {
        const square = row * board.columns + col;
        const shot = waters.shots[square];
        const last = board.last?.at === square && board.last.seat !== owner;
        return {
          square,
          shot,
          ship: hull.get(square) ?? null,
          sunk: sunk.has(square),
          last,
          win: owner === loser && lit.has(square),
          label: label(owner, square, shot, hull.has(square), sunk.has(square), last),
        };
      }),
    );
  }

  /** What a screen reader says of a square: « B4, touché », « C2, ton navire ». */
  function label(owner, square, shot, ship, sunk, last) {
    let what;
    if (owner === you) {
      what = ship ? (sunk ? 'ton navire, coulé' : shot === 'hit' ? 'ton navire, touché' : 'ton navire') : shot ? 'tir dans l’eau' : 'eau';
    } else {
      what = sunk ? 'coulé' : shot === 'hit' ? 'touché' : shot === 'miss' ? 'dans l’eau' : ship ? 'navire' : 'pas encore visé';
    }
    return `${where(square)}, ${what}${last ? ', dernier tir' : ''}`;
  }

  /** The ships of the fleet of `owner`, the longest first, and whether each is sunk. */
  function tally(owner) {
    const sunk = board.waters[owner].sunk.map((ship) => ship.length);
    return board.fleet.map((length) => {
      const at = sunk.indexOf(length);
      if (at >= 0) sunk.splice(at, 1);
      return { length, sunk: at >= 0 };
    });
  }

  /** What just happened, in words, then what comes next: on screen, and said to a screen reader. */
  const news = $derived.by(() => {
    if (placing) {
      if (over) return { kind: '', text: '' };
      if (you === placer) return { kind: '', text: 'Place ta flotte : « Mélanger » en propose une autre, « Prêt » la met à l’eau.' };
      if (laying) return { kind: '', text: `${names[placer]} place sa flotte. Prépare la tienne en attendant.` };
      if (you !== null) return { kind: '', text: `Ta flotte est à l’eau. ${names[placer]} place la sienne…` };
      return { kind: '', text: `${names[placer]} place sa flotte…` };
    }
    const last = board.last;
    let said = '';
    let kind = '';
    if (last) {
      kind = last.sunk.length ? 'sunk' : last.hit ? 'hit' : 'miss';
      const size = `${last.sunk.length} cases`;
      if (last.seat === you) {
        said = { sunk: `Coulé en ${where(last.at)} : un navire de ${size} !`, hit: `Touché en ${where(last.at)} !`, miss: `Dans l’eau en ${where(last.at)}.` }[kind];
      } else {
        const sunk = you === null ? `coulé, un navire de ${size}.` : `coulé, ton navire de ${size}.`;
        said = `${names[last.seat]} tire en ${where(last.at)} : ${{ sunk, hit: 'touché.', miss: 'dans l’eau.' }[kind]}`;
      }
    }
    if (over || turn === null) return { kind, text: said };
    let next;
    if (turn === you) next = !last ? 'Les flottes sont à l’eau : à toi de tirer le premier.' : last.seat === you ? 'Tu rejoues.' : 'À toi de tirer.';
    else if (!last) next = `Les flottes sont à l’eau : ${names[turn]} tire le premier.`;
    else if (last.seat === turn) next = `${names[turn]} rejoue.`;
    else next = you === null ? `${names[turn]} vise la flotte ${of(names[1 - turn])}…` : `${names[turn]} vise ta flotte…`;
    return { kind, text: said ? `${said} ${next}` : next };
  });

  function shuffle() {
    proposal = randomFleet();
  }

  function ready() {
    if (busy || you === null || turn !== you || !laying) return;
    play({ fleet: proposal });
  }

  function fire(square, shot) {
    if (!aiming || busy || shot !== null) return;
    play({ col: square % board.columns, row: Math.floor(square / board.columns) });
  }

  /**
   * The arrows, Début and Fin move in the grid to shoot at, as in a table.
   * @param {KeyboardEvent & { currentTarget: HTMLDivElement }} event
   */
  function move(event) {
    const width = board.columns;
    const size = board.columns * board.rows;
    const col = focused % width;
    const next = {
      ArrowRight: col < width - 1 ? focused + 1 : focused,
      ArrowLeft: col > 0 ? focused - 1 : focused,
      ArrowDown: focused + width < size ? focused + width : focused,
      ArrowUp: focused - width >= 0 ? focused - width : focused,
      Home: event.ctrlKey ? 0 : focused - col,
      End: event.ctrlKey ? size - 1 : focused - col + width - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    focused = next;
    event.currentTarget.querySelectorAll('button')[next].focus();
  }
</script>

{#snippet squares(/** @type {number} */ owner, /** @type {boolean} */ shoot)}
  <div class="naval-axis" aria-hidden="true">
    <span></span>
    {#each columns as col (col)}<span>{LETTERS[col]}</span>{/each}
  </div>
  {#each squaresIn(owner) as line, row (row)}
    <div class="naval-row" role="row">
      <span class="naval-axis-row" aria-hidden="true">{row + 1}</span>
      {#each line as cell (cell.square)}
        {@const classes = [
          'naval-square',
          cell.shot,
          cell.ship && ['ship', { bow: cell.ship.bow, stern: cell.ship.stern, across: cell.ship.across }],
          { sunk: cell.sunk, last: cell.last, win: cell.win },
        ]}
        {#if shoot}
          <div class="naval-cell" role="gridcell">
            <button
              type="button"
              class={classes}
              tabindex={cell.square === focused ? 0 : -1}
              aria-label={cell.label}
              aria-disabled={!aiming || busy || cell.shot !== null}
              onfocus={() => (focused = cell.square)}
              onclick={() => fire(cell.square, cell.shot)}
            ><span class="naval-mark"></span></button>
          </div>
        {:else}
          <div class="naval-cell" role="cell">
            <span class={classes}><span class="naval-mark"></span><span class="sr-only">{cell.label}</span></span>
          </div>
        {/if}
      {/each}
    </div>
  {/each}
{/snippet}

<div class={['naval', you !== null && `you-${you}`, { aiming, over, placing }]} style:--seat-0={colors[0]} style:--seat-1={colors[1]} style:--mine={you === null ? null : colors[you]}>
  <p class={['naval-news', news.kind]} aria-live="polite">{news.text}</p>

  <div class="naval-seas">
    {#each seas as owner (owner)}
      {@const own = owner === you}
      {@const shoot = you !== null && !own}
      {@const title = own ? 'Ta flotte' : `Flotte ${of(names[owner] ?? '')}`}
      <section
        class={['naval-sea', { own, target: shoot, small: own && !placing && !over }]}
        aria-label={title}
        style:--hull={colors[owner]}
        style:--shot={colors[1 - owner]}
      >
        <h4 class="naval-sea-title">{title}</h4>
        <!-- The grid to shoot at is a grid of buttons, the arrows moving between them; the others are tables to read.
             Tab reaches one square at a time, never the grid itself (-1): the grid only listens to the arrows. -->
        {#if shoot}
          <div class="naval-grid" role="grid" tabindex="-1" aria-label={title} aria-rowcount={board.rows} aria-colcount={board.columns} onkeydown={move}>
            {@render squares(owner, true)}
          </div>
        {:else}
          <div class="naval-grid" role="table" aria-label={title} aria-rowcount={board.rows} aria-colcount={board.columns}>
            {@render squares(owner, false)}
          </div>
        {/if}
        <p class="naval-tally">
          <span class="sr-only">{tally(owner).filter((ship) => !ship.sunk).length} navires à flot sur {board.fleet.length}</span>
          {#each tally(owner) as ship, i (i)}
            <span class={['naval-tally-ship', { sunk: ship.sunk }]} style:--length={ship.length} aria-hidden="true"></span>
          {/each}
        </p>
        {#if own && laying}
          <div class="naval-place">
            <button class="ghost" type="button" disabled={busy} onclick={shuffle}>Mélanger</button>
            <button class="button" type="button" disabled={busy || turn !== you} onclick={ready}>Prêt</button>
          </div>
        {/if}
      </section>
    {/each}
  </div>
</div>
