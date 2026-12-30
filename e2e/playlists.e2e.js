// @ts-check
// Playlists: the link of a YouTube playlist pasted in the search field joins
// the list everyone sees; launched, it plays in the background. Anyone but a
// guest launches or stops one; whoever holds a code drops one.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { inRoom, launchBrowser, nowPlaying, OTHER_PLAYLIST, OTHER_PLAYLIST_LINK, PLAYLIST, PLAYLIST_LINK, queueList, showQueue, showSearch, until } from './harness.js';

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

test('who may launch, stop and drop a playlist: the one in the background is lit, a guest only looks, a poll leaves the rows alone', () =>
  inRoom(browser, [{ name: 'Chef', admin: true }, { name: 'Bob' }], async (boss, bob) => {
    // Nothing yet: the help says what to do, and the list has no title.
    const help = bob.page.getByText('Colle aussi le lien d’une playlist ou d’un album (YouTube, Spotify, Deezer, Apple Music).', { exact: false });
    await help.waitFor();
    assert.equal(await bob.page.locator('#playlists-title').isHidden(), true);

    const field = bob.page.getByRole('searchbox');
    await field.fill(PLAYLIST_LINK);
    await field.press('Enter');
    const list = (page) => page.getByRole('list', { name: 'Playlists' });
    const row = (page) => list(page).getByRole('listitem').filter({ hasText: PLAYLIST.name });
    for (const page of [boss.page, bob.page]) await row(page).waitFor();
    await help.waitFor({ state: 'hidden' });
    assert.equal(await row(bob.page).getAttribute('class'), 'track playlist');
    assert.equal(await row(bob.page).locator('.title').textContent(), PLAYLIST.name);
    assert.equal(await row(bob.page).locator('.cover').count(), 1);
    // Who brought it.
    assert.equal(await row(bob.page).locator('.asker').getAttribute('title'), 'Ajouté par toi');
    assert.equal(await row(boss.page).locator('.asker').getAttribute('title'), 'Ajouté par Bob');
    // Only who holds a code drops one: the admin does, Bob does not.
    assert.equal(await row(bob.page).getByRole('button').count(), 1);
    const drop = row(boss.page).getByRole('button', { name: `Supprimer la playlist ${PLAYLIST.name}` });
    assert.equal(await drop.getAttribute('title'), 'Supprimer la playlist');
    const launch = row(bob.page).getByRole('button', { name: `Lancer la playlist ${PLAYLIST.name} en fond` });
    assert.equal(await launch.textContent(), 'Lancer');
    assert.equal(await launch.getAttribute('class'), 'button launch');

    // A poll that says the same leaves the row alone.
    await row(bob.page).evaluate((node) => {
      /** @type {any} */ (node).marked = true;
    });
    // Bob writes in the chat: his page asks for the room as soon as it is sent.
    const said = bob.page.getByRole('textbox', { name: 'Message pour toute la salle' });
    await said.fill('Rien de neuf');
    await said.press('Enter');
    await bob.page.locator('#chat-list > li').filter({ hasText: 'Rien de neuf' }).waitFor({ state: 'attached' });
    assert.equal(await row(bob.page).evaluate((node) => /** @type {any} */ (node).marked), true);

    // Launched, it plays in the background: lit, its tracks lined up in the queue behind the requests.
    await launch.click();
    const stop = row(bob.page).getByRole('button', { name: `Arrêter la playlist ${PLAYLIST.name}` });
    await stop.waitFor();
    assert.equal(await stop.textContent(), 'Arrêter');
    assert.equal(await stop.getAttribute('class'), 'ghost launch');
    assert.equal(await row(bob.page).getAttribute('class'), 'track playlist on');
    assert.equal(await row(bob.page).locator('.artist').textContent(), `En fond · ${PLAYLIST.tracks.length} titres · YouTube`);
    await showQueue(bob.page);
    const lined = queueList(bob.page).getByRole('listitem');
    await lined.nth(PLAYLIST.tracks.length - 2).waitFor();
    assert.equal(await lined.count(), PLAYLIST.tracks.length - 1);
    for (const chip of await lined.locator('.asker.from-list').all()) {
      assert.equal(await chip.textContent(), `♫${PLAYLIST.name}`);
      assert.equal(await chip.getAttribute('aria-label'), `De la playlist « ${PLAYLIST.name} », qui joue en fond`);
    }

    // Stopped by whoever: it goes back to waiting.
    await showSearch(bob.page);
    await stop.click();
    await row(bob.page).getByRole('button', { name: `Lancer la playlist ${PLAYLIST.name} en fond` }).waitFor();
    assert.equal(await row(bob.page).getAttribute('class'), 'track playlist');

    // On invitation, Bob sees the playlists and launches none.
    await boss.page.getByRole('button', { name: 'Options' }).click();
    await boss.page.getByRole('button', { name: 'Admin' }).click();
    const window = boss.page.getByRole('dialog', { name: 'Admin' });
    await window.getByRole('group', { name: 'Rubriques de l’admin' }).getByRole('button', { name: 'Accès' }).click();
    await window.getByRole('button', { name: /^Passer la salle sur invitation/ }).click();
    await boss.page.getByRole('dialog').getByRole('button', { name: 'Passer sur invitation' }).last().click();
    await row(bob.page).getByRole('button').waitFor({ state: 'detached' });
    assert.equal(await row(bob.page).locator('.asker').count(), 1);
    await window.getByRole('button', { name: /^Rouvrir la salle à tous/ }).click();
    await boss.page.getByRole('dialog').getByRole('button', { name: 'Rouvrir', exact: true }).last().click();
    await row(bob.page).getByRole('button', { name: `Lancer la playlist ${PLAYLIST.name} en fond` }).waitFor();
    await window.getByRole('button', { name: 'Fermer l’admin' }).click();

    // The admin drops it, for everyone: the help comes back.
    await drop.click();
    for (const page of [boss.page, bob.page]) await row(page).waitFor({ state: 'detached' });
    await help.waitFor();
  }));

