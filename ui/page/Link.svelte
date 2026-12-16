<!-- Where a personal link is pasted. A personal link is opened once in a browser, which
     the server then knows by its cookie. An installed app does not always share that: on
     an iPhone it starts with nothing, and a link never opens in it. So whoever the server
     does not know by a link can paste theirs: in the installed app, and as a guest. -->
<script>
  // @ts-check
  let { page } = $props();

  const NOT_A_LINK = 'Ce n’est pas un lien personnel : il finit par ?k= suivi de cinq groupes de quatre caractères.';

  // Whether the error shows. Its words stay once said, hidden, until the next one.
  let wrong = $state(false);
  let said = $state('');
  // Each refusal is said again, even in the same words.
  let refusals = $state(0);
  /** @type {HTMLDialogElement} */
  let dialog;
  /** @type {HTMLInputElement} */
  let input;

  /** Opens the dialog, empty, when it is not open already. */
  export function ask() {
    if (dialog.open) return;
    input.value = '';
    wrong = false;
    dialog.showModal();
    input.focus();
  }

  function submit(event) {
    event.preventDefault();
    const code = page.personalCode(input.value);
    if (!code) {
      said = NOT_A_LINK;
      wrong = true;
      refusals += 1;
      input.focus();
      return;
    }
    dialog.close();
    // Shown to the server like the link of the address bar: it answers at the next look.
    page.pasted(code);
  }
</script>

<dialog
  id="link-dialog"
  class="card dialog name-dialog link-dialog"
  aria-labelledby="link-title"
  aria-describedby="link-lead"
  bind:this={dialog}
>
  <form id="link-form" novalidate onsubmit={submit}>
    <h2 id="link-title" class="eyebrow">Ton lien personnel</h2>
    <p id="link-lead" class="name-lead">Colle ici le lien que l’admin t’a donné : cette app te reconnaîtra ensuite toute seule.</p>
    <label class="field" for="link-input">Ton lien</label>
    <input
      id="link-input"
      type="text"
      maxlength="300"
      placeholder="https://…/?k=…"
      autocomplete="off"
      autocapitalize="none"
      autocorrect="off"
      spellcheck="false"
      enterkeyhint="go"
      required
      aria-describedby="link-error"
      aria-invalid={wrong ? 'true' : undefined}
      bind:this={input}
    />
    <p id="link-error" class="error" role="alert" hidden={!wrong}>{#key refusals}{said}{/key}</p>
    <div class="row">
      <button id="link-cancel" class="ghost" type="button" onclick={() => dialog.close()}>Annuler</button>
      <button class="button" type="submit">Valider</button>
    </div>
  </form>
</dialog>
