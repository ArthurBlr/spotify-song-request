// @ts-check
// The map of the megacity, written in Svelte: fetched the first time someone
// opens it (ui/page/main.svelte.js), with its drawing. Nothing of it shows
// before: the button that opens it is the page's. The look is map.css's,
// which the page loads as it starts.

import { flushSync, mount } from 'svelte';

import MapView from './Map.svelte';

/**
 * Draws the map in `dialog`, the dialog of the page. `view` is what the polls
 * say, `page` the page's own ways (Map.svelte). Returns { open, paint,
 * apartChanged }.
 */
export function drawMap(dialog, view, page) {
  const map = mount(MapView, { target: dialog, props: { dialog, view, page } });
  // Its nodes are there before it opens.
  flushSync();
  return map;
}
