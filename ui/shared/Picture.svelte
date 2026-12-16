<!-- A small picture of someone, as avatars.js draws it: a node of the page, put here as it is. -->
<script>
  // @ts-check
  /** @type {{ picture: Node }} */
  let { picture } = $props();
</script>

<span class="picture" {@attach (node) => node.replaceChildren(picture)}></span>

<style>
  /* Only holds the picture: what is around it is laid out as if this were not there. */
  .picture {
    display: contents;
  }
</style>
