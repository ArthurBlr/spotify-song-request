// @ts-check
// The toast: the word the page says at the bottom of the screen.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { inRoom, launchBrowser } from './harness.js';

let browser;
before(async () => {
  browser = await launchBrowser();
});
after(() => browser?.close());

test('a wrong admin code is said in a toast, as an error, and the toast stays under the pointer', () =>
  inRoom(browser, [{ name: 'Ana' }], async ({ page }) => {
    const toast = page.locator('#toast');
    assert.equal(await toast.isHidden(), true);
    await page.goto(`${new URL(page.url()).origin}/?admin=pas-le-bon`);
    await toast.getByText('Ce code admin n’est pas le bon.', { exact: true }).waitFor();
    assert.equal(await toast.getAttribute('role'), 'status');
    assert.equal(await toast.getAttribute('class'), 'toast error');
    // The code is out of the address bar.
    assert.equal(new URL(page.url()).search, '');
    // An error goes after eight seconds, unless the pointer is on it.
    await toast.hover();
    await page.waitForTimeout(8500);
    assert.equal(await toast.isVisible(), true);
    await page.mouse.move(0, 0);
    await toast.waitFor({ state: 'hidden' });
  }));
