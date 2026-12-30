<!-- The room: what plays, what waits, whether it is kept, and who is online, with the way to jail or out. -->
<script>
  // @ts-check
  import { getContext } from 'svelte';

  import Picture from '../shared/Picture.svelte';

  let { view } = $props();
  const page = getContext('page');
  const pictureOf = getContext('pictureOf');

  const data = $derived(view.data);
  const requests = $derived(data.next.filter((track) => !track.playlist).length);
  const background = $derived(data.playlists.filter((list) => list.on));
  const titles = $derived(`${requests} ${requests > 1 ? 'titres demandés' : 'titre demandé'}`);
  // The action on its way: its button waits meanwhile.
  let sending = $state(null);

  /** How the card says whether the room is kept across restarts (`backup` in a poll). */
  const BACKUP = { active: 'active', waiting: 'en attente', off: 'désactivée' };

  /** How the card says where the copies of the room stand (`copy` in a poll): { state, last }. */
  function copyText(copy) {
    if (!copy || copy.state === 'off') return 'désactivée';
    const trouble = { late: 'en retard', failing: 'en échec' }[copy.state];
    if (!copy.last) return trouble ?? 'aucune encore';
    const made = new Date(copy.last).toLocaleString('fr-FR', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
    return trouble ? `${trouble}, la dernière le ${made}` : `le ${made}`;
  }

  /** Sends `body` as the admin, and tells the character of the page what it `did`. */
  async function act(name, body, did) {
    sending = name;
    try {
      await page.adminAction(body, null, did ? () => page.actAsMe('did', did) : undefined);
    } finally {
      sending = null;
    }
  }

  async function clear() {
    const sure = await page.confirm('Vider la file', `Les ${titles} sortent de la file, pour tout le monde. La playlist en fond, s’il y en a une, continue.`, 'Vider');
    if (sure) act('clear', { clear: true }, 'clear');
  }

  function stateOf(person) {
    if (person.admin) return 'admin';
    if (person.jailed > 0) return `en prison · ${Math.ceil(person.jailed / 60)} min`;
    if (person.jail) return `🚔 ${person.jail.votes}/${person.jail.needed}`;
    return 'en ligne';
  }
</script>

<div class="admin-grid">
  <div class="admin-controls">
    <div class="admin-actions">
      <button id="admin-pass" class="admin-button" type="button" disabled={!data.playing || sending === 'pass'} onclick={() => act('pass', { pass: data.playing.uri }, 'pass')}>⏭ Passer maintenant</button>
      <button id="admin-clear" class="admin-button" type="button" disabled={requests === 0 || sending === 'clear'} onclick={clear}>🧹 Vider la file</button>
      <button id="admin-stop" class="admin-button" type="button" disabled={!background.length || sending === 'stop'} onclick={() => act('stop', { launch: null }, 'pause')}>■ Arrêter {background.length > 1 ? 'les playlists' : 'la playlist'}</button>
    </div>
    <dl class="admin-state">
      <div><dt>En cours</dt><dd id="admin-now">{data.playing ? `« ${data.playing.name} »` : 'rien'}</dd></div>
      <div><dt>File</dt><dd id="admin-queue">{requests ? titles : 'file vide'}</dd></div>
      <div><dt>Fond</dt><dd id="admin-list">{background.length ? `${background.map((list) => `« ${list.name} »`).join(', ')} en fond` : 'aucune playlist'}</dd></div>
      <!-- Whether the room comes back after a restart of the server: kept in Redis, or in memory only. -->
      <div><dt>Sauvegarde</dt><dd id="admin-backup">{BACKUP[data.backup] ?? 'désactivée'}</dd></div>
      <!-- The copy of the room kept away from Redis, one a day (lib/copies.js). -->
      <div><dt>Copie de secours</dt><dd id="admin-copy">{copyText(data.copy)}</dd></div>
    </dl>
  </div>
  <div class="admin-crowd">
    <h3 class="eyebrow sub">En ligne <span id="admin-count" class="admin-count">{data.people.length}</span></h3>
    <ul id="admin-people" class="people" aria-label="Personnes en ligne">
      {#each data.people as person (person.key)}
        {@const name = person.avatar?.name || 'Anonyme'}
        {@const picture = pictureOf(`person ${person.key}`, person)}
        {@const jailed = person.jailed > 0}
        <li class={['person', { jailed, boss: person.admin }]} style:color={picture.style.color}>
          <Picture {picture} />
          <span class="person-meta">
            <span class="person-name">
              {person.you ? `${name} (toi)` : name}{#if view.own && person.real && person.real !== name}<span class="real-name" title="Son prénom, que toi seul vois">{` (${person.real})`}</span>{/if}
            </span>
            <span class="person-state">{stateOf(person)}</span>
          </span>
          {#if !person.you && !person.admin}
            <button
              class={['person-jail', { free: jailed }]}
              type="button"
              aria-label={jailed ? `Libérer ${name}` : `Envoyer ${name} en prison`}
              disabled={sending === person.key}
              onclick={() => act(person.key, jailed ? { release: person.key } : { arrest: person.key }, jailed ? null : 'jail')}
            >
              {jailed ? 'Libérer' : 'Prison'}
            </button>
          {/if}
        </li>
      {/each}
    </ul>
  </div>
</div>
