<!-- The dialog: who may act and who is here, the people with a link, and the activity of the room. -->
<script>
  // @ts-check
  import { tick } from 'svelte';

  import Activity from './Activity.svelte';
  import FreshLink from './FreshLink.svelte';
  import PersonCard from './PersonCard.svelte';
  import { plural } from './words.js';

  let { page } = $props();

  const REFRESH_MS = 15_000;

  /**
   * What GET /api/people answers (api/people.js, peopleView in lib/people.js).
   * @typedef {{ asked: number, skips: number, messages: number, sounds: number, reactions: number, online: number }} Counts
   * @typedef {{ id: string, name: string, created: number, revoked: number | null, lastSeen: number | null, links: number, online: boolean,
   *   browsers: number, today: Counts, week: Counts, tracks: { at: number, title: string, artist: string }[] }} Person
   * @typedef {{ mode: 'invite' | 'open', linksMax: number, backup: string, settled: boolean, secretFixed: boolean, now: number,
   *   present: { total: number, linked: number, unlinked: number, vips?: number, guests: number }, people: Person[], activity: unknown[] }} Answer
   */

  // What the server said last: read, never changed.
  let data = $state.raw(/** @type {Answer | null} */ (null));
  // The person whose activity shows: '' for everyone, 'anon' for those without a link.
  let filter = $state('');
  // The id of the person whose name is being changed: their card is left alone meanwhile.
  let renaming = $state(/** @type {string | null} */ (null));
  // A link just made, shown this once: { name, link, kind }.
  let fresh = $state.raw(/** @type {{ name: string, link: string, kind: 'added' | 'more' | 'replaced' } | null} */ (null));
  let firstName = $state('');
  let error = $state('');
  /** @type {HTMLDialogElement} */
  let dialog;
  /** @type {HTMLInputElement} */
  let nameField;
  /** @type {HTMLElement} */
  let activity;
  let loading = null;
  let refreshTimer = 0;

  const names = $derived(new Map((data?.people ?? []).map((person) => [person.id, person.name])));
  // Whose activity can be shown: everyone, those without a link, or one person.
  const choices = $derived([['', 'Toute la salle'], ['anon', 'Sans lien'], ...(data?.people ?? []).map((person) => [person.id, person.name])]);

  /** The line at the top: who may act. */
  const mode = $derived(
    data?.mode === 'invite' ? 'Sur invitation : seuls les liens personnels et les codes VIP agissent' : 'Ouvert à tous : avec ou sans lien, chacun agit',
  );

  /** And who is here. */
  const here = $derived.by(() => {
    if (!data) return '';
    const { total, linked, unlinked, vips = 0, guests } = data.present;
    return [
      plural(total, 'personne en ligne', 'personnes en ligne'),
      `${linked} avec un lien`,
      // A VIP code counts as an invitation: those who hold one act without a link.
      `${unlinked} sans lien${vips ? ` dont ${vips} VIP` : ''}`,
      ...(guests ? [plural(guests, 'invité', 'invités')] : []),
    ].join(' · ');
  });

  /** What can be lost: said plainly, once, at the top. */
  const warnings = $derived.by(() => {
    if (!data) return '';
    const said = [];
    if (data.backup === 'off') said.push('Sans base Redis, cette liste, les liens et l’activité vivent en mémoire : un redémarrage les efface.');
    else if (!data.settled) said.push('La sauvegarde n’est pas encore relue : la liste revient dans un instant, rien ne peut changer d’ici là.');
    else if (data.backup === 'waiting') said.push('Sauvegarde en attente : ce qui change maintenant est gardé en mémoire, et écrit dès que Redis répond.');
    if (!data.secretFixed) said.push('SECRET n’est pas fixé : à chaque redémarrage, chacun devra rouvrir son lien.');
    return said.join(' ');
  });

  /** Opens the dialog over the page, and follows the room while it is open. */
  export function open() {
    if (!dialog.open) dialog.showModal();
    // On a phone the keyboard would cover the list: the field waits for a tap.
    if (matchMedia('(min-width: 620px)').matches) nameField.focus();
    load();
    clearInterval(refreshTimer);
    // Not the card being renamed.
    refreshTimer = setInterval(() => {
      if (document.visibilityState === 'visible' && !renaming) load();
    }, REFRESH_MS);
  }

  function closed() {
    clearInterval(refreshTimer);
    // A link is shown once: it does not come back when the dialog opens again.
    fresh = null;
    renaming = null;
  }

  /** Asks the server for the list, one ask at a time. */
  function load() {
    loading ??= (async () => {
      try {
        const next = await page.api(`/api/people${filter ? `?person=${encodeURIComponent(filter)}` : ''}`);
        // Someone deleted meanwhile: their activity is not the one to show.
        if (filter && filter !== 'anon' && !next.people.some((person) => person.id === filter)) filter = '';
        data = next;
      } catch (err) {
        page.toast(err.message, 'error');
      } finally {
        loading = null;
      }
    })();
    return loading;
  }

  function send(body) {
    return page.api('/api/people', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  /** Sends an action, runs `done(data)` once it went (its text, if it returns one, is toasted), and draws the list again. */
  async function act(body, done) {
    try {
      const answer = await send(body);
      const said = done?.(answer);
      if (said) page.toast(said);
    } catch (err) {
      page.toast(err.message, 'error');
    }
    await load();
  }

  async function add(event) {
    event.preventDefault();
    error = '';
    if (!firstName.trim()) {
      error = 'Écris d’abord son prénom.';
      nameField.focus();
      return;
    }
    try {
      const { person, link } = await send({ add: firstName });
      firstName = '';
      await load();
      fresh = { name: person.name, link, kind: 'added' };
    } catch (err) {
      error = err.message;
      nameField.focus();
    }
  }

  /** One more link, for another device or a lost message: nothing else changes, so nothing to confirm. */
  async function addLink(person) {
    try {
      const { link } = await send({ link: person.id });
      await load();
      fresh = { name: person.name, link, kind: 'more' };
    } catch (err) {
      page.toast(err.message, 'error');
    }
  }

  /** A new link in place of all the others, for a link that went round: every browser of theirs is out. */
  async function replace(person) {
    const theirs = person.links > 1 ? `Ses ${person.links} liens ne marcheront plus` : 'Son lien actuel ne marchera plus';
    const sure = await page.confirm(
      `Remplacer les liens de ${person.name}`,
      `${person.name} reçoit un nouveau lien. ${theirs}, et ses navigateurs déjà entrés devront ouvrir le nouveau. À faire si un lien a circulé : pour un appareil de plus, « Ajouter un lien » suffit.`,
      'Remplacer',
    );
    if (!sure) return;
    try {
      const { link } = await send({ renew: person.id });
      await load();
      fresh = { name: person.name, link, kind: 'replaced' };
    } catch (err) {
      page.toast(err.message, 'error');
    }
  }

  async function remove(person) {
    const sure = await page.confirm(
      `Supprimer ${person.name}`,
      `${person.links > 1 ? 'Ses liens ne marcheront plus' : 'Son lien ne marchera plus'}, et ses comptes s’effacent. Les lignes de l’activité restent jusqu’à leurs 30 jours, sans son prénom. Pour lui couper l’accès sans rien effacer, « Retirer l’accès » suffit.`,
      'Supprimer',
    );
    if (sure) await act({ remove: person.id });
  }

  async function showActivity(person) {
    filter = person.id;
    await load();
    await tick();
    activity.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  /** What the admin can do with a person, from their card. */
  const deeds = {
    showActivity,
    addLink,
    replace,
    remove,
    rename: (person) => (renaming = person.id),
    leaveName: () => (renaming = null),
    saveName: (person, name) => act({ rename: person.id, name }, () => {
      renaming = null;
    }),
    restore: (person) => act({ restore: person.id }),
    revoke: (person) => act({ revoke: person.id }, () => `${person.name} n’a plus accès : ses navigateurs le perdent à leur prochaine requête.`),
  };
</script>

<dialog class="card dialog people-dialog" aria-labelledby="people-title" bind:this={dialog} onclose={closed}>
  <header class="people-head">
    <div>
      <h2 id="people-title" class="eyebrow">Accès et activité</h2>
      <p class="people-lead">
        {#if data}<span class={['people-mode', { invite: data.mode === 'invite' }]}>{mode}</span><span class="people-here">{here}</span>{/if}
      </p>
    </div>
    <button type="button" class="people-close" aria-label="Fermer" onclick={() => dialog.close()}>✕</button>
  </header>
  <p class="people-warn" hidden={!warnings}>{warnings}</p>
  <div class="people-body">
    <section class="people-side" aria-labelledby="people-list-title">
      <h3 id="people-list-title" class="eyebrow sub">Personnes <span class="people-count">{data?.people.length ?? ''}</span></h3>
      <form class="people-add" novalidate onsubmit={add}>
        <label class="sr-only" for="people-name">Prénom de la personne</label>
        <input
          id="people-name"
          type="text"
          maxlength="40"
          placeholder="Prénom de la personne"
          autocomplete="off"
          autocapitalize="words"
          spellcheck="false"
          enterkeyhint="done"
          disabled={data ? !data.settled : false}
          bind:value={firstName}
          bind:this={nameField}
        />
        <button class="admin-button" type="submit" disabled={data ? !data.settled : false}>Ajouter</button>
      </form>
      {#if error}<p class="error people-error" role="alert">{error}</p>{/if}
      <section class="people-fresh" aria-live="polite" hidden={!fresh}>
        {#if fresh}
          {#key fresh}<FreshLink {...fresh} ondone={() => (fresh = null)} />{/key}
        {/if}
      </section>
      <ul class="people-list" aria-labelledby="people-list-title">
        {#each data?.people ?? [] as person (person.id)}
          <PersonCard {person} now={data?.now ?? 0} most={data?.linksMax ?? 10} renaming={renaming === person.id} {deeds} />
        {/each}
      </ul>
      <p class="empty" hidden={!data || data.people.length > 0}>Personne pour l’instant. Ajoute un prénom : la page te donne son lien, à lui envoyer.</p>
    </section>
    <section class="people-activity" aria-labelledby="people-activity-title" bind:this={activity}>
      <div class="activity-head">
        <h3 id="people-activity-title" class="eyebrow sub">Activité</h3>
        <label class="sr-only" for="people-filter">Montrer l’activité de</label>
        <select
          id="people-filter"
          bind:value={filter}
          onchange={(event) => {
            filter = event.currentTarget.value;
            load();
          }}
        >
          {#each choices as [id, name] (id)}
            <option value={id}>{name}</option>
          {/each}
        </select>
      </div>
      <Activity entries={data?.activity ?? []} now={data?.now ?? 0} {names} />
      <p class="empty" hidden={!data || data.activity.length > 0}>Rien pour l’instant.</p>
      <p class="activity-note">Les 30 derniers jours, 5 000 lignes au plus. Messages, réactions et sons sont comptés, jamais gardés.</p>
    </section>
  </div>
</dialog>
