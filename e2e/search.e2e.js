// @ts-check
// The search: a title or an artist typed in the field, sent, finds tracks to
// ask for. A search overtaken by the next one is dropped; « ← Playlists »
// empties the field and gives it the keyboard where there is a mouse. Between
// two requests, a wait the server sets, counted down under the field.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { giveName, inRoom, launchBrowser, request, startRoom, until, visit } from './harness.js';

let browser;
before(async () => {
  browser = await launchBrowser();
});
after(() => browser?.close());

/** Sends `query` from the search field of `page`. */
async function search(page, query) {
  const field = page.getByRole('searchbox');
  await field.fill(query);
  await field.press('Enter');
}

const results = (page) => page.getByRole('list', { name: 'Résultats' });
const view = (page) => page.locator('#pane-search').getAttribute('data-view');

test('a search shows its results in place of the playlists, says when there is none, and « ← Playlists » goes back', () =>
  inRoom(browser, [{ name: 'Alice' }], async ({ page }) => {
    assert.equal(await view(page), 'playlists');
    await search(page, 'duo');
    await results(page).getByRole('listitem').nth(1).waitFor();
    assert.equal(await view(page), 'results');
    // A result: no cover, its title, its artist and how long it lasts, and a button to ask for it.
    const first = results(page).getByRole('listitem').first();
    assert.equal(await first.locator('.cover').count(), 0);
    assert.equal(await first.locator('.title').textContent(), 'Marche lente');
    assert.equal(await first.locator('.artist').textContent(), 'Duo Polaire · 3:21');
    const add = first.getByRole('button', { name: 'Ajouter Marche lente à la file d’attente' });
    assert.equal(await add.textContent(), 'Ajouter');
    assert.equal(await page.locator('#status').textContent(), '');

    // Nothing found: the line says so, and the list is empty.
    await search(page, 'zzz');
    await page.getByRole('status').getByText('Aucun résultat.').waitFor();
    assert.equal(await results(page).getByRole('listitem').count(), 0);
    assert.equal(await view(page), 'results');

    // Fewer than two letters: back to the playlists, nothing said.
    await search(page, 'n');
    await until(page, () => document.getElementById('pane-search')?.dataset.view === 'playlists');
    assert.equal(await page.locator('#status').textContent(), '');

    // « ← Playlists »: the field is emptied, and keeps the keyboard on a computer.
    await search(page, 'nuit');
    await results(page).getByRole('listitem').first().waitFor();
    await page.getByRole('button', { name: '← Playlists' }).click();
    assert.equal(await view(page), 'playlists');
    assert.equal(await page.getByRole('searchbox').inputValue(), '');
    assert.equal(await page.locator('#results > li').count(), 0);
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'q');
  }));

test('a search overtaken by the next one is dropped, and one that fails says why', () =>
  inRoom(browser, [{ name: 'Alice' }], async (alice) => {
    const { page } = alice;
    // The search for « nuit » takes its time; the one for « marche » comes first.
    /** @type {(value?: unknown) => void} */
    let release = () => {};
    const held = new Promise((resolve) => {
      release = resolve;
    });
    await page.route(
      (url) => url.pathname === '/api/search' && url.searchParams.get('q') === 'nuit',
      async (route) => {
        await held;
        // The page gave up on it meanwhile.
        await route.continue().catch(() => {});
      },
    );
    await search(page, 'nuit');
    await page.getByRole('status').getByText('Recherche…').waitFor();
    await search(page, 'marche');
    await results(page).getByText('Marche lente').waitFor();
    release();
    await page.waitForTimeout(300);
    assert.deepEqual(await results(page).locator('.title').allTextContents(), ['Marche lente']);
    assert.equal(await page.locator('#status').textContent(), '');

    // The search fails: the line says what the server said, and no result stays.
    await page.route(
      (url) => url.pathname === '/api/search',
      (route) => route.fulfill({ status: 502, json: { error: 'search_failed', message: 'La recherche ne répond pas.' } }),
    );
    await search(page, 'ciel');
    await page.getByRole('status').getByText('La recherche ne répond pas.').waitFor();
    assert.equal(await results(page).getByRole('listitem').count(), 0);
    const refused = alice.problems.filter((problem) => /^HTTP 502: .*\/api\/search|^console error: Failed to load resource/.test(problem));
    assert.equal(refused.length, 2, alice.problems.join('\n'));
    alice.problems.splice(0, alice.problems.length, ...alice.problems.filter((problem) => !refused.includes(problem)));
  }));

