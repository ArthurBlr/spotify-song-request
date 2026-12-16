<!--
  The card of what plays, drawn at the end of the card that index.html keeps (its
  light and its title): the track and who asked for it, the music in this browser
  and its volume, the buttons of the track (the lyrics, the reactions, the pause,
  the vote to skip), the progress bar, then the reactions and the button of the
  soundboard. Ident.svelte writes the same on the sky of scenery mode.

  Others hold some of these nodes by their id: Menus.svelte opens the soundboard
  from #pop-sound, app.js the lyrics from #lyrics-button, and scenery mode
  (arrange, app.js) moves #progress under the ident and back. They are drawn once
  and never again, so that each stays the node the others hold, and the bar keeps
  its fill wherever it goes.

  The bar moves on its own between two polls: a tick every second, from where the
  server last said the track was. Its fill is placed by hand (placeFill), as
  style.css wants it: the tick and a change of width only set three properties.
-->
<script>
  // @ts-check
  import { getContext } from 'svelte';

  import Cover from './Cover.svelte';
  import Picture from '../shared/Picture.svelte';

  const page = getContext('page');
  const pictureOf = getContext('pictureOf');

  /**
   * @typedef {{ name?: string, you?: boolean, real?: string }} Person
   * @typedef {{ uri: string, name: string, artists?: string, image?: string, playlist?: string, durationMs?: number, requester?: Person | null }} Track
   * @typedef {{ votes: number, needed: number, voted: boolean }} Skip
   */

  // `card` is the card this is drawn in: it dims while the music is paused.
  /** @type {{ card: Element }} */
  let { card } = $props();

  // The reactions can be put away, for a card that only says what plays: this browser's choice.
  const REACT_KEY = 'sr_reactions';

  // What the last poll said of the track, read and never changed: { track, error, requester,
  // loading, guest, admin, paused }. `track` is null when nothing plays, `error` what went wrong.
  /** @type {{ track: Track | null, error: string, requester: Person | null, loading: boolean, guest: boolean, admin: boolean, paused: boolean }} */
  let poll = $state.raw({ track: null, error: '', requester: null, loading: false, guest: false, admin: false, paused: false });

  // The vote to skip, { votes, needed, voted }: whether there is one, and the last one said,
  // which the button keeps while it is hidden. `resting` while it waits or once voted.
  let skipOn = $state(false);
  let skip = $state.raw(/** @type {Skip | null} */ (null));
  let resting = $state(false);
  // Pause or play: { paused }, or null when nothing is loaded; the last one said; and whether it is being sent.
  let pause = $state.raw(/** @type {{ paused: boolean } | null} */ (null));
  let pauseShown = $state.raw(/** @type {{ paused: boolean } | null} */ (null));
  let pausing = $state(false);
  // What this browser's avatar can do from the card: one row of emojis, when it has any.
  /** @type {string[]} */
  let react = $state.raw([]);
  let shownReactions = $state(page.storage.get(REACT_KEY) !== 'off');
  // The music in this browser, as player.js says: { on, blocked, volume, adjustable }.
  let hearing = $state.raw(page.listening());

  // The bar. Where the track was when the server last said: { ms, paused, at, total, uri }.
  /** @type {{ ms: number, paused: boolean, at: number, total: number, uri: string } | null} */
  let progress = null;
  let endTimer = 0;
  // How much of the bar is lit, as a share, and how wide the bar is, in pixels.
  let fillShare = 0;
  let barWidth = 0;
  /** @type {HTMLDivElement} */
  let fill;
  // What the bar says: hidden before the first poll, as index.html had it.
  let barHidden = $state(true);
  let barIdle = $state(false);
  let paused = $state(false);
  let elapsed = $state('');
  let length = $state('');
  let valueNow = $state();
  let valueMax = $state();
  /** @type {string | undefined} */
  let valueText = $state();

  const offered = $derived(react.length > 0 && !poll.guest);
  const reactLabel = $derived(shownReactions ? 'Masquer les réactions' : 'Afficher les réactions');
  const listenLabel = $derived(hearing.on ? 'Couper la musique dans ce navigateur' : 'Écouter la musique dans ce navigateur');
  const pauseLabel = $derived(pauseShown?.paused ? 'Relancer la musique' : 'Mettre la musique en pause');
  const skipCount = $derived(skip && `${skip.votes} ${skip.votes > 1 ? 'votes' : 'vote'} sur ${skip.needed}`);

  /** What a picture of someone and their name show: their look as this page draws it, their names. */
  function whoKey(who) {
    // The first name shows in the admin's own view only: a change of view draws the row again.
    return [who.name ?? '', Boolean(who.you), poll.admin ? (who.real ?? '') : '', page.lookKey(who)];
  }

  // The track is drawn again only when what it shows changes: not at each poll.
  const shown = $derived.by(() => {
    const { track, error, requester, loading, guest } = poll;
    if (error) return JSON.stringify(['error', error]);
    if (!track) return JSON.stringify(['idle', loading, guest]);
    const asked = track.requester ? whoKey(track.requester) : null;
    const row = [track.uri, track.name, track.artists ?? '', track.image ?? '', track.playlist ?? '', asked];
    return JSON.stringify(['track', row, requester && whoKey(requester)]);
  });

  /** What Ident.svelte writes on the sky: the same track, error and requester, and whether the music is on hold. */
  export const air = {
    get track() {
      return poll.track;
    },
    get error() {
      return poll.error;
    },
    get requester() {
      return poll.requester;
    },
    get paused() {
      return poll.paused;
    },
  };

  /**
   * What a poll says of the card: `playing` the track, `requester` who asked for
   * it, `progress` { ms, paused }, `loading` the sound of the first track on its
   * way, `skip` and `pause` as /api/queue says them, `react` the emojis of this
   * browser's avatar, `guest` whether it only watches, `admin` the admin's own
   * view. `error` instead, when the server could not be asked.
   *
   * @param {{ playing?: Track | null, requester?: Person | null, progress?: { ms: number, paused: boolean } | null,
   *   loading?: boolean, skip?: Skip | null, pause?: { paused: boolean } | null, react?: string[], guest?: boolean,
   *   admin?: boolean, error?: string }} [said]
   */
  export function show({
    playing = null,
    requester = null,
    progress: where = null,
    loading = false,
    skip: skipNow = null,
    pause: pauseNow = null,
    react: reactNow = [],
    guest = false,
    admin = false,
    error = '',
  } = {}) {
    poll = { track: playing, error, requester, loading, guest, admin, paused: Boolean(where?.paused) };
    showProgress(where, playing);
    // A guest's avatar is not on the floor: nothing to make it do.
    if (JSON.stringify(reactNow) !== JSON.stringify(react)) react = reactNow;
    showSkip(skipNow);
    showPause(pauseNow);
  }

  /** The music in this browser changed: player.js says so. */
  export function heard() {
    hearing = page.listening();
  }

  function showSkip(said) {
    // A guest gets no button that would be refused.
    skipOn = Boolean(said);
    if (!said) return;
    skip = said;
    resting = said.voted;
  }

  function showPause(said) {
    pause = said ?? null;
    if (pause) pauseShown = pause;
  }

  function duration(ms) {
    const total = Math.round(ms / 1000);
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
  }

  /** `where` is { ms, paused }, how far into `track` the music is, or null when nothing is on. */
  function showProgress(where, track) {
    clearTimeout(endTimer);
    const total = track?.durationMs ?? 0;
    const sameTrack = progress?.uri === track?.uri;
    progress = where && total > 0 ? { ...where, at: Date.now(), total, uri: track.uri } : null;
    // With no track the bar stays, empty, so that the card does not change height; scenery mode drops it.
    barIdle = !progress;
    barHidden = !progress && document.documentElement.dataset.scene === 'on';
    paused = Boolean(progress?.paused);
    if (!progress) {
      elapsed = '–:––';
      length = '–:––';
      valueNow = '0';
      valueText = 'Aucun titre';
      return;
    }
    length = duration(total);
    valueMax = String(Math.round(total / 1000));
    // A new track starts from the left at once, instead of sliding back there.
    if (sameTrack) tick();
    else jumpFill(tick);

    // The track changes when it ends: do not wait for the next poll to learn which one follows.
    if (!progress.paused && total > progress.ms) endTimer = setTimeout(page.ended, total - progress.ms + 200);
  }

  function tick() {
    if (!progress) return;
    // Under zero in the moment before a track starts.
    const ms = Math.max(0, Math.min(progress.total, progress.ms + (progress.paused ? 0 : Date.now() - progress.at)));
    elapsed = duration(Math.floor(ms / 1000) * 1000);
    fillShare = ms / progress.total;
    placeFill();
    valueNow = String(Math.floor(ms / 1000));
    valueText = `${elapsed} sur ${duration(progress.total)}`;
  }

  /**
   * Says to the fill where its end goes, as style.css wants it: in pixels, and as
   * shares of the bar for what it stretches. The fill is never shorter than its round end, 6px.
   */
  function placeFill() {
    if (barWidth <= 6) return;
    // On a whole pixel of the screen, where the browser drew the end of a box.
    const dpr = window.devicePixelRatio || 1;
    const end = Math.max(6, Math.round(fillShare * barWidth * dpr) / dpr);
    const set = (name, value) => {
      if (fill.style.getPropertyValue(name) !== value) fill.style.setProperty(name, value);
    };
    set('--fill-x', `${end.toFixed(2)}px`);
    set('--fill-s', (end / barWidth).toFixed(5));
    set('--fill-m', Math.max(0.001, (end - 6) / (barWidth - 6)).toFixed(5));
  }

  /** Runs `move`, which moves the fill, without the glide: the fill is there at once. */
  function jumpFill(move) {
    fill.style.setProperty('--fill-glide', '0s');
    move();
    // The browser takes the new place before the glide comes back.
    void getComputedStyle(fill).opacity;
    fill.style.removeProperty('--fill-glide');
  }

  /** The bar changes width with the window, and when it moves to the sky and back: the fill is put again at the same share, at once. */
  function watchWidth(node) {
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width === barWidth) return;
      barWidth = entry.contentRect.width;
      jumpFill(placeFill);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }

  $effect(() => {
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  });

  // Paused: the card dims, its equalizer and its cover stop (style.css).
  $effect(() => {
    card.classList.toggle('paused', paused);
  });

  async function voteSkip() {
    resting = true;
    try {
      const data = await page.api('/api/queue', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ skip: poll.track?.uri ?? null }),
      });
      page.present(data.present);
      showSkip(data.skip);
      page.actAsMe('did', 'skip');
      if (data.skipped) {
        page.refreshQueue();
      } else {
        page.toast(`Vote enregistré : ${data.skip.votes} sur ${data.skip.needed}.`);
      }
    } catch (err) {
      resting = false;
      if (page.handleGate(err)) return;
      page.toast(err.message, 'error');
      if (err.code === 'track_changed') page.refreshQueue();
    }
  }

  async function togglePause() {
    if (!pause) return;
    const wanted = !pause.paused;
    pausing = true;
    try {
      const data = await page.api('/api/queue', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ pause: wanted }),
      });
      showPause(data);
      if (data.changed) page.actAsMe('did', wanted ? 'pause' : 'play');
      page.refreshQueue();
    } catch (err) {
      if (page.handleGate(err)) return;
      page.toast(err.message, 'error');
    } finally {
      pausing = false;
    }
  }

  function toggleReactions() {
    shownReactions = !shownReactions;
    page.storage.set(REACT_KEY, shownReactions ? 'on' : 'off');
  }
