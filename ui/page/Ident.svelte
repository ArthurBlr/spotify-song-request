<!--
  What plays, written on the sky of scenery mode like the ident of a radio station,
  in the section index.html keeps for it: the cover, the state of the music, the
  title, the artist and who asked for it. It says what the card says (Now.svelte,
  through `air`). Written again only when it changes, as new elements, so that the
  letters light up once per track, not at each poll. Scenery mode (arrange, app.js)
  shows the section, and puts the progress bar and the line of the lyrics at the
  end of #ident-body.
-->
<script>
  // @ts-check
  import { getContext } from 'svelte';

  import Picture from '../shared/Picture.svelte';

  const pictureOf = getContext('pictureOf');

  // `place` is the section of the ident; `air` what the card shows: { track, error, requester, paused }.
  let { place, air } = $props();

  const STATES = { on: '', paused: 'En pause', off: 'Hors antenne' };

  const onAir = $derived(!air.track ? 'off' : air.paused ? 'paused' : 'on');
  const [title, line] = $derived(
    air.track
      ? [air.track.name, air.track.artists]
      : air.error
        ? ['Signal perdu', air.error]
        : ['Silence radio', 'Rien pour l’instant. Les demandes passeront dès que la musique tourne.'],
  );
  const image = $derived(air.track?.image || '');
  const shown = $derived(JSON.stringify([title, line, air.track ? air.requester : null, image]));
  // The cover that did not come, for what is shown now: nothing in its place.
  let failed = $state('');

  $effect(() => {
    place.dataset.state = onAir;
  });
</script>

<!-- The cover of the track, beside its title; nothing where there is none, or where it does not come. -->
{#key shown}
  {#if image && failed !== shown}
    <img class="ident-cover" alt="" src={image} onerror={() => (failed = shown)} />
  {/if}
{/key}
<div id="ident-body" class="ident-body">
  <p class="ident-state"><span class="eq" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span><span id="ident-state">{STATES[onAir]}</span></p>
  <div id="ident-track">
    {#key shown}
      <!-- A long title is written smaller and a very long one is cut, so that it stays in the sky. -->
      <p class={['ident-title', { long: title.length > 20, longer: title.length > 44 }]}>{title.length > 90 ? `${title.slice(0, 88).trimEnd()}…` : title}</p>
      <p class={air.track ? 'ident-artist' : 'ident-note'}>{line}</p>
      {#if air.track && air.requester}
        <p class="by">Demandé par <Picture picture={pictureOf('ident', air.requester)} />{air.requester.you ? 'toi' : air.requester.name}</p>
      {/if}
    {/key}
  </div>
</div>
