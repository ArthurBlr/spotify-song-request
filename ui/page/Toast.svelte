<!-- The word the page says at the bottom of the screen: a confirmation, or an error, which stays longer. -->
<script>
  // @ts-check
  const SHORT_MS = 4500;
  // An error stays longer than a confirmation: it is more to read, and it is what one must act on.
  const ERROR_MS = 8000;
  // What is left to a toast once the pointer has left it.
  const AFTER_HOVER_MS = 2000;

  let message = $state('');
  let error = $state(false);
  let shown = $state(false);
  let timer = 0;

  function hideIn(ms) {
    clearTimeout(timer);
    timer = setTimeout(() => (shown = false), ms);
  }

  /** Says `message`, as an error when `kind` is 'error', and puts it away after a while. */
  export function say(text, kind = 'ok') {
    message = text;
    error = kind === 'error';
    shown = true;
    hideIn(error ? ERROR_MS : SHORT_MS);
  }

  /** Puts the toast away at once when it still says `text`. */
  export function unsay(text) {
    if (message === text) shown = false;
  }
</script>

<!-- A toast under the pointer or the finger stays: one is reading it. -->
<div
  id="toast"
  class={['toast', { error }]}
  role="status"
  aria-live="polite"
  hidden={!shown}
  onpointerenter={() => clearTimeout(timer)}
  onpointerleave={() => hideIn(AFTER_HOVER_MS)}
>{message}</div>
