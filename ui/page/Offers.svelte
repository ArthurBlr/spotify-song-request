<!-- What someone offers this browser, each in a notice of its own: a high five, and a game
     at the table of the room. Who, a button to take it, and the time left, a bar that runs
     out. They take nothing over: no focus, nothing in the way of the page, and each goes by
     itself when the offer lapses. Both may be there at once: the game above, the high five
     nearer the crowd. A click on the character of whoever offers takes it too. -->
<script>
  // @ts-check
  import Picture from '../shared/Picture.svelte';

  /** @type {{ page: { take: (key: string) => void, accept: (key: string) => void } }} */
  let { page } = $props();

  /** @typedef {{ key: string, name: string, at: number, left: number, picture: HTMLElement }} Offer */
  /** @typedef {Offer & { words: string }} Dare A game offered: `words` follow « te défie », as in « en duel ». */
  /** @type {Offer | null} */
  let offer = $state.raw(null);
  /** @type {Dare | null} */
  let challenge = $state.raw(null);
  let offerTimer = 0;
  let dareTimer = 0;

  /** Shows the high five offered to this browser, `next`, or none: it goes once its seconds are up. */
  export function show(next) {
    clearTimeout(offerTimer);
    offer = next;
    if (next) offerTimer = setTimeout(() => (offer = null), Math.max(1, next.left) * 1000);
  }

  /** Shows the game offered to this browser, `next`, or none: the same way. */
  export function dare(next) {
    clearTimeout(dareTimer);
    challenge = next;
    if (next) dareTimer = setTimeout(() => (challenge = null), Math.max(1, next.left) * 1000);
  }

  function take() {
    if (!offer) return;
    const { key } = offer;
    show(null);
    page.take(key);
  }

  function accept() {
    if (!challenge) return;
    const { key } = challenge;
    dare(null);
    page.accept(key);
  }
</script>

<div class="offers">
  <!-- Always there, so that a screen reader hears them arrive. -->
  <div id="dare-notice" class="five-notice dare-notice" role="status" hidden={!challenge}>
    {#if challenge}
      {#key challenge.at}
        <span class="five-who"><Picture picture={challenge.picture} /></span>
        <span class="five-words"><strong>{challenge.name || 'Quelqu’un'}</strong> te défie {challenge.words}</span>
        <button class="five-take" type="button" onclick={accept}><span aria-hidden="true">⚔️</span> Relever</button>
        <span class="five-time" style:animation-duration="{challenge.left}s" aria-hidden="true"></span>
      {/key}
    {/if}
  </div>
  <div id="five-notice" class="five-notice" role="status" hidden={!offer}>
    {#if offer}
      {#key offer.at}
        <span class="five-who"><Picture picture={offer.picture} /></span>
        <span class="five-words"><strong>{offer.name || 'Quelqu’un'}</strong> te propose un tope-là</span>
        <button class="five-take" type="button" onclick={take}><span aria-hidden="true">✋</span> Tope !</button>
        <span class="five-time" style:animation-duration="{offer.left}s" aria-hidden="true"></span>
      {/key}
    {/if}
  </div>
</div>