test('a request says whether it was added or moved to the head; a refused one gives its button back', () =>
  inRoom(browser, [{ name: 'Alice' }], async (alice) => {
    const { page } = alice;
    await request(page, 'nuit', 'Nuit Blanche');
    await request(page, 'marche', 'Marche lente');
    await request(page, 'ciel', 'Ciel de néon');
    const added = page.getByRole('button', { name: 'Ciel de néon ajouté à la file d’attente' });
    assert.equal(await added.textContent(), 'Ajouté ✓');
    assert.equal(await added.getAttribute('class'), 'add done');
    assert.equal(await added.isDisabled(), true);

    // Asked for again while it waits: it moves to the head.
    await search(page, 'marche');
    await page.getByRole('button', { name: 'Ajouter Marche lente à la file d’attente' }).click();
    const moved = page.getByRole('button', { name: 'Marche lente remonté en tête de la file d’attente' });
    await moved.waitFor();
    assert.equal(await moved.textContent(), 'En tête ✓');

    // The one that plays is refused: the button is as it was, and a word says why.
    await search(page, 'nuit');
    const again = page.getByRole('button', { name: 'Ajouter Nuit Blanche à la file d’attente' });
    await again.click();
    await page.locator('#toast.error').getByText('Ce titre est déjà en cours de lecture.').waitFor();
    assert.equal(await again.textContent(), 'Ajouter');
    assert.equal(await again.getAttribute('class'), 'add');
    assert.equal(await again.isEnabled(), true);
    const refused = alice.problems.filter((problem) => /^HTTP 409: .*\/api\/queue$|^console error: Failed to load resource/.test(problem));
    assert.equal(refused.length, 2, alice.problems.join('\n'));
    alice.problems.splice(0, alice.problems.length, ...alice.problems.filter((problem) => !refused.includes(problem)));
  }));

test('between two requests, the wait is counted down and the buttons rest; the server’s word sets it again', async () => {
  const room = await startRoom({ COOLDOWN_SECONDS: '6' });
  const visitors = [];
  try {
    const alice = await visit(browser, room, { name: 'Alice' });
    visitors.push(alice);
    const { page } = alice;
    // Another page of Alice's, which the polls tell nothing of the wait.
    const other = await alice.context.newPage();
    await other.route(
      (url) => url.pathname === '/api/queue',
      async (route) => {
        if (route.request().method() !== 'GET') return route.fallback();
        const response = await route.fetch();
        await route.fulfill({ response, json: { ...(await response.json()), cooldown: 0 } });
      },
    );
    await other.goto(room.origin);
    await other.locator('#crowd .walker.you').waitFor({ state: 'attached' });

    await request(page, 'nuit', 'Nuit Blanche');
    const wait = page.locator('#cooldown');
    await wait.waitFor();
    assert.match(await wait.textContent() ?? '', /^Prochaine demande possible dans [1-6] s\.$/);
    await search(page, 'marche');
    const add = page.getByRole('button', { name: 'Ajouter Marche lente à la file d’attente' });
    await add.waitFor();
    assert.equal(await add.isDisabled(), true);

    // The other page asks: the server refuses, and says how long; the page counts it down too.
    await search(other, 'marche');
    const otherAdd = other.getByRole('button', { name: 'Ajouter Marche lente à la file d’attente' });
    await otherAdd.click();
    await other.locator('#toast.error').getByText(/^Doucement : prochaine demande possible dans \d s\.$/).waitFor();
    await other.locator('#cooldown').waitFor();
    assert.equal(await otherAdd.textContent(), 'Ajouter');
    assert.equal(await otherAdd.isDisabled(), true);

    // A page opened meanwhile learns of the wait from its first poll.
    await page.reload();
    await page.locator('#crowd .walker.you').waitFor({ state: 'attached' });
    await wait.waitFor();

    // Once it is over, the hint goes and the buttons are back.
    await search(page, 'marche');
    await wait.waitFor({ state: 'hidden' });
    await add.waitFor();
    await until(page, () => !(/** @type {HTMLButtonElement} */ (document.querySelector('#results .add')).disabled));
    await until(other, () => !(/** @type {HTMLButtonElement} */ (document.querySelector('#results .add')).disabled));
    assert.deepEqual(alice.problems, []);
  } finally {
    await Promise.allSettled(visitors.map((visitor) => visitor.context.close()));
    await room.stop();
  }
});

test('on a phone, « ← Playlists » leaves the keyboard closed: the field does not take the focus', async () => {
  const room = await startRoom();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: 'fr-FR', serviceWorkers: 'block' });
  try {
    const page = await context.newPage();
    await page.goto(room.origin);
    await giveName(page, 'Alice');
    assert.equal(await page.evaluate(() => matchMedia('(hover: hover) and (pointer: fine)').matches), false);
    await search(page, 'nuit');
    await results(page).getByRole('listitem').first().waitFor();
    await page.getByRole('button', { name: '← Playlists' }).tap();
    assert.equal(await view(page), 'playlists');
    assert.equal(await page.getByRole('searchbox').inputValue(), '');
    assert.notEqual(await page.evaluate(() => document.activeElement?.id), 'q');
  } finally {
    await context.close();
    await room.stop();
  }
});
