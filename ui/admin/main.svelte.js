// @ts-check
// The admin's window, written in Svelte. app.js fetches this file once the
// server knows the browser as the admin, and hands it what each poll brings:
// nobody else downloads it.

import { mount } from 'svelte';

import Admin from './Admin.svelte';
import { pictures } from '../shared/pictures.js';

/**
 * Draws the window in `target`, the dialog of the page. `page` is what it
 * uses of app.js: { api, toast, confirm, handleGate, refreshQueue,
 * adminAction, actAsMe, portrait, lookKey, clock, storage, boardFile,
 * switchView, close }. Returns { show }.
 */
export function openAdmin(target, page) {
  // What a poll brought is read, never changed: no need to watch inside it.
  let data = $state.raw(null);
  let own = $state(false);
  let classic = $state(false);
  let open = $state(false);
  const view = {
    /** The last poll, null for anyone but the admin. */
    get data() {
      return data;
    },
    /** Whether the admin looks at the page as theirs, not as everyone sees it. */
    get own() {
      return own;
    },
    get classic() {
      return classic;
    },
    /** Whether the window is on screen. */
    get open() {
      return open;
    },
  };
  // What every part of the window uses: the page, and the pictures it keeps of people.
  const context = new Map([
    ['page', page],
    ['pictureOf', pictures(page)],
  ]);
  mount(Admin, { target, props: { view }, context });
  return {
    /** Takes what changed: any of { data, own, classic, open }. */
    show(next) {
      if ('data' in next) data = next.data;
      if ('own' in next) own = next.own;
      if ('classic' in next) classic = next.classic;
      if ('open' in next) open = next.open;
    },
  };
}
