<!-- The line being sung, on the sky of scenery mode. Drawn off the page: app.js puts it
     under the progress bar while the cards are put away, and takes it off again. -->
<script>
  // @ts-check
  let { sky } = $props();
</script>

<p class="lyric" hidden={!sky.shown}>{sky.text}</p>
