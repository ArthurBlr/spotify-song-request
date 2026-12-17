// @ts-check
// The games of the room, in a dialog written in Svelte: the list of the games,
// and the one on the table of the room. app.js fetches it (public/ui/games.js)
// the first time the button « Jeux » is pressed, with its own sheet
// (games.css); each game's board is fetched in turn, only once that game is on
// the table (boards.js). Everything here is checked again by the server
// (api/game.js).

import { flushSync, mount } from 'svelte';

import { pictures } from '../shared/pictures.js';
import Games from './Games.svelte';

/** @type {{ open(): void, close(): void, isOpen(): boolean, follow(stamp: { v: number } | null): void } | null} */
let dialog = null;

/**
 * Opens the dialog over the page. `page` is the page's own ways: api(path,
 * options), toast(text, kind), handleGate(err), confirm(title, question, yes),
 * portrait(who) and lookKey(who) for the small pictures of people. Returns
 * { open(), close(), isOpen(), follow(stamp) }: `follow` takes what each poll
 * says of the table.
 */
export function openGames(page) {
  if (!document.querySelector('link[href="/games.css"]')) {
    const sheet = document.head.appendChild(document.createElement('link'));
    sheet.rel = 'stylesheet';
    sheet.href = '/games.css';
  }
  if (!dialog) {
    // What the dialog and the boards use: the page, and the pictures it keeps of people.
    const context = new Map([
      ['page', page],
      ['pictureOf', pictures(page)],
    ]);
    dialog = mount(Games, { target: document.body, context });
    // The component knows its own nodes once its first effects ran: open() needs them.
    flushSync();
  }
  dialog.open();
  return dialog;
}
