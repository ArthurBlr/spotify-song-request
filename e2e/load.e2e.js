// @ts-check
// The page opens cleanly on a computer screen, a laptop screen and a phone: no
// error in the page or its console, no request that fails, nothing asked of
// another site, and nothing wider than the screen.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { inRoom, launchBrowser, nowPlaying } from './harness.js';

let browser;
before(async () => {
  browser = await launchBrowser();
});
after(() => browser?.close());

const SIZES = [
  { width: 1440, height: 900 },
  { width: 1280, height: 720 },
  { width: 390, height: 844 },
];

for (const viewport of SIZES) {
  test(`the page loads without an error at ${viewport.width}×${viewport.height}`, () =>
    inRoom(browser, [{ name: 'Alice', viewport }], async ({ page }) => {
      // What everyone finds first: nothing plays yet, a field to ask for a title, the map, the options.
      await nowPlaying(page).getByText('Rien en cours').waitFor();
      await page.getByRole('searchbox').waitFor();
      await page.getByRole('button', { name: 'Carte' }).waitFor();
      await page.getByRole('button', { name: 'Options' }).waitFor();
      // Nobody added a sound: the soundboard says so. The page counts this browser as present.
      await page.locator('#sound-wait').getByText('La boîte est vide pour l’instant').waitFor({ state: 'attached' });
      await page.getByText('1 personne en ligne').waitFor({ state: 'attached' });
      // The name chosen is the one over this browser's character.
      assert.equal(await page.locator('#crowd .walker.you .tag').textContent(), 'Alice');

      const wider = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.ok(wider <= 0, `the page is ${wider}px wider than the screen`);
    }));
}
