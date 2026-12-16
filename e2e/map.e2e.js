// @ts-check
// The map of the megacity: a pin for each place, the question before a trip,
// the wait after one, which binds everyone but the admin, and what the map
// says to whom may not travel, in jail or as a guest. On a phone the places
// are picked from a list.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { DESKTOP, inRoom, launchBrowser, until, walker } from './harness.js';

let browser;
before(async () => {
  browser = await launchBrowser();
});
after(() => browser?.close());

const PHONE = { width: 390, height: 844 };

/** Opens the map from the top of the page. */
async function openMap(page) {
  await page.getByRole('button', { name: 'Carte' }).click();
  const map = page.getByRole('dialog', { name: 'Carte de la mégapole' });
  await map.waitFor();
  return map;
}

/** The pin of a place over the drawing, by its key. */
const pin = (map, key) => map.locator(`.map-pins [data-spot="${key}"]`);

/** The place whose button has the focus, by its data-spot, and where the button is: 'pins' or 'list'. */
const focused = (page) =>
  page.evaluate(() => {
    const button = /** @type {HTMLElement | null} */ (document.activeElement);
    return `${button?.closest('.map-pins') ? 'pins' : button?.closest('.map-list') ? 'list' : '?'} ${button?.dataset.spot ?? button?.id}`;
  });

/** Opens Options › Admin: the window. */
async function openAdmin(page) {
  await page.getByRole('button', { name: 'Options' }).click();
  await page.getByRole('button', { name: 'Admin' }).click();
  const window = page.getByRole('dialog', { name: 'Admin' });
  await window.waitFor();
  return window;
}

test('the map shows where the room is, says each place under the pointer, and asks before a trip', () =>
  inRoom(browser, [{ name: 'Alice' }], async ({ page }) => {
    const map = await openMap(page);
    await map.getByRole('status').getByText('Prêt au départ : choisis un lieu').waitFor();
    // The focus is on the place of the room, which says so.
    assert.equal(await focused(page), 'pins grid');
    const here = pin(map, 'grid');
    assert.equal(await here.getAttribute('aria-current'), 'location');
    assert.match(await here.getAttribute('class') ?? '', /\bhere\b/);
    assert.match(await here.textContent() ?? '', /, vous êtes ici$/);
    assert.equal(await pin(map, 'temple').getAttribute('aria-current'), 'false');

    // Under the pointer, a place says its name, its hour and what a click does.
    const tip = page.locator('#map-tip');
    await pin(map, 'temple').hover();
    await tip.getByText('Une terrasse dans les tours, et sa statue géante.').waitFor();
    assert.equal(await tip.locator('b').textContent(), 'Temple');
    assert.equal(await tip.locator('.hour').textContent(), 'Aube');
    assert.equal(await tip.locator('.next').textContent(), 'Emmener tout le monde au temple');
    await here.hover();
    await tip.getByText('Vous êtes ici').waitFor();
    await page.mouse.move(5, 5);
    await tip.waitFor({ state: 'hidden' });

    // A click asks first, inside the map, with the focus on the way to go.
    await pin(map, 'temple').click();
    await map.getByRole('heading', { name: 'Emmener tout le monde au temple ?' }).waitFor();
    await map.getByText('Une terrasse dans les tours, et sa statue géante. Aube.').waitFor();
    assert.equal(await focused(page), '? map-go');
    assert.match(await pin(map, 'temple').getAttribute('class') ?? '', /\bchosen\b/);
    // Escape puts the question away, and the focus back on its pin; a second one closes the map.
    await page.keyboard.press('Escape');
    await map.getByRole('heading', { name: 'Emmener tout le monde au temple ?' }).waitFor({ state: 'hidden' });
    assert.equal(await focused(page), 'pins temple');
    assert.doesNotMatch(await pin(map, 'temple').getAttribute('class') ?? '', /\bchosen\b/);
    await page.keyboard.press('Escape');
    await map.waitFor({ state: 'hidden' });

    // The place of the room: nothing to go to.
    await openMap(page);
    await here.click();
    await map.getByRole('heading', { name: 'Tout le monde est déjà sur la voie rapide' }).waitFor();
    assert.equal(await map.getByRole('button', { name: 'Y aller' }).isHidden(), true);
    await map.getByRole('button', { name: 'Fermer', exact: true }).click();
    await map.getByRole('heading', { name: 'Tout le monde est déjà sur la voie rapide' }).waitFor({ state: 'hidden' });
    // The keyboard opens the question without closing the map; a click beside the map closes it.
    await pin(map, 'greenhouse').focus();
    await page.keyboard.press('Enter');
    await map.getByRole('heading', { name: 'Emmener tout le monde à la serre ?' }).waitFor();
    await map.getByRole('button', { name: 'Annuler' }).click();
    await page.mouse.click(5, 5);
    await map.waitFor({ state: 'hidden' });
    await openMap(page);
    await map.getByRole('button', { name: 'Fermer la carte' }).click();
    await map.waitFor({ state: 'hidden' });
  }));

