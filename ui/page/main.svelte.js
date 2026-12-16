// The parts of the page everyone sees, written in Svelte. app.js imports this
// file as it starts, and hands each part what it needs of the page and what
// the polls bring. One function per part: it draws the part where the page
// keeps its place, and returns what app.js may ask of it.

import { flushSync, mount } from 'svelte';

import Chat from './Chat.svelte';
import Confirm from './Confirm.svelte';
import Link from './Link.svelte';
import LyricLine from './LyricLine.svelte';
import Lyrics from './Lyrics.svelte';
import Menus from './Menus.svelte';
import Name from './Name.svelte';
import Sounds from './Sounds.svelte';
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

/**
 * Draws the soundboard at the end of `place`, the cards of the page. `page` is
 * what it uses of app.js: { api, handleGate, toast, actAsMe, stayLively,
 * portrait, board }, `board` being the sounds this page knows (sounds.js).
 * Returns { show(sounds, { jailed, guest, vip }), hold(wait), light(name, person) }.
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
 */
export function openName(place, page) {
  const dialog = mount(Name, { target: place.parentNode, anchor: place, props: { page } });
  flushSync();
  return dialog;
}

/**
 * Draws the dialog where a personal link is pasted before `place`. `page` is
 * what it uses of app.js: { personalCode, pasted(code) }. Returns { ask() }.
 */
export function openLink(place, page) {
  const dialog = mount(Link, { target: place.parentNode, anchor: place, props: { page } });
  flushSync();
  return dialog;
}

/**
 * Draws the dialog that asks before what cannot be undone, before `place`.
 * Returns { ask(title, question, yes) }, a promise of true or false.
 */
export function openConfirm(place) {
  const dialog = mount(Confirm, { target: place.parentNode, anchor: place });
  flushSync();
  return dialog;
}

/**
 * Draws the lyrics: their dialog before `place`, their panel in it or in the
 * card `page.pane` on three columns, and the line of the sky. `page` is
 * { api, gridded, pane }. Returns { follow(uri, progress), moved(), line }:
 * `line` is the node of the sky's line, for app.js to put under the progress
 * bar in scenery mode, and moved() is how it says it did, or took it off.
 */
export function openLyrics(place, page) {
  // What the sky's line says. The line is drawn off the page, where app.js finds it.
  const sky = $state({ text: '', shown: false });
  const holder = document.createElement('div');
  mount(LyricLine, { target: holder, props: { sky } });
  const line = holder.querySelector('.lyric');
  const lyrics = mount(Lyrics, { target: place.parentNode, anchor: place, props: { page, sky, line } });
  flushSync();
  return { follow: lyrics.follow, moved: lyrics.moved, line };
}
