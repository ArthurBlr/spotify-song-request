<!-- A high five someone offers this browser: who, a button to take it, and the time left,
     a bar that runs out. It takes nothing over: no focus, nothing in the way of the page,
     and it goes by itself when the offer lapses. A click on their character takes it too. -->
<script>
  // @ts-check
  import Picture from '../shared/Picture.svelte';

  /** @type {{ page: { take: (key: string) => void } }} */
  let { page } = $props();

  /** @typedef {{ key: string, name: string, at: number, left: number, picture: HTMLElement }} Offer */
  /** @type {Offer | null} */
  let offer = $state.raw(null);
  let timer = 0;

  /** Shows the high five offered to this browser, `next`, or none: it goes once its seconds are up. */
  export function show(next) {
    clearTimeout(timer);
    offer = next;
    if (next) timer = setTimeout(() => (offer = null), Math.max(1, next.left) * 1000);
  }

  function take() {
    if (!offer) return;
    const { key } = offer;
    show(null);
    page.take(key);
  }
</script>

<!-- Always there, so that a screen reader hears it arrive. -->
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