test('playlists are mixed one after the other: all lit, their tracks together in the queue, taken out one by one', () =>
  inRoom(browser, [{ name: 'Chef', admin: true }, { name: 'Bob' }], async (boss, { page }) => {
    const row = (name) => page.getByRole('list', { name: 'Playlists' }).getByRole('listitem').filter({ hasText: name });
    const field = page.getByRole('searchbox');
    for (const [link, { name }] of /** @type {[string, { name: string }][]} */ ([[PLAYLIST_LINK, PLAYLIST], [OTHER_PLAYLIST_LINK, OTHER_PLAYLIST]])) {
      await field.fill(link);
      await field.press('Enter');
      await row(name).waitFor();
    }
    // Nothing plays: there is nothing to mix with.
    const mix = row(OTHER_PLAYLIST.name).getByRole('button', { name: `Mélanger la playlist ${OTHER_PLAYLIST.name} à ce qui joue en fond` });
    assert.equal(await mix.count(), 0);
    await row(PLAYLIST.name).getByRole('button', { name: /^Lancer/ }).click();
    await row(PLAYLIST.name).getByRole('button', { name: /^Arrêter/ }).waitFor();

    await mix.click();
    await page.getByText(`« ${OTHER_PLAYLIST.name} » se mélange à ce qui joue en fond.`).waitFor();
    for (const { name } of [PLAYLIST, OTHER_PLAYLIST]) {
      await row(name).getByRole('button', { name: `Arrêter la playlist ${name}` }).waitFor();
      assert.equal(await row(name).getAttribute('class'), 'track playlist on');
    }
    assert.equal(await mix.count(), 0);

    // One of the six tracks plays, the five others wait, each with the name of its playlist.
    await showQueue(page);
    const lined = queueList(page).getByRole('listitem');
    await lined.nth(4).waitFor();
    const playing = await nowPlaying(page).locator('.title').first().textContent();
    const waiting = await lined.locator('.title').allTextContents();
    assert.deepEqual([playing, ...waiting].sort(), [...PLAYLIST.tracks, ...OTHER_PLAYLIST.tracks].map((track) => track.title).sort());

    // The admin reads both names, and one button stops them all.
    await boss.page.getByRole('button', { name: 'Options' }).click();
    await boss.page.getByRole('button', { name: 'Admin' }).click();
    const window = boss.page.getByRole('dialog', { name: 'Admin' });
    await window.getByText(`« ${PLAYLIST.name} », « ${OTHER_PLAYLIST.name} » en fond`).or(window.getByText(`« ${OTHER_PLAYLIST.name} », « ${PLAYLIST.name} » en fond`)).waitFor();
    assert.match((await window.locator('#admin-stop').textContent()) ?? '', /Arrêter les playlists/);

    // Taken out, one leaves the other on.
    await showSearch(page);
    await row(PLAYLIST.name).getByRole('button', { name: /^Arrêter/ }).click();
    await row(PLAYLIST.name).getByRole('button', { name: /^Lancer/ }).waitFor();
    assert.equal(await row(OTHER_PLAYLIST.name).getAttribute('class'), 'track playlist on');
    await window.locator('#admin-stop').click();
    await row(OTHER_PLAYLIST.name).getByRole('button', { name: /^Lancer/ }).waitFor();
  }));

