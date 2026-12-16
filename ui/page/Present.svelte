<!-- How many people have the page open, beside the title: a headphone and a number. The
     whole sentence is for screen readers and the tooltip. In the mode « sur invitation »,
     those who watch without a link are counted apart. -->
<script>
  // @ts-check
  // { count, guests } as last said, or null before the first time.
  let shown = $state.raw(/** @type {{ count: number, guests: number } | null} */ (null));

  const count = $derived(shown?.count ?? 0);
  const guests = $derived(shown?.guests ?? 0);
  const people = $derived(count > 1 ? `${count} personnes en ligne` : count === 1 ? '1 personne en ligne' : '');
  const watching = $derived(guests > 0 ? `${guests} ${guests > 1 ? 'invités' : 'invité'}` : '');
  const said = $derived(people && watching ? `${people} + ${watching}` : people || watching);

  /** `count` people have the page open; `guests`, in the mode « sur invitation », watch without a link besides them. */
  export function show(people, others = 0) {
    shown = { count: people, guests: others };
  }
</script>

<p
  id="present"
  class="present"
  hidden={!(count > 0) && !(guests > 0)}
  title={shown && (watching ? `${said}. Les invités regardent et écoutent, sans lien personnel : ils ne peuvent rien faire.` : said)}
>
  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 16v-4a8 8 0 0 1 16 0v4M4 14h3v6H5.5A1.5 1.5 0 0 1 4 18.5zM20 14h-3v6h1.5a1.5 1.5 0 0 0 1.5-1.5z"/></svg>
  <span id="present-count" aria-hidden="true">{shown ? (guests > 0 ? `${count} + ${guests}` : String(count)) : ''}</span><span id="present-label" class="sr-only">{said}</span>
</p>
