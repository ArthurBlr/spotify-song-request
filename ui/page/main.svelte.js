// @ts-check
// The parts of the page everyone sees, written in Svelte. app.js imports this
// file as it starts, and hands each part what it needs of the page and what
// the polls bring. One function per part: it draws the part where the page
// keeps its place, and returns what app.js may ask of it.

import { flushSync, mount } from 'svelte';

import Banners from './Banners.svelte';
import Chat from './Chat.svelte';
import Columns from './Columns.svelte';
import Confirm from './Confirm.svelte';
import Ident from './Ident.svelte';
import Link from './Link.svelte';
import LyricLine from './LyricLine.svelte';
import Lyrics from './Lyrics.svelte';
import Menus from './Menus.svelte';
import Name from './Name.svelte';
import Now from './Now.svelte';
import Offers from './Offers.svelte';
import Present from './Present.svelte';
import Queue from './Queue.svelte';
import Search from './Search.svelte';
import Sounds from './Sounds.svelte';
import Toast from './Toast.svelte';
import TopBar from './TopBar.svelte';
import Views from './Views.svelte';
import { pictures } from '../shared/pictures.js';

/**
 * Draws the toast before `place`, a node of the page. Returns { say(text,
 * kind), unsay(text) }.
 *
 * @param {Element} place
 */
export function openToast(place) {
  // The places are nodes of the page: each has a parent.
  const toast = mount(Toast, { target: /** @type {Element} */ (place.parentNode), anchor: place });
  // What a part returns is asked of it at once: its nodes are there before this returns.
  flushSync();
  return toast;
}

/**
 * Draws the notices of what someone offers this browser before `place`, a
 * node of the page: a high five, a game. `page` is what they use of app.js:
 * { take(key), accept(key) }, which take the high five, or the game, of the
 * person whose key is `key`. Returns { show(offer), dare(offer) }, `offer`
 * being { key, name, at, left, picture }, with `words` for a game (« en
 * duel »), or null for none.
 *
 * @param {Element} place
 */
export function openOffers(place, page) {
  const notices = mount(Offers, { target: /** @type {Element} */ (place.parentNode), anchor: place, props: { page } });
  flushSync();
  return notices;
}

/**
 * Draws the messages of the chat and its field at the end of `place`, the card
 * of the chat. `page` is what it uses of app.js: { api, avatarHeader, hasName,
 * askName, handleGate, toast, refreshSoon, adminAction, portrait, lookKey,
 * clock, speakAs, news(count) }. Returns { show(chat, asAdmin), latest(),
 * toEnd(), focus(), watchOnly(on) }.
 *
 * @param {Element} place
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

/**
 * Draws the soundboard at the end of `place`, the cards of the page. `page` is
 * what it uses of app.js: { api, handleGate, toast, actAsMe, stayLively,
 * portrait, board }, `board` being the sounds this page knows (sounds.js).
 * Returns { show(sounds, { jailed, guest, vip }), hold(wait), light(name, person) }.
 *
 * @param {Element} place
 */
export function openSounds(place, page) {
  const sounds = mount(Sounds, { target: place, context: new Map([['page', page]]) });
  flushSync();
  return sounds;
}

/**
 * Opens and closes `pops`, [{ button, panel }] of the page, the soundboard's
 * first, then the options': it draws nothing. `page` is what it uses of
 * app.js: { portrait, narrow }, `narrow` being the query of the phone's
 * layout. Returns { isOpen(), flash(person) }.
 *
 * @param {{ button: HTMLElement, panel: HTMLElement }[]} pops
 */
export function openMenus(pops, page) {
  const menus = mount(Menus, { target: document.body, props: { pops }, context: new Map([['page', page]]) });
  flushSync();
  return menus;
}

/**
 * Draws the dialog that asks a first visitor for a name before `place`, a node
 * of the page. `page` is what it uses of app.js: { myPortrait, plainName,
 * hasName, nameMe, listening(), toggleListening, named() }. Returns
 * { ask(proposed) }.
 *
 * @param {Element} place
 */
export function openName(place, page) {
  const dialog = mount(Name, { target: /** @type {Element} */ (place.parentNode), anchor: place, props: { page } });
  flushSync();
  return dialog;
}

/**
 * Draws the dialog where a personal link is pasted before `place`. `page` is
 * what it uses of app.js: { personalCode, pasted(code) }. Returns { ask() }.
 *
 * @param {Element} place
 */
export function openLink(place, page) {
  const dialog = mount(Link, { target: /** @type {Element} */ (place.parentNode), anchor: place, props: { page } });
  flushSync();
  return dialog;
}

