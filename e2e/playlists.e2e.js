// @ts-check
// Playlists: the link of a YouTube playlist pasted in the search field joins
// the list everyone sees; launched, it plays in the background.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { inRoom, launchBrowser, nowPlaying, PLAYLIST, PLAYLIST_LINK, queueList, showQueue } from './harness.js';

let browser;
before(async () => {
  browser = await launchBrowser();
});
after(() => browser?.close());

test('a pasted playlist joins the list, and once launched its tracks play for everyone', () =>
  inRoom(browser, [{ name: 'Alice' }, { name: 'Bob' }], async (alice, bob) => {
    const field = alice.page.getByRole('searchbox');
    await field.fill(PLAYLIST_LINK);
    await field.press('Enter');

    // In the list of both, with its count and where it comes from; the field is ready for the next one.
    for (const page of [alice.page, bob.page]) {
      const row = page.getByRole('list', { name: 'Playlists' }).getByRole('listitem').filter({ hasText: PLAYLIST.name });
      await row.getByText(`${PLAYLIST.tracks.length} titres · YouTube`).waitFor();
    }
    await alice.page.getByRole('searchbox').and(alice.page.locator(':placeholder-shown')).waitFor();

    // Bob launches it: one of its tracks plays, on both screens, and the next ones line up in the queue.
    await bob.page.getByRole('button', { name: `Lancer la playlist ${PLAYLIST.name} en fond` }).click();
    const titles = PLAYLIST.tracks.map((track) => track.title);
    for (const page of [alice.page, bob.page]) {
      await nowPlaying(page).getByText(`Playlist « ${PLAYLIST.name} »`).waitFor();
      const playing = await nowPlaying(page).locator('.title').first().textContent();
      assert.ok(titles.includes(playing), `${playing} is not a track of the playlist`);
      await page.getByRole('button', { name: `Arrêter la playlist ${PLAYLIST.name}` }).waitFor();
    }
    await showQueue(alice.page);
    await queueList(alice.page).getByTitle(`De la playlist « ${PLAYLIST.name} », qui joue en fond`).first().waitFor();
  }));
