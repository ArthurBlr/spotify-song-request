<!--
  The map of the megacity, inside its dialog: a pin for each place of the
  scenery over the drawing (drawing.js), the same places as a list for a phone,
  a tip under the pointer, and the question asked before a trip. Choosing a
  place takes the whole room there: the server holds where the room is (the
  `travel` field of POST /api/queue) and every page follows it (scenery.js).
  After a trip nobody travels for two minutes, except the admin; the map shows
  how long is left.

  A page may also give the map a place of its own (placeApart, in
  ui/page/main.svelte.js): one more pin, drawn for this browser alone, that
  takes this browser alone there. While the page is there, the map says so,
  and the place of the room is the way back.
-->
<script>
  // @ts-check
  import { flushSync } from 'svelte';

  import { ART, clock, HIGH, ICONS, SPOTS, WIDE } from './drawing.js';

  /**
   * `dialog`: the dialog of the page, where the map is drawn. `view`: what the
   * polls say, { waitUntil, jailed, admin, guest }, and `apart`, the place of
   * this browser alone, or null. `page`: { go(name), placeShown() }, a trip of
   * the room (a promise of whether it left), and the place the page shows.
   */
  let { dialog, view, page } = $props();

  // A phone, upright or on its side: too low a screen leaves the sheet so small that its pins cover
  // each other, and the places are then picked from the list. The same query as in map.css.
  const narrowQuery = matchMedia('(max-width: 619.98px), (max-height: 499.98px)');

  let narrow = $state(narrowQuery.matches);
  // Where the room is, where this page is, and the time, as the map last looked: at each paint.
  let room = $state(/** @type {string | null} */ (null));
  let where = $state(/** @type {string | null} */ (null));
  let now = $state(Date.now());
  // The place the question asks about, and the last one it asked about (the panel keeps its words while it hides).
  let chosen = $state(/** @type {string | null} */ (null));
  let asked = $state(/** @type {string | null} */ (null));
  // The place whose tip shows, and the last one it showed.
  let tipped = $state(/** @type {string | null} */ (null));
  let tipName = $state(/** @type {string | null} */ (null));
  // Whether the trip asked for is on its way.
  let departing = $state(false);
  let ticking = 0;
  // The empty aria-hidden of the pins on a phone, as the map written by hand had it and its browser
  // test reads it: Svelte's types only know true and false for that attribute.
  const PIN_HIDDEN = /** @type {'true'} */ (/** @type {string} */ (''));

  const apart = $derived(view.apart);
  /** A place by its name: one of the room's, or the one apart. */
  const spotOf = (name) => (apart && name === apart.key ? apart : SPOTS[name]);
  const isApart = (name) => Boolean(apart) && name === apart.key;
  const iconOf = (name) => ICONS[name] ?? spotOf(name)?.icon ?? '';

  const names = $derived([...Object.keys(SPOTS), ...(apart ? [apart.key] : [])]);
  // Around the map, from west to east, for a list that reads like the map.
  const listed = $derived([...names].sort((a, b) => spotOf(a).x - spotOf(b).x));

  const left = $derived(Math.max(0, Math.ceil((view.waitUntil - now) / 1000)));
  const away = $derived(where !== room);

  /** Why the room cannot leave now: the words of it, or '' when it can. */
  const locked = $derived.by(() => {
    if (view.guest) return 'En invité : la carte se regarde, il faut ton lien personnel pour voyager.';
    if (view.jailed) return 'En prison : la carte attendra ta sortie.';
    return left && !view.admin ? `Prochain départ dans ${clock(left)}` : '';
  });

  /**
   * Why `name` is out of reach now, or '': the place apart takes nobody else,
   * and going back up to the room takes nobody either, so neither waits.
   */
  function lockedFor(name) {
    if (isApart(name) || (away && name === room)) return '';
    return locked;
  }

  const status = $derived(
    away
      ? `Rien que toi ici · la salle est ${SPOTS[room].to}`
      : view.jailed || view.guest
        ? locked
        : left
          ? view.admin
            ? `Admin : pas d’attente pour toi · les autres ${clock(left)}`
            : locked
          : 'Prêt au départ : choisis un lieu',
  );

  /** What the button of a place says after its name, for a screen reader. */
  function stateOf(name) {
    const out = lockedFor(name);
    return name === where ? ', vous êtes ici' : away && name === room ? ', la salle est ici' : out ? `, ${out}` : '';
  }

  /** The classes a place has, on its pin and in the list. */
  const marks = (name) => ({
    here: name === where,
    room: away && name === room,
    locked: Boolean(lockedFor(name)) && name !== where,
    chosen: name === chosen,
  });

  // The tip of a place beside its pin: its name, its hour, its line, and what a click does.
  const tipSpot = $derived(tipName && spotOf(tipName));
  const tipLocked = $derived(tipName ? lockedFor(tipName) : '');
  const tipNext = $derived.by(() => {
    if (!tipName) return '';
    if (tipName === where) return 'Vous êtes ici';
    if (isApart(tipName)) return tipSpot.alone;
    if (away && tipName === room) return 'Remonter : la salle est ici';
    return tipLocked || `${away ? 'Remonter et emmener' : 'Emmener'} tout le monde ${tipSpot.to}`;
  });

  // The question before a trip.
  const askedSpot = $derived(asked && spotOf(asked));
  const askedHere = $derived(asked === where);
  // Back up to the room, from the place apart: nothing to wait for.
  const askedUp = $derived(away && asked === room);
  const askedLocked = $derived(asked ? lockedFor(asked) : '');
  const question = $derived.by(() => {
    if (!asked) return '';
    if (isApart(asked)) return askedHere ? `Tu es déjà ${askedSpot.to}` : askedSpot.ask;
    if (askedHere) return `Tout le monde est déjà ${askedSpot.to}`;
    if (askedUp) return `Remonter ${askedSpot.to} ?`;
    return `${away ? 'Remonter et emmener' : 'Emmener'} tout le monde ${askedSpot.to} ?`;
  });
  const questionText = $derived(!asked ? '' : askedUp ? `La salle est là-haut. ${askedSpot.blurb}` : `${askedSpot.blurb} ${askedSpot.hour}.`);
  const goText = $derived.by(() => {
    if (!asked) return 'Y aller';
    if (departing) return 'Départ…';
    if (isApart(asked)) return askedSpot.action;
    if (askedUp) return 'Remonter';
    if (view.guest) return 'Réservé aux liens personnels';
    if (askedLocked && !view.jailed) return `Départ dans ${clock(left)}`;
    if (view.jailed) return 'Pas depuis la prison';
    return 'Y aller';
  });

  /** Where this page is: the place apart while it is there, the room's place otherwise. */
  const whereAmI = () => (apart?.here() ? apart.key : page.placeShown());

  /** Looks again where the room and this page are, and what time it is. */
  function look() {
    room = page.placeShown();
    where = whereAmI();
    now = Date.now();
  }

  /** Puts the pins, the list and the status in step with where the room is and how long it waits. */
  export function paint() {
    look();
    // The words of the question are said again: a trip on its way is over by now, or failed.
    if (chosen) departing = false;
    dialog.style.setProperty('--wait', left && !view.admin ? String(left / 120) : '0');
    if (left || ticking) {
      clearTimeout(ticking);
      ticking = left && dialog.open ? setTimeout(paint, 1000) : 0;
    }
    flushSync();
  }

  /** Shows the name, the hour and the line of a place beside its pin. */
  function tip(name) {
    tipped = name && !narrow ? name : null;
    if (!tipped) return;
    tipName = tipped;
    look();
  }

  /** Asks, inside the map, before taking everyone to `name`. `focus` moves the focus to its answer. */
  function confirmFor(name, focus = true) {
    chosen = name;
    asked = name;
    departing = false;
    look();
    flushSync();
    if (!focus) return;
    const panel = /** @type {HTMLElement} */ (document.getElementById('map-confirm'));
    const go = /** @type {HTMLButtonElement} */ (document.getElementById('map-go'));
    if (narrow) panel.scrollIntoView({ block: 'nearest' });
    (go.hidden || go.disabled ? /** @type {HTMLButtonElement} */ (document.getElementById('map-stay')) : go).focus();
  }

  /** Puts the question away, and the focus back on the pin it was about. */
  function dismiss() {
    const was = chosen;
    chosen = null;
    flushSync();
    if (was) dialog.querySelector(`${narrow ? '.map-list' : '.map-pins'} [data-spot="${was}"]`)?.focus();
  }

  async function depart() {
    const name = chosen;
    departing = true;
    const own = apart;
    const isAway = whereAmI() !== page.placeShown();
    let gone;
    if (isApart(name)) {
      // This browser alone goes there: the room stays where it is.
      gone = await own.go();
    } else if (isAway && name === page.placeShown()) {
      own.back();
      gone = true;
    } else {
      // The room leaves; this browser goes back up and leaves with it.
      gone = await page.go(name);
      if (gone && isAway) own?.back();
    }
    if (gone) {
      dismiss();
      // The map steps aside: the room is seen leaving behind it.
      dialog.close();
    } else if (chosen === name) {
      confirmFor(name);
    }
  }

  /** Opens the map over the page. */
  export function open() {
    if (dialog.open) return;
    dismiss();
    dialog.showModal();
    paint();
    const here = dialog.querySelector(`${narrow ? '.map-list' : '.map-pins'} [data-spot="${whereAmI()}"]`);
    if (!narrow) {
      here?.focus();
      return;
    }
    // A phone opens it on the sheet, where the place shines, under the title and
    // the way out (map.css keeps them in sight): not down the list, without them.
    // The focus goes to the place in the list a frame later: Safari, which has
    // just put it on the first button, would otherwise scroll down to it all the same.
    showHere();
    requestAnimationFrame(() => {
      if (!dialog.open) return;
      here?.focus({ preventScroll: true });
      showHere();
    });
  }

  /** Scrolls the map to its top, then just far enough for the pin of the current place to show under its head. */
  function showHere() {
    dialog.scrollTop = 0;
    const mark = dialog.querySelector(`.map-pins [data-spot="${whereAmI()}"]`);
    if (!mark) return;
    const box = dialog.getBoundingClientRect();
    const head = dialog.querySelector('.map-head').getBoundingClientRect();
    const pin = mark.getBoundingClientRect();
    // Room for its « Ici » over it, and a little under it.
    if (pin.bottom + 12 > box.bottom) dialog.scrollTop = (pin.top + pin.bottom) / 2 - (head.bottom + box.bottom) / 2;
  }

  /**
   * The place apart was `was` and is now `view.apart`: the question and the tip
   * about it go, and the map is put right if it is open.
   */
  export function apartChanged(was) {
    if (was && (chosen === was.key || tipped === was.key)) {
      chosen = null;
      tip(null);
    }
    tip(null);
    if (dialog.open) paint();
  }

  /** The tip of a pin shows under the pointer, and with the keyboard's focus. */
  function followTips(pins) {
    pins.addEventListener('pointerover', (event) => tip(event.target.closest('.pin')?.dataset.spot));
    pins.addEventListener('pointerleave', () => tip(dialog.querySelector('.map-pins .pin:focus-visible')?.dataset.spot));
    // Not for the focus the map gives its current place as it opens under the pointer.
    pins.addEventListener('focusin', (event) => event.target.matches(':focus-visible') && tip(event.target.closest('.pin')?.dataset.spot));
    pins.addEventListener('focusout', () => tip(null));
  }

  // The dialog is the page's: what happens on it is listened to here.
  $effect(() => {
    const click = (event) => {
      const box = dialog.getBoundingClientRect();
      const out = event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom;
      // A click on the backdrop, around the map, closes it; a keyboard "click" has no place.
      if (out && event.detail) dialog.close();
      const spot = event.target.closest('[data-spot]');
      if (spot) confirmFor(spot.dataset.spot);
    };
    // Escape first puts the question away, then closes the map.
    const cancel = (event) => {
      if (!chosen) return;
      event.preventDefault();
      dismiss();
    };
    const close = () => {
      clearTimeout(ticking);
      ticking = 0;
      tip(null);
    };
    // On a phone the list is what one goes through with the keyboard; elsewhere, the pins.
    const arrange = () => {
      narrow = narrowQuery.matches;
      tip(null);
    };
    dialog.addEventListener('click', click);
    dialog.addEventListener('cancel', cancel);
    dialog.addEventListener('close', close);
    narrowQuery.addEventListener('change', arrange);
    return () => {
      dialog.removeEventListener('click', click);
      dialog.removeEventListener('cancel', cancel);
      dialog.removeEventListener('close', close);
      narrowQuery.removeEventListener('change', arrange);
    };
  });
