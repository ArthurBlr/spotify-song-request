// @ts-check
// Asking for titles: the first one plays at once, for everyone; the next ones
// wait in the queue, where they can be taken back; and the vote to skip passes
// the one that plays once more than half of those present have voted.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { inRoom, launchBrowser, nowPlaying, queueList, request, showQueue, showSearch } from './harness.js';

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
