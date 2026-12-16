<!-- Who did what, the latest first: [{ at, who, text, admin }], `who` being null for what
     nobody in particular did, and `admin` true for what the admin did. -->
<script>
  // @ts-check
  import { getContext } from 'svelte';

  import Picture from '../shared/Picture.svelte';

  let { view } = $props();
  const page = getContext('page');
  const pictureOf = getContext('pictureOf');

  // Each line with a name of its own, for the page to keep the ones a poll brings again.
  const lines = $derived.by(() => {
    const seen = new Map();
    return (view.data.journal ?? []).map((line) => {
      const said = `${line.at} ${line.who?.key ?? ''} ${line.text}`;
      const times = (seen.get(said) ?? 0) + 1;
      seen.set(said, times);
      return { ...line, id: `${said} ${times}` };
    });
  });

  function nameOf(who) {
    if (who.name) return who.you ? `${who.name} (toi)` : who.name;
    return who.you ? 'Toi' : 'Anonyme';
  }
</script>

<ol id="journal" class="journal" aria-label="Qui a fait quoi">
  {#each lines as { id, at, who, text, admin } (id)}
    <li class="line">
      <time class="when">{page.clock(at)}</time>
      <span class="what">
        {#if who}
          {@const picture = pictureOf(`line ${id}`, who)}
          {@const real = view.own && who.real && who.real !== who.name}
          <span class="actor" style:color={picture.style.color}><Picture {picture} />{nameOf(who)}</span>{#if real}<span class="real-name" title="Son prénom, que toi seul vois">{` (${who.real})`}</span>{/if}{#if admin}{' '}<span class="admin-mark" title="Fait par l’admin">admin</span>{/if}{` ${text}`}
        {:else}
          {text}
        {/if}
      </span>
    </li>
  {/each}
</ol>
<p id="journal-empty" class="empty" hidden={lines.length > 0}>Rien pour l’instant.</p>
