<!-- The soundboard and the options as menus: each button opens one panel above the page, under
     the button, and one at a time. A scroll, a resize, Escape, a click elsewhere or a choice in
     the options puts it away. The buttons and the options are nodes of the page (avatars.js
     holds some of them from the start): this part opens and closes them, and draws nothing.
     Below 860px the soundboard is an ordinary card behind its tab, and its button is hidden. -->
<script>
  // @ts-check
  import { flushSync, getContext } from 'svelte';
  import { on } from 'svelte/events';

  const page = getContext('page');

  /** @typedef {{ button: HTMLElement, panel: HTMLElement }} Pop */

  // [{ button, panel }]: the soundboard's first, then the options'.
  /** @type {{ pops: Pop[] }} */
  let { pops } = $props();
  const [sounds, options] = $derived(pops);

  // The one that is open, or null.
  /** @type {Pop | null} */
  let open = $state.raw(null);
  let flashTimer = 0;

  // The buttons and the panels say whether they are open.
  $effect(() => {
    for (const pop of pops) {
      pop.panel.classList.toggle('open', pop === open);
      pop.button.setAttribute('aria-expanded', String(pop === open));
    }
  });

  $effect(() => {
    const off = pops.map((pop) => on(pop.button, 'click', () => (open === pop ? close() : show(pop))));
    // A choice in the options puts them away.
    off.push(
      on(options.panel, 'click', (event) => {
        // A click lands on an element.
        if (/** @type {Element} */ (event.target).closest('button')) close();
      }),
    );
    return () => {
      for (const stop of off) stop();
    };
  });

  function close() {
    open = null;
    flushSync();
  }

  function show(pop) {
    open = pop;
    flushSync();
    // Under the button, its right edge on the button's, and never off the screen.
    const at = pop.button.getBoundingClientRect();
    const width = pop.panel.offsetWidth;
    pop.panel.style.top = `${Math.round(at.bottom + 8)}px`;
    pop.panel.style.left = `${Math.round(Math.max(8, Math.min(at.right - width, innerWidth - width - 8)))}px`;
  }

  /** Whether one of them is open. */
  export function isOpen() {
    return open !== null;
  }

  /** Someone played a sound: with the soundboard shut, its button flashes in their colour. */
  export function flash(person) {
    if (page.narrow.matches || open === sounds) return;
    const button = sounds.button;
    button.style.setProperty('--hit', page.portrait(person).style.color);
    button.classList.add('flash');
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => button.classList.remove('flash'), 700);
  }

  function pointerDown(event) {
    if (!pops.some((pop) => pop.panel.contains(event.target) || pop.button.contains(event.target))) close();
  }

  function keyDown(event) {
    if (event.key !== 'Escape' || !open) return;
    const { button } = open;
    close();
    button.focus();
  }

  // The panels are placed once: a scroll or a resize puts them away rather than leave them adrift.
  function scrolled(event) {
    if (!pops.some((pop) => pop.panel.contains(event.target))) close();
  }
</script>

<svelte:document onpointerdown={pointerDown} onkeydown={keyDown} />
<svelte:window onresize={close} onscrollcapture={scrolled} />
