// @ts-check
// The sheets of the scenery: a page loads scenery.css and the sheet of the
// place it shows, not those of the others; a trip of the map brings the sheet
// of the place it goes to, and the page waits for it before it shows the place.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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

// The order of the place sheets among the stylesheets (SHEETS, scenery.js).
const SHEETS = [
  'grid', 'sea', 'street', 'roof', 'space', 'desert', 'pit', 'noodles',
  'laundry', 'ski', 'greenhouse', 'garage', 'gamehall', 'metro', 'radio', 'temple',
];
test('the order of the place sheets here is the one of scenery.js', () => {
  const source = readFileSync(new URL('../public/scenery.js', import.meta.url), 'utf8');
  const list = source.match(/const SHEETS = \[([^\]]*)\]/)?.[1] ?? '';
  assert.deepEqual([...list.matchAll(/'([a-z]+)'/g)].map(([, name]) => name), SHEETS);
});

// Ten seconds after a place comes, the page loads the sheet of the next one of
// the round: after the grid, the laundromat. On a slow machine the test may
// outlast that, so this sheet may be there too, and nothing else.
const NEXT_OF_GRID = 'laundry';

/**
 * Checks that the place sheets sit right after scenery.css and before
 * effects.css, in the order of SHEETS, that `names` are among them, and that
 * the others, if any, are only the next place of the round.
 */
async function assertSheets(page, names) {
  const links = await stylesheets(page);
  const at = links.indexOf('/scenery.css');
  const end = links.indexOf('/effects.css');
  const places = links.slice(at + 1, end).map((href) => href.match(/^\/scenery\/([a-z]+)\.css$/)?.[1]);
  assert.ok(at >= 0 && end > at, `scenery.css, then effects.css: ${links.join(' ')}`);
  for (const name of names) assert.ok(places.includes(name), `${name} among ${places.join(' ')}`);
  assert.deepEqual(places.filter((name) => !names.includes(name) && name !== NEXT_OF_GRID), []);
  assert.deepEqual(places, [...places].sort((a, b) => SHEETS.indexOf(a) - SHEETS.indexOf(b)));
  // Every place sheet in the page is in that run, none elsewhere.
  assert.equal(links.filter((href) => href.startsWith('/scenery/')).length, places.length);
}

test('a page loads the sheet of its place only, and a trip of the map the sheet of where it goes, before showing it', () =>
  inRoom(browser, [{ name: 'Alice' }, { name: 'Bob' }], async (alice, bob) => {
    // Both pages opened on the grid: its sheet, after scenery.css, and no other place's.
    for (const { page } of [alice, bob]) {
      await until(page, () => document.documentElement.dataset.place === 'grid');
      await assertSheets(page, ['grid']);
    }
    await walker(bob.page, 'Alice').waitFor({ state: 'attached' });

    // Bob notes whether the sheet of the place was there the moment his page went to it.
    await bob.page.evaluate(() => {
      window.sheetOnArrival = {};
      new MutationObserver(() => {
        const place = document.documentElement.dataset.place;
        const link = /** @type {HTMLLinkElement | null} */ (document.querySelector(`link[href="/scenery/${place}.css"]`));
        window.sheetOnArrival[/** @type {string} */ (place)] ??= Boolean(link?.sheet?.cssRules.length);
      }).observe(document.documentElement, { attributeFilter: ['data-place'] });
    });
    const asked = { alice: sheetsAsked(alice.page), bob: sheetsAsked(bob.page) };

    await alice.page.getByRole('button', { name: 'Carte' }).click();
    const map = alice.page.getByRole('dialog', { name: 'Carte de la mégapole' });
    await map.waitFor();
    await map.getByRole('button', { name: /^Temple/ }).filter({ visible: true }).click();
    await map.getByRole('button', { name: 'Y aller' }).click();
    for (const { page } of [alice, bob]) await until(page, () => document.documentElement.dataset.place === 'temple');

    for (const names of [asked.alice, asked.bob]) {
      assert.ok(names.includes('temple'), `temple asked for: ${names.join(' ')}`);
      assert.deepEqual(names.filter((name) => name !== 'temple' && name !== NEXT_OF_GRID), []);
    }
    assert.deepEqual(await bob.page.evaluate(() => window.sheetOnArrival), { temple: true });
    // In its place among the sheets: after the grid's, which comes before it in SHEETS (scenery.js).
    await assertSheets(bob.page, ['grid', 'temple']);
  }));