test('a link that is no playlist says so under the field and stays there to correct; the field waits while one is read', () =>
  inRoom(browser, [{ name: 'Alice' }], async (alice) => {
    const { page } = alice;
    const field = page.getByRole('searchbox');
    const wrong = 'https://www.youtube.com/playlist?list=PLe2eNoSuchList';
    await field.fill(wrong);
    await field.press('Enter');
    const error = page.locator('#playlist-status');
    await error.waitFor();
    assert.match(await error.textContent() ?? '', /\S/);
    assert.equal(await error.getAttribute('role'), 'status');
    assert.equal(await field.inputValue(), wrong);
    assert.equal(await page.locator('#status').textContent(), '');
    assert.equal(await page.locator('#pane-search').getAttribute('data-view'), 'playlists');
    // The server said no: the page heard it, as it should.
    const refused = alice.problems.filter((problem) => /^HTTP 4\d\d: .*\/api\/queue$|^console error: Failed to load resource/.test(problem));
    assert.equal(refused.length, 2, alice.problems.join('\n'));
    alice.problems.splice(0, alice.problems.length, ...alice.problems.filter((problem) => !refused.includes(problem)));

    // The next try hides it; while the playlist is read, the field waits and the line says so.
    /** @type {(value?: unknown) => void} */
    let release = () => {};
    const held = new Promise((resolve) => {
      release = resolve;
    });
    await page.route(
      (url) => url.pathname === '/api/queue',
      async (route) => {
        if (route.request().method() === 'POST' && route.request().postData()?.includes('"playlist"')) await held;
        await route.fallback();
      },
    );
    await field.fill(PLAYLIST_LINK);
    await field.press('Enter');
    await page.getByText('Lecture de la playlist…').waitFor();
    assert.equal(await error.isHidden(), true);
    assert.equal(await field.evaluate((input) => /** @type {HTMLInputElement} */ (input).readOnly), true);
    release();
    await page.getByRole('list', { name: 'Playlists' }).getByRole('listitem').filter({ hasText: PLAYLIST.name }).waitFor();
    await until(page, () => document.getElementById('status')?.textContent === '');
    assert.equal(await field.evaluate((input) => /** @type {HTMLInputElement} */ (input).readOnly), false);
    assert.equal(await field.inputValue(), '');
  }));
