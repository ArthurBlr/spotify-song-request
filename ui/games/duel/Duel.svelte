<!-- « Duel »: the grid of 6 by 6, a button per square. The arrows move between the squares,
     Entrée or Espace puts a token; each square says where it is and whose it is. -->
<script>
  // @ts-check
  /** @type {import('../boards.js').BoardProps<ReturnType<typeof import('../../../lib/games/duel.js').view>>} */
  let { board, you, turn, over, colors, names, busy, play } = $props();

  // Where the keyboard is in the grid: the one square that Tab reaches.
  let focused = $state(0);
  /** @type {HTMLDivElement} */
  let grid;

  const columns = $derived([...Array(board.columns).keys()]);
  const rows = $derived([...Array(board.rows).keys()]);
  const lit = $derived(new Set(board.line));
  // This browser may put a token now.
  const mine = $derived(!over && you !== null && turn === you);

  /** What a screen reader says of the square at `index`: « Colonne 3, ligne 2, libre ». */
  function label(index) {
    const where = `Colonne ${(index % board.columns) + 1}, ligne ${Math.floor(index / board.columns) + 1}`;
    const seat = board.cells[index];
    if (seat === null) return `${where}, libre`;
    const whose = seat === you ? 'toi' : names[seat];
    return `${where}, ${whose}${lit.has(index) ? ', alignement gagnant' : ''}`;
  }

  function choose(index) {
    if (!mine || busy || board.cells[index] !== null) return;
    play({ col: index % board.columns, row: Math.floor(index / board.columns) });
  }

  /** The arrows, Début and Fin move in the grid, as in a table. */
  function move(event) {
    const width = board.columns;
    const size = board.cells.length;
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
    grid.querySelectorAll('button')[next].focus();
  }
</script>

<div class={['duel', you !== null && `you-${you}`, { mine, over }]} style:--seat-0={colors[0]} style:--seat-1={colors[1]} style:--mine={you === null ? null : colors[you]}>
  <!-- Tab reaches one square at a time, never the grid itself (-1): the grid only listens to the arrows. -->
  <div
    class="duel-grid"
    role="grid"
    tabindex="-1"
    aria-label="Grille du duel"
    aria-rowcount={board.rows}
    aria-colcount={board.columns}
    style:--columns={board.columns}
    bind:this={grid}
    onkeydown={move}
  >
    {#each rows as row (row)}
      <div class="duel-row" role="row">
        {#each columns as col (col)}
          {@const index = row * board.columns + col}
          {@const seat = board.cells[index]}
          <div class="duel-cell" role="gridcell">
            <button
              type="button"
              class={['duel-square', { taken: seat !== null, win: lit.has(index), last: board.last === index }]}
              tabindex={index === focused ? 0 : -1}
              aria-label={label(index)}
              aria-disabled={!mine || busy || seat !== null}
              onfocus={() => (focused = index)}
              onclick={() => choose(index)}
            >
              {#if seat !== null}<span class={['duel-token', `seat-${seat}`]}></span>{/if}
            </button>
          </div>
        {/each}
      </div>
    {/each}
  </div>
</div>
