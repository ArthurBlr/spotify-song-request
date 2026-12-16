<!-- One place for what people bring: a title to ask for, or the link of a playlist or an album.
     Empty, the card lists the playlists; after a search, the results take their place. Between
     two requests, this browser waits as long as the server says, counted down under the field. -->
<script>
  // @ts-check
  import { getContext } from 'svelte';

  import Playlists from './Playlists.svelte';
  import Result from './Result.svelte';

  // `card` is the card this is drawn in: it says which of the playlists and the results it shows.
  let { card } = $props();

  const page = getContext('page');

  // The tracks found, read and never changed: { key, track }.
  let results = $state.raw([]);
  // Each search makes rows of its own, buttons included: a track found again is asked for afresh.
  let round = 0;
  let status = $state('');
  // Why a playlist did not come: it stays under the field, the link still there to correct.
  let refused = $state('');
  let refusedShown = $state(false);
  // A playlist is being read: the field waits.
  let reading = $state(false);
  // In the mode « sur invitation », a browser without a link only watches.
  let guest = $state(false);
  // The search on its way: aborted when the next one overtakes it.
  let searching = null;
  // The wait between two requests: until when, and the seconds left, shown.
  let waitUntil = 0;
  let waitTimer = 0;
  let resting = $state(0);
  /** @type {HTMLInputElement} */
  let field;
  let playlists;
  // The last playlists the polls brought, and whether this browser may take one away.
  let lists = [];
  let vip = false;

  /**
   * What the polls bring for this card: the playlists, `vip` whether this
   * browser may take one away, and `cooldown`, the seconds the server says it
   * still has to wait before its next request.
   */
  export function show(playlistsNow = [], { vip: vipNow = false, cooldown = 0 } = {}) {
    lists = playlistsNow;
    vip = vipNow;
    playlists.show(lists, vip, guest);
    if (cooldown > secondsLeft()) wait(cooldown);
  }

  /** Whether this browser only watches: the field is off and says why, and what it found goes. */
  export function watchOnly(on) {
    if (on === guest) return;
    guest = on;
    if (on) {
      field.value = '';
      showResults([]);
      status = '';
      refusedShown = false;
      showLeft('playlists');
    }
    // Drawn again with or without the buttons a guest may not use.
    playlists.show(lists, vip, guest);
  }

  /** The card shows the playlists, or the results of a search. */
  function showLeft(view) {
    card.dataset.view = view;
  }

  function showResults(tracks) {
    round += 1;
    results = tracks.map((track, i) => ({ key: `${round} ${i}`, track }));
  }

  function secondsLeft() {
    return Math.ceil((waitUntil - Date.now()) / 1000);
  }

  /** This browser waits `seconds` before its next request. */
  function wait(seconds) {
    if (!(seconds > 0)) return;
    waitUntil = Date.now() + seconds * 1000;
    clearInterval(waitTimer);
    waitTimer = setInterval(tick, 500);
    tick();
  }

  function tick() {
    const left = secondsLeft();
    if (left <= 0) clearInterval(waitTimer);
    resting = Math.max(0, left);
  }

  /** What the field holds when it is sent: a playlist to bring, or a title to look for. */
  function submit(event) {
    // Sent, not typed: a link of a playlist pasted in the field is not looked for as a title.
    event.preventDefault();
    const query = field.value.trim();
    refusedShown = false;
    if (page.isPlaylistLink(query)) {
      searching?.abort();
      searching = null;
      status = '';
      addPlaylist(query);
    } else {
      runSearch();
    }
  }

  async function runSearch() {
    const query = field.value.trim();
    searching?.abort();
    if (query.length < 2) {
      searching = null;
      showResults([]);
      status = '';
      showLeft('playlists');
      return;
    }
    showLeft('results');
    const controller = new AbortController();
    searching = controller;
    status = 'Recherche…';
    try {
      const { tracks } = await page.api(`/api/search?q=${encodeURIComponent(query)}`, {
        signal: controller.signal,
      });
      if (controller !== searching) return;
      showResults(tracks);
      status = tracks.length ? '' : 'Aucun résultat.';
    } catch (err) {
      if (err.name === 'AbortError' || controller !== searching) return;
      if (page.handleGate(err)) return;
      showResults([]);
      status = err.message;
    }
  }

  /** Brings the playlist or the album whose link was sent from the field. */
  async function addPlaylist(link) {
    reading = true;
    showLeft('playlists');
    status = 'Lecture de la playlist…';
    try {
      await page.api('/api/queue', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ playlist: link }),
      });
      field.value = '';
      page.actAsMe('did', 'add');
      page.refreshQueue();
    } catch (err) {
      if (page.handleGate(err)) return;
      // Next to the field, and it stays: the link is still there to correct.
      refused = err.message;
      refusedShown = true;
    } finally {
      reading = false;
      status = '';
    }
  }

  /** « ← Playlists »: the search is forgotten. On a computer the field is ready again; a phone would open its keyboard. */
  function back() {
    searching?.abort();
    searching = null;
    field.value = '';
    status = '';
    showResults([]);
    showLeft('playlists');
    if (page.finePointer()) field.focus();
  }
</script>

<form id="search-form" role="search" onsubmit={submit}>
  <label class="sr-only" for="q">Rechercher un titre, ou coller le lien d’une playlist</label>
  <input
    id="q"
    type="search"
    placeholder={guest ? 'Avec ton lien personnel' : 'Titre, artiste ou lien'}
    autocomplete="off"
    enterkeyhint="search"
    disabled={guest}
    readonly={reading}
    bind:this={field}
  />
</form>
<div class="hints">
  <p id="status" class="hint" role="status">{status}</p>
  <p id="cooldown" class="hint" hidden={!resting}>{resting ? `Prochaine demande possible dans ${resting} s.` : ''}</p>
</div>
<p id="playlist-status" class="error" role="status" hidden={!refusedShown}>{refused}</p>
<div id="results-view">
  <button id="results-back" class="back" type="button" onclick={back}>← Playlists</button>
  <ul id="results" class="tracks" aria-label="Résultats">
    {#each results as { key, track } (key)}
      <Result {track} resting={resting > 0} {wait} />
    {/each}
  </ul>
</div>
<Playlists bind:this={playlists} />
