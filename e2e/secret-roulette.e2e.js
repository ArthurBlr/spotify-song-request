// @ts-check
// The wheel of the back room, in a browser: chips laid on the cloth, taken
// back, the same bets again, a spin won and one lost with the seeded wheel
// of secret-server.js, the limits of the cloth, and on a phone.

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

const wheel = (/** @type {Page} */ page) => page.getByRole('dialog', { name: 'La roulette' });
const line = (/** @type {Page} */ page) => wheel(page).locator('.rl-line');
const press = (/** @type {Page} */ page, name) => wheel(page).getByRole('button', { name, exact: true }).click();
const bet = (/** @type {Page} */ page, on) => wheel(page).getByRole('button', { name: new RegExp(`^Miser sur ${on}, payé`) });
const said = async (locator) => (await locator.textContent())?.replace(/[  ]/g, ' ');

/** Waits until `read()` gives `want`, the thousands written with a plain space. */
async function until(read, want) {
  const deadline = Date.now() + 15_000;
  let got;
  while (Date.now() < deadline) {
    got = JSON.parse(JSON.stringify(await read()).replace(/[  ]/g, ' '));
    if (JSON.stringify(got) === JSON.stringify(want)) return;
    await new Promise((done) => setTimeout(done, 100));
  }
  assert.deepEqual(got, want);
}

/** Brings the wheel down from the wall, and waits for the croupier and the chips of the server. */
async function openWheel(/** @type {Page} */ page, chips = '1 000') {
  await pressProp(page, 'La vieille roue au mur');
  await wheel(page).waitFor();
  await line(page).getByText('La vieille roue. Elle tourne encore, et elle ne triche pas.').waitFor();
  await until(() => said(wheel(page).locator('.rl-chips b')), chips);
}

/** The boxes of the cloth lit as won, by what they cover. */
const won = (/** @type {Page} */ page) => wheel(page).locator('.rl-spot.won').evaluateAll((nodes) => nodes.map((node) => /** @type {HTMLElement} */ (node).dataset.on));

test('chips laid, taken back and laid again; a spin won, then the same bets lost', () =>
  inBackRoom(browser, [{ name: 'Ana' }], async ({ page }) => {
    await openWheel(page);
    for (const name of ['Lancer la bille', 'Effacer', 'Même mise']) assert.equal(await wheel(page).getByRole('button', { name }).isDisabled(), true);
    assert.equal(await wheel(page).getByRole('radio', { name: '10', exact: true }).getAttribute('aria-checked'), 'true');

    await bet(page, 'Pair').click();
    assert.equal(await said(bet(page, 'Pair').locator('.rl-stake')), '10');
    assert.equal(await said(wheel(page).locator('.rl-total')), '10 sur le tapis');
    await press(page, 'Effacer');
    await line(page).getByText('Faites vos jeux.').waitFor();
    assert.equal(await said(wheel(page).locator('.rl-total')), '');

    await wheel(page).getByRole('radio', { name: '50', exact: true }).click();
    assert.equal(await wheel(page).getByRole('radio', { name: '50', exact: true }).getAttribute('aria-checked'), 'true');
    assert.equal(await wheel(page).getByRole('radio', { name: '10', exact: true }).getAttribute('aria-checked'), 'false');
    await bet(page, 'Rouge').click();
    await bet(page, 'le 9').click();
    await bet(page, 'le 9').click();
    assert.equal(await said(wheel(page).locator('.rl-total')), '150 sur le tapis');
    assert.equal(await said(bet(page, 'le 9').locator('.rl-stake')), '100');

    await press(page, 'Lancer la bille');
    await line(page).getByText('Rien ne va plus.').waitFor();
    assert.equal(await wheel(page).getByRole('button', { name: 'Lancer la bille' }).isDisabled(), true);
    await line(page).getByText('9, rouge. Gagné sur le 9 : +3 550. Pas un mot là-haut.').waitFor({ timeout: 15_000 });
    assert.equal(await said(wheel(page).locator('.rl-result')), '9');
    assert.equal(await wheel(page).locator('.rl-result').getAttribute('class'), 'rl-result red');
    assert.deepEqual(await wheel(page).locator('.rl-history .rl-past').allTextContents(), ['9']);
    assert.deepEqual(await won(page), ['n:9', 'column:3', 'dozen:1', 'low', 'red', 'odd']);
    await until(() => said(wheel(page).locator('.rl-chips b')), '4 550');
    await until(() => said(page.locator('.den-hud .den-sit b')), '4 550');
    assert.equal(await said(wheel(page).locator('.rl-total')), '');

    await press(page, 'Même mise');
    assert.equal(await said(wheel(page).locator('.rl-total')), '150 sur le tapis');
    await press(page, 'Lancer la bille');
    await line(page).getByText('13, noir. La maison ramasse 150.').waitFor({ timeout: 15_000 });
    assert.deepEqual(await wheel(page).locator('.rl-history .rl-past').allTextContents(), ['13', '9']);
    await until(() => said(wheel(page).locator('.rl-chips b')), '4 400');

    await press(page, 'Fermer la roulette');
    await wheel(page).waitFor({ state: 'detached' });
    // Brought down again, the cloth is bare and the wheel has forgotten its spins.
    await openWheel(page, '4 400');
    assert.equal(await wheel(page).locator('.rl-history .rl-past').count(), 0);
    assert.equal(await said(wheel(page).locator('.rl-result')), '–');
  }));

test('the cloth takes no more than the limit, nor more than the chips there are', () =>
  inBackRoom(
    browser,
    [{ name: 'Ana' }, { name: 'Bob' }],
    async (ana, bob) => {
      await openWheel(ana.page);
      await wheel(ana.page).getByRole('radio', { name: '500', exact: true }).click();
      await bet(ana.page, 'Noir').click();
      await bet(ana.page, 'Noir').click();
      await bet(ana.page, 'Noir').click();
      await line(ana.page).getByText('Pas plus de 1 000 sur le tapis à la fois.').waitFor();
      assert.equal(await said(wheel(ana.page).locator('.rl-total')), '1 000 sur le tapis');

      await openWheel(bob.page, '30');
      await wheel(bob.page).getByRole('radio', { name: '50', exact: true }).click();
      await bet(bob.page, 'Impair').click();
      await until(() => said(line(bob.page)), 'Il te reste 30 jetons, pas de quoi poser ça.');
      assert.equal(await said(wheel(bob.page).locator('.rl-total')), '');
    },
    { before: (page, { name }) => (name === 'Bob' ? page.evaluate(() => localStorage.setItem('sr_chips', '30')) : Promise.resolve()) },
  ));

test('on a phone, the wheel opens over the page and spins the same', () =>
  inBackRoom(browser, [{ name: 'Ana', viewport: PHONE }], async ({ page }) => {
    await openWheel(page);
    await bet(page, '1re douzaine').click();
    await press(page, 'Lancer la bille');
    await line(page).getByText('9, rouge. Gagné sur 1re douzaine : +20. Pas un mot là-haut.').waitFor({ timeout: 15_000 });
    await until(() => said(wheel(page).locator('.rl-chips b')), '1 020');
    await press(page, 'Fermer la roulette');
    await wheel(page).waitFor({ state: 'detached' });
  }));
