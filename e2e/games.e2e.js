// @ts-check
// The games of the room: « Duel », a challenge opened by one and taken up by
// another, played in turn while a third watches, won, given up, and the dot on
// the button « Jeux » that says a challenge or a move waits. On a phone too.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { inRoom, launchBrowser } from './harness.js';

let browser;
before(async () => {
  browser = await launchBrowser();
});
after(() => browser?.close());

/** @typedef {import('playwright-core').Page} Page */

const PHONE = { width: 390, height: 844 };

/** The button « Jeux » of the top of the page, whatever its dot says. */
const gamesButton = (/** @type {Page} */ page) => page.getByRole('button', { name: /^Jeux/ });

/** The dialog of the games, once open. */
const gamesDialog = (/** @type {Page} */ page) => page.getByRole('dialog', { name: 'Jeux' });

/** Opens the dialog of the games. */
async function openGames(/** @type {Page} */ page) {
  await gamesButton(page).click();
  const dialog = gamesDialog(page);
  await dialog.waitFor();
  return dialog;
}

/** The square at column `col` and row `row`, counted from 1, as a screen reader names it. */
const square = (/** @type {Page} */ page, col, row) => gamesDialog(page).getByRole('button', { name: new RegExp(`^Colonne ${col}, ligne ${row}, `) });

/** What the dialog says of the table, for every one and for screen readers. */
const status = (/** @type {Page} */ page) => gamesDialog(page).getByRole('status');

/** `page` puts a token on the square at `col`, `row`, and waits for it to be theirs. */
async function put(/** @type {Page} */ page, col, row) {
  await square(page, col, row).click();
  await gamesDialog(page).getByRole('button', { name: `Colonne ${col}, ligne ${row}, toi` }).waitFor();
}

/** Whether the dot of the button « Jeux » shows. */
const dotShown = (/** @type {Page} */ page) => page.locator('#games-dot').isVisible();

/** The squares lit as the winning line, by their names. */
const winning = (/** @type {Page} */ page) => gamesDialog(page).locator('.duel-square.win').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-label')));

