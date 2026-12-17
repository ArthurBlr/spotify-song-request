<!-- The page's own way of asking before what cannot be undone (the admin's emptying of the queue). -->
<script>
  // @ts-check
  import { flushSync } from 'svelte';

  let title = $state('');
  let question = $state('');
  let yes = $state('');
  // Whoever waits for the answer: a question asked while another is open takes its
  // place in the dialog, and the one answer goes to both.
  const waiting = [];
  /** @type {HTMLDialogElement} */
  let dialog;

  /** Asks `words`, with `button` on the button that goes ahead: a promise of true or false. */
  export function ask(heading, words, button) {
    title = heading;
    question = words;
    yes = button;
    flushSync();
    dialog.returnValue = '';
    dialog.showModal();
    return new Promise((resolve) => waiting.push(resolve));
  }

  function closed() {
    const sure = dialog.returnValue === 'yes';
    for (const answer of waiting.splice(0)) answer(sure);
  }
</script>

<dialog id="confirm-dialog" class="card dialog confirm" aria-labelledby="confirm-title" bind:this={dialog} onclose={closed}>
  <form method="dialog">
    <h2 id="confirm-title" class="eyebrow">{title}</h2>
    <p id="confirm-text" class="confirm-text">{question}</p>
    <div class="row">
      <button class="ghost" type="submit" value="no">Annuler</button>
      <button id="confirm-yes" class="admin-button" type="submit" value="yes">{yes}</button>
    </div>
  </form>
</dialog>
