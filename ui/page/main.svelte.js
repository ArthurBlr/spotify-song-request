// The parts of the page everyone sees, written in Svelte. app.js imports this
// file as it starts, and hands each part what it needs of the page and what
// the polls bring. One function per part: it draws the part where the page
// keeps its place, and returns what app.js may ask of it.

import { flushSync, mount } from 'svelte';

import Chat from './Chat.svelte';
import Toast from './Toast.svelte';
import { pictures } from '../shared/pictures.js';

/**
 * Draws the toast before `place`, a node of the page. Returns { say(text,
 * kind), unsay(text) }.
 */
export function openToast(place) {
  const toast = mount(Toast, { target: place.parentNode, anchor: place });
  // What a part returns is asked of it at once: its nodes are there before this returns.
  flushSync();
  return toast;
}

/**
 * Draws the messages of the chat and its field at the end of `place`, the card
 * of the chat. `page` is what it uses of app.js: { api, avatarHeader, hasName,
 * askName, handleGate, toast, refreshSoon, adminAction, portrait, lookKey,
 * clock, speakAs, news(count) }. Returns { show(chat, asAdmin), latest(),
 * toEnd(), focus(), watchOnly(on) }.
 */
export function openChat(place, page) {
  // What the chat uses: the page, and the pictures it keeps of people.
  const context = new Map([
    ['page', page],
    ['pictureOf', pictures(page)],
  ]);
  const chat = mount(Chat, { target: place, context });
  flushSync();
  return chat;
}
