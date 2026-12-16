<!-- Beside a track or a playlist, who asked for it or brought it: their picture, and their name
     when there is room. For a track nobody asked for, the playlist in the background that lined it
     up, in the same place; on a phone the names are hidden, and its note stays. -->
<script>
  // @ts-check
  import Picture from '../shared/Picture.svelte';

  // `who` is { name, you, … } with its `picture`; or `playlist`, the name of the playlist.
  let { who = null, picture = null, playlist = '' } = $props();

  const name = $derived(who && (who.you ? 'toi' : who.name));
  const label = $derived(who ? (name ? `Ajouté par ${name}` : 'Ajouté depuis cette page') : `De la playlist « ${playlist} », qui joue en fond`);
</script>

{#if who}
  <span class="asker" style:color={picture.style.color} title={label} aria-label={label}
    ><Picture {picture} />{#if name}<span class="asker-name">{name}</span>{/if}</span
  >
{:else}
  <span class="asker from-list" title={label} aria-label={label}>♫<span class="asker-name">{playlist}</span></span>
{/if}
