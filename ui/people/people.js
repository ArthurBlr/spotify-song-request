// @ts-check
// « Accès et activité », the admin's dialog, written in Svelte: the people with
// a personal link, what each did today and over seven days, and what happened
// in the room. The admin's window fetches it the first time it is opened, with
// its own sheet (people.css): nobody else pays for it. Everything here is
// checked again by the server (api/people.js), which answers the admin only.

import { flushSync, mount } from 'svelte';

import People from './People.svelte';

/** @type {{ open(): void } | null} */
let dialog = null;

/**
 * Opens the dialog over the page. `page` is the page's own ways: api(path,
 * options) asks the server with the access code, toast(text, kind) says a
 * word, confirm(title, question, yes) asks before what cannot be undone.
 */
export function openPeople(page) {
  if (!document.querySelector('link[href="/people.css"]')) {
    const sheet = document.head.appendChild(document.createElement('link'));
    sheet.rel = 'stylesheet';
    sheet.href = '/people.css';
  }
  if (!dialog) {
    dialog = mount(People, { target: document.body, props: { page } });
    // The component knows its own nodes once its first effects ran: open() needs them.
    flushSync();
  }
  dialog.open();
}
