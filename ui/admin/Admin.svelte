<!-- The admin's controls, opened from the menu at the top: nothing here goes through a vote.
     Four tabs: the room, the sounds of the board, who may act, and the journal. The server
     checks each action again. -->
<script>
  // @ts-check
  import { getContext } from 'svelte';

  import Access from './Access.svelte';
  import Board from './Board.svelte';
  import Journal from './Journal.svelte';
  import Room from './Room.svelte';

  let { view } = $props();
  const page = getContext('page');

  const TABS = [
    ['room', 'Salle'],
    ['board', 'Sons'],
    ['access', 'Accès'],
    ['journal', 'Journal'],
  ];
  // The tab last opened is kept in this browser.
  const TAB_KEY = 'sr_admin_tab';
  const last = page.storage.get(TAB_KEY);
  let tab = $state(TABS.some(([name]) => name === last) ? last : 'room');
  // How many sounds the admin added, on the tab of the board.
  const added = $derived(view.data?.board?.length ?? 0);

  function select(name) {
    tab = name;
    page.storage.set(TAB_KEY, name);
  }
</script>

{#if view.data}
  <section id="pane-admin" class="card pane" aria-labelledby="admin-title" data-admin={tab}>
    <header class="admin-head">
      <h2 id="admin-title" class="eyebrow">Admin</h2>
      <!-- Looks at the page as everyone sees it, and back. -->
      <button
        id="view-button"
        class="admin-view"
        type="button"
        aria-pressed={view.classic ? 'true' : 'false'}
        title={view.classic ? 'Tu vois la page comme tout le monde : retrouver tes commandes d’admin' : 'Voir la page comme tout le monde'}
        onclick={page.switchView}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z" /><circle cx="12" cy="12" r="2.8" /></svg><span>Vue de tous</span>
      </button>
      <button id="admin-close" class="map-close" type="button" aria-label="Fermer l’admin" onclick={page.close}>✕</button>
    </header>
    <div class="admin-tabs" role="group" aria-label="Rubriques de l’admin">
      {#each TABS as [name, label] (name)}
        <button type="button" data-admin={name} aria-pressed={tab === name ? 'true' : 'false'} onclick={() => select(name)}>
          {label}{#if name === 'board'}<span id="board-tab-count" class="admin-tab-count">{added || ''}</span>{/if}
        </button>
      {/each}
    </div>

    <!-- Every panel stays in the page, shown or not: a file chosen for the board survives a look at another tab. -->
    <div class="admin-panel" data-panel="room" hidden={tab !== 'room'}>
      <Room {view} />
    </div>
    <div class="admin-panel" data-panel="board" hidden={tab !== 'board'}>
      <Board shown={view.open && tab === 'board'} />
    </div>
    <div class="admin-panel" data-panel="access" hidden={tab !== 'access'}>
      <Access {view} />
    </div>
    <div class="admin-panel" data-panel="journal" hidden={tab !== 'journal'}>
      <Journal {view} />
    </div>
  </section>
{/if}
