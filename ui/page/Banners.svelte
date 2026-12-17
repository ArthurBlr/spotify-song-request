<!-- The lines at the top of the room: one for someone the others sent to jail, who sees
     everything and touches nothing; one in the mode « sur invitation » for a browser without
     a personal link, which watches and listens. A guest has the line of the guests: the two
     share a place. The body says which, for the CSS to put away what they may not use. -->
<script>
  // @ts-check
  import { getContext } from 'svelte';

  // What this part uses of app.js: { pasteLink() }.
  const page = getContext('page');

  // Whether this browser is in jail, and whether it only watches.
  let jailed = $state(false);
  let guest = $state(false);
  // The link the admin turned off: pasting it again changes nothing.
  let revoked = $state(false);
  // What each line says: written while it shows, and left as it was once it goes.
  let jailWords = $state('');
  let guestWords = $state('');

  $effect(() => {
    document.body.classList.toggle('in-jail', jailed);
  });

  $effect(() => {
    document.body.classList.toggle('guest', guest);
  });

  /** `seconds` is how long this browser still has to spend in jail: 0 when free. */
  export function jail(seconds) {
    jailed = seconds > 0;
    if (jailed) jailWords = `🚔 Les autres t’ont envoyé en prison : encore ${Math.ceil(seconds / 60)} min. Tu vois tout, tu ne touches à rien.`;
  }

  /**
   * Whether this browser watches as a guest; `lost` is why the link it came in
   * with no longer counts, when it did come in with one.
   */
  export function watch(on, lost = '') {
    guest = on;
    if (!on) return;
    guestWords =
      lost === 'revoked'
        ? 'L’admin a désactivé ton lien personnel : tu regardes en invité. Demande-lui pour participer de nouveau.'
        : lost === 'gone'
          ? 'Ton lien personnel ne marche plus ici : rouvre le dernier que l’admin t’a donné. En attendant, tu regardes en invité.'
          : 'Tu regardes en invité : demande ton lien personnel à l’admin pour participer.';
  }

  /** `lost` is why the last link of this browser stopped counting. */
  export function linkLost(lost = '') {
    revoked = lost === 'revoked';
  }
</script>

<!-- Shown to someone the others sent to jail: they see everything and touch nothing. -->
<p id="jail-banner" class="jail-banner" role="status" hidden={!jailed || guest}>{jailWords}</p>
<!-- In the mode « sur invitation », to a browser without a personal link: it watches and listens. -->
<p id="guest-banner" class="guest-banner" role="status" hidden={!guest}><span class="guest-eye" aria-hidden="true"></span><span class="guest-text">{guestWords}</span><button id="guest-link" class="guest-link" type="button" aria-haspopup="dialog" hidden={revoked} onclick={() => page.pasteLink()}>J’ai mon lien</button></p>
