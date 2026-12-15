// The parts of the page everyone sees, written in Svelte. app.js imports this
// file as it starts, and hands each part what it needs of the page and what
// the polls bring. One function per part: it draws the part where the page
// keeps its place, and returns what app.js may ask of it.

import { flushSync, mount } from 'svelte';

import Toast from './Toast.svelte';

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