test('after a trip the others wait and see the time go down, the admin does not', () =>
  inRoom(browser, [{ name: 'Chef', admin: true }, { name: 'Bob' }], async (boss, bob) => {
    let map = await openMap(bob.page);
    await pin(map, 'temple').click();
    await map.getByRole('button', { name: 'Y aller' }).click();
    await map.waitFor({ state: 'hidden' });
    for (const { page } of [boss, bob]) await until(page, () => document.documentElement.dataset.place === 'temple');

    // Bob waits: the map says how long, and every other place is out of reach.
    map = await openMap(bob.page);
    const status = map.getByRole('status');
    await status.getByText(/^Prochain départ dans 1:[0-5]\d$/).waitFor();
    assert.equal(await status.getAttribute('data-state'), 'locked');
    const first = await status.textContent();
    await until(bob.page, (was) => document.getElementById('map-status')?.textContent !== was, first);
    assert.match(await pin(map, 'grid').getAttribute('class') ?? '', /\blocked\b/);
    assert.match(await pin(map, 'grid').textContent() ?? '', /, Prochain départ dans 1:[0-5]\d$/);
    assert.doesNotMatch(await pin(map, 'temple').getAttribute('class') ?? '', /\blocked\b/);
    await pin(map, 'grid').click();
    const wait = map.getByRole('button', { name: /^Départ dans 1:[0-5]\d$/ });
    await wait.waitFor();
    assert.equal(await wait.isDisabled(), true);
    assert.equal(await focused(bob.page), '? map-stay');
    await map.getByRole('button', { name: 'Fermer la carte' }).click();

    // The admin does not wait, and the map tells them so.
    map = await openMap(boss.page);
    await map.getByRole('status').getByText(/^Admin : pas d’attente pour toi · les autres 1:[0-5]\d$/).waitFor();
    assert.equal(await map.getByRole('status').getAttribute('data-state'), 'ready');
    assert.equal(await focused(boss.page), 'pins temple');
    await pin(map, 'grid').click();
    await map.getByRole('button', { name: 'Y aller', disabled: false }).click();
    await map.waitFor({ state: 'hidden' });
    for (const { page } of [boss, bob]) await until(page, () => document.documentElement.dataset.place === 'grid');
  }));

