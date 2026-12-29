// @ts-check
// What people do together besides the music: the chat, the soundboard and the
// places of the scenery. What Alice does, Bob sees at once, through the
// stream of events (/api/events).
//
// Someone arriving does not stir that stream: the others see them at their
// next poll. So Alice comes first, and Bob, who comes next, finds her there.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { inRoom, launchBrowser, openSoundboard, until, walker } from './harness.js';

let browser;
before(async () => {
  browser = await launchBrowser();
});
after(() => browser?.close());

/** A room with Alice, then Bob, who sees her character, for `run(alice, bob)`. */
const withTwo = (run, options = {}) =>
  inRoom(browser, [{ name: 'Alice' }, { name: 'Bob' }], async (alice, bob) => {
    await walker(bob.page, 'Alice').waitFor({ state: 'attached' });
    await run(alice, bob);
  }, options);

test('a message in the chat shows for the other visitor, with its author', () =>
  withTwo(async (alice, bob) => {
    const field = alice.page.getByRole('textbox', { name: 'Message pour toute la salle' });
    await field.fill('Salut la salle !');
    await field.press('Enter');
    await until(alice.page, () => /** @type {HTMLInputElement} */ (document.getElementById('chat-input')).value === '');

    const message = bob.page.getByRole('list', { name: 'Messages' }).getByRole('listitem').filter({ hasText: 'Salut la salle !' });
    await message.waitFor();
    assert.match(await message.textContent(), /Alice/);
    // Her character says it too, on Bob's screen.
    await walker(bob.page, 'Alice').locator('.speech', { hasText: 'Salut la salle !' }).waitFor({ state: 'attached' });
  }));

test('a sound of the soundboard shows on the character of who played it, for the other visitor', () =>
  withTwo(async (alice, bob) => {
    await openSoundboard(alice.page);
    await alice.page.getByRole('button', { name: 'Jouer « Tada » pour toute la salle' }).click();
    // On Bob's screen, Alice's character announces it, and its pad lights up with her picture.
    await walker(bob.page, 'Alice').locator('.speech', { hasText: 'Tada' }).waitFor({ state: 'attached' });
    await bob.page.locator('#pads button.lit .pad-who').first().waitFor({ state: 'attached' });
    // Alice now waits before the next one.
    await alice.page.getByText(/Prochain son possible dans \d+ s\./).waitFor();
  }, { sounds: ['Tada'] }));

test('a trip on the map takes everyone to the new place', () =>
  withTwo(async (alice, bob) => {
    const place = (page) => page.evaluate(() => document.documentElement.dataset.place);
    assert.equal(await place(alice.page), 'grid');
    assert.equal(await place(bob.page), 'grid');

    await alice.page.getByRole('button', { name: 'Carte' }).click();
    const map = alice.page.getByRole('dialog', { name: 'Carte de la mégapole' });
    await map.waitFor();
    await map.getByRole('button', { name: /^Temple/ }).filter({ visible: true }).click();
    await map.getByText('Emmener tout le monde au temple ?').waitFor();
    await map.getByRole('button', { name: 'Y aller' }).click();
    await map.waitFor({ state: 'hidden' });

    for (const page of [alice.page, bob.page]) await until(page, () => document.documentElement.dataset.place === 'temple');
    // The others wait before the next trip.
    await bob.page.getByRole('button', { name: 'Carte' }).click();
    await bob.page.getByRole('dialog', { name: 'Carte de la mégapole' }).getByRole('status').getByText(/^Prochain départ dans/).waitFor();
  }));
