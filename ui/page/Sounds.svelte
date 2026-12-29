<!-- The soundboard: a pad, and the whole room hears it. A pad lights up on every screen when
     someone plays it. Each person waits between two sounds, code holders apart, and the room
     hears a few at most in a while: the pads rest meanwhile, and say how long. -->
<script>
  // @ts-check
  import { getContext } from 'svelte';

  const page = getContext('page');

  // How long a pad stays lit once someone played it: about as long as most sounds.
  const LIT_MS = 2000;

  // One pad per sound of the board, in the server's order: { name, emoji, label }.
  let pads = $state.raw([]);
  // Whether the server said there is none: not the same as a room out of reach.
  let empty = $state(false);
  // What the pads stand for, to leave them alone when a poll brings the same.
  let shown = '';
  // The soundboard rests from `from` until `until` (ms), because of this
  // browser's own wait or the room's: `why` is 'mine' or 'room'.
  let from = $state(0);
  let until = $state(0);
  let why = $state('');
  // The time the wait is measured at: set again every quarter of a second while it runs.
  let now = $state(Date.now());
  let timer = 0;
  // A sound is on its way to the server: the pads wait for its answer.
  let sending = $state(false);
  // Someone in jail, or a guest, plays no sound; a code holder does not wait.
  let jailed = $state(false);
  let guest = $state(false);
  let vip = $state(false);
  // The pads on the page, by sound: lit by hand, see `light`.
  const nodes = new Map();
  const litTimers = new WeakMap();

  const left = $derived(Math.max(0, until - now));
  const off = $derived(left > 0 || sending || jailed || guest);
  const hint = $derived.by(() => {
    if (empty) return 'La boîte est vide pour l’instant : c’est l’admin qui y ajoute les sons.';
    const seconds = Math.ceil(left / 1000);
    if (guest) return 'En invité, tu entends la boîte sans en jouer : il faut ton lien personnel.';
    if (jailed) return 'En prison, pas de son : la boîte attendra ta sortie.';
    if (left && why === 'room') return `Assez de bruit pour l’instant : prochain son dans ${seconds} s.`;
    if (left) return `Prochain son possible dans ${seconds} s.`;
    return vip ? 'Un appui, et toute la salle l’entend. Avec ton code, pas d’attente entre deux sons.' : 'Un appui, et toute la salle l’entend.';
  });

  /** The wait is measured again; its clock stops once it is over. */
  function tick() {
    now = Date.now();
    if (until <= now) clearInterval(timer);
  }

  /**
   * The sounds the server offers, in its order, or null when it is out of
   * reach: those this page knows, in `page.board`, get a pad. `who` is
   * { jailed, guest, vip }, this browser.
   */
  export function show(sounds, who) {
    ({ jailed, guest, vip } = who);
    empty = sounds?.length === 0;
    const names = (sounds ?? []).filter((name) => page.board[name]);
    // A sound of the board renamed, or with a new emoji, is drawn again.
    const list = names.map((name) => ({ name, emoji: page.board[name].emoji, label: page.board[name].label }));
    const said = JSON.stringify(list);
    if (said !== shown) {
      shown = said;
      pads = list;
    }
    tick();
  }

  /** `wait` is how long the server says this browser has to wait, { seconds, why }, or null. */
  export function hold(wait) {
    if (!(wait?.seconds > 0)) return;
    const end = Date.now() + wait.seconds * 1000;
    if (end <= until) return;
    if (until <= Date.now()) from = Date.now();
    until = end;
    why = wait.why;
    clearInterval(timer);
    timer = setInterval(tick, 250);
    tick();
  }

  /**
   * Someone played a sound: its pad lights up for a moment in the colour of
   * their avatar, with a small picture of it. `person` is { key, you, avatar }.
   * Whether this page has its pad.
   */
  export function light(name, person) {
    const pad = nodes.get(name);
    if (!pad) return false;
    // By hand: lit twice in a row, a pad flashes twice, which a class that stays on would not.
    const who = page.portrait(person);
    who.classList.add('pad-who');
    pad.querySelector('.pad-who')?.remove();
    pad.append(who);
    pad.style.setProperty('--hit', who.style.color);
    // Lit again from the start when it was still lit.
    pad.classList.remove('lit');
    void pad.offsetWidth;
    pad.classList.add('lit');
    clearTimeout(litTimers.get(pad));
    litTimers.set(
      pad,
      setTimeout(() => {
        pad.classList.remove('lit');
        who.remove();
      }, LIT_MS),
    );
    return true;
  }

  /**
   * Plays a sound for the whole room. It is heard here once the server has
   * taken it, and on the other screens at their next poll.
   */
  async function play(name) {
    if (sending || until > Date.now() || jailed || guest) return;
    sending = true;
    tick();
    try {
      const data = await page.api('/api/queue', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sound: name }),
      });
      page.actAsMe('sound', name);
      page.stayLively();
      hold(data.wait);
    } catch (err) {
      if (page.handleGate(err)) return;
      hold(err.data?.wait);
      page.toast(err.message, 'error');
    } finally {
      sending = false;
      tick();
    }
  }

  /** Keeps the node of the pad of `name`, for `light`. */
  function kept(name) {
    return (pad) => {
      nodes.set(name, pad);
      return () => nodes.delete(name);
    };
  }
</script>

<!-- On a wide screen it opens in a panel under its button, in "now playing" (Menus.svelte); below
     860px it is a card behind its tab. -->
<section id="pane-sounds" class="card pane" aria-labelledby="sounds-title">
  <h2 id="sounds-title" class="eyebrow">Boîte à sons</h2>
  <!-- While this browser waits, the pads rest, a shade on each showing how much of the wait is left. -->
  <div
    id="pads"
    class={['pads', { resting: left > 0 }]}
    role="group"
    aria-labelledby="sounds-title"
    style:--rest={left ? (left / (until - from)).toFixed(3) : '0'}
  >
    {#each pads as { name, emoji, label } (name)}
      <!-- The class is written as it is, and `lit` and the picture added by hand: see `light`. -->
      <button
        class="pad"
        type="button"
        data-sound={name}
        aria-label={`Jouer « ${label} » pour toute la salle`}
        disabled={off}
        onclick={() => play(name)}
        {@attach kept(name)}><span class="pad-emoji">{emoji}</span><span class="pad-label">{label}</span></button
      >
    {/each}
  </div>
  <p id="sound-wait" class="pads-hint">{hint}</p>
</section>
