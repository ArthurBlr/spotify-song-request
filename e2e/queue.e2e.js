// @ts-check
// Asking for titles: the first one plays at once, for everyone; the next ones
// wait in the queue, where they can be taken back, and where the admin moves
// them to the head; and the vote to skip passes the one that plays once more
// than half of those present have voted.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { inRoom, launchBrowser, nowPlaying, queueList, request, showQueue, showSearch, until } from './harness.js';

let browser;
before(async () => {
  browser = await launchBrowser();
});
after(() => browser?.close());

const ALICE_AND_BOB = [{ name: 'Alice' }, { name: 'Bob' }];

test('a title asked for plays at once, and another visitor sees it with the queue', () =>
  inRoom(browser, ALICE_AND_BOB, async (alice, bob) => {
    await request(alice.page, 'nuit', 'Nuit Blanche');
    for (const [page, by] of [
      [alice.page, 'Ajouté par toi'],
      [bob.page, 'Ajouté par Alice'],
    ]) {
      await nowPlaying(page).getByText('Nuit Blanche').waitFor();
      await nowPlaying(page).getByText(by).waitFor();
      // The bar of progress says how long the track lasts.
      await page.getByRole('progressbar', { name: 'Avancement du titre' }).and(page.locator('[aria-valuemax="201"]')).waitFor();
    }

    // The next one waits, with the name of who asked for it.
    await request(alice.page, 'marche', 'Marche lente');
    await showQueue(bob.page);
    const waiting = queueList(bob.page).getByRole('listitem').filter({ hasText: 'Marche lente' });
    await waiting.getByTitle('Ajouté par Alice').waitFor();
    assert.equal(await queueList(bob.page).getByRole('listitem').count(), 1);
    await nowPlaying(bob.page).getByText('Nuit Blanche').waitFor();
  }));

test('a request that waits can be taken back, and the vote of everyone present skips the track', () =>
  inRoom(browser, ALICE_AND_BOB, async (alice, bob) => {
    await request(alice.page, 'nuit', 'Nuit Blanche');
    await request(alice.page, 'ciel', 'Ciel de néon');
    await showQueue(alice.page);
    await showQueue(bob.page);
    await queueList(bob.page).getByText('Ciel de néon').waitFor();

    // Its owner takes it back: it leaves the queue on every screen.
    await queueList(alice.page).getByRole('button', { name: 'Retirer Ciel de néon de la file d’attente' }).click();
    for (const page of [alice.page, bob.page]) {
      await queueList(page).getByText('Ciel de néon').waitFor({ state: 'detached' });
      await page.getByText('Aucun titre demandé.').waitFor();
    }

    // Asked for again, it waits behind the track that plays.
    await showSearch(alice.page);
    await request(alice.page, 'marche', 'Marche lente');
    await showQueue(alice.page);
    await queueList(bob.page).getByText('Marche lente').waitFor();

    // Two people present: it takes two votes. The first one is counted on both screens…
    await alice.page.getByRole('button', { name: 'Voter pour passer ce titre : 0 vote sur 2' }).click();
    await alice.page.getByRole('button', { name: 'Tu as voté pour passer ce titre : 1 vote sur 2' }).waitFor();
    // …and the second one passes the track: the next request plays for everyone.
    await bob.page.getByRole('button', { name: 'Voter pour passer ce titre : 1 vote sur 2' }).click();
    for (const page of [alice.page, bob.page]) {
      await nowPlaying(page).getByText('Marche lente').waitFor();
      await page.getByText('Aucun titre demandé.').waitFor();
      // A new track, a new vote.
      await page.getByRole('button', { name: 'Voter pour passer ce titre : 0 vote sur 2' }).waitFor();
    }
  }));

/** Lets `patch(data)` change what the polls of `page` bring, as if the server had said it. */
async function patchPolls(page, patch) {
  const handler = async (/** @type {import('playwright-core').Route} */ route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const response = await route.fetch();
    await route.fulfill({ response, json: patch(await response.json()) });
  };
  const match = (/** @type {URL} */ url) => url.pathname === '/api/queue';
  await page.route(match, handler);
  return () => page.unroute(match, handler);
}

/** Marks the rows of a list of `page`, to tell later whether they are still the same nodes. */
const mark = (page, selector) =>
  page.evaluate((selector) => {
    for (const row of document.querySelectorAll(selector)) /** @type {any} */ (row).marked = true;
  }, selector);

