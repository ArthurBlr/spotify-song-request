// @ts-check
// The card table of the back room, in a browser: a hand alone, won, lost,
// doubled and dealt a blackjack, with the seeded shoe of secret-server.js;
// the house lending to who comes down broke; two players at the same round;
// the table folded and opened again, and on a phone.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { launchBrowser } from './harness.js';
import { hudChip, inBackRoom, pressProp } from './secret-harness.js';

/** @typedef {import('playwright-core').Page} Page */

let browser;
before(async () => {
  browser = await launchBrowser();
});
after(() => browser?.close());

const PHONE = { width: 390, height: 844 };

// Over a wide screen, the chips over the floor hide while the table is open: read, not pressed, then.
const tableChip = (/** @type {Page} */ page) => page.locator('.den-hud .den-sit');
const table = (/** @type {Page} */ page) => page.getByRole('dialog', { name: 'Table de blackjack' });
const line = (/** @type {Page} */ page) => table(page).locator('.bj-line');
const result = (/** @type {Page} */ page) => table(page).locator('.bj-result');
const chips = (/** @type {Page} */ page) => table(page).locator('.bj-chips b');
const pot = (/** @type {Page} */ page) => table(page).locator('.bj-pot');
/** The place of `name` around the table. */
const spot = (/** @type {Page} */ page, name) => table(page).locator(`.bj-spot[aria-label="${name}"]`);
const waiting = (/** @type {Page} */ page) => table(page).locator('.bj-wait');
const press = (/** @type {Page} */ page, name) => table(page).getByRole('button', { name, exact: true }).click();

/** The cards of a hand, 'Ta main' or 'La main de la banque', as a screen reader names them. */
const cards = (/** @type {Page} */ page, hand) =>
  table(page)
    .getByRole('group', { name: hand, exact: true })
    .getByRole('img')
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-label')));

/** Waits until `read()` gives `want`. */
async function until(read, want) {
  const deadline = Date.now() + 10_000;
  let got;
  while (Date.now() < deadline) {
    // The page writes its thousands with a narrow space.
    got = JSON.parse(JSON.stringify(await read()).replace(/[\u202f\u00a0]/g, ' '));
    if (JSON.stringify(got) === JSON.stringify(want)) return;
    await new Promise((done) => setTimeout(done, 100));
  }
  assert.deepEqual(got, want);
}

/** Opens the table from its chip, and waits for the dealer's welcome. */
async function sit(/** @type {Page} */ page, words = 'Installe-toi. Ici, on joue des jetons, rien d’autre.') {
  await hudChip(page, 'La table de blackjack').click();
  await table(page).waitFor();
  await line(page).getByText(words).waitFor();
}

test('a hand alone: the bet put together, dealt, a card, standing, and won; the table folded and opened again', () =>
  inBackRoom(browser, [{ name: 'Ana' }], async ({ page }) => {
    assert.equal(await tableChip(page).getAttribute('aria-expanded'), 'false');
    await sit(page);
    assert.equal(await tableChip(page).getAttribute('aria-expanded'), 'true');
    await until(() => chips(page).textContent(), '1 000');
    await until(() => tableChip(page).locator('b').textContent(), '1 000');
    assert.equal(await table(page).getByRole('button', { name: 'Miser', exact: true }).isDisabled(), true);
    assert.equal(await table(page).getByRole('button', { name: 'Reprendre la mise' }).isDisabled(), true);
    assert.equal(await pot(page).locator('b').textContent(), '—');

    await press(page, 'Miser 10 de plus');
    await press(page, 'Miser 50 de plus');
    assert.equal(await pot(page).locator('b').textContent(), '60');
    await press(page, 'Reprendre la mise');
    assert.equal(await pot(page).locator('b').textContent(), '—');
    await press(page, 'Miser 100 de plus');
    await press(page, 'Miser');

    await until(() => cards(page, 'Ta main'), ['As de carreau', '5 de pique']);
    await until(() => cards(page, 'La main de la banque'), ['As de pique', 'Carte cachée']);
    await line(page).getByText('Je mélange. Ça arrive aux meilleurs sabots.').waitFor();
    await until(() => table(page).locator('.bj-mine-total').textContent(), '6/16');
    await until(() => table(page).locator('.bj-bank-total').textContent(), '1/11');
    assert.equal(await chips(page).textContent(), '900');
    assert.equal(await pot(page).locator('b').textContent(), '100');
    // The keyboard went from the bet to the card.
    await until(() => page.evaluate(() => document.activeElement?.textContent), 'Carte');
    assert.equal(await table(page).getByRole('button', { name: 'Doubler' }).isDisabled(), false);

    await press(page, 'Carte');
    await until(() => cards(page, 'Ta main'), ['As de carreau', '5 de pique', '3 de trèfle']);
    await until(() => table(page).locator('.bj-mine-total').textContent(), '9/19');
    await press(page, 'Rester');
    await line(page).getByText('Tu restes. Voyons ce que j’ai là-dessous.').waitFor();
    await line(page).getByText('Bien joué. Ne t’y habitue pas.').waitFor();
    assert.deepEqual(await cards(page, 'La main de la banque'), ['As de pique', '7 de trèfle']);
    assert.equal(await table(page).locator('.bj-bank-total').textContent(), '18');
    assert.equal(await table(page).locator('.bj-mine-total').textContent(), '19');
    assert.equal(await result(page).textContent(), 'Gagné');
    assert.equal(await pot(page).locator('i').textContent(), '+100');
    // The same bet is put forward again.
    assert.equal(await pot(page).locator('b').textContent(), '100');
    await until(() => chips(page).textContent(), '1 100');
    await until(() => tableChip(page).locator('b').textContent(), '1 100');

    await table(page).getByRole('button', { name: 'Quitter la table' }).click();
    await table(page).waitFor({ state: 'hidden' });
    assert.equal(await tableChip(page).getAttribute('aria-expanded'), 'false');
    await until(() => page.evaluate(() => document.activeElement?.classList.contains('den-sit')), true);
    await sit(page, 'Te revoilà. Ta place est restée chaude.');
    // What lay on the cloth is still there.
    assert.equal(await result(page).textContent(), 'Gagné');
  }));

