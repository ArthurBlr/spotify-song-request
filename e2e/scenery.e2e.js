// The sheets of the scenery: a page loads scenery.css and the sheet of the
// place it shows, not those of the others; a trip of the map brings the sheet
// of the place it goes to, and the page waits for it before it shows the place.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { inRoom, launchBrowser, until, walker } from './harness.js';

let browser;
before(async () => {
  browser = await launchBrowser();
});
after(() => browser?.close());

/** The sheets of places that `page` has asked the server for, from now on. */
function sheetsAsked(page) {
  const asked = [];
  page.on('request', (request) => {
    const name = new URL(request.url()).pathname.match(/^\/scenery\/([a-z]+)\.css$/)?.[1];
    if (name) asked.push(name);
  });
  return asked;
}

/** The place sheets in the page, in their order among the stylesheets, with scenery.css and what follows. */
const stylesheets = (page) =>
  page.evaluate(() => [...document.querySelectorAll('link[rel="stylesheet"]')].map((link) => link.getAttribute('href')));

test('a page loads the sheet of its place only, and a trip of the map the sheet of where it goes, before showing it', () =>
  inRoom(browser, [{ name: 'Alice' }, { name: 'Bob' }], async (alice, bob) => {
    // Both pages opened on the grid: its sheet, after scenery.css, and no other place's.
    for (const { page } of [alice, bob]) {
      await until(page, () => document.documentElement.dataset.place === 'grid');
      const links = await stylesheets(page);
      const at = links.indexOf('/scenery.css');
      assert.deepEqual(links.slice(at, at + 3), ['/scenery.css', '/scenery/grid.css', '/effects.css']);
      assert.deepEqual(links.filter((href) => href.startsWith('/scenery/')), ['/scenery/grid.css']);
    }
    await walker(bob.page, 'Alice').waitFor({ state: 'attached' });

    // Bob notes whether the sheet of the place was there the moment his page went to it.
    await bob.page.evaluate(() => {
      window.sheetOnArrival = {};
      new MutationObserver(() => {
        const place = document.documentElement.dataset.place;
        const link = document.querySelector(`link[href="/scenery/${place}.css"]`);
        window.sheetOnArrival[place] ??= Boolean(link?.sheet?.cssRules.length);
      }).observe(document.documentElement, { attributeFilter: ['data-place'] });
    });
    const asked = { alice: sheetsAsked(alice.page), bob: sheetsAsked(bob.page) };

    await alice.page.getByRole('button', { name: 'Carte' }).click();
    const map = alice.page.getByRole('dialog', { name: 'Carte de la mégapole' });
    await map.waitFor();
    await map.getByRole('button', { name: /^Temple/ }).filter({ visible: true }).click();
    await map.getByRole('button', { name: 'Y aller' }).click();
    for (const { page } of [alice, bob]) await until(page, () => document.documentElement.dataset.place === 'temple');

    assert.deepEqual(asked.alice, ['temple']);
    assert.deepEqual(asked.bob, ['temple']);
    assert.deepEqual(await bob.page.evaluate(() => window.sheetOnArrival), { temple: true });
    // In its place among the sheets: after the grid's, which comes before it in SHEETS (scenery.js).
    const links = await stylesheets(bob.page);
    const at = links.indexOf('/scenery.css');
    assert.deepEqual(links.slice(at, at + 4), ['/scenery.css', '/scenery/grid.css', '/scenery/temple.css', '/effects.css']);
  }));