/** How many rows of a list of `page` are still those `mark` marked, out of how many there are. */
const marked = (page, selector) =>
  page.evaluate((selector) => {
    const rows = [...document.querySelectorAll(selector)];
    return `${rows.filter((row) => /** @type {any} */ (row).marked).length}/${rows.length}`;
  }, selector);

/**
 * Has `visitor` write in the chat, and waits until their page has drawn it: the page
 * asks for the room as soon as its message is sent, and draws the queue before the chat.
 */
async function pollAfterChat(visitor, text) {
  const field = visitor.page.getByRole('textbox', { name: 'Message pour toute la salle' });
  await field.fill(text);
  await field.press('Enter');
  await visitor.page.locator('#chat-list > li').filter({ hasText: text }).waitFor({ state: 'attached' });
}

test('a poll that brings the same queue leaves its rows alone; the same track twice makes two rows; the count and the stuck line', () =>
  inRoom(browser, ALICE_AND_BOB, async (alice, bob) => {
    await request(alice.page, 'nuit', 'Nuit Blanche');
    await request(alice.page, 'marche', 'Marche lente');
    await request(alice.page, 'ciel', 'Ciel de néon');
    await showQueue(bob.page);
    const rows = queueList(bob.page).getByRole('listitem');
    await rows.filter({ hasText: 'Ciel de néon' }).waitFor();
    assert.deepEqual(await rows.locator('.title').allTextContents(), ['Marche lente', 'Ciel de néon']);
    // The count of the queue, on the tabs that share the left card.
    assert.equal(await bob.page.locator('#pane-queue .left-tabs [data-left="queue"]').textContent(), 'File d’attente · 2');
    assert.equal(await bob.page.locator('#pane-search .left-tabs [data-left="queue"]').textContent(), 'File d’attente · 2');
    // Who asked: oneself, or by their name; each row has a cover, the place of one at least.
    await showQueue(alice.page);
    await queueList(alice.page).getByRole('listitem').first().getByTitle('Ajouté par toi').waitFor();
    assert.equal(await queueList(alice.page).locator('.asker-name').first().textContent(), 'toi');
    assert.equal(await rows.first().locator('.asker').getAttribute('aria-label'), 'Ajouté par Alice');
    assert.equal(await rows.first().locator('.asker-name').textContent(), 'Alice');
    assert.equal(await rows.first().locator('.cover').count(), 1);
    assert.equal(await rows.first().locator('.artist').textContent(), 'Duo Polaire');

    // A poll that says the same leaves every row as it was.
    await mark(bob.page, '#next > li');
    await bob.page.locator('#next > li').first().hover();
    await pollAfterChat(bob, 'Rien de neuf');
    assert.equal(await marked(bob.page, '#next > li'), '2/2');

    // The same track twice, as a server could say it: two rows, and the first ones stay.
    const unpatch = await patchPolls(bob.page, (data) => ({ ...data, next: [...data.next, data.next[0]], stuck: 'le son ne vient pas.' }));
    await pollAfterChat(bob, 'Deux fois');
    await rows.nth(2).waitFor();
    assert.deepEqual(await rows.locator('.title').allTextContents(), ['Marche lente', 'Ciel de néon', 'Marche lente']);
    assert.equal(await marked(bob.page, '#next > li'), '2/3');
    // Why the next one does not come, under the queue.
    const stuck = bob.page.locator('#stuck');
    await stuck.waitFor();
    assert.equal(await stuck.textContent(), 'Le prochain titre attend : le son ne vient pas.');
    assert.equal(await bob.page.locator('#pane-queue .left-tabs [data-left="queue"]').textContent(), 'File d’attente · 3');
    await unpatch();
    await pollAfterChat(bob, 'Une fois');
    await rows.nth(2).waitFor({ state: 'detached' });
    await stuck.waitFor({ state: 'hidden' });
    assert.equal(await marked(bob.page, '#next > li'), '2/2');
    assert.equal(await bob.page.getByText('Aucun titre demandé.').isHidden(), true);
  }));

