<!-- The requests, in the order they will play, and why the next one does not come when it does
     not. Anyone but a guest takes one away (the journal says who did); the admin, in their own
     view, also moves one to the head. -->
<script>
  // @ts-check
  import { getContext } from 'svelte';

  import Asker from './Asker.svelte';
  import Cover from './Cover.svelte';

  const page = getContext('page');
  const pictureOf = getContext('pictureOf');

  // What the polls brought, read and never changed: { key, track }, one row each.
  let rows = $state.raw([]);
  let stuck = $state('');
  let removable = $state(false);
  let bumpable = $state(false);
  // The rows whose request to take them away is on its way, or went: their button rests.
  let removing = $state.raw(new Set());

  /**
   * The requests, `tracks`, in the order they will play; `why` says why the
   * next one does not come, when it does not. `removable` is whether this
   * browser may take one away, `bumpable` whether it moves one to the head.
   */
  export function show(tracks, why = '', options = {}) {
    // A track stays its row from one poll to the next: the row keeps its focus, its hover
    // and its animations. The same track twice, as a server could say it, makes two rows.
    const seen = new Map();
    rows = tracks.map((track) => {
      const n = (seen.get(track.uri) ?? 0) + 1;
      seen.set(track.uri, n);
      return { key: n > 1 ? `${track.uri}\u0000${n}` : track.uri, track };
    });
    const keys = new Set(rows.map(({ key }) => key));
    if ([...removing].some((key) => !keys.has(key))) removing = new Set([...removing].filter((key) => keys.has(key)));
    stuck = why || '';
    removable = Boolean(options.removable);
    bumpable = Boolean(options.bumpable);
  }

  async function remove(key, track) {
    removing = new Set(removing).add(key);
    try {
      await page.api('/api/queue', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ remove: track.uri }),
      });
      page.actAsMe('did', 'remove');
    } catch (err) {
      const left = new Set(removing);
      left.delete(key);
      removing = left;
      if (page.handleGate(err)) return;
      page.toast(err.message, 'error');
    }
    page.refreshQueue();
  }
</script>

<ul id="next" class="tracks compact" aria-label="Titres demandés">
  {#each rows as { key, track } (key)}
    <li class="track">
      <Cover image={track.image} />
      <div class="meta"><span class="title">{track.name}</span><span class="artist">{track.artists || ''}</span></div>
      {#if track.requester}
        <Asker who={track.requester} picture={pictureOf(`next ${key}`, track.requester)} />
      {:else if track.playlist}
        <Asker playlist={track.playlist} />
      {/if}
      {#if bumpable}
        <button
          class="bump"
          type="button"
          title="Remonter en tête"
          aria-label={`Remonter ${track.name} en tête de la file`}
          onclick={(event) => page.adminAction({ bump: track.uri }, event.currentTarget, () => page.actAsMe('did', 'bump'))}>⤒</button
        >
      {/if}
      {#if removable}
        <button
          class="remove"
          type="button"
          title="Retirer de la file"
          aria-label={`Retirer ${track.name} de la file d’attente`}
          disabled={removing.has(key)}
          onclick={() => remove(key, track)}>✕</button
        >
      {/if}
    </li>
  {/each}
</ul>
<p id="next-empty" class="empty" hidden={rows.length > 0}>Aucun titre demandé.</p>
<p id="stuck" class="error" hidden={!stuck}>{stuck ? `Le prochain titre attend : ${stuck}` : ''}</p>
