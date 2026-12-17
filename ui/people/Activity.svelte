<!-- The history, the latest first, with the day written where it changes. Who did each
     thing: the first name for a person, and the pseudo they had then, beside it. -->
<script>
  // @ts-check
  import { dayOf, deed, time } from './words.js';

  let { entries, now, names } = $props();

  // The lines as they show: a day, then what happened that day.
  const lines = $derived.by(() => {
    const shown = [];
    let last = '';
    for (const entry of entries) {
      const day = new Date(entry.at).toDateString();
      if (day !== last) {
        last = day;
        shown.push({ day: dayOf(entry.at, now) });
      }
      shown.push({ entry });
    }
    return shown;
  });
</script>

<ol class="activity-list" aria-label="Ce qui s’est passé, le plus récent d’abord">
  {#each lines as { day, entry }, index (index)}
    {#if day}
      <li class="activity-day">{day}</li>
    {:else}
      <li class={['activity-line', `kind-${entry.kind}`]}>
        <time class="act-time">{time(entry.at)}</time><span class="act-what">
          <span class="act-who">
            {#if entry.person}
              <b>{names.get(entry.person) ?? 'Personne supprimée'}</b>{#if entry.name}<span class="act-pseudo">{` ${entry.name}`}</span>{/if}
            {:else if entry.admin}
              <b class="act-admin">Admin</b>{#if entry.name}<span class="act-pseudo">{` ${entry.name}`}</span>{/if}
            {:else}
              <b class="act-anon">{entry.name || 'Anonyme'}</b><span class="act-pseudo">{entry.guest ? ' invité' : ' sans lien'}</span>
            {/if}
          </span>{` ${deed(entry)}`}
        </span>
      </li>
    {/if}
  {/each}
</ol>
