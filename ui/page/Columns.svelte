<!-- Where the cards stand, and which of them is on screen: the tabs of a phone, the two sides
     of three columns and their folds, the dock of the chat, and the marks of what is unread
     on the tabs and the chip. The cards, their tabs and the chip are nodes of the page (the
     other parts are drawn in them): this part says which shows, and draws nothing. The CSS
     of the layout reads what it writes: data-tab on #panes, data-left, data-right,
     data-fold-left, data-fold-right and data-chat on #view-main, aria-pressed on the tabs. -->
<script>
  // @ts-check
  import { flushSync, getContext } from 'svelte';
  import { on } from 'svelte/events';

  // #view-main, and what this part uses of app.js: { storage, media, chat }, `media` being
  // the queries of the screen and `chat` the part of the chat ({ toEnd(), focus() }).
  const main = getContext('main');
  const { storage, media, chat } = getContext('page');

  // The dock of the chat, open or closed: this browser's choice.
  const CHAT_DOCK_KEY = 'sr_chat';
  const SIDES = ['left', 'right'];
  // Each side of three columns holds two cards that take turns: the search and the queue on
  // the left, the chat and the lyrics on the right.
  const SIDE_PANES = { left: ['pane-search', 'pane-queue'], right: ['pane-chat', 'pane-lyrics'] };
  const FOLD_ATTRS = { left: 'foldLeft', right: 'foldRight' };

  const node = (selector) => main.querySelector(selector);
  const nodes = (selector) => [...main.querySelectorAll(selector)];
  const panes = node('#panes');
  const chip = node('#chat-chip');
  const chatTab = node('#chat-tab');
  const chatDot = node('#chat-dot');
  const chatCount = node('#chat-count');
  const chatTabCount = node('#chat-tab-count');
  const handles = { left: node('#fold-left'), right: node('#fold-right') };
  const sidePanes = { left: SIDE_PANES.left.map((id) => node(`#${id}`)), right: SIDE_PANES.right.map((id) => node(`#${id}`)) };

  // Narrow screens only: which of the panes is on screen.
  let tab = $state('search');
  // Three columns: which card of each side shows, and whether the side is folded away (kept in this browser).
  let sides = $state({ left: 'search', right: 'chat' });
  let folded = $state({ left: storage.get('sr_fold_left') === '1', right: storage.get('sr_fold_right') === '1' });
  // Whether the screen stands in three columns: a fold puts its cards out of reach only there.
  let gridded = $state(media.gridded.matches);
  // Until a choice is made, the dock is open where the screen has room for it beside the page.
  let docked = $state(storage.get(CHAT_DOCK_KEY) ? storage.get(CHAT_DOCK_KEY) === 'open' : media.roomy.matches);
  // The messages of the others that came while the chat was out of sight.
  let unread = $state(0);
  // How many requests wait: counted on the tabs that share the left card.
  let queued = $state(0);

  /** Writes `text` in `target` when it says something else, in the text node already there when there is one. */
  function setText(target, text) {
    const only = target.firstChild;
    if (text && only && only === target.lastChild && only.nodeType === Node.TEXT_NODE) {
      if (only.data !== text) only.data = text;
    } else if (target.textContent !== text) {
      target.textContent = text;
    }
  }

  $effect(() => {
    panes.dataset.tab = tab;
    for (const button of main.querySelectorAll('.tabs button')) button.setAttribute('aria-pressed', String(button.dataset.tab === tab));
  });

  $effect(() => {
    for (const side of SIDES) main.dataset[side] = sides[side];
  });

  $effect(() => {
    for (const side of SIDES) {
      const fold = folded[side];
      if (fold) main.dataset[FOLD_ATTRS[side]] = '';
      else delete main.dataset[FOLD_ATTRS[side]];
      handles[side].setAttribute('aria-expanded', String(!fold));
      handles[side].setAttribute('aria-label', `${fold ? 'Déplier' : 'Replier'} la colonne de ${side === 'left' ? 'gauche' : 'droite'}`);
      // A card folded away takes no click and keeps no focus; narrower, nothing folds.
      for (const pane of sidePanes[side]) pane.inert = fold && gridded;
    }
  });

  $effect(() => {
    if (docked) main.dataset.chat = 'open';
    else delete main.dataset.chat;
    chip.setAttribute('aria-expanded', String(docked));
  });

  $effect(() => {
    // The counts keep their last words while hidden, as they always did.
    if (unread) {
      const count = unread > 9 ? '9+' : String(unread);
      setText(chatCount, count);
      setText(chatTabCount, count);
      chatTab.setAttribute('aria-label', 'Chat, nouveaux messages');
      chip.setAttribute('aria-label', `Chat, ${unread} ${unread > 1 ? 'nouveaux messages' : 'nouveau message'}`);
    } else {
      chatTab.removeAttribute('aria-label');
      chip.removeAttribute('aria-label');
    }
    chatDot.hidden = !unread;
    chatCount.hidden = !unread;
    chatTabCount.hidden = !unread;
  });

  $effect(() => {
    const words = queued ? ` · ${queued}` : '';
    for (const count of nodes('.queue-count')) setText(count, words);
  });

  /** Whether the messages are on screen: behind their tab on a phone, in their open dock on a wide screen. */
  function inSight() {
    if (media.narrow.matches) return tab === 'chat';
    // The grid of a wide screen has the chat in the right card, when its tab is picked.
    if (media.gridded.matches) return sides.right === 'chat' && !folded.right;
    return docked;
  }

  /** The chat is on screen: its marks go out, and the list shows the latest message. */
  function readChat() {
    unread = 0;
    // The list scrolls once it shows.
    flushSync();
    chat.toEnd();
  }

  /** Narrow screens only: which of the panes is on screen. */
  function selectTab(name) {
    tab = name;
    if (name === 'chat') readChat();
  }

  /** Three columns: which card of `side` shows. On a computer, the chat's field takes the keyboard. */
  function selectSide(side, name) {
    sides[side] = name;
    // Each card of a side has the tabs of both: they all say which shows. Until a first choice,
    // each card's own tab is pressed, as index.html has it.
    for (const button of nodes(`.${side}-tabs button`)) button.setAttribute('aria-pressed', String(button.dataset[side] === name));
    if (side === 'right' && name === 'chat') {
      readChat();
      if (media.finePointer.matches) chat.focus();
    }
  }

  /** Folds `side` away, or back; the choice is kept in this browser. Unfolded, the chat on it is read. */
  function fold(side, on) {
    folded[side] = on;
    storage.set(`sr_fold_${side}`, on ? '1' : '0');
    if (!on && side === 'right' && sides.right === 'chat') readChat();
  }

  /** Opens or closes the dock of the chat, on a wide screen. The choice is kept in this browser. */
  function dock(open) {
    docked = open;
    storage.set(CHAT_DOCK_KEY, open ? 'open' : 'closed');
    if (!open) return;
    readChat();
    chat.focus();
  }

  $effect(() => {
    const off = [
      ...nodes('.tabs button').map((button) => on(button, 'click', () => selectTab(button.dataset.tab))),
      ...SIDES.flatMap((side) => nodes(`.${side}-tabs button`).map((button) => on(button, 'click', () => selectSide(side, button.dataset[side])))),
      ...SIDES.map((side) => on(handles[side], 'click', () => fold(side, !folded[side]))),
      on(chip, 'click', () => dock(!docked)),
      on(media.gridded, 'change', () => {
        gridded = media.gridded.matches;
        if (!folded.right && sides.right === 'chat') readChat();
      }),
    ];
    return () => {
      for (const stop of off) stop();
    };
  });

  /**
   * `count` messages of the others came: counted on the tabs and the chip while
   * the chat is out of sight.
   */
  export function news(count) {
    if (!count || inSight()) return;
    unread += count;
    flushSync();
  }

  /** Brings the card `name` of `side` on screen, unfolding the side when it is folded away. */
  export function showSide(side, name) {
    if (folded[side]) fold(side, false);
    selectSide(side, name);
    flushSync();
  }

  /** How many requests wait. */
  export function queue(count) {
    queued = count;
    flushSync();
  }
</script>
