// The admin, who opens the page with the admin code: a window of four tabs
// under Options › Admin, sounds of their own added to everyone's soundboard,
// and « Vue de tous », the page as everyone sees it.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { inRoom, launchBrowser, nowPlaying, openSoundboard, queueList, request, showQueue, walker, wav } from './harness.js';

let browser;
before(async () => {
  browser = await launchBrowser();
});
after(() => browser?.close());

/** Opens Options › Admin: the window. */
async function openAdmin(page) {
  await page.getByRole('button', { name: 'Options' }).click();
  await page.getByRole('button', { name: 'Admin' }).click();
  const window = page.getByRole('dialog', { name: 'Admin' });
  await window.waitFor();
  return window;
}

test('the admin window has four tabs, and a sound added there reaches everyone’s soundboard', () =>
  inRoom(browser, [{ name: 'Chef', admin: true }, { name: 'Bob' }], async (boss, bob) => {
    // The code leaves the address bar at once.
    assert.equal(new URL(boss.page.url()).search, '');
    // Bob is not the admin: no such button for him.
    await bob.page.getByRole('button', { name: 'Options' }).click();
    await bob.page.getByRole('button', { name: 'Mon avatar' }).waitFor();
    assert.equal(await bob.page.getByRole('button', { name: 'Admin' }).count(), 0);
    await bob.page.keyboard.press('Escape');

    const window = await openAdmin(boss.page);
    const tabs = window.getByRole('group', { name: 'Rubriques de l’admin' }).getByRole('button');
    assert.deepEqual((await tabs.allTextContents()).map((text) => text.trim()), ['Salle', 'Sons', 'Accès', 'Journal']);
    // Each tab shows its own panel.
    const panels = [
      ['Salle', window.getByRole('button', { name: '⏭ Passer maintenant' })],
      ['Accès', window.getByRole('button', { name: '👥 Accès et activité' })],
      // Its lines, or the one that says there is none yet.
      ['Journal', window.getByRole('list', { name: 'Qui a fait quoi' }).getByRole('listitem').first().or(window.getByText('Rien pour l’instant.'))],
      ['Sons', window.getByText('Choisir un fichier son')],
    ];
    for (const [name, shown] of panels) {
      await tabs.filter({ hasText: name }).click();
      await shown.waitFor();
    }

    // A sound of their own: the page listens to it first, then sends it.
    await window.locator('input[type="file"]').setInputFiles({ name: 'pouet.wav', mimeType: 'audio/wav', buffer: wav() });
    await window.getByRole('textbox', { name: 'Emoji du son' }).fill('🎺');
    await window.getByRole('textbox', { name: 'Nom du son' }).fill('Pouet');
    // Bob's page fetches its file as soon as it learns of it.
    const file = bob.page.waitForResponse((response) => new URL(response.url()).pathname === '/api/board' && response.ok());
    await window.getByRole('button', { name: 'Ajouter' }).click();
    await window.getByRole('list', { name: 'Sons ajoutés' }).getByText('Pouet').waitFor();
    await boss.page.getByText('Son ajouté : il est dans la boîte de tout le monde.').waitFor();
    await window.getByRole('button', { name: 'Fermer l’admin' }).click();
    await window.waitFor({ state: 'hidden' });

    // Bob finds it after the page's sixteen, and plays it: the admin sees it said by his character.
    await openSoundboard(bob.page);
    const pad = bob.page.getByRole('button', { name: 'Jouer « Pouet » pour toute la salle' });
    await pad.waitFor();
    assert.equal(await bob.page.getByRole('group', { name: 'Boîte à sons' }).getByRole('button').count(), 17);
    await file;
    await pad.click();
    await walker(boss.page, 'Bob').locator('.speech', { hasText: 'Pouet' }).waitFor({ state: 'attached' });
  }));

test('« Vue de tous » puts the admin’s controls away, and a second press brings them back', () =>
  inRoom(browser, [{ name: 'Chef', admin: true }], async ({ page }) => {
    await request(page, 'nuit', 'Nuit Blanche');
    await request(page, 'marche', 'Marche lente');
    await nowPlaying(page).getByText('Nuit Blanche').waitFor();
    await showQueue(page);
    const bump = queueList(page).getByRole('button', { name: 'Remonter Marche lente en tête de la file' });
    await bump.waitFor();

    let window = await openAdmin(page);
    await window.getByRole('button', { name: 'Vue de tous', pressed: false }).click();
    await window.getByRole('button', { name: 'Vue de tous', pressed: true }).waitFor();
    await window.getByRole('button', { name: 'Fermer l’admin' }).click();

    // As everyone sees it: no button of the admin's in the queue, but the window stays at hand.
    await bump.waitFor({ state: 'detached' });
    await queueList(page).getByRole('button', { name: 'Retirer Marche lente de la file d’attente' }).waitFor();
    window = await openAdmin(page);
    await window.getByRole('button', { name: 'Vue de tous', pressed: true }).click();
    await window.getByRole('button', { name: 'Vue de tous', pressed: false }).waitFor();
    await window.getByRole('button', { name: 'Fermer l’admin' }).click();
    await bump.waitFor();
  }));
