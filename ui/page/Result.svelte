<!-- A track a search found, with its button to ask for it. No cover: the results change at each
     search, and YouTube's image server turns away a browser that asks for that many. -->
<script>
  // @ts-check
  import { getContext } from 'svelte';

  // `resting` is whether this browser waits before its next request; `wait(seconds)` makes it wait.
  let { track, resting, wait } = $props();

  const page = getContext('page');

  // '' until it is asked for, 'busy' on its way, then 'added' or 'moved' to the head.
  let sent = $state('');

  /** How long a track lasts, as 3:21. */
  function duration(ms) {
    const total = Math.round(ms / 1000);
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
  }

  async function ask() {
    sent = 'busy';
    try {
      const data = await page.api('/api/queue', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ add: track.uri }),
      });
      sent = data.moved ? 'moved' : 'added';
      wait(data.cooldown);
      page.actAsMe('did', data.moved ? 'bump' : 'add');
      page.refreshQueue();
    } catch (err) {
      sent = '';
      if (page.handleGate(err)) return;
      if (err.code === 'cooldown') wait(err.data.retryAfter);
      page.toast(err.message, 'error');
    }
  }
</script>

<li class="track">
  <div class="meta">
    <span class="title">{track.name}</span><span class="artist">{[track.artists, track.durationMs ? duration(track.durationMs) : ''].filter(Boolean).join(' · ')}</span>
  </div>
  <button
    class={['add', { busy: sent === 'busy', done: sent === 'added' || sent === 'moved' }]}
    type="button"
    aria-label={sent === 'added' || sent === 'moved'
      ? `${track.name} ${sent === 'moved' ? 'remonté en tête de' : 'ajouté à'} la file d’attente`
      : `Ajouter ${track.name} à la file d’attente`}
    disabled={sent !== '' || resting}
    onclick={ask}>{{ busy: 'Envoi…', added: 'Ajouté ✓', moved: 'En tête ✓' }[sent] ?? 'Ajouter'}</button
  >
</li>
