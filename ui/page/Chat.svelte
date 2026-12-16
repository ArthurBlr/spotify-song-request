<!-- The chat of the room: one line at a time for the whole room, with the name and the colour
     of whoever wrote it. Plain text only: a message is never read as markup. The server keeps
     the latest fifty; the page asks only for those it does not have. -->
<script>
  // @ts-check
  import { flushSync, getContext } from 'svelte';

  import Picture from '../shared/Picture.svelte';

  const page = getContext('page');
  const pictureOf = getContext('pictureOf');

  const CHAT_MAX = 200;
  // A message is said in a bubble by its author's character, cut to this length.
  const BUBBLE_MAX = 40;

  // The messages shown, oldest first: what the polls brought, read and never changed.
  let messages = $state.raw([]);
  // Whether the erase buttons of the admin, and the first names, are drawn on the messages.
  let admin = $state(false);
  // Whether the messages that come in are news: not those the page finds on opening.
  let opened = $state(false);
  // In the mode « sur invitation », a browser without a link only reads.
  let guest = $state(false);
  let sending = $state(false);
  // The id of the latest message, which the page gives the server for it to send only what is newer.
  let since = 0;
  // Whether the list follows the latest message: not once someone scrolled up to read.
  let follows = true;
  /** @type {HTMLOListElement} */
  let list;
  /** @type {HTMLInputElement} */
  let input;

  const byId = (a, b) => a.id - b.id;

  /** Whether the list of messages is scrolled down to its end, or near enough. */
  function atEnd() {
    return list.scrollHeight - list.scrollTop - list.clientHeight < 24;
  }

  /**
   * What the server says of the chat: { messages, ids }, the messages this page
   * does not have yet and the ids of all those the server keeps. Those it no
   * longer keeps go; the new ones come in their place, each one said in a bubble
   * by its author's character. `asAdmin` is whether the page shows the admin's
   * controls. Tells the page how many of the new ones the others wrote.
   */
  export function show(chat, asAdmin) {
    admin = asAdmin;
    if (!chat) return;
    const kept = new Set(chat.ids);
    const had = new Set(messages.map(({ id }) => id));
    const come = new Map();
    for (const message of chat.messages) if (kept.has(message.id) && !had.has(message.id)) come.set(message.id, message);
    let fresh = [...come.values()].sort(byId);
    since = Math.max(since, ...chat.ids);
    const left = messages.filter(({ id }) => kept.has(id));
    if (fresh.length || left.length < messages.length) messages = [...left, ...fresh].sort(byId);
    const follow = follows;
    flushSync();
    if (follow) list.scrollTop = list.scrollHeight;
    if (!opened) {
      // What was written before this page opened is not news. What comes next is read out.
      opened = true;
      flushSync();
      fresh = [];
    }
    for (const { who, text } of fresh) {
      page.speakAs(who.key, [...text].length > BUBBLE_MAX ? `${[...text].slice(0, BUBBLE_MAX - 1).join('').trimEnd()}…` : text);
    }
    page.news(fresh.filter(({ who }) => !who.you).length);
  }

  /** The id of the latest message the page has: 0 while it has none. */
  export function latest() {
    return since;
  }

  /** The chat is on screen again: the list shows the latest message, and follows it. */
  export function toEnd() {
    follows = true;
    list.scrollTop = list.scrollHeight;
  }

  /** Gives the field the keyboard. */
  export function focus() {
    input.focus();
  }

  /** Whether this browser only watches: the field is off, and says why. */
  export function watchOnly(on) {
    guest = on;
  }

  /** Sends what is in the field to the whole room. */
  async function send(event) {
    event.preventDefault();
    const text = input.value.replace(/\s+/g, ' ').trim();
    if (!text) return;
    if (!page.hasName()) {
      page.askName();
      return;
    }
    sending = true;
    try {
      await page.api('/api/queue', {
        method: 'POST',
        // The look goes along: a name chosen a moment ago counts at once.
        headers: { 'content-type': 'application/json', ...page.avatarHeader() },
        body: JSON.stringify({ chat: [...text].slice(0, CHAT_MAX).join('') }),
      });
      input.value = '';
      // One's own message is shown, at the end of the list, whatever was being read.
      follows = true;
      page.refreshSoon();
    } catch (err) {
      if (page.handleGate(err)) return;
      if (err.code === 'no_name') page.askName();
      page.toast(err.message, 'error');
    } finally {
      sending = false;
    }
  }
</script>

<div class="chat-box">
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -- the list scrolls: the keyboard reaches it to scroll it. -->
  <ol
    id="chat-list"
    class="chat-list"
    aria-label="Messages"
    aria-live={opened ? 'polite' : 'off'}
    tabindex="0"
    bind:this={list}
    onscroll={() => (follows = atEnd())}
  >
    {#each messages as { id, at, who, text, admin: byAdmin } (id)}
      {@const picture = pictureOf(`chat ${id}`, who)}
      {@const real = admin && !who.you && who.real && who.real !== who.name}
      <!-- The author's character, then a bubble under their name and the time. -->
      <li class={['chat-line', { mine: who.you }]} data-id={id}>
        <span class="chat-avatar" aria-hidden="true" style:color={picture.style.color}><Picture {picture} /></span>
        <div class="chat-main">
          <p class="chat-meta"><span class={['actor', { 'sr-only': who.you }]} style:color={picture.style.color}>{who.name || 'Anonyme'}{#if who.you}{' (toi)'}{/if}</span>{#if real}<span class="real-name" title="Son prénom, que toi seul vois">{` (${who.real})`}</span>{/if}{#if byAdmin}<span class="admin-mark" title="Fait par l’admin">admin</span>{/if}<time class="when">{page.clock(at)}</time></p>
          <p class="chat-bubble">{text}</p>
        </div>
        {#if admin}
          <button
            class="chat-erase"
            type="button"
            title="Effacer ce message"
            aria-label={`Effacer le message de ${who.name || 'Anonyme'}`}
            onclick={(event) => page.adminAction({ erase: id }, event.currentTarget)}>✕</button
          >
        {/if}
      </li>
    {/each}
  </ol>
  <p id="chat-empty" class="empty chat-empty" hidden={messages.length > 0}>Personne n’a encore rien écrit. À toi de lancer la conversation.</p>
</div>
<form id="chat-form" class="link-form chat-form" onsubmit={send}>
  <label class="sr-only" for="chat-input">Message pour toute la salle</label>
  <input
    id="chat-input"
    type="text"
    maxlength="200"
    placeholder={guest ? 'Avec ton lien personnel' : 'Écris à la salle…'}
    autocomplete="off"
    enterkeyhint="send"
    disabled={guest}
    bind:this={input}
  />
  <button id="chat-send" class="button" type="submit" disabled={guest || sending}>Envoyer</button>
</form>
