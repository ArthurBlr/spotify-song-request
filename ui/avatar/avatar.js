// @ts-check
// The editor of one's character, « Mon avatar », written in Svelte: fetched the
// first time someone opens it (ui/page/main.svelte.js). Nothing of it shows
// before: the button that opens it, and its small picture, are the page's. The
// look is style.css's, which the page loads as it starts.

import { flushSync, mount } from 'svelte';

import Avatar from './Avatar.svelte';

/**
 * Draws the editor in `dialog`, the dialog of the page. `page` is
 * avatars.js's avatarEditor (Avatar.svelte). Returns { open }.
 */
export function drawAvatar(dialog, page) {
  const editor = mount(Avatar, { target: dialog, props: { dialog, page } });
  // Its nodes are there before it opens.
  flushSync();
  return editor;
}
