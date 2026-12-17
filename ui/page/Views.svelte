<!-- The three screens of the page: the setup, while the owner has not finished the
     installation; the access code, when the room asks for one; and the room itself,
     #view-main, a node of the page that the cards are drawn in. Only one shows at a time.
     The buttons of the top bar that only the room offers (« Décor », « Carte », « Jeux »)
     show with it. The setup and the code are drawn here, before #view-main. -->
<script>
  // @ts-check
  import { flushSync, getContext } from 'svelte';

  // #view-main, the buttons of the room in the top bar, and what this part uses of app.js: { enter(code) }.
  const main = getContext('main');
  const rooms = getContext('rooms');
  const page = getContext('page');

  // 'setup', 'code' or 'main'; null until the server has answered once.
  /** @type {'setup' | 'code' | 'main' | null} */
  let view = $state(null);
  // The settings the installation misses, as the server lists them.
  /** @type {string[] | null} */
  let missing = $state.raw(null);
  // Whether the code that was tried is wrong: not the first time it is asked.
  let wrong = $state(false);
  /** @type {HTMLInputElement} */
  let input;

  $effect(() => {
    main.hidden = view !== 'main';
    // The setup and code screens do not offer scenery mode, nor the room's map or games.
    for (const button of rooms) button.hidden = view !== 'main';
  });

  /**
   * Shows the screen `name`: 'setup' with `missing`, the settings the server
   * lists; 'code' with `wrong`, whether a code was tried; or 'main'. The code's
   * field takes the keyboard when its screen comes.
   */
  export function show(name, { missing: lacking = [], wrong: tried = false } = {}) {
    const was = view;
    if (name === 'setup') missing = lacking;
    if (name === 'code') wrong = tried;
    view = name;
    flushSync();
    if (name === 'code' && was !== 'code') input.focus();
  }

  /** The screen on show: 'setup', 'code', 'main', or null before the first. */
  export function current() {
    return view;
  }

  function enter(event) {
    event.preventDefault();
    page.enter(input.value.trim());
  }
</script>

<!-- Shown while the owner has not finished the installation. -->
<section id="view-setup" class="card prose" hidden={view !== 'setup'}>
  <h2>Installation à terminer</h2>
  <div id="setup-body">{#if missing}<p>Il manque des variables d’environnement :</p><ul>{#each missing as name (name)}<li><code>{name}</code></li>{/each}</ul><p>Ajoute-les dans les réglages de la page, puis relance-la.</p>{/if}</div>
</section>

<!-- Shown when an access code is required. -->
<section id="view-code" class="card" hidden={view !== 'code'}>
  <form id="code-form" class="code-form" onsubmit={enter}>
    <label for="code-input">Code d’accès</label>
    <div class="row">
      <input id="code-input" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" required bind:this={input} />
      <button class="button" type="submit">Entrer</button>
    </div>
    <p id="code-error" class="error" hidden={!wrong}>Ce code n’est pas le bon.</p>
  </form>
</section>