</script>

<div class="now-row">
  <div id="now">
    {#key shown}
      {#if poll.error}
        <p class="error">{poll.error}</p>
      {:else if !poll.track}
        <!-- The same shape as a track, in grey, so that the card keeps its height and its places. -->
        <div class="track idle">
          <div class="cover"></div>
          <div class="meta">
            <span class="title">{poll.loading ? 'Chargement…' : 'Rien en cours'}</span><span class="artist"
              >{poll.loading
                ? 'Ça arrive : le premier titre se charge.'
                : poll.guest
                  ? 'La musique reprend dès que quelqu’un demande un titre.'
                  : 'Demande un titre pour lancer la musique.'}</span
            >
          </div>
        </div>
      {:else}
        {@const { track, requester } = poll}
        <div class="track">
          <Cover image={track.image} />
          <div class="meta">
            <!-- The equalizer over the title: five bars that style.css moves. -->
            <span class="eq" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span><span class="title">{track.name}</span><span
              class="artist">{track.artists || ''}</span
            >{#if requester}<span class="by">Ajouté par <Picture picture={pictureOf('now', requester)} />{requester.you ? 'toi' : requester.name}</span
              >{:else if track.playlist}<span class="by">{`Playlist « ${track.playlist} »`}</span>{/if}
          </div>
        </div>
      {/if}
    {/key}
  </div>
  <!-- The music plays in each browser that asks for it, at its own volume. -->
  <div class="music">
    <button
      id="listen"
      class={['ghost icon', { call: !hearing.on }]}
      type="button"
      title={hearing.blocked ? 'Ton navigateur attend un clic pour lancer le son.' : listenLabel}
      aria-label={listenLabel}
      onclick={page.toggleListening}
    >
      {#if hearing.on}
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" /><path class="line" d="M15.5 9a4.5 4.5 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11" /></svg>
      {:else}
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" /><path class="line" d="M16 9.5l5 5M21 9.5l-5 5" /></svg>
      {/if}
    </button>
    <!-- On an iPhone the buttons of the phone set the volume: the page's would do nothing. -->
    <div id="volume" class="volume" role="group" aria-label="Volume" hidden={!hearing.on || !hearing.adjustable}>
      <input
        id="volume-slider"
        class="slider"
        type="range"
        min="0"
        max="100"
        step="5"
        value={String(hearing.volume)}
        aria-label="Volume"
        aria-valuetext={`${hearing.volume} %`}
        style:--v={`${hearing.volume}%`}
        oninput={(event) => page.setVolume(event.currentTarget.value)}
      />
      <output id="volume-level" class="level" for="volume-slider">{`${hearing.volume} %`}</output>
    </div>
  </div>
  <div class="actions">
    <!-- The words of the track: their card in three columns, a dialog elsewhere (app.js, Lyrics.svelte). -->
    <button id="lyrics-button" class="ghost icon lyrics-open" type="button" aria-label="Paroles" title="Paroles">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path class="line" d="M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" /></svg>
    </button>
    <!-- Puts the reactions away, or back: this browser's choice. -->
    <button
      id="react-toggle"
      class="ghost icon"
      type="button"
      aria-pressed={shownReactions ? 'true' : 'false'}
      aria-controls="reactions"
      hidden={!offered}
      title={reactLabel}
      aria-label={reactLabel}
      onclick={toggleReactions}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true"><path class="line" d="M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM8.3 14.2a4.6 4.6 0 0 0 7.4 0M9 9.6v.6M15 9.6v.6" /></svg>
    </button>
    <button id="pause" class="ghost icon" type="button" hidden={!pause || poll.guest} disabled={pausing} title={pauseShown && pauseLabel} aria-label={pauseShown && pauseLabel} onclick={togglePause}>
      {#if pauseShown?.paused}
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5l11 7-11 7z" /></svg>
      {:else if pauseShown}
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" /></svg>
      {/if}
    </button>
    <button
      id="skip"
      class={['ghost icon', { voted: skip?.voted }]}
      type="button"
      hidden={!skipOn || poll.guest}
      disabled={resting}
      title={skip && `${skip.voted ? 'Tu as voté pour passer' : 'Passer le titre'} : le titre est passé dès que plus de la moitié des personnes en ligne ont voté.`}
      aria-label={skip && (skip.voted ? `Tu as voté pour passer ce titre : ${skipCount}` : `Voter pour passer ce titre : ${skipCount}`)}
      onclick={voteSkip}
    >
      {#if skip}
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 5l9 7-9 7zM17 5h2.5v14H17z" /></svg><span class="votes">{`${Number(skip.votes)}/${Number(skip.needed)}`}</span>
      {/if}
    </button>
  </div>
</div>
<div id="progress" class={['progress', { idle: barIdle }]} hidden={barHidden}>
  <span id="progress-now" class="time">{elapsed}</span>
  <div
    id="progress-bar"
    class="bar"
    role="progressbar"
    aria-label="Avancement du titre"
    aria-valuemin="0"
    aria-valuemax={valueMax}
    aria-valuenow={valueNow}
    aria-valuetext={valueText}
    {@attach watchWidth}
  >
    <div id="progress-fill" class="fill" bind:this={fill}><i class="fill-glow"></i><i class="fill-tube"></i></div>
  </div>
  <span id="progress-end" class="time">{length}</span>
</div>
<!-- One button per reaction: a tap, and the emoji floats up from one's avatar. From 860px the
     soundboard opens from a button on the same line (Menus.svelte). -->
<div class="expr-bar">
  <div id="reactions" class="reactions" role="group" aria-label="Réagir" hidden={!offered || !shownReactions}>
    {#each react as emoji (emoji)}
      <button class="react" type="button" aria-label={`Réagir avec ${emoji}`} onclick={() => page.express('emoji', emoji)}>{emoji}</button>
    {/each}
  </div>
  <div class="expr-toggles">
    <button id="pop-sound" class="expr-toggle" type="button" aria-expanded="false" aria-controls="pane-sounds">Sons</button>
  </div>
</div>