</script>

{#snippet icon(name)}<svg viewBox="0 0 24 24" aria-hidden="true"><path d={iconOf(name)} /></svg>{/snippet}

<header class="map-head">
  <div>
    <h2 id="map-title" class="eyebrow">Carte de la mégapole</h2>
    <p class="map-lead">Choisis un lieu : toute la salle y part, et le décor continue de là.</p>
  </div>
  <p id="map-status" class="map-status" role="status" data-state={locked && !away ? 'locked' : 'ready'}>{status}</p>
  <button id="map-close" class="map-close" type="button" aria-label="Fermer la carte" onclick={() => dialog.close()}>✕</button>
</header>
<div class="map-frame">
  <div id="map-board" class="map-board">
    {@html ART}
    <div class="map-pins" {@attach followTips}>
      {#each names as name (name)}
        {@const spot = spotOf(name)}
        <button
          type="button"
          class={['pin', { apart: isApart(name), ...marks(name) }]}
          data-spot={name}
          style="left:{(spot.x / WIDE) * 100}%;top:{(spot.y / HIGH) * 100}%;--tint:{spot.tint}"
          tabindex={narrow ? -1 : 0}
          aria-hidden={narrow ? PIN_HIDDEN : undefined}
          aria-current={name === where ? 'location' : 'false'}
        ><span class="mark">{@render icon(name)}</span><span class="label">{spot.name}</span><span class="sr-only">, {spot.hour}. {spot.blurb}</span><span class="sr-only state">{stateOf(name)}</span></button>
      {/each}
    </div>
  </div>
  <div
    id="map-tip"
    class={['map-tip', tipSpot && { below: tipSpot.y < 200, left: tipSpot.x > 820, right: tipSpot.x < 180 }]}
    aria-hidden="true"
    style={tipSpot ? `--tint: ${tipSpot.tint}; left: ${(tipSpot.x / WIDE) * 100}%; top: ${(tipSpot.y / HIGH) * 100}%;` : undefined}
    hidden={!tipped}
  ><b>{tipSpot?.name}</b><span class="hour">{tipSpot?.hour}</span><p>{tipSpot?.blurb}</p><span class={['next', { locked: Boolean(tipLocked) && tipName !== where }]}>{tipNext}</span></div>
  <section id="map-confirm" class="map-confirm" aria-labelledby="map-confirm-title" style={askedSpot ? `--tint: ${askedSpot.tint};` : undefined} hidden={!chosen}>
    <span class="map-confirm-icon">{#if asked}{@render icon(asked)}{/if}</span>
    <div>
      <h3 id="map-confirm-title">{question}</h3>
      <p id="map-confirm-text">{questionText}</p>
    </div>
    <div class="row">
      <button id="map-stay" class="ghost" type="button" onclick={dismiss}>{askedHere ? 'Fermer' : 'Annuler'}</button>
      <button id="map-go" class="button" type="button" hidden={askedHere} disabled={departing || Boolean(askedLocked)} onclick={depart}>{goText}</button>
    </div>
  </section>
</div>
<ul id="map-list" class="map-list" aria-label="Les lieux de la carte">
  {#each listed as name (name)}
    {@const spot = spotOf(name)}
    <li><button type="button" class={[{ apart: isApart(name), ...marks(name) }]} data-spot={name} style="--tint:{spot.tint}" aria-current={name === where ? 'location' : 'false'}><span class="mark">{@render icon(name)}</span>
<span class="label">{spot.name}<small>{spot.hour}</small></span><span class="sr-only state">{stateOf(name)}</span></button></li>
  {/each}
</ul>
