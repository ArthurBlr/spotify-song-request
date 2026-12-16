<!-- The link of a person, shown this once, with a button to copy it: for someone just
     added, for one more link, or for a link that replaces all the others. -->
<script>
  // @ts-check
  /** @type {{ name: string, link: string, kind: 'added' | 'more' | 'replaced', ondone: () => void }} */
  let { name, link, kind, ondone } = $props();

  // What the box says it is, and what came of the other links.
  const WORDS = {
    added: ['Lien personnel de ', ''],
    more: ['Un lien de plus pour ', ' Ses autres liens marchent toujours, et ses navigateurs déjà entrés restent entrés.'],
    replaced: ['Nouveau lien pour ', ' Ses anciens liens ne marchent plus, et ses navigateurs déjà entrés doivent ouvrir celui-ci.'],
  };
  const [heading, others] = $derived(WORDS[kind]);
  let copied = $state(false);
  /** @type {HTMLInputElement} */
  let field;

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
    } catch {
      // Without the clipboard (an address in http://, an old browser): the field is selected for a copy by hand.
      field.focus();
      field.select();
      document.execCommand?.('copy');
    }
    copied = true;
  }
</script>

<p class="fresh-title">{heading}<b>{name}</b></p>
<div class="fresh-row">
  <input
    class="fresh-link"
    type="text"
    readonly
    value={link}
    aria-label={`Lien personnel de ${name}`}
    onfocus={(event) => event.currentTarget.select()}
    bind:this={field}
    {@attach (node) => node.focus()}
  />
  <button class="admin-button" type="button" aria-label={`Copier le lien de ${name}`} onclick={copy}>{copied ? 'Copié ✓' : 'Copier'}</button>
</div>
<p class="fresh-note">Il ne s’affichera plus : copie-le maintenant, et envoie-le à {name} seulement. Qui l’ouvre entre à son nom.{others}</p>
<button class="ghost fresh-done" type="button" aria-label="Fermer le lien" onclick={ondone}>C’est envoyé</button>
