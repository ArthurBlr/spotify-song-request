// @ts-check
// What the browser tests of the surprise files stand on, over harness.js: a
// room whose server asks the tests' own question and deals from a seeded
// shoe (secret-server.js), and visitors who answer it and go down.

import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

import { startRoom, visit } from './harness.js';

/** @typedef {import('playwright-core').Page} Page */

const BOOT = fileURLToPath(new URL('./secret-server.js', import.meta.url));

/** The tests' answer to the cook (secret-server.js). */
export const ANSWER = 'passe';

/** Answers the cook from `page`, then reloads it downstairs, as a page that was there comes back. */
export async function goDown(/** @type {Page} */ page) {
  await page.evaluate(async (answer) => {
    const response = await fetch('/api/secret', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ answer }) });
    const state = await response.json();
    if (!state.open) throw new Error(`the cook did not open: ${JSON.stringify(state)}`);
    sessionStorage.setItem('sr_below', '1');
  }, ANSWER);
  await page.reload();
  await page.locator('#crowd .walker.you').waitFor({ state: 'attached' });
  await page.locator('.den-hud').waitFor();
}

/** The chip over the floor of `name`: « La table », « Le comptoir », « Remonter ». */
export const hudChip = (/** @type {Page} */ page, name) => page.locator('.den-hud').getByRole('button', { name });

/** Presses a thing of the drawing that answers a press, from the keyboard: its button for the keyboard, by its name. */
export async function pressProp(/** @type {Page} */ page, name) {
  await page.locator('#spot-keys').getByRole('button', { name, exact: true }).focus();
  await page.keyboard.press('Enter');
}

/**
 * Runs `run(...visitors)` in a room of its own, every visitor downstairs:
 * as inRoom of harness.js does, with `seed` for the house. `before(page, person)`
 * runs in each page before it goes down.
 * @param {import('playwright-core').Browser} browser
 * @param {any[]} people
 * @param {(...visitors: any[]) => Promise<void>} run
 * @param {{ seed?: number, before?: (page: Page, person: any) => Promise<unknown> }} [options]
 */
export async function inBackRoom(browser, people, run, { seed = 1, before } = {}) {
  const room = await startRoom({ NODE_OPTIONS: `--import=${BOOT}`, E2E_SEED: String(seed) });
  const visitors = [];
  try {
    for (const person of people) {
      const visitor = await visit(browser, room, person);
      visitors.push(visitor);
      await before?.(visitor.page, person);
      await goDown(visitor.page);
    }
    await run(...visitors);
    for (const [i, visitor] of visitors.entries()) assert.deepEqual(visitor.problems, [], `the page of ${people[i].name}`);
  } finally {
    await Promise.allSettled(visitors.map((visitor) => visitor.context.close()));
    await room.stop();
  }
}