test('the admin moves any request to the head and takes any away; everyone else takes any away; jail and guests ask for nothing', () =>
  inRoom(browser, [{ name: 'Chef', admin: true }, { name: 'Bob' }], async (boss, bob) => {
    await request(bob.page, 'nuit', 'Nuit Blanche');
    await request(bob.page, 'marche', 'Marche lente');
    await request(bob.page, 'ciel', 'Ciel de néon');
    await showQueue(boss.page);
    await showQueue(bob.page);
    const bossRows = queueList(boss.page).getByRole('listitem');
    const bobRows = queueList(bob.page).getByRole('listitem');
    await bossRows.filter({ hasText: 'Ciel de néon' }).waitFor();
    await bobRows.filter({ hasText: 'Ciel de néon' }).waitFor();

    // The admin: a button to move each one to the head, and one to take it away.
    const bump = queueList(boss.page).getByRole('button', { name: 'Remonter Ciel de néon en tête de la file' });
    assert.equal(await bump.getAttribute('title'), 'Remonter en tête');
    assert.equal(await bump.textContent(), '⤒');
    assert.equal(await queueList(boss.page).getByRole('button', { name: /^Remonter / }).count(), 2);
    assert.equal(await bossRows.first().getByTitle('Ajouté par Bob').count(), 1);
    // Bob: none of the admin's, and one to take away any request.
    assert.equal(await queueList(bob.page).getByRole('button', { name: /^Remonter / }).count(), 0);
    const remove = queueList(bob.page).getByRole('button', { name: 'Retirer Marche lente de la file d’attente' });
    assert.equal(await remove.getAttribute('title'), 'Retirer de la file');
    assert.equal(await remove.textContent(), '✕');

    await bump.click();
    for (const rows of [bossRows, bobRows]) {
      await until(rows.page(), () => document.querySelector('#next > li .title')?.textContent === 'Ciel de néon');
      assert.deepEqual(await rows.locator('.title').allTextContents(), ['Ciel de néon', 'Marche lente']);
    }
    // The admin takes Bob's away.
    await queueList(boss.page).getByRole('button', { name: 'Retirer Marche lente de la file d’attente' }).click();
    await bobRows.filter({ hasText: 'Marche lente' }).waitFor({ state: 'detached' });

    // In jail, Bob sees the queue and the results, and his buttons take no click.
    await showSearch(bob.page);
    await bob.page.getByRole('searchbox').fill('sans');
    await bob.page.getByRole('searchbox').press('Enter');
    const add = bob.page.getByRole('button', { name: 'Ajouter Sans parole à la file d’attente' });
    await add.waitFor();
    await boss.page.getByRole('button', { name: 'Options' }).click();
    await boss.page.getByRole('button', { name: 'Admin' }).click();
    const window = boss.page.getByRole('dialog', { name: 'Admin' });
    await window.getByRole('list', { name: 'Personnes en ligne' }).getByRole('button', { name: 'Envoyer Bob en prison' }).click();
    await until(bob.page, () => document.body.classList.contains('in-jail'));
    assert.equal(await add.evaluate((button) => getComputedStyle(button).pointerEvents), 'none');
    await window.getByRole('list', { name: 'Personnes en ligne' }).getByRole('button', { name: 'Libérer Bob' }).click();
    await until(bob.page, () => !document.body.classList.contains('in-jail'));

    // On invitation, Bob only watches: no field, no results, nothing to take away.
    await window.getByRole('group', { name: 'Rubriques de l’admin' }).getByRole('button', { name: 'Accès' }).click();
    await window.getByRole('button', { name: /^Passer la salle sur invitation/ }).click();
    await boss.page.getByRole('dialog').getByRole('button', { name: 'Passer sur invitation' }).last().click();
    const field = bob.page.locator('#q');
    await until(bob.page, () => /** @type {HTMLInputElement} */ (document.getElementById('q')).disabled);
    assert.equal(await field.inputValue(), '');
    assert.equal(await field.getAttribute('placeholder'), 'Avec ton lien personnel');
    assert.equal(await bob.page.locator('#pane-search').getAttribute('data-view'), 'playlists');
    assert.equal(await bob.page.locator('#results > li').count(), 0);
    await showQueue(bob.page);
    await queueList(bob.page).getByRole('button').first().waitFor({ state: 'detached' });
    assert.equal(await bobRows.count(), 1);
    // The admin still has theirs.
    assert.equal(await queueList(boss.page).getByRole('button').count(), 2);

    await window.getByRole('button', { name: /^Rouvrir la salle à tous/ }).click();
    await boss.page.getByRole('dialog').getByRole('button', { name: 'Rouvrir', exact: true }).last().click();
    await queueList(bob.page).getByRole('button', { name: 'Retirer Ciel de néon de la file d’attente' }).waitFor();
    assert.equal(await field.isEnabled(), true);
    assert.equal(await field.getAttribute('placeholder'), 'Titre, artiste ou lien');
  }));
