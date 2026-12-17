<!-- The cover of a track or of a playlist. One that does not come leaves its plain square, not a
     broken picture; so does a track that has none. -->
<script>
  // @ts-check
  let { image = '' } = $props();

  // The address of a cover that did not come.
  let failed = $state('');
</script>

{#if image && image !== failed}
  <img class="cover" src={image} alt="" loading="lazy" onerror={() => (failed = image)} />
{:else}
  <div class="cover"></div>
{/if}