test('a duel opened, taken up, played in turn with the keyboard too, and won, the line lit for both and for who watches', () =>
  inRoom(browser, [{ name: 'Ana' }, { name: 'Bob' }, { name: 'Cleo' }], async (ana, bob, cleo) => {
    assert.equal(await dotShown(bob.page), false);
    const anaGames = await openGames(ana.page);
    await anaGames.getByText('À deux, chacun son tour : le premier qui aligne 4 jetons sur la grille gagne.').waitFor();
    await anaGames.getByRole('button', { name: 'Lancer un duel' }).click();
    await status(ana.page).getByText('En attente d’un adversaire…').waitFor();
    await anaGames.getByText('Place libre').waitFor();

    // The others learn of it at once: a dot on their button, which says why.
    for (const { page } of [bob, cleo]) {
      await page.locator('#games-dot').waitFor();
      await page.getByRole('button', { name: 'Jeux · un défi t’attend' }).waitFor();
    }
    assert.equal(await dotShown(ana.page), false);

    const bobGames = await openGames(bob.page);
    await status(bob.page).getByText('Ana attend un adversaire.').waitFor();
    await bobGames.getByRole('button', { name: 'Relever le défi' }).click();

    // Who opened plays first: Ana is told, Bob waits, and the time of the move runs.
    await status(ana.page).getByText('À toi de jouer.').waitFor();
    await status(bob.page).getByText('Au tour d’Ana.').waitFor();
    await bob.page.locator('#games-dot').waitFor({ state: 'hidden' });
    await anaGames.getByRole('timer', { name: /^Temps pour ce coup : 4\d s$/ }).waitFor();
    const players = await anaGames.getByRole('list', { name: 'Joueurs' }).getByRole('listitem').allTextContents();
    assert.deepEqual(players.map((text) => text.trim()), ['Ana (toi)', 'Bob']);
    assert.equal(await square(bob.page, 1, 1).getAttribute('aria-disabled'), 'true');

    // Cleo watches: the same table, nothing to play, and she is in the public.
    const cleoGames = await openGames(cleo.page);
    await status(cleo.page).getByText('Au tour d’Ana.').waitFor();
    assert.equal(await cleoGames.getByRole('button', { name: 'Abandonner' }).count(), 0);
    assert.equal(await cleoGames.getByRole('button', { name: 'Relever le défi' }).count(), 0);
    await cleoGames.getByRole('list', { name: 'Qui regarde' }).getByText('Cleo (toi)').waitFor();
    // Its squares say they cannot be played; a click there anyway sends nothing.
    await square(cleo.page, 3, 3).click({ force: true });
    assert.equal(await square(cleo.page, 3, 3).getAttribute('aria-label'), 'Colonne 3, ligne 3, libre');

    // Ana's move with the keyboard alone: from the first square, right and down and left, then Entrée.
    await square(ana.page, 1, 1).focus();
    await ana.page.keyboard.press('ArrowRight');
    await ana.page.keyboard.press('ArrowDown');
    await ana.page.keyboard.press('ArrowLeft');
    assert.equal(await ana.page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Colonne 1, ligne 2, libre');
    await ana.page.keyboard.press('ArrowUp');
    await ana.page.keyboard.press('Enter');
    await anaGames.getByRole('button', { name: 'Colonne 1, ligne 1, toi' }).waitFor();
    await status(ana.page).getByText('Au tour de Bob.').waitFor();
    await square(bob.page, 1, 1).and(bob.page.getByRole('button', { name: 'Colonne 1, ligne 1, Ana' })).waitFor();

    // A move of hers out of turn sends nothing.
    await square(ana.page, 6, 6).click({ force: true });
    assert.equal(await square(ana.page, 6, 6).getAttribute('aria-label'), 'Colonne 6, ligne 6, libre');

    // Closed, the window leaves the dot to say that it is her move.
    await anaGames.getByRole('button', { name: 'Fermer' }).click();
    await put(bob.page, 1, 2);
    await ana.page.getByRole('button', { name: 'Jeux · à toi de jouer' }).waitFor();
    await openGames(ana.page);
    await put(ana.page, 2, 1);
    await put(bob.page, 2, 2);
    await put(ana.page, 3, 1);
    await put(bob.page, 3, 2);
    await put(ana.page, 4, 1);

    // The line is lit on every screen, and each reads the result as it concerns them.
    const line = ['Colonne 1, ligne 1', 'Colonne 2, ligne 1', 'Colonne 3, ligne 1', 'Colonne 4, ligne 1'];
    await status(ana.page).getByText('Tu gagnes !').waitFor();
    await status(bob.page).getByText('Ana gagne !').waitFor();
    await status(cleo.page).getByText('Ana gagne !').waitFor();
    assert.deepEqual(await winning(ana.page), line.map((where) => `${where}, toi, alignement gagnant`));
    for (const page of [bob.page, cleo.page]) assert.deepEqual(await winning(page), line.map((where) => `${where}, Ana, alignement gagnant`));
    for (const page of [ana.page, bob.page]) {
      await gamesDialog(page).getByRole('button', { name: 'Rejouer' }).waitFor();
      await gamesDialog(page).getByRole('button', { name: 'Quitter' }).waitFor();
    }
    // Who watched waits a moment: the players have the first word for a rematch.
    assert.equal(await cleoGames.getByRole('button', { name: 'Lancer un duel' }).isDisabled(), true);
    await cleoGames.getByText('Les joueurs ont la main pour une revanche : encore un instant.').waitFor();

    // Bob leaves; Ana asks for a rematch, which waits for an opponent again, and the dot comes back for Bob.
    await gamesDialog(bob.page).getByRole('button', { name: 'Quitter' }).click();
    await gamesDialog(bob.page).waitFor({ state: 'hidden' });
    await gamesDialog(ana.page).getByRole('button', { name: 'Rejouer' }).click();
    await status(ana.page).getByText('En attente d’un adversaire…').waitFor();
    await bob.page.getByRole('button', { name: 'Jeux · un défi t’attend' }).waitFor();
    await status(cleo.page).getByText('Ana attend un adversaire.').waitFor();
    await gamesDialog(ana.page).getByRole('button', { name: 'Annuler' }).click();
    await gamesDialog(ana.page).getByRole('button', { name: 'Lancer un duel' }).waitFor();
    await bob.page.locator('#games-dot').waitFor({ state: 'hidden' });
  }));

test('a player who gives up loses the duel, after a question', () =>
  inRoom(browser, [{ name: 'Ana' }, { name: 'Bob' }], async (ana, bob) => {
    const anaGames = await openGames(ana.page);
    await anaGames.getByRole('button', { name: 'Lancer un duel' }).click();
    const bobGames = await openGames(bob.page);
    await bobGames.getByRole('button', { name: 'Relever le défi' }).click();
    await put(ana.page, 3, 3);

    await bobGames.getByRole('button', { name: 'Abandonner' }).click();
    const asked = bob.page.getByRole('dialog', { name: 'Abandonner la partie' });
    await asked.getByText('Si tu abandonnes, Ana gagne.').waitFor();
    // Not yet: the game goes on.
    await asked.getByRole('button', { name: 'Annuler' }).click();
    await status(bob.page).getByText('À toi de jouer.').waitFor();
    await bobGames.getByRole('button', { name: 'Abandonner' }).click();
    await asked.getByRole('button', { name: 'Abandonner' }).click();

    await status(bob.page).getByText('Tu abandonnes : Ana gagne !').waitFor();
    await status(ana.page).getByText('Bob abandonne : tu gagnes !').waitFor();
    assert.deepEqual(await winning(ana.page), []);
    // Bob has left the table: he may open the next one, not ask for a rematch of this one.
    assert.equal(await bobGames.getByRole('button', { name: 'Rejouer' }).count(), 0);
    await anaGames.getByRole('button', { name: 'Rejouer' }).waitFor();
  }));

test('on a phone, the duel fits the screen, and is played to its end', () =>
  inRoom(browser, [{ name: 'Ana', viewport: PHONE }, { name: 'Bob', viewport: PHONE }], async (ana, bob) => {
    const anaGames = await openGames(ana.page);
    await anaGames.getByRole('button', { name: 'Lancer un duel' }).click();
    await bob.page.getByRole('button', { name: 'Jeux · un défi t’attend' }).waitFor();
    const bobGames = await openGames(bob.page);
    await bobGames.getByRole('button', { name: 'Relever le défi' }).click();
    await status(ana.page).getByText('À toi de jouer.').waitFor();

    for (const { page } of [ana, bob]) {
      // The whole grid is on screen, squares large enough for a finger, and nothing scrolls sideways.
      const grid = await gamesDialog(page).getByRole('grid', { name: 'Grille du duel' }).boundingBox();
      const first = await square(page, 1, 1).boundingBox();
      assert.ok(grid && first);
      assert.ok(grid.x >= 0 && grid.x + grid.width <= PHONE.width, JSON.stringify(grid));
      assert.ok(grid.y + grid.height <= PHONE.height, JSON.stringify(grid));
      assert.ok(first.width >= 44, `a square is ${first.width}px wide`);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    }

    // Ana down the first column, Bob down the second: four, and Ana wins.
    for (const row of [1, 2, 3]) {
      await put(ana.page, 1, row);
      await put(bob.page, 2, row);
    }
    await put(ana.page, 1, 4);
    await status(ana.page).getByText('Tu gagnes !').waitFor();
    await status(bob.page).getByText('Ana gagne !').waitFor();
    assert.equal((await winning(bob.page)).length, 4);
    await gamesDialog(ana.page).getByRole('button', { name: 'Quitter' }).click();
    await gamesDialog(ana.page).waitFor({ state: 'hidden' });
  }));
