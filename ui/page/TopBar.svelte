<!-- What comes and goes in the top bar: the dot of « Jeux », which says that a challenge
     waits for someone or that it is this browser's move; and in the options, « Admin » for
     the admin, « Mon lien personnel » where a link cannot be opened (the installed app, a
     guest), and « Installer l’app » where the browser offers to install the page. The bar
     is made of nodes of the page (avatars.js and scenery.js hold some of them): this part
     shows and hides them, and draws nothing. -->
<script>
  // @ts-check
  import { getContext } from 'svelte';
  import { on } from 'svelte/events';

  // The top bar, and what this part uses of app.js: { installed, openAdmin(), pasteLink(), toast }.
  const top = getContext('top');
  const page = getContext('page');

  /** The node `id` of the bar, which index.html holds. */
  const node = (/** @type {string} */ id) => /** @type {HTMLElement} */ (top.querySelector(`#${id}`));
  const gamesDot = node('games-dot');
  const gamesDotText = node('games-dot-text');
  const adminButton = node('admin-button');
  const linkButton = node('link-button');
  const installButton = node('install-button');

  // What the dot of « Jeux » says: '', 'challenge' or 'move'.
  let games = $state('');
  // Whether this browser is the admin's.
  let admin = $state(false);
  // Whether a personal link is pasted from the options.
  let pastes = $state(false);
  // The browser's offer to install the page (beforeinstallprompt), until it is used.
  /** @type {(Event & { prompt(): Promise<void>, userChoice: Promise<unknown> }) | null} */
  let offer = $state.raw(null);

  $effect(() => {
    gamesDot.hidden = !games;
    const words = { move: ' · à toi de jouer', challenge: ' · un défi t’attend' }[games] ?? '';
    if (gamesDotText.textContent !== words) gamesDotText.textContent = words;
  });

  $effect(() => {
    adminButton.hidden = !admin;
  });

  $effect(() => {
    linkButton.hidden = !pastes;
  });

  $effect(() => {
    installButton.hidden = !offer;
  });

  $effect(() => {
    const off = [
      on(adminButton, 'click', () => page.openAdmin()),
      on(linkButton, 'click', () => page.pasteLink()),
      on(installButton, 'click', install),
    ];
    return () => {
      for (const stop of off) stop();
    };
  });

  async function install() {
    if (!offer) return;
    const asked = offer;
    asked.prompt();
    await asked.userChoice.catch(() => null);
    offer = null;
  }

  // The browsers that offer to install the page say so with beforeinstallprompt, and the button
  // then shows. Safari has no such offer: there it is Share > Add to Home Screen.
  function offered(event) {
    event.preventDefault();
    offer = event;
  }

  function installed() {
    offer = null;
    page.toast('Song request est installée : elle s’ouvre depuis ton écran d’accueil.');
  }

  // Svelte's types of <svelte:window> leave out appinstalled: it is listened to here instead.
  $effect(() => on(window, 'appinstalled', installed));

  /**
   * What a poll says of the table of games (`game` of /api/queue): `watching`
   * for a guest or someone in jail, who cannot sit. A game offered to one
   * person lights the dot of that person only.
   */
  export function table(stamp, watching) {
    const challenge = stamp?.phase === 'waiting' && stamp.seat === undefined && !watching && (!stamp.dare || stamp.dare.you === true);
    const myMove = stamp?.phase === 'playing' && stamp.seat !== undefined && stamp.turn === stamp.seat;
    games = myMove ? 'move' : challenge ? 'challenge' : '';
  }

  /** Whether the server knows this browser as the admin's. */
  export function runs(on) {
    admin = on;
  }

  /**
   * Shows where a link is pasted: `known` once the server knows this browser by
   * one, `guest` whether it only watches.
   */
  export function linkEntry(known, guest) {
    pastes = !known && (page.installed || guest);
  }
</script>

<svelte:window onbeforeinstallprompt={offered} />
