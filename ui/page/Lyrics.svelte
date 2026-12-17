<!--
  The words of the track as it plays. They come from /api/lyrics, asked once per
  track, as [[ms, words]]; a track without them, or a server that goes without,
  shows a sentence in their place.

  They show in two places:
  - the panel: every line, the one being sung lit and kept in sight. It is in the
    card of the right column on three columns, and in the dialog drawn here
    elsewhere: the one panel moves between the two as the window crosses 1200px;
  - one line on the sky of scenery mode (LyricLine.svelte), under the progress
    bar, where the cards are put away.

  Both follow the position of the track that the page already knows from the
  server: one timer waits for the next line, set again whenever the server says
  where the music is (at each poll, a pause, a new track). Paused, the line stays.
  Nothing is written to the page between two lines, and nothing at all while
  neither place is in sight.
-->
<script>
  // @ts-check
  import { flushSync } from 'svelte';

  /**
   * `page`: { api, gridded, pane }, the page's way to ask the server, the media
   * query of three columns, and the card the panel goes to there. `sky`: what
   * the line of the sky says, { text, shown }, and `line` its node.
   */
  /** @type {{ page: any, sky: { text: string, shown: boolean }, line: HTMLElement }} */
  let { page, sky, line } = $props();

  // On the sky a line stays this long at most: past it, the singing has paused without the lyrics saying so.
  const LINE_MAX_MS = 10_000;
  // Each new line of the sky fades in, this fast.
  const FADE_MS = 220;
  // Someone who scrolls the panel reads on their own for this long before it follows the song again.
  const HOLD_MS = 6_000;
  // Where the line being sung is kept in the panel: this share of its height from the top.
  const SIGHT = 0.38;
  // What a line without words shows: the music plays on.
  const BREAK = '♪';

  const EMPTY = {
    idle: 'Rien en cours : les paroles s’affichent ici pendant un titre.',
    asking: 'Recherche des paroles…',
    none: 'Pas de paroles synchronisées pour ce titre.',
  };

  const lessMotion = matchMedia('(prefers-reduced-motion: reduce)');

  // The track that plays, as the page last saw it.
  /** @type {string | null} */
  let trackId = $state(null);
  // Its lyrics: [[ms, words]], or null; and whether the server has still to say. Read, never changed.
  /** @type {[number, string][] | null} */
  let lines = $state.raw(null);
  let asking = $state(false);
  // Where the track was when the server last said: { ms, paused, at }, `at` on performance.now().
  /** @type {{ ms: number, paused: boolean, at: number } | null} */
  let clock = null;
  let timer = 0;
  // What the sky's line says, and which line of the panel is lit: -1 for none.
  let written = '';
  let lit = $state(-1);
  // Whether the panel is on screen, and until when its reader is left alone.
  let inSight = false;
  let heldUntil = 0;
  /** @type {HTMLDialogElement} */
  let dialog;
  /** @type {HTMLDivElement} */
  let panel;
  /** @type {HTMLOListElement} */
  let list;

  const said = $derived(!trackId ? EMPTY.idle : asking ? EMPTY.asking : EMPTY.none);

  /**
   * What plays now, as /api/queue says it: the uri of the track, or null, and
   * `progress`, { ms, paused }. The page calls it at each answer.
   */
  export function follow(uri, progress) {
    clock = uri && progress ? { ms: progress.ms, paused: progress.paused, at: performance.now() } : null;
    if (uri !== trackId) {
      trackId = uri;
      lines = null;
      if (uri) {
        fetchLyrics(uri);
      } else {
        asking = false;
        fill();
      }
    }
    place();
  }

  /** The sky's line was put on the page, or taken off it: app.js says so. */
  export function moved() {
    place();
  }

  async function fetchLyrics(uri) {
    asking = true;
    fill();
    let found = null;
    try {
      const data = await page.api('/api/lyrics');
      // The track changed meanwhile: the next one asks for its own.
      if (uri !== trackId) return;
      if (data.id === uri && Array.isArray(data.lines) && data.lines.length) found = data.lines;
    } catch {
      if (uri !== trackId) return;
    }
    asking = false;
    lines = found;
    fill();
    place();
  }

  /** The lines of the track are drawn anew, or why there is none: the panel starts from the top. */
  function fill() {
    lit = -1;
    // The rows are on the page before the panel looks for the one to keep in sight.
    flushSync();
    list.scrollTop = 0;
  }

  /** Shows the line sung now, on the sky and in the panel, and waits for the next one. */
  function place() {
    clearTimeout(timer);
    const onSky = line.isConnected;
    const on = Boolean(lines && clock);
    sky.shown = on;
    if (!lines || !clock) {
      write('');
      return;
    }
    if (document.visibilityState !== 'visible' || (!onSky && !inSight)) return;
    // Under zero in the moment before the track starts.
    const at = clock.ms + (clock.paused ? 0 : performance.now() - clock.at);
    let index = -1;
    while (index + 1 < lines.length && lines[index + 1][0] <= at) index += 1;
    const current = lines[index];
    const fresh = current && at - current[0] < LINE_MAX_MS;
    if (onSky) write(fresh ? current[1] : '');
    if (inSight) light(index);
    if (clock.paused) return;
    // The filter leaves numbers only.
    const changes = /** @type {number[]} */ (
      [lines[index + 1]?.[0], onSky && fresh ? current[0] + LINE_MAX_MS : undefined].filter((ms) => ms !== undefined && ms > at)
    );
    // A little after the moment, so that the line it finds is the new one.
    if (changes.length) timer = setTimeout(place, Math.min(...changes) - at + 15);
  }

  /** Writes `text` on the sky when it changes, and fades it in. */
  function write(text) {
    if (text === written) return;
    written = text;
    sky.text = text;
    if (text && sky.shown && !lessMotion.matches && document.visibilityState === 'visible') {
      line.animate({ opacity: [0, 1] }, { duration: FADE_MS, easing: 'ease-out' });
    }
  }

  /** Lights line `index` of the panel, dims those already sung, and keeps it in sight. */
  function light(index) {
    if (index === lit) return;
    // The song went on by one line: the usual case, where the list glides.
    const step = lit >= 0 && index === lit + 1;
    lit = index;
    if (performance.now() < heldUntil) return;
    const row = /** @type {HTMLLIElement | undefined} */ (list.children[Math.max(index, 0)]);
    if (!row) return;
    const top = row.offsetTop + row.offsetHeight / 2 - list.clientHeight * SIGHT;
    // A jump to the place when the panel opens or the song moved far; a glide from one line to the next.
    list.scrollTo({ top, behavior: step && !lessMotion.matches ? 'smooth' : 'instant' });
  }

  /** The panel goes where the lyrics show: their card on three columns, the dialog elsewhere. */
  function home() {
    (page.gridded.matches ? page.pane : dialog).append(panel);
    if (page.gridded.matches && dialog.open) dialog.close();
  }

  /** Follows whether the panel is on screen: back in sight, the lines are put right at once. */
  function watchSight(node) {
    const observer = new IntersectionObserver((entries) => {
      // The observer never calls without an entry.
      inSight = /** @type {IntersectionObserverEntry} */ (entries.at(-1)).isIntersecting;
      if (!inSight) return;
      heldUntil = 0;
      lit = -1;
      place();
    });
    observer.observe(node);
    return () => observer.disconnect();
  }

  /** Whoever scrolls the list reads on their own for a while. */
  function watchReader(node) {
    const hold = () => (heldUntil = performance.now() + HOLD_MS);
    for (const type of ['wheel', 'touchmove', 'keydown']) node.addEventListener(type, hold, { passive: true });
  }

  $effect(() => {
    home();
    page.gridded.addEventListener('change', home);
    return () => page.gridded.removeEventListener('change', home);
  });
