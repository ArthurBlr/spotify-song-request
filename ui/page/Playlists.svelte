<!-- The playlists people brought, the latest first. One of them plays in the background, or several
     mixed: their tracks follow each other whenever no request waits. Anyone but a guest launches,
     mixes or stops one; whoever holds a code can also take one away. -->
<script>
  // @ts-check
  import { getContext } from 'svelte';

  import Asker from './Asker.svelte';
  import Cover from './Cover.svelte';

  const page = getContext('page');
  const pictureOf = getContext('pictureOf');

  const SOURCES = { youtube: 'YouTube', deezer: 'Deezer', spotify: 'Spotify', apple: 'Apple Music' };

  /** @typedef {{ id: string, name: string, source: string, count: number, image?: string, by?: object, on?: boolean }} Playlist */

  // What the list shows: { lists, vip, guest }, as the polls brought it. A new one only when
  // something changed: [{ id, name, source, count, image, by, on }], `on` for those that play.
  /** @type {{ lists: Playlist[], vip: boolean, guest: boolean }} */
  let drawn = $state.raw({ lists: [], vip: false, guest: false });
  let shown = '';
  // How many play in the background: from the first on, another one can be mixed with it.
  const playing = $derived(drawn.lists.filter((list) => list.on).length);
  // The buttons whose request is on its way, or went: each rests until the list changes.
  /** @type {Map<string, object>} */
  let busy = $state.raw(new Map());

  /** The playlists, `vip` whether this browser may take one away, `guest` whether it only watches. */
  export function show(lists = [], vip = false, guest = false) {
    const now = JSON.stringify([lists, vip, guest]);
    if (now === shown) return;
    shown = now;
    drawn = { lists, vip, guest };
  }

  /** Whether the button `key` waits for the server, on the list as it is drawn. */
  const resting = (key) => busy.get(key) === drawn;

  function rest(key, on) {
    const next = new Map(busy);
    if (on) next.set(key, drawn);
    else next.delete(key);
    busy = next;
  }

  /** What this browser does to the playlists goes to the queue of the page, like the rest. */
  function send(body) {
    return page.api('/api/queue', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  /** Makes a playlist the only music in the background, or takes it out of there when it plays. */
  const launch = (list) => change(`launch ${list.id}`, list.on ? { unmix: list.id } : { launch: list.id }, list.on ? 'pause' : 'play');

  /** Mixes a playlist with those that play in the background. */
  const mix = (list) => change(`mix ${list.id}`, { mix: list.id }, 'play', `« ${list.name} » se mélange à ce qui joue en fond.`);

  /** Asks for `body`, the button `key` resting meanwhile; done, the character of the page shows it `did`, and the page says `words`. */
  async function change(key, body, did, words = '') {
    rest(key, true);
    try {
      await send(body);
      page.actAsMe('did', did);
      if (words) page.toast(words);
    } catch (err) {
      rest(key, false);
      if (page.handleGate(err)) return;
      page.toast(err.message, 'error');
    }
    page.stayLively();
    page.refreshQueue();
  }

  /** Takes a playlist away, for everyone: for whoever holds a code. */
  async function drop(list) {
    const key = `drop ${list.id}`;
    rest(key, true);
    try {
      await send({ drop: list.id });
      page.actAsMe('did', 'remove');
    } catch (err) {
      rest(key, false);
      if (page.handleGate(err)) return;
      page.toast(err.message, 'error');
    }
    page.refreshQueue();
  }
</script>

<div id="playlists-view">
  <h3 id="playlists-title" class="list-title">Playlists</h3>
  <!-- Shown until a first playlist is in the list. -->
  <p class="empty playlist-help">Colle aussi le lien d’une playlist ou d’un album (YouTube, Spotify, Deezer, Apple Music). Lancée, elle joue en fond ; les titres demandés passent devant.</p>
  <ul id="playlists" class="tracks compact" aria-labelledby="playlists-title">
    {#each drawn.lists as list (list.id)}
      <li class={['track playlist', { on: list.on }]}>
        <Cover image={list.image} />
        <div class="meta">
          <span class="title">{list.name}</span><span class="artist"
            >{[list.on ? 'En fond' : '', `${list.count} titres`, SOURCES[list.source] ?? ''].filter(Boolean).join(' · ')}</span
          >
        </div>
        {#if list.by}
          <Asker who={list.by} picture={pictureOf(`list ${list.id}`, list.by)} />
        {/if}
        <!-- A guest sees the playlists, and does not launch them. With two buttons to a row, each
             is a sign: the names need the room. -->
        {#if !drawn.guest}
          {#if playing && !list.on}
            <button
              class="ghost mix"
              type="button"
              title="Mélanger à ce qui joue en fond"
              aria-label={`Mélanger la playlist ${list.name} à ce qui joue en fond`}
              disabled={resting(`mix ${list.id}`)}
              onclick={() => mix(list)}>＋</button
            >
          {/if}
          <button
            class={list.on ? 'ghost launch' : 'button launch'}
            type="button"
            title={list.on || !playing ? null : 'Lancer seule, à la place de ce qui joue en fond'}
            aria-label={list.on ? `Arrêter la playlist ${list.name}` : `Lancer la playlist ${list.name} en fond`}
            disabled={resting(`launch ${list.id}`)}
            onclick={() => launch(list)}>{list.on ? 'Arrêter' : playing ? '▶' : 'Lancer'}</button
          >
          {#if drawn.vip}
            <button
              class="remove"
              type="button"
              title="Supprimer la playlist"
              aria-label={`Supprimer la playlist ${list.name}`}
              disabled={resting(`drop ${list.id}`)}
              onclick={() => drop(list)}>✕</button
            >
          {/if}
        {/if}
      </li>
    {/each}
  </ul>
</div>