test('in jail, or as a guest of a room on invitation, the map is only looked at', () =>
  // Bob first: the admin finds him there.
  inRoom(browser, [{ name: 'Bob' }, { name: 'Chef', admin: true }], async (bob, boss) => {
    await walker(boss.page, 'Bob').waitFor({ state: 'attached' });
    const window = await openAdmin(boss.page);
    await window.getByRole('group', { name: 'Rubriques de l’admin' }).getByRole('button', { name: 'Salle' }).click();
    await window.getByRole('button', { name: 'Envoyer Bob en prison' }).click();
    await window.getByRole('button', { name: 'Libérer Bob' }).waitFor();

    let map = await openMap(bob.page);
    await map.getByRole('status').getByText('En prison : la carte attendra ta sortie.').waitFor();
    await pin(map, 'temple').click();
    const no = map.getByRole('button', { name: 'Pas depuis la prison' });
    await no.waitFor();
    assert.equal(await no.isDisabled(), true);
    await map.getByRole('button', { name: 'Fermer la carte' }).click();

    await window.getByRole('button', { name: 'Libérer Bob' }).click();
    await window.getByRole('button', { name: 'Envoyer Bob en prison' }).waitFor();
    await window.getByRole('group', { name: 'Rubriques de l’admin' }).getByRole('button', { name: 'Accès' }).click();
    await window.getByRole('button', { name: /^Passer la salle sur invitation/ }).click();
    await boss.page.getByRole('dialog').getByRole('button', { name: 'Passer sur invitation' }).click();
    await window.getByRole('button', { name: /^Rouvrir la salle à tous/ }).waitFor();

    // Bob has no personal link: once his page knows, the map only looks.
    await bob.page.reload();
    await bob.page.getByRole('button', { name: 'Carte' }).waitFor();
    map = await openMap(bob.page);
    await map.getByRole('status').getByText('En invité : la carte se regarde, il faut ton lien personnel pour voyager.').waitFor();
    await pin(map, 'temple').click();
    const guest = map.getByRole('button', { name: 'Réservé aux liens personnels' });
    await guest.waitFor();
    assert.equal(await guest.isDisabled(), true);
  }));

test('on a phone the places are picked from a list, read from west to east', () =>
  inRoom(browser, [{ name: 'Alice', viewport: PHONE }], async ({ page }) => {
    const map = await openMap(page);
    const list = map.getByRole('list', { name: 'Les lieux de la carte' });
    const names = await list.getByRole('button').evaluateAll((buttons) => buttons.map((button) => button.querySelector('.label')?.firstChild?.textContent));
    assert.equal(names.length, 16);
    assert.deepEqual(names.slice(0, 3), ['Lune', 'Jetée', 'Voie rapide']);
    // The pins are drawn, but out of the keyboard's way; the focus goes to the place in the list.
    const pins = await map.locator('.map-pins .pin').evaluateAll((buttons) => buttons.map((button) => `${button.tabIndex} ${button.getAttribute('aria-hidden')}`));
    assert.deepEqual([...new Set(pins)], ['-1 ']);
    await until(page, () => /** @type {HTMLElement} */ (document.activeElement).closest('.map-list') !== null);
    assert.equal(await focused(page), 'list grid');
    assert.equal(await list.getByRole('button', { name: /^Voie rapide/ }).getAttribute('aria-current'), 'location');
    // No tip on a phone.
    await list.getByRole('button', { name: /^Temple/ }).click();
    await map.getByRole('heading', { name: 'Emmener tout le monde au temple ?' }).waitFor();
    assert.equal(await page.locator('#map-tip').isHidden(), true);
    assert.equal(await focused(page), '? map-go');
    await map.getByRole('button', { name: 'Annuler' }).click();
    assert.equal(await focused(page), 'list temple');

    // Wider, the pins take the keyboard back.
    await page.setViewportSize(DESKTOP);
    await until(page, () => /** @type {HTMLElement} */ (document.querySelector('.map-pins .pin')).tabIndex === 0);
    assert.equal(await map.locator('.map-pins .pin[aria-hidden]').count(), 0);
    await page.setViewportSize(PHONE);
    await until(page, () => /** @type {HTMLElement} */ (document.querySelector('.map-pins .pin')).tabIndex === -1);
    await map.getByRole('button', { name: 'Fermer la carte' }).click();
    await map.waitFor({ state: 'hidden' });
  }));
