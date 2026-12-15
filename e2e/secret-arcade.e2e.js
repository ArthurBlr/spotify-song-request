// @ts-check
// The cabinet of the back room, in a browser: its list, each of its games
// started, played with the keys and with the buttons under the screen, one
// played to its end and its record kept, Escape and « ← » back to the list,
// and the cabinet closed and opened again.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { launchBrowser } from './harness.js';
import { inBackRoom, pressProp } from './secret-harness.js';

/** @typedef {import('playwright-core').Page} Page */

let browser;
before(async () => {
  browser = await launchBrowser();
});
after(() => browser?.close());

const PHONE = { width: 390, height: 844 };
const NAMES = ['Casse-briques', 'Chute de blocs', 'Duel de raquettes'];

const cabinet = (/** @type {Page} */ page) => page.getByRole('dialog', { name: 'Borne d’arcade' });
const title = (/** @type {Page} */ page) => cabinet(page).locator('.ar-title');
const hint = (/** @type {Page} */ page) => cabinet(page).locator('.ar-hint');
const game = (/** @type {Page} */ page, name) => cabinet(page).getByRole('button', { name: new RegExp(`^${name}`) });
const kept = (/** @type {Page} */ page) => page.evaluate(() => JSON.parse(localStorage.getItem('sr_arcade') ?? '{}'));
const focused = (/** @type {Page} */ page) => page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent);

/** How many pixels of the screen are lit: none while nothing is drawn. */
const lit = (/** @type {Page} */ page) =>
  cabinet(page)
    .locator('canvas')
    .evaluate((node) => {
      const canvas = /** @type {HTMLCanvasElement} */ (node);
      const { data } = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d')).getImageData(0, 0, canvas.width, canvas.height);
      let count = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i] + data[i + 1] + data[i + 2] > 60) count += 1;
      return count;
    });

/** Waits for the screen to be drawn: the first frame comes with the next paint. */
async function drawn(/** @type {Page} */ page) {
  const deadline = Date.now() + 5000;
  while (!((await lit(page)) > 0)) {
    assert.ok(Date.now() < deadline, 'the screen was drawn');
    await page.waitForTimeout(50);
  }
}

/** Opens the cabinet from the drawing, on its list. */
async function openCabinet(/** @type {Page} */ page) {
  await pressProp(page, 'La borne d’arcade');
  await cabinet(page).waitFor();
  await title(page).getByText('Borne d’arcade').waitFor();
}

/** The list as it reads: each game with its record. */
const list = (/** @type {Page} */ page) => cabinet(page).locator('.ar-game').evaluateAll((nodes) => nodes.map((node) => node.textContent));

/** Presses `act` until the game of blocks is over and its record kept. */
async function fillUp(/** @type {Page} */ page, act) {
  const deadline = Date.now() + 30_000;
  while (!(await kept(page)).blocks) {
    assert.ok(Date.now() < deadline, 'the blocks reached the top');
    await act();
  }
}

test('the list, a game played to its end with its record kept, the others started, and back each way', () =>
  inBackRoom(browser, [{ name: 'Ana' }], async ({ page }) => {
    await openCabinet(page);
    assert.deepEqual(await list(page), NAMES.map((name) => `${name}Pas encore de record`));
    assert.equal(await hint(page).textContent(), 'Choisis un jeu. Les records restent dans ce navigateur.');
    assert.equal(await focused(page), 'Casse-briquesPas encore de record');
    assert.equal(await cabinet(page).getByRole('button', { name: 'Retour aux jeux' }).isVisible(), false);
    assert.equal(await cabinet(page).locator('canvas').isVisible(), false);

    await game(page, 'Chute de blocs').click();
    assert.equal(await title(page).textContent(), 'Chute de blocs');
    assert.equal(await hint(page).textContent(), '← → pour déplacer, ↑ pour tourner, ↓ pour accélérer, espace pour lâcher.');
    assert.equal(await focused(page), 'L’écran de la borne');
    assert.equal(await cabinet(page).getByRole('button', { name: 'Retour aux jeux' }).isVisible(), true);
    await drawn(page);
    // The arrows play here, and the page does not scroll.
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowDown');
    await fillUp(page, () => page.keyboard.press('Space'));
    const { blocks } = await kept(page);
    assert.ok(blocks > 0);

    await page.keyboard.press('Escape');
    await title(page).getByText('Borne d’arcade').waitFor();
    assert.equal(await cabinet(page).isVisible(), true, 'Escape goes back to the list, not out of the cabinet');
    assert.deepEqual(await list(page), [`${NAMES[0]}Pas encore de record`, `${NAMES[1]}Record ${blocks}`, `${NAMES[2]}Pas encore de record`]);
    assert.equal(await cabinet(page).locator('canvas').isVisible(), false);

    await game(page, 'Casse-briques').click();
    assert.equal(await hint(page).textContent(), '← → pour la raquette, espace pour lancer la balle.');
    await page.keyboard.press('Space');
    await page.keyboard.down('ArrowRight');
    await page.waitForTimeout(300);
    await page.keyboard.up('ArrowRight');
    await cabinet(page).getByRole('button', { name: 'Retour aux jeux' }).click();
    await title(page).getByText('Borne d’arcade').waitFor();

    await game(page, 'Duel de raquettes').click();
    assert.equal(await hint(page).textContent(), '← → pour la raquette du bas. Le premier à 7 gagne.');
    await drawn(page);
    await cabinet(page).getByRole('button', { name: 'Fermer la borne' }).click();
    await cabinet(page).waitFor({ state: 'detached' });

    // Opened again, on its list, the record still there; pressed again, it closes.
    await openCabinet(page);
    assert.deepEqual(await list(page), [`${NAMES[0]}Pas encore de record`, `${NAMES[1]}Record ${blocks}`, `${NAMES[2]}Pas encore de record`]);
    await pressProp(page, 'La borne d’arcade');
    await cabinet(page).waitFor({ state: 'detached' });
  }));

test('on a phone, the buttons under the screen play', () =>
  inBackRoom(browser, [{ name: 'Ana', viewport: PHONE }], async ({ page }) => {
    await openCabinet(page);
    await game(page, 'Chute de blocs').click();
    const pads = cabinet(page).locator('.ar-pads button');
    assert.deepEqual(await pads.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-label'))), ['Gauche', 'Tourner', 'Descendre', 'Droite', 'Action']);
    assert.equal(await cabinet(page).getByRole('button', { name: 'Action' }).isVisible(), true);
    await cabinet(page).getByRole('button', { name: 'Gauche' }).click();
    await cabinet(page).getByRole('button', { name: 'Tourner' }).click();
    await fillUp(page, () => cabinet(page).getByRole('button', { name: 'Action' }).click());
    await cabinet(page).getByRole('button', { name: 'Retour aux jeux' }).click();
    await game(page, 'Chute de blocs').getByText(/^Record \d+$/).waitFor();
    await cabinet(page).getByRole('button', { name: 'Fermer la borne' }).click();
    await cabinet(page).waitFor({ state: 'detached' });
  }));
