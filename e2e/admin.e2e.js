// @ts-check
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

/**
 * Waits until the page has heard the file chosen for the board. It names the sound after
 * the file then, when no name was typed: a name typed at that very moment would be mixed with it.
 */
const heard = (window) => window.getByRole('button', { name: '▶ Écouter', disabled: false }).waitFor();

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
    await heard(window);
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

test('from the window the admin empties the queue, passes a track, jails and frees someone, and tends the sounds of the board', () =>
  inRoom(browser, [{ name: 'Chef', admin: true }, { name: 'Bob' }], async ({ page }) => {
    await request(page, 'nuit', 'Nuit Blanche');
    await request(page, 'marche', 'Marche lente');
    await nowPlaying(page).getByText('Nuit Blanche').waitFor();
    const window = await openAdmin(page);
    const tab = (name) => window.getByRole('group', { name: 'Rubriques de l’admin' }).getByRole('button', { name });
    const asked = page.getByRole('dialog').filter({ has: page.getByRole('button', { name: 'Annuler' }) });

    // The room as it stands, and the two who are online.
    await tab('Salle').click();
    await window.getByText('« Nuit Blanche »', { exact: true }).waitFor();
    await window.getByText('1 titre demandé', { exact: true }).waitFor();
    const people = window.getByRole('list', { name: 'Personnes en ligne' });
    await people.getByText('Chef (toi)').waitFor();
    assert.equal(await people.getByRole('listitem').count(), 2);
    // Nobody jails the admin, nor themselves: one button, Bob's.
    assert.equal(await people.getByRole('button').count(), 1);

    await people.getByRole('button', { name: 'Envoyer Bob en prison' }).click();
    await people.getByText(/^en prison · \d+ min$/).waitFor();
    await people.getByRole('button', { name: 'Libérer Bob' }).click();
    await people.getByRole('button', { name: 'Envoyer Bob en prison' }).waitFor();

    // Emptying the queue asks first, and says how many titles go.
    await window.getByRole('button', { name: '🧹 Vider la file' }).click();
    await asked.getByText(/^Les 1 titre demandé sortent de la file/).waitFor();
    await asked.getByRole('button', { name: 'Annuler' }).click();
    await window.getByText('1 titre demandé', { exact: true }).waitFor();
    await window.getByRole('button', { name: '🧹 Vider la file' }).click();
    await asked.getByRole('button', { name: 'Vider' }).click();
    await window.getByText('file vide', { exact: true }).waitFor();
    assert.equal(await window.getByRole('button', { name: '🧹 Vider la file' }).isDisabled(), true);

    await window.getByRole('button', { name: '⏭ Passer maintenant' }).click();
    await window.getByText('rien', { exact: true }).waitFor();
    assert.equal(await window.getByRole('button', { name: '⏭ Passer maintenant' }).isDisabled(), true);

    // Two sounds of their own, in the order they were added.
    await tab('Sons').click();
    const sounds = window.getByRole('list', { name: 'Sons ajoutés' });
    for (const [emoji, name, pitch] of /** @type {[string, string, number][]} */ ([['🎺', 'Pouet', 440], ['🥁', 'Boum', 220]])) {
      await window.locator('input[type="file"]').setInputFiles({ name: `${name}.wav`, mimeType: 'audio/wav', buffer: wav(500, pitch) });
      await heard(window);
      await window.getByRole('textbox', { name: 'Emoji du son' }).fill(emoji);
      await window.getByRole('textbox', { name: 'Nom du son' }).fill(name);
      await window.getByRole('button', { name: 'Ajouter' }).click();
      await sounds.getByText(name).waitFor();
      // The form is ready for the next one.
      await window.getByText('Choisir un fichier son').waitFor();
      assert.equal(await window.getByRole('textbox', { name: 'Nom du son' }).inputValue(), '');
    }
    const names = () => sounds.locator('.board-row-name').allTextContents();
    assert.deepEqual(await names(), ['Pouet', 'Boum']);
    await tab('Sons').getByText('2').waitFor();
    assert.equal(await sounds.getByRole('button', { name: 'Monter « Pouet »' }).isDisabled(), true);
    assert.equal(await sounds.getByRole('button', { name: 'Descendre « Boum »' }).isDisabled(), true);

    // Moved, renamed (Escape leaves the name as it was, and the window open), taken off.
    await sounds.getByRole('button', { name: 'Descendre « Pouet »' }).click();
    await sounds.getByRole('button', { name: 'Monter « Boum »', disabled: true }).waitFor();
    assert.deepEqual(await names(), ['Boum', 'Pouet']);
    await sounds.getByRole('button', { name: 'Renommer « Boum »' }).click();
    await sounds.getByRole('textbox', { name: 'Nom du son' }).fill('Jamais gardé');
    await sounds.getByRole('textbox', { name: 'Nom du son' }).press('Escape');
    await sounds.getByText('Boum').waitFor();
    await window.waitFor();
    await sounds.getByRole('button', { name: 'Renommer « Boum »' }).click();
    await sounds.getByRole('textbox', { name: 'Nom du son' }).fill('Tambour');
    await sounds.getByRole('textbox', { name: 'Nom du son' }).press('Enter');
    await sounds.getByText('Tambour').waitFor();
    await sounds.getByRole('button', { name: 'Retirer « Pouet »' }).click();
    await asked.getByRole('button', { name: 'Retirer' }).click();
    await sounds.getByText('Pouet').waitFor({ state: 'detached' });
    assert.deepEqual(await names(), ['Tambour']);

    // The journal says who did all this, with the mark of the admin.
    await tab('Journal').click();
    const journal = window.getByRole('list', { name: 'Qui a fait quoi' });
    await journal.getByTitle('Fait par l’admin').first().waitFor();
    await journal.getByText('Chef (toi)').first().waitFor();
  }));
