<!-- One person: where they stand, what they did today and over seven days, their last
     tracks, their links, and what the admin can do. -->
<script>
  // @ts-check
  import { untrack } from 'svelte';

  import { online, standing } from './words.js';

  let { person, now, most, renaming, deeds } = $props();

  // Not named `state`: the check would read $state below as that store.
  const [status, words] = $derived(standing(person, now));
  // As many links as they may hold: one more needs the others replaced.
  const full = $derived(person.links >= most);
  let typed = $state('');

  function saveName(event) {
    event.preventDefault();
    deeds.saveName(person, typed);
  }

  /** The field takes the keyboard, with the name as it is, when the card opens for a new one: once, whatever the server says after. */
  function taken(node) {
    typed = untrack(() => person.name);
    queueMicrotask(() => node.focus());
  }
</script>

{#snippet action(text, label, onclick, kind = '', disabled = false, title = /** @type {string | null} */ (null))}
  <button class={['person-action', kind]} type="button" aria-label={label} {disabled} {title} {onclick}>{text}</button>
{/snippet}

<li class={['person-card', status]} data-id={person.id}>
  <div class="person-card-head">
    <span class="person-dot"></span><strong class="person-card-name">{person.name}</strong><span class="person-card-state">{words}</span>
  </div>
  {#if renaming}
    <form class="person-rename" onsubmit={saveName}>
      <input type="text" maxlength="40" aria-label={`Nouveau prénom pour ${person.name}`} bind:value={typed} {@attach taken} />
      <button class="admin-button" type="submit">Renommer</button>
      <button class="ghost" type="button" onclick={deeds.leaveName}>Annuler</button>
    </form>
  {:else}
    <table class="person-stats">
      <thead>
        <tr>
          <th></th>
          {#each ['Titres', 'Votes', 'Messages', 'Sons', 'En ligne'] as name (name)}<th>{name}</th>{/each}
        </tr>
      </thead>
      <tbody>
        {#each [['Aujourd’hui', person.today], ['7 jours', person.week]] as [label, counts] (label)}
          <tr>
            <th scope="row">{label}</th>
            {#each [counts.asked, counts.skips, counts.messages, counts.sounds] as count, index (index)}
              <td class={{ zero: !count }}>{count}</td>
            {/each}
            <td class={['time', { zero: !counts.online }]}>{online(counts.online)}</td>
          </tr>
        {/each}
      </tbody>
    </table>
    {#if person.tracks.length}
      <p class="person-tracks"><span class="person-tracks-label">Derniers titres{' '}</span>{person.tracks.map(({ title }) => `« ${title} »`).join(' · ')}</p>
    {/if}
    <!-- How many links they hold, and what happens once they hold as many as they may. -->
    <p class={['person-links', { full }]}>
      <span class="person-tracks-label">Liens{' '}</span>{full ? `${person.links} sur ${most}, le maximum : pour lui en donner un autre, remplace ses liens.` : `${person.links} sur ${most}`}
    </p>
    <div class="person-actions">
      {@render action('Son activité', `Voir l’activité de ${person.name}`, () => deeds.showActivity(person))}
      {@render action(
        'Ajouter un lien',
        `Donner un lien de plus à ${person.name} : ses autres liens marchent toujours`,
        () => deeds.addLink(person),
        '',
        full,
        full ? `${most} liens au plus : « Remplacer ses liens » les annule tous et en donne un nouveau.` : null,
      )}
      {@render action('Remplacer ses liens', `Remplacer tous les liens de ${person.name} par un nouveau`, () => deeds.replace(person), 'replace')}
      {@render action('Renommer', `Renommer ${person.name}`, () => deeds.rename(person))}
      {#if person.revoked}
        {@render action('Rétablir', `Rendre son accès à ${person.name}`, () => deeds.restore(person), 'restore')}
      {:else}
        {@render action('Retirer l’accès', `Retirer son accès à ${person.name}`, () => deeds.revoke(person), 'revoke')}
      {/if}
      {@render action('Supprimer', `Supprimer ${person.name}`, () => deeds.remove(person), 'delete')}
    </div>
  {/if}
</li>