/**
 * Draws the dialog that asks before what cannot be undone, before `place`.
 * Returns { ask(title, question, yes) }, a promise of true or false.
 *
 * @param {Element} place
 */
export function openConfirm(place) {
  const dialog = mount(Confirm, { target: /** @type {Element} */ (place.parentNode), anchor: place });
  flushSync();
  return dialog;
}

/**
 * Draws the lyrics: their dialog before `place`, their panel in it or in the
 * card `page.pane` on three columns, and the line of the sky. `page` is
 * { api, gridded, pane }. Returns { follow(uri, progress), moved(), line }:
 * `line` is the node of the sky's line, for app.js to put under the progress
 * bar in scenery mode, and moved() is how it says it did, or took it off.
 *
 * @param {Element} place
 */
export function openLyrics(place, page) {
  // What the sky's line says. The line is drawn off the page, where app.js finds it.
  const sky = $state({ text: '', shown: false });
  const holder = document.createElement('div');
  mount(LyricLine, { target: holder, props: { sky } });
  const line = /** @type {HTMLParagraphElement} */ (holder.querySelector('.lyric'));
  const lyrics = mount(Lyrics, { target: /** @type {Element} */ (place.parentNode), anchor: place, props: { page, sky, line } });
  flushSync();
  return { follow: lyrics.follow, moved: lyrics.moved, line };
}

// The place of this browser alone on the map, or null (placeApart): kept here,
// for the map to find whenever it comes, and its own drawing once it is there.
let apart = $state.raw(null);
let drawnMap = null;

/**
 * Gives this browser a place of its own on the map, or takes it away (null).
 * `spot` is drawn as the others are, { key, x, y, name, to, hour, tint, blurb,
 * icon }, with an `icon` path of its own; `ask`, `action` and `alone` are the
 * words of its question, its button and its tooltip. `go()` takes this browser
 * there, a promise of whether it went; `here()` says whether it is there; and
 * `back()` brings it back to the room.
 */
export function placeApart(spot) {
  if (spot === apart) return;
  const was = apart;
  apart = spot;
  drawnMap?.apartChanged(was);
}

/**
 * The map of the megacity, in `dialog`, a dialog of the page. Its drawing is
 * fetched the first time it opens (ui/map/). `page` is { go(name), a trip of
 * the room, a promise of whether it left; placeShown(), the place the page
 * shows; toast }. Returns { open(), show({ wait, jailed, admin, guest }) }:
 * show() takes what each poll says, `wait` the seconds before the map may take
 * the room somewhere again, `admin` whether this browser runs the page, which
 * the wait does not bind, and `guest` whether it only watches, the room being
 * « sur invitation ».
 *
 * @param {HTMLDialogElement} dialog
 */
export function openMap(dialog, page) {
  // What the polls said last: read, never changed.
  let poll = $state.raw({ waitUntil: 0, jailed: false, admin: false, guest: false });
  const view = {
    get waitUntil() {
      return poll.waitUntil;
    },
    get jailed() {
      return poll.jailed;
    },
    get admin() {
      return poll.admin;
    },
    get guest() {
      return poll.guest;
    },
    get apart() {
      return apart;
    },
  };
  let loading = null;
  return {
    /** Opens the map over the page, once it is there. */
    open() {
      loading ??= import('../map/map.js').then(
        ({ drawMap }) => {
          drawnMap = drawMap(dialog, view, page);
        },
        (err) => {
          console.error(err);
          // Asked again the next time.
          loading = null;
          page.toast('La carte n’a pas pu se charger. Réessaie dans un instant.', 'error');
        },
      );
      void loading?.then(() => drawnMap?.open());
    },
    show({ wait = 0, jailed = false, admin = false, guest = false } = {}) {
      poll = { waitUntil: wait ? Date.now() + wait * 1000 : 0, jailed, admin, guest };
      if (dialog.open) drawnMap?.paint();
    },
  };
}

/**
 * The editor of this browser's character, « Mon avatar », in `dialog`, a
 * dialog of the page. It is fetched the first time it opens (ui/avatar/).
 * `page` is avatars.js's avatarEditor, with `toast`. Returns { open() }.
 *
 * @param {HTMLDialogElement} dialog
 */
export function openAvatar(dialog, page) {
  let loading = null;
  let editor = null;
  return {
    /** Opens the editor over the page, on the look this browser wears, once it is there. */
    open() {
      loading ??= import('../avatar/avatar.js').then(
        ({ drawAvatar }) => {
          editor = drawAvatar(dialog, page);
        },
        (err) => {
          console.error(err);
          // Asked again the next time.
          loading = null;
          page.toast('L’éditeur d’avatar n’a pas pu se charger. Réessaie dans un instant.', 'error');
        },
      );
      void loading?.then(() => editor?.open());
    },
  };
}

