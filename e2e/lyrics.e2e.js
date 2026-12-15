// @ts-check
// The lyrics of the track that plays, from a fake LRCLIB: in the card of the
// right column on a wide screen, in a window on a phone. A track that has none
// says so.

import { after, before, test } from 'node:test';

import { inRoom, launchBrowser, LYRICS, nowPlaying, request } from './harness.js';

let browser;
before(async () => {
  browser = await launchBrowser();
});
after(() => browser?.close());

const lyricsOf = (page) => page.getByRole('list', { name: 'Paroles du titre en cours' });

test('the lyrics of the track that plays show beside the page on a wide screen', () =>
  inRoom(browser, [{ name: 'Alice' }], async ({ page }) => {
    await request(page, 'nuit', 'Nuit Blanche');
    await nowPlaying(page).getByText('Nuit Blanche').waitFor();

    // The right column holds them, in place of the chat.
    await page.getByRole('group', { name: 'Chat ou paroles' }).filter({ visible: true }).getByRole('button', { name: 'Paroles' }).click();
    for (const line of LYRICS) await lyricsOf(page).getByText(line).waitFor();
    // The first line is sung from the start of the track.
    await lyricsOf(page).locator('.lit').getByText(LYRICS[0]).waitFor();

    // With that column folded away, the button of the card brings it back, on them.
    await page.getByRole('button', { name: 'Replier la colonne de droite' }).click();
    await page.getByRole('button', { name: 'Déplier la colonne de droite' }).waitFor();
    await nowPlaying(page).getByRole('button', { name: 'Paroles' }).click();
    await page.getByRole('button', { name: 'Replier la colonne de droite' }).waitFor();
    await lyricsOf(page).getByText(LYRICS[0]).waitFor();
  }));

test('on a phone the lyrics open in a window, and a track without lyrics says so', () =>
  inRoom(browser, [{ name: 'Alice', viewport: { width: 390, height: 844 } }], async ({ page }) => {
    await request(page, 'sans parole', 'Sans parole');
    await nowPlaying(page).getByText('Sans parole').waitFor();

    await nowPlaying(page).getByRole('button', { name: 'Paroles' }).click();
    const window = page.getByRole('dialog', { name: 'Paroles' });
    await window.getByText('Pas de paroles synchronisées pour ce titre.').waitFor();
    await window.getByRole('button', { name: 'Fermer les paroles' }).click();
    await window.waitFor({ state: 'hidden' });
  }));
