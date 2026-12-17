<!-- The sounds the admin adds to the soundboard: everyone plays them (api/board.js).
     A file is heard here first, to know how long it lasts and that it plays; then each
     sound of the board is heard, renamed, moved or taken off in its row. -->
<script>
  // @ts-check
  import { getContext } from 'svelte';

  /** @type {{ shown: boolean }} */
  let { shown } = $props();
  const page = getContext('page');

  /**
   * @typedef {{ id: string, label: string, emoji: string, size: number, durationMs: number }} Sound
   * @typedef {{ id: string, label: string, emoji: string, sending: boolean }} Renaming
   */

  // What the server says of the board: its limits, and the sounds, [{ id, label, emoji, size, durationMs }].
  let board = $state.raw(/** @type {{ sounds: Sound[], max: number, maxBytes: number, maxMs: number }} */ ({ sounds: [], max: 24, maxBytes: 300_000, maxMs: 8000 }));
  // The file chosen to add: { data, durationMs, url }, once the page could hear it.
  let pick = $state.raw(/** @type {{ data: string, durationMs: number, url: string } | null} */ (null));
  let fileName = $state('');
  let label = $state('');
  let emoji = $state('');
  let sending = $state(false);
  let error = $state('');
  // The sound whose name is being changed in its row, and what is typed there.
  let renaming = $state(/** @type {Renaming | null} */ (null));
  // A sound listened to here, in the admin's window only.
  /** @type {HTMLAudioElement | null} */
  let hearing = null;
  /** @type {HTMLFormElement} */
  let form;

  const full = $derived(board.sounds.length >= board.max);
  const ready = $derived(Boolean(pick) && Boolean(label.trim()) && !full);

  const kilobytes = (bytes) => `${Math.max(1, Math.round(bytes / 1000))} Ko`;
  const seconds = (ms) => `${(ms / 1000).toFixed(1).replace('.', ',')} s`;

  // Read again each time the tab comes on screen: someone else may have changed it.
  $effect(() => {
    if (shown) load();
  });

  async function load() {
    try {
      board = await page.api('/api/board');
    } catch (err) {
      if (!page.handleGate(err)) error = err.message;
    }
  }

  /** Sends one change of the board; the answer brings the board as it is then. */
  async function change(body) {
    error = '';
    try {
      board = await page.api('/api/board', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      renaming = null;
      page.refreshQueue();
      return true;
    } catch (err) {
      if (!page.handleGate(err)) error = err.message;
      return false;
    }
  }

  /** Plays a sound of the board here only, from its file. */
  async function hear(id) {
    try {
      hearing?.pause();
      const res = await page.boardFile(id);
      if (!res.ok) throw new Error();
      const url = URL.createObjectURL(await res.blob());
      hearing = new Audio(url);
      hearing.addEventListener('ended', () => URL.revokeObjectURL(url), { once: true });
      await hearing.play();
    } catch {
      error = 'Impossible d’écouter ce son pour l’instant.';
    }
  }

  async function remove(sound) {
    const sure = await page.confirm('Retirer ce son', `« ${sound.label} » disparaîtra de la boîte de tout le monde. Pour le remettre, il faudra l’ajouter de nouveau.`, 'Retirer');
    if (sure) change({ remove: sound.id });
  }

  /** The file chosen: the page hears it first, to know how long it lasts and that it plays here. */
  async function choose(event) {
    const file = event.currentTarget.files?.[0];
    pick = null;
    error = '';
    fileName = file?.name ?? '';
    if (!file) return;
    if (file.size > board.maxBytes) {
      error = `Ce fichier pèse ${kilobytes(file.size)} : ${kilobytes(board.maxBytes)} au plus. Coupe-le, ou exporte-le moins lourd.`;
      return;
    }
    const bytes = await file.arrayBuffer();
    let durationMs = 0;
    try {
      // Older Safari names it with its prefix.
      const Context = window.AudioContext ?? /** @type {Window & { webkitAudioContext?: typeof AudioContext }} */ (window).webkitAudioContext;
      const context = new Context();
      try {
        durationMs = Math.round((await context.decodeAudioData(bytes.slice(0))).duration * 1000);
      } finally {
        context.close?.();
      }
    } catch {
      error = 'Ce navigateur n’arrive pas à lire ce fichier : essaie un MP3 ou un WAV.';
      return;
    }
    if (durationMs > board.maxMs) {
      error = `Ce son dure ${seconds(durationMs)} : ${board.maxMs / 1000} secondes au plus.`;
      return;
    }
    let binary = '';
    const view = new Uint8Array(bytes);
    for (let i = 0; i < view.length; i += 0x8000) binary += String.fromCharCode(...view.subarray(i, i + 0x8000));
    pick = { data: btoa(binary), durationMs, url: URL.createObjectURL(file) };
    // Its name, when none was typed: the file's, without what comes after the dot.
    if (!label.trim()) label = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').slice(0, 24);
  }

  function tryPick() {
    if (!pick) return;
    hearing?.pause();
    hearing = new Audio(pick.url);
    hearing.play().catch(() => (error = 'Impossible d’écouter ce fichier ici.'));
  }

  async function add(event) {
    event.preventDefault();
    if (!pick || sending) return;
    sending = true;
    const added = await change({ add: { label, emoji, data: pick.data, durationMs: pick.durationMs } });
    sending = false;
    if (!added) return;
    URL.revokeObjectURL(pick.url);
    pick = null;
    // The file input empties with the form; the rest is the page's to empty.
    form.reset();
    fileName = '';
    label = '';
    emoji = '';
    page.toast('Son ajouté : il est dans la boîte de tout le monde.');
  }

  function rename(sound) {
    renaming = { id: sound.id, label: sound.label, emoji: sound.emoji, sending: false };
  }

  async function saveName(event) {
    event.preventDefault();
    // The form that sends this is only drawn while a row is renamed.
    /** @type {Renaming} */ (renaming).sending = true;
    const { id, label, emoji } = /** @type {Renaming} */ (renaming);
    if (!(await change({ rename: { id, label, emoji } })) && renaming) renaming.sending = false;
  }

  /** Escape leaves the name as it was, and the window open. */
  function leaveName(event) {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    renaming = null;
  }

  /** The field of the name takes the keyboard, its text selected, when a row opens. */
  function taken(node) {
    node.focus();
    node.select();
  }
</script>

<form id="board-form" class="board-form" bind:this={form} onsubmit={add}>
  <label class="board-file">
    <input id="board-file" type="file" accept="audio/*,.mp3,.m4a,.ogg,.wav,.webm,.flac" disabled={full} onchange={choose} />
    <span id="board-file-name">{fileName || 'Choisir un fichier son'}</span>
  </label>
  <input id="board-emoji" class="board-emoji" type="text" maxlength="16" placeholder="🔊" aria-label="Emoji du son" autocomplete="off" bind:value={emoji} />
  <input id="board-label" class="board-label" type="text" maxlength="24" placeholder="Nom du son" aria-label="Nom du son" autocomplete="off" bind:value={label} />
  <button id="board-try" class="admin-button quiet" type="button" disabled={!pick} onclick={tryPick}>▶ Écouter</button>
  <button id="board-add" class="admin-button" type="submit" disabled={!ready || sending}>Ajouter</button>
</form>
<p id="board-hint" class="admin-lead board-hint">
  {#if full}
    La boîte est pleine : {board.max} sons au plus. Retires-en un pour en ajouter un autre.
  {:else}
    MP3, M4A, OGG ou WAV, {board.maxMs / 1000} secondes et {kilobytes(board.maxBytes)} au plus. Tout le monde pourra le jouer, avec les mêmes attentes que les autres sons. {board.sounds.length}/{board.max}.
  {/if}
</p>
<p id="board-error" class="error" role="status" hidden={!error}>{error}</p>
<ol id="board-list" class="board-list" aria-label="Sons ajoutés">
  {#each board.sounds as sound, index (sound.id)}
    <li class="board-row">
      <span class="board-row-emoji">{sound.emoji}</span>
      {#if renaming?.id === sound.id}
        <!-- The keys typed in its fields come up to the form. -->
        <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
        <form class="board-rename" onsubmit={saveName} onkeydown={leaveName}>
          <input class="board-emoji" maxlength="16" aria-label="Emoji du son" bind:value={renaming.emoji} />
          <input class="board-label" maxlength="24" required aria-label="Nom du son" bind:value={renaming.label} {@attach taken} />
          <button class="admin-button" type="submit" disabled={renaming.sending}>OK</button>
        </form>
      {:else}
        <span class="board-row-text">
          <span class="board-row-name">{sound.label}</span>
          <span class="board-row-meta">{seconds(sound.durationMs)} · {kilobytes(sound.size)}</span>
        </span>
      {/if}
      <span class="board-row-actions">
        {#snippet act(text, title, onclick, disabled = false, remove = false)}
          <button class={['board-act', { remove }]} type="button" {title} aria-label={title} {disabled} {onclick}>{text}</button>
        {/snippet}
        {@render act('▶', `Écouter « ${sound.label} »`, () => hear(sound.id))}
        {@render act('↑', `Monter « ${sound.label} »`, () => change({ move: { id: sound.id, to: index - 1 } }), index === 0)}
        {@render act('↓', `Descendre « ${sound.label} »`, () => change({ move: { id: sound.id, to: index + 1 } }), index === board.sounds.length - 1)}
        {@render act('✎', `Renommer « ${sound.label} »`, () => rename(sound))}
        {@render act('✕', `Retirer « ${sound.label} »`, () => remove(sound), false, true)}
      </span>
    </li>
  {/each}
</ol>
<p id="board-empty" class="empty" hidden={board.sounds.length > 0}>Aucun son ajouté pour l’instant : les tiens apparaîtront après ceux de la page, dans la boîte de chacun.</p>