test('a card too many: the hand goes over and is lost at once', () =>
  inBackRoom(
    browser,
    [{ name: 'Ana' }],
    async ({ page }) => {
      await sit(page);
      await press(page, 'Miser 100 de plus');
      await press(page, 'Miser');
      await until(() => cards(page, 'Ta main'), ['10 de trèfle', '7 de pique']);
      await press(page, 'Carte');
      await line(page).getByText('Trop gourmand. Ça saute.').waitFor();
      await until(() => result(page).textContent(), 'Sauté');
      await until(() => cards(page, 'La main de la banque'), ['3 de cœur', '7 de pique']);
      assert.equal(await table(page).locator('.bj-mine-total.over').textContent(), '27');
      await until(() => pot(page).locator('i').textContent(), '−100');
      await until(() => chips(page).textContent(), '900');
    },
    { seed: 2 },
  ));

test('a hand doubled takes one card, and is paid double', () =>
  inBackRoom(
    browser,
    [{ name: 'Ana' }],
    async ({ page }) => {
      await sit(page);
      await press(page, 'Miser 100 de plus');
      await press(page, 'Miser');
      await until(() => cards(page, 'Ta main'), ['7 de trèfle', '3 de trèfle']);
      await press(page, 'Doubler');
      await line(page).getByText('Tu doubles. Une carte, pas une de plus.').waitFor();
      await line(page).getByText('Bien joué. Ne t’y habitue pas.').waitFor();
      assert.deepEqual(await cards(page, 'Ta main'), ['7 de trèfle', '3 de trèfle', 'Roi de trèfle']);
      assert.deepEqual(await cards(page, 'La main de la banque'), ['9 de pique', '3 de cœur', '7 de trèfle']);
      assert.equal(await pot(page).locator('i').textContent(), '+200');
      await until(() => chips(page).textContent(), '1 200');
    },
    { seed: 3 },
  ));

test('a blackjack from the deal is shown dealt, then paid three for two', () =>
  inBackRoom(
    browser,
    [{ name: 'Ana' }],
    async ({ page }) => {
      await sit(page);
      await press(page, 'Miser 100 de plus');
      await press(page, 'Miser');
      await line(page).getByText('Blackjack. Trois pour deux, et pas un mot là-haut.').waitFor();
      assert.deepEqual(await cards(page, 'Ta main'), ['As de pique', 'Roi de carreau']);
      assert.equal(await result(page).textContent(), 'Blackjack');
      assert.equal(await pot(page).locator('i').textContent(), '+150');
      await until(() => chips(page).textContent(), '1 150');
    },
    { seed: 10 },
  ));

test('who comes down with the chips kept in the browser sits down with them; who has none is lent to', () =>
  inBackRoom(
    browser,
    [{ name: 'Ana' }, { name: 'Bob' }],
    async (ana, bob) => {
      await until(() => tableChip(ana.page).locator('b').textContent(), '2 500');
      assert.equal(await ana.page.evaluate(() => localStorage.getItem('sr_chips')), null);
      await sit(ana.page);
      await until(() => chips(ana.page).textContent(), '2 500');

      await hudChip(bob.page, 'La table de blackjack').click();
      await line(bob.page).getByText('Plus un jeton ? La maison t’avance 500. Tu paieras en nouilles.').waitFor();
      await until(() => chips(bob.page).textContent(), '500');
      await until(() => tableChip(bob.page).locator('b').textContent(), '500');
    },
    {
      before: (page, { name }) => page.evaluate((kept) => localStorage.setItem('sr_chips', kept), name === 'Ana' ? '2500' : '0'),
    },
  ));

