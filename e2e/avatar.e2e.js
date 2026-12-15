// @ts-check
// The avatar editor: a new name chosen there goes over the character, on the
// screens of the others too.
//
// A new look stirs nothing on the stream of events: the other pages draw it
// at their next poll, every 15 seconds. This test waits for that poll, which
// is why it has a file of its own: the others run beside it.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { inRoom, launchBrowser, walker } from './harness.js';

let browser;
before(async () => {
  browser = await launchBrowser();
});
after(() => browser?.close());

test('a new name chosen in the avatar editor shows for the other visitor', () =>
  inRoom(browser, [{ name: 'Alice' }, { name: 'Bob' }], async (alice, bob) => {
    await walker(bob.page, 'Alice').waitFor({ state: 'attached' });

    await alice.page.getByRole('button', { name: 'Options' }).click();
    await alice.page.getByRole('button', { name: 'Mon avatar' }).click();
    const editor = alice.page.getByRole('dialog', { name: 'Mon avatar' });
    await editor.waitFor();
    assert.equal(await editor.getByLabel('Pseudo, visible par tous').inputValue(), 'Alice');
    await editor.getByLabel('Pseudo, visible par tous').fill('Zoé');
    await editor.getByRole('button', { name: 'Enregistrer' }).click();
    await editor.waitFor({ state: 'hidden' });
    assert.equal(await alice.page.locator('#crowd .walker.you .tag').textContent(), 'Zoé');

    // Bob's page draws it at its next poll: 15 seconds at most.
    await walker(bob.page, 'Zoé').waitFor({ state: 'attached', timeout: 20_000 });
    await walker(bob.page, 'Alice').waitFor({ state: 'detached' });
  }));