</script>

<!-- A page out of sight sets no timer; back in sight, the lines are put right at once. -->
<svelte:document onvisibilitychange={place} />

<!-- Where the page has no card for the lyrics: under 1200px. A click beside it closes it. -->
<dialog
  id="lyrics-dialog"
  class="card dialog lyrics-dialog"
  aria-labelledby="lyrics-title"
  bind:this={dialog}
  onclick={(event) => event.target === dialog && dialog.close()}
>
  <header class="journal-head">
    <h2 id="lyrics-title" class="eyebrow">Paroles</h2>
    <button id="lyrics-close" class="map-close" type="button" aria-label="Fermer les paroles" onclick={() => dialog.close()}>✕</button>
  </header>
  <!-- The panel: the list of the lines, or a sentence that says why there is none. home() moves it. -->
  <div class="lyrics" bind:this={panel} {@attach watchSight}>
    <!-- The list scrolls: the keyboard must reach it. -->
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <ol class="lyrics-lines" aria-label="Paroles du titre en cours" tabindex="0" hidden={!lines} bind:this={list} {@attach watchReader}>
      {#each lines ?? [] as row, i (row)}
        <li class={['lyrics-line', { break: !row[1], sung: i < lit, lit: i === lit }]}>{row[1] || BREAK}</li>
      {/each}
    </ol>
    <p class="empty lyrics-empty" hidden={Boolean(lines)}>{said}</p>
  </div>
</dialog>