test('two players at one round: the bets waited for, the deal for both, each at their place', () =>
  inBackRoom(
    browser,
    [{ name: 'Ana' }, { name: 'Bob' }],
    async (ana, bob) => {
      await sit(ana.page);
      await sit(bob.page);
      // Each sees the other at their place, betting.
      await spot(ana.page, 'Bob').waitFor();
      await spot(bob.page, 'Ana').locator('.bj-spot-state', { hasText: 'mise…' }).waitFor();

      await press(ana.page, 'Miser 100 de plus');
      await press(ana.page, 'Miser');
      await line(ana.page).getByText('C’est noté. On attend les mises des autres.').waitFor();
      await waiting(ana.page).getByText(/^Mise posée\. Les cartes dans \d s\.$/).waitFor();
      await line(bob.page).getByText(/^Faites vos jeux\. Les cartes dans \d s\.$/).waitFor();
      await spot(bob.page, 'Ana').locator('.bj-spot-state', { hasText: 'mise 100' }).waitFor();

      await press(bob.page, 'Miser 50 de plus');
      await press(bob.page, 'Miser');
      await until(() => cards(ana.page, 'Ta main'), ['Valet de carreau', '4 de cœur']);
      await until(() => cards(bob.page, 'Ta main'), ['4 de cœur', '9 de trèfle']);
      await until(
        () => table(ana.page).getByRole('group', { name: 'La main de Bob' }).getByRole('img').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-label'))),
        ['4 de cœur', '9 de trèfle'],
      );
      // A new shoe for the first round.
      for (const { page } of [ana, bob]) await line(page).getByText('Je mélange. Ça arrive aux meilleurs sabots.').waitFor();

      await press(ana.page, 'Rester');
      await line(ana.page).getByText('Tu restes. On attend les autres.').waitFor();
      await waiting(ana.page).getByText(/^On attend les autres joueurs · \d+ s$/).waitFor();
      await spot(bob.page, 'Ana').locator('.bj-spot-state', { hasText: 'mise 100 ✓' }).waitFor();
      await press(bob.page, 'Rester');
      for (const { page } of [ana, bob]) await line(page).getByText('La maison gagne. Elle fait ça très bien.').waitFor();
      assert.deepEqual(await cards(ana.page, 'La main de la banque'), ['7 de trèfle', 'Roi de trèfle']);
      await spot(ana.page, 'Bob').locator('.bj-spot-state', { hasText: '−50' }).waitFor();
      await spot(ana.page, 'Bob').locator('.bj-spot-chips', { hasText: '950' }).waitFor();

      // His hand stays at his place until the next round, after he went back up.
      await table(bob.page).getByRole('button', { name: 'Quitter la table' }).click();
      await hudChip(bob.page, 'Remonter').click();
      await bob.page.locator('.den-hud').waitFor({ state: 'detached' });
      await table(bob.page).waitFor({ state: 'detached' });
      await spot(ana.page, 'Bob').locator('.bj-spot-state', { hasText: '−50' }).waitFor();
    },
    { seed: 4 },
  ));

test('the wheel and the counter put the table away, and its seat with it', () =>
  inBackRoom(browser, [{ name: 'Ana', viewport: PHONE }], async ({ page }) => {
    await sit(page);
    await pressProp(page, 'La vieille roue au mur');
    await page.getByRole('dialog', { name: 'La roulette' }).waitFor();
    await table(page).waitFor({ state: 'hidden' });
    assert.equal(await tableChip(page).getAttribute('aria-expanded'), 'false');
    await page.getByRole('button', { name: 'Fermer la roulette' }).click();
    await page.getByRole('dialog', { name: 'La roulette' }).waitFor({ state: 'detached' });
    await sit(page, 'Te revoilà. Ta place est restée chaude.');
    await hudChip(page, 'Le comptoir').click();
    await page.getByRole('dialog', { name: 'Le comptoir' }).waitFor();
    await table(page).waitFor({ state: 'hidden' });
    await sit(page, 'Te revoilà. Ta place est restée chaude.');
    await page.getByRole('dialog', { name: 'Le comptoir' }).waitFor({ state: 'hidden' });
  }));

test('on a phone, a hand is played the same way', () =>
  inBackRoom(browser, [{ name: 'Ana', viewport: PHONE }], async ({ page }) => {
    await sit(page);
    await press(page, 'Miser 500 de plus');
    await press(page, 'Miser');
    await until(() => cards(page, 'Ta main'), ['As de carreau', '5 de pique']);
    for (const name of ['Carte', 'Rester', 'Doubler']) assert.equal(await table(page).getByRole('button', { name }).isVisible(), true);
    await press(page, 'Rester');
    await line(page).getByText('La maison gagne. Elle fait ça très bien.').waitFor();
    await until(() => chips(page).textContent(), '500');
  }));
