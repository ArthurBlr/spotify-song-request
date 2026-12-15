<!-- The games of the back room that are open, each drawn by its own component, in the
     order they were opened: main.svelte.js says which. -->
<script>
  let { open } = $props();
</script>

{#each Object.entries(open) as [name, { Game, page }] (name)}
  <Game {page} />
{/each}
