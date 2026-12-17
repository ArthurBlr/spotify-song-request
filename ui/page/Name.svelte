<!-- The first visit: a name before anything else, for the others to know who is who.
     The others see who asks for what, who says what in the chat: a browser that has
     no name yet is asked for one, and the dialog does not close without it. The name
     goes into the avatar, as the editor saves it. -->
<script>
  // @ts-check
  import { flushSync } from 'svelte';

  import Picture from '../shared/Picture.svelte';

  let { page } = $props();

  const EMPTY = 'Il faut un pseudo d’au moins un caractère (pas seulement des espaces).';

  // This browser's character, drawn again each time the dialog opens: its look may have changed.
  let picture = $state.raw(null);
  // The first name the admin gave this person, when they came with their personal link.
  let proposed = $state('');
  // Whether the error shows. Its words stay once said, as the field keeps what was typed.
  let wrong = $state(false);
  let said = $state('');
  // Each refusal is said again, even in the same words.
  let refusals = $state(0);
  // Whoever listens already is not offered to.
  let listens = $state(false);
  /** @type {HTMLDialogElement} */
  let dialog;
  /** @type {HTMLInputElement} */
  let input;
  /** @type {HTMLInputElement} */
  let listen;

  /**
   * Opens the dialog, when it is not open already. `name` is the first name the
   * admin gave this person, when they came with their personal link: it is in the
   * field, for them to keep or change.
   */
  export function ask(name = '') {
    if (dialog.open) return;
    picture = page.myPortrait();
    wrong = false;
    // Offered, and ticked, to whoever does not listen yet.
    listens = page.listening();
    proposed = page.plainName(name);
    if (proposed && !input.value) input.value = proposed;
    flushSync();
    dialog.showModal();
    input.focus();
    if (proposed) input.select();
  }

  function submit(event) {
    event.preventDefault();
    const name = page.plainName(input.value);
    if (!name) {
      said = EMPTY;
      wrong = true;
      refusals += 1;
      input.focus();
      return;
    }
    page.nameMe(name);
    // This press is the gesture a browser asks for before it plays a sound.
    if (listen.checked && !page.listening()) page.toggleListening();
    dialog.close();
    page.named();
  }

  // Should a browser close it all the same, it opens again.
  function closed() {
    if (!page.hasName()) setTimeout(ask);
  }
</script>

<!-- Escape does not close it. -->
<dialog
  id="name-dialog"
  class="card dialog name-dialog"
  aria-labelledby="name-title"
  aria-describedby="name-lead"
  bind:this={dialog}
  oncancel={(event) => event.preventDefault()}
  onclose={closed}
>
  <form id="name-form" novalidate onsubmit={submit}>
    <h2 id="name-title" class="eyebrow">Bienvenue dans la salle</h2>
    <div class="name-top">
      <span id="name-preview" class="preview" aria-hidden="true">{#if picture}<Picture {picture} />{/if}</span>
      <p id="name-lead" class="name-lead">
        {proposed
          ? `L’admin a noté ton prénom, ${proposed}. Garde-le comme pseudo ou choisis-en un autre : il s’affiche au-dessus de ton personnage, dans la file et dans le chat.`
          : 'Choisis un pseudo : il s’affiche au-dessus de ton personnage, dans la file et dans le chat.'}
      </p>
    </div>
    <label class="field" for="name-input">Ton pseudo</label>
    <!-- svelte-ignore a11y_autofocus -- the dialog opens before anything else, for this field only. -->
    <input
      id="name-input"
      type="text"
      maxlength="16"
      placeholder="Ex. : JojoLeBG"
      autocomplete="nickname"
      autocapitalize="words"
      spellcheck="false"
      enterkeyhint="go"
      required
      autofocus
      aria-describedby="name-error"
      aria-invalid={wrong ? 'true' : undefined}
      bind:this={input}
    />
    <p id="name-error" class="error" role="alert" hidden={!wrong}>{#key refusals}{said}{/key}</p>
    <!-- Ticked for whoever does not listen yet: «C’est parti» is the press that lets the browser play the sound. -->
    <label id="name-listen-row" class="name-listen" hidden={listens}>
      <input id="name-listen" type="checkbox" checked bind:this={listen} />
      <span>Écouter la radio dans ce navigateur</span>
    </label>
    <div class="row">
      <button class="button" type="submit">C’est parti</button>
    </div>
  </form>
</dialog>
