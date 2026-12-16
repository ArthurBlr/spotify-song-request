<!--
  The editor of one's character, « Mon avatar » in the options, inside its
  dialog: a name, and a choice for each field of the look, each shown as a
  picture of the character wearing it, with a preview of the whole. What it
  offers, how a look is drawn and how it is saved are avatars.js's
  (avatarEditor): the choices open to all, those the server lets this browser
  wear, and the items it found. Nothing is kept until « Enregistrer »: the
  look is then kept in this browser, and goes to the server with the next
  poll, which goes at once.
-->
<script>
  // @ts-check
  import { flushSync, untrack } from 'svelte';

  /**
   * `dialog`: the dialog of the page, where the editor is drawn. `page`:
   * avatars.js's avatarEditor, { offers(), listen(heard), look(), mayWear(field,
   * n), entry(field, n), colorOf(look), drawing(look), save(look) }.
   */
  let { dialog, page } = $props();

  const FIELDS = [
    ['style', 'Style'],
    ['color', 'Couleur'],
    ['body', 'Forme'],
    ['extra', 'Accessoire'],
  ];
  /** What the editor says of a choice after its name, by `reserved`. */
  const MARKS = { vip: 'réservé', admin: 'admin', host: 'propriétaire', won: 'trouvé', rare: 'trouvé, rare' };

  // What avatars.js offers: read, never changed. And the look being made, and its name, as typed.
  // The editor is drawn as it first opens, which sets them again.
  let offer = $state.raw(untrack(() => page.offers()));
  let draft = $state.raw(untrack(() => page.look()));
  let name = $state('');

  const tint = $derived(page.colorOf(draft));

  /** The classes of a choice: a reserved one, or an item found, is marked for the style sheet. */
  function kind(reserved) {
    if (reserved === 'won' || reserved === 'rare') return `choice won${reserved === 'rare' ? ' rare' : ''}`;
    return reserved ? `choice reserved ${reserved}` : 'choice';
  }

  /** What a choice is called, and why it is there when it is not open to all. */
  const titleOf = (choice) => (choice.reserved ? `${choice.name} (${MARKS[choice.reserved]})` : choice.name);

  /** The look a choice's picture shows: an accessory on the shape chosen; a shape, without any accessory. */
  const shownWith = (field, value) => (field === 'body' ? { ...draft, body: value, extra: 0 } : { ...draft, [field]: value });

  /** Whether a look's shape has a colour of its own, which its picture shows with its effect: the others take the colour chosen. */
  const ownColor = (look) => Boolean(page.entry('body', look.body).color);

  // The colour of the look being made, for what the style sheet draws around it. The dialog is the page's.
  $effect(() => {
    dialog.style.setProperty('--avatar', page.entry('color', draft.color).value);
  });

  // What is offered changes with the polls. Open meanwhile, what this browser may no longer
  // wear gives way to the first choice of its list.
  $effect(() => {
    page.listen((lost) => {
      offer = page.offers();
      if (!dialog.open) return;
      const kept = { ...draft };
      for (const field of lost) if (!page.mayWear(field, kept[field])) kept[field] = 0;
      draft = kept;
    });
    return () => page.listen(() => {});
  });

  /** Opens the editor on the look this browser wears. */
  export function open() {
    if (dialog.open) return;
    draft = page.look();
    name = draft.name;
    flushSync();
    dialog.showModal();
  }

  function save(event) {
    event.preventDefault();
    const look = { ...draft, name };
    dialog.close();
    page.save(look);
  }
</script>

<form id="avatar-form" onsubmit={save}>
  <h2 id="avatar-title" class="eyebrow">Mon avatar</h2>
  <div class="avatar-top">
    <!-- The drawing is avatars.js's, made of its constants only: the name typed never goes into it. -->
    <div id="avatar-preview" class="preview" style:color={tint.value} data-effect={tint.effect ?? ''}>{@html page.drawing(draft)}</div>
    <label class="field">
      Pseudo, visible par tous
      <input id="avatar-name" type="text" maxlength="16" autocomplete="off" placeholder="Facultatif" bind:value={name} />
    </label>
  </div>
  {#each FIELDS as [field, legend] (field)}
    <fieldset>
      <legend>{legend}</legend>
      <div id="avatar-{field}" class="choices">
        {#each offer.choices[field] as choice (`${choice.reserved} ${choice.value}`)}
          {@const title = titleOf(choice)}
          <label class={kind(choice.reserved)} {title}>
            <input
              type="radio"
              name={field}
              value={String(choice.value)}
              class="sr-only"
              aria-label={title}
              checked={draft[field] === choice.value}
              onchange={() => (draft = { ...draft, [field]: choice.value })}
            />
            {#if field === 'color'}
              {@const swatch = page.colorOf({ color: choice.value })}
              <span class="pick" style:color={swatch.value} data-effect={swatch.effect ?? ''}></span>
            {:else}
              {@const shown = shownWith(field, choice.value)}
              {@const own = ownColor(shown) && page.colorOf(shown)}
              <span class="pick" style:color={own ? own.value : undefined} data-effect={own ? (own.effect ?? '') : undefined}>{@html page.drawing(shown)}</span>
            {/if}
          </label>
        {/each}
      </div>
    </fieldset>
  {/each}
  <!-- How many of the items to find this browser has found: hidden while there are none to find. -->
  <p id="avatar-found" class="found-count" hidden={offer.found.hidden}>{offer.found.text}</p>
  <!-- The chips this browser holds: hidden for one that holds no purse. -->
  <p id="avatar-chips" class="found-count purse" hidden={offer.purse.hidden}>{offer.purse.text}</p>
  <div class="row">
    <button id="avatar-cancel" class="ghost" type="button" onclick={() => dialog.close()}>Annuler</button>
    <button class="button" type="submit">Enregistrer</button>
  </div>
</form>