/**
 * Draws the requests that wait at the end of `place`, the card of the queue.
 * `page` is what it uses of app.js: { api, handleGate, toast, refreshQueue,
 * adminAction, actAsMe, portrait, lookKey }. Returns { show(tracks, stuck,
 * { removable, bumpable }) }.
 *
 * @param {Element} place
 */
export function openQueue(place, page) {
  const context = new Map([
    ['page', page],
    ['pictureOf', pictures(page)],
  ]);
  const queue = mount(Queue, { target: place, context });
  flushSync();
  return queue;
}

/**
 * Draws the search field, its hints, the results and the playlists at the end
 * of `place`, the card where people bring what they want to hear. `page` is
 * what it uses of app.js: { api, handleGate, toast, refreshQueue, stayLively,
 * actAsMe, portrait, lookKey, isPlaylistLink, finePointer() }. Returns
 * { show(playlists, { vip, cooldown }), watchOnly(on) }.
 *
 * @param {Element} place
 */
export function openSearch(place, page) {
  const context = new Map([
    ['page', page],
    ['pictureOf', pictures(page)],
  ]);
  const search = mount(Search, { target: place, context, props: { card: place } });
  flushSync();
  return search;
}

/**
 * The frame of the page, in `place`, the <main> of the page: its screens (the setup
 * and the code drawn before #view-main), the count of people in the title row, the
 * banners of jail and of guests at the top of the room, and what it drives of the
 * nodes of the page: which screen, card, side and fold shows, the dock of the chat
 * and its marks of what is unread, and the buttons of the top bar that come and go.
 * `page` is what it uses of app.js: { storage, media: { narrow, gridded, roomy,
 * finePointer }, installed, chat: { toEnd(), focus() }, enter(code), pasteLink(),
 * openAdmin(), toast }. Returns { show(name, { missing, wrong }), view(), news(count),
 * showSide(side, name), queue(count), present(count, guests), jail(seconds),
 * guest(on, lost), linkEntry(known, guest, lost), games(stamp, watching), admin(on) }.
 *
 * @param {Element} place
 */
export function openLayout(place, page) {
  // Nodes of index.html, in <main>.
  const main = /** @type {HTMLElement} */ (place.querySelector('#view-main'));
  const top = /** @type {HTMLElement} */ (place.querySelector('.top'));
  const rooms = ['scene-button', 'map-button', 'games-button'].map((id) => /** @type {HTMLElement} */ (top.querySelector(`#${id}`)));
  const context = new Map([
    ['page', page],
    ['main', main],
    ['top', top],
    ['rooms', rooms],
  ]);
  const views = mount(Views, { target: place, anchor: main, context });
  const present = mount(Present, { target: /** @type {HTMLElement} */ (top.querySelector('.title-row')), context });
  const banners = mount(Banners, { target: main, anchor: /** @type {HTMLElement} */ (main.querySelector('#fold-left')), context });
  // These two draw nothing: they drive the nodes they are handed.
  const columns = mount(Columns, { target: document.body, context });
  const bar = mount(TopBar, { target: document.body, context });
  flushSync();
  return {
    show(name, detail) {
      views.show(name, detail);
      // Off the room, nobody is counted.
      if (name !== 'main') present.show(0);
    },
    view: views.current,
    news: columns.news,
    showSide: columns.showSide,
    queue: columns.queue,
    present: present.show,
    jail: banners.jail,
    guest: banners.watch,
    linkEntry(known, guest, lost = '') {
      bar.linkEntry(known, guest);
      banners.linkLost(lost);
    },
    games: bar.table,
    admin: bar.runs,
  };
}

/**
 * Draws the card of what plays at the end of `card`, the card index.html keeps
 * for it, and the same on the sky of scenery mode in `ident`, its section.
 * `page` is what it uses of app.js: { api, handleGate, toast, refreshQueue,
 * actAsMe, express(kind, value), present(count), storage, portrait, lookKey,
 * listening(), toggleListening, setVolume(level), ended() }, `ended` being
 * called when the track should have ended. Returns { show(poll), heard() }:
 * show() takes what each poll says of the card ({ playing, requester,
 * progress, loading, skip, pause, react, guest, admin }, or { error }), and
 * heard() says that the music in this browser changed (player.js).
 *
 * @param {Element} card
 * @param {Element} ident
 */
export function openNow(card, ident, page) {
  const context = new Map([
    ['page', page],
    ['pictureOf', pictures(page)],
  ]);
  const now = mount(Now, { target: card, context, props: { card } });
  mount(Ident, { target: ident, context, props: { place: ident, air: now.air } });
  flushSync();
  return { show: now.show, heard: now.heard };
}
