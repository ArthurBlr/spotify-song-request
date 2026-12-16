// The games of the back room, written in Svelte. secret-room.js imports this
// file (public/ui/secret.js) on the way down, and nobody else does: it opens
// each game where the room keeps its panels, before its chips over the floor.
// Each game's rules are in lib/secret/, its component in a folder of its own
// here (games.js); the server checks everything again.

import { flushSync, mount } from 'svelte';

import { pictures } from '../shared/pictures.js';
import { GAMES as CABINET } from './cabinet/games.js';
import { GAMES } from './games.js';
import Games from './Games.svelte';

// The table is more than a panel: the room sits down at it on the way down.
export { arrive, chipsFrom, depart, fold as closeTable, heldChips, open as showTable, showChips, sitDown, tableOpen } from './table/table.svelte.js';

// The games open, by name, in the order they were opened: { Game, page }.
const open = $state({});
const coming = new Set(); // the games whose file is on its way
let host = null;
let room = null; // { portrait, lookKey }: the page's small pictures of people

/** Fetches the file of every game, those of the cabinet too, without waiting for it. `ways` are the room's: { portrait, lookKey }. */
export function warm(ways) {
  room = ways;
  for (const load of [...Object.values(GAMES), ...Object.values(CABINET)]) load().catch(() => {});
}

/** Whether the game `name` is open, or opening. */
export const gameOpen = (name) => name in open || coming.has(name);

/**
 * Opens the game `name` just before `before` (the chips over the floor).
 * `page` is what it needs of the page; its `closed()` is called when the
 * game is closed from its own button, once it is.
 */
export async function openGame(name, before, page) {
  if (gameOpen(name)) return;
  coming.add(name);
  const { default: Game } = await GAMES[name]();
  // Closed again while its file came.
  if (!coming.delete(name)) return;
  const closed = () => {
    closeGame(name);
    page.closed?.();
  };
  // Where the panels of the room are: once, and they stay there until the page goes.
  if (!host) host = mount(Games, { target: before.parentNode, anchor: before, props: { open }, context: new Map([['pictureOf', pictures(room)]]) });
  open[name] = { Game, page: { ...page, closed } };
  // It is open, and its nodes there, before this returns.
  flushSync();
}

/** Closes the game `name`, and takes it out of the page at once. */
export function closeGame(name) {
  coming.delete(name);
  if (!(name in open)) return;
  delete open[name];
  flushSync();
}
