// @ts-check
// « Bataille navale »: a battle opened by one and taken up by another, each
// fleet laid from the layouts the page draws, then shot at in turn, with the
// mouse and with the keyboard, to the last ship, while a third visitor
// watches and never sees a ship afloat. On a phone too.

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
const LETTERS = 'ABCDEFGH';
/** Every square, « A1 » to « H8 », row by row. */
const ALL = [...'12345678'].flatMap((row) => [...LETTERS].map((col) => `${col}${row}`));

/** The dialog of the games, once open. */
const gamesDialog = (/** @type {Page} */ page) => page.getByRole('dialog', { name: 'Jeux' });

/** Opens the dialog of the games. */
async function openGames(/** @type {Page} */ page) {
  await page.getByRole('button', { name: /^Jeux/ }).click();
  const dialog = gamesDialog(page);
  await dialog.waitFor();
  return dialog;
}

/** What the dialog says of the table, and what the board says of the last shot. */
const status = (/** @type {Page} */ page) => gamesDialog(page).getByRole('status');
const news = (/** @type {Page} */ page) => gamesDialog(page).locator('.naval-news');

/** This browser's own fleet, a table to read. */
const ownFleet = (/** @type {Page} */ page) => gamesDialog(page).getByRole('table', { name: 'Ta flotte' });

/** The grid this browser shoots at: its squares are buttons. */
const target = (/** @type {Page} */ page) => gamesDialog(page).getByRole('grid');

/** The square `square` of the grid to shoot at, « B4 », whatever it holds. */
const aim = (/** @type {Page} */ page, square) => target(page).getByRole('button', { name: new RegExp(`^${square}, `) });

/** The squares of this browser's fleet, as its table says them: « B4 », …, row by row. */
async function shipsOf(/** @type {Page} */ page) {
  const cells = await ownFleet(page).getByRole('cell').allTextContents();
  return cells.filter((text) => text.includes('ton navire')).map((text) => text.split(',')[0]);
}

/**
 * The squares of a ship afloat that `page` shows, other than in its own fleet: there must be
 * none while the game goes on. Read from the classes the page draws with and from what the
 * squares say.
 */
function afloatShown(/** @type {Page} */ page) {
  return gamesDialog(page)
    .locator('.naval-sea:not(.own)')
    .evaluateAll((seas) =>
      seas.flatMap((sea) => [
        ...[...sea.querySelectorAll('.naval-square.ship:not(.sunk)')].map((node) => node.outerHTML),
        ...[...sea.querySelectorAll('.naval-square[aria-label], .naval-square .sr-only')]
          .map((node) => node.getAttribute('aria-label') ?? node.textContent ?? '')
          .filter((text) => /navire/.test(text) && !/coulé/.test(text)),
      ]),
    );
}

/** `page` fires at `square` with the mouse, and waits to see what it did. */
async function fire(/** @type {Page} */ page, square) {
  await aim(page, square).click();
  await target(page).getByRole('button', { name: new RegExp(`^${square}, (touché|coulé|dans l’eau), dernier tir$`) }).waitFor();
}

/** Ana opens a battle, Bob takes it up; both lay the fleet drawn for them. Returns where each fleet lies. */
async function battle(/** @type {Page} */ ana, /** @type {Page} */ bob) {
  const anaGames = await openGames(ana);
  await anaGames.getByRole('button', { name: 'Lancer une bataille' }).click();
  await status(ana).getByText('En attente d’un adversaire…').waitFor();
  const bobGames = await openGames(bob);
  await bobGames.getByRole('button', { name: 'Relever le défi' }).click();

  // Ana places first: Bob may shuffle his own meanwhile, not send it.
  await news(ana).getByText('Place ta flotte : « Mélanger » en propose une autre, « Prêt » la met à l’eau.').waitFor();
  await news(bob).getByText('Ana place sa flotte. Prépare la tienne en attendant.').waitFor();
  assert.equal(await bobGames.getByRole('button', { name: 'Prêt' }).isDisabled(), true);
  assert.equal(await target(ana).count(), 0);

  // « Mélanger » draws another layout; « Prêt » sends the one on screen.
  const drawn = await shipsOf(ana);
  assert.equal(drawn.length, 14);
  let shuffled = drawn;
  for (let tries = 0; tries < 5 && shuffled.join() === drawn.join(); tries += 1) {
    await anaGames.getByRole('button', { name: 'Mélanger' }).click();
    shuffled = await shipsOf(ana);
  }
  assert.notDeepEqual(shuffled, drawn);
  await anaGames.getByRole('button', { name: 'Prêt' }).click();
  await news(ana).getByText('Ta flotte est à l’eau. Bob place la sienne…').waitFor();
  assert.deepEqual(await shipsOf(ana), shuffled);
  assert.equal(await anaGames.getByRole('button', { name: 'Mélanger' }).count(), 0);

  await status(bob).getByText('À toi de jouer.').waitFor();
  await bobGames.getByRole('button', { name: 'Prêt' }).click();
  await news(ana).getByText('Les flottes sont à l’eau : à toi de tirer le premier.').waitFor();
  await news(bob).getByText('Les flottes sont à l’eau : Ana tire le premier.').waitFor();
  return { anaShips: shuffled, bobShips: await shipsOf(bob) };
}

test('a battle placed, shot in turn with the keyboard and the mouse, and won: who watches never sees a ship afloat', () =>
  inRoom(browser, [{ name: 'Ana' }, { name: 'Bob' }, { name: 'Cleo' }], async (ana, bob, cleo) => {
    // What reaches the browsers of Cleo and of Bob from /api/game, as the game goes on.
    /** @type {Record<'cleo' | 'bob', import('../lib/games/naval.js').NavalView[]>} */
    const boards = { cleo: [], bob: [] };
    for (const [who, page] of /** @type {const} */ ([['cleo', cleo.page], ['bob', bob.page]])) {
      page.on('response', async (response) => {
        if (!response.url().endsWith('/api/game')) return;
        const table = (await response.json().catch(() => null))?.table;
        if (table?.game === 'naval' && table.phase === 'playing') boards[who].push(table.board);
      });
    }
    const cleoGames = await openGames(cleo.page);
    await cleoGames.getByText('À deux : chacun cache sa flotte sur une grille de 8 sur 8, puis tire à son tour chez l’autre. Le premier qui coule tout gagne.').waitFor();
    await cleoGames.getByText('2 joueurs · 60 s par coup').waitFor();
    const { anaShips, bobShips } = await battle(ana.page, bob.page);

    // Cleo watches both grids: shots and ships sunk only, and nothing to fire at.
    await news(cleo.page).getByText('Les flottes sont à l’eau : Ana tire le premier.').waitFor();
    await cleoGames.getByRole('table', { name: 'Flotte d’Ana' }).waitFor();
    await cleoGames.getByRole('table', { name: 'Flotte de Bob' }).waitFor();
    assert.equal(await cleoGames.getByRole('grid').count(), 0);
    assert.deepEqual(await afloatShown(cleo.page), []);
    // Each player sees the other's grid empty, a grid to fire at; Bob may not fire yet.
    await target(bob.page).and(bob.page.getByRole('grid', { name: 'Flotte d’Ana' })).waitFor();
    assert.deepEqual(await afloatShown(bob.page), []);
    assert.deepEqual(await afloatShown(ana.page), []);
    assert.equal(await aim(bob.page, 'A1').getAttribute('aria-disabled'), 'true');

    // Ana with the keyboard alone: from A1, right and down to water of Bob's, then Entrée.
    const water = /** @type {string} */ (ALL.find((square) => !bobShips.includes(square) && square !== 'A1' && !square.startsWith('A')));
    await aim(ana.page, 'A1').focus();
    for (let i = 0; i < LETTERS.indexOf(water[0]); i += 1) await ana.page.keyboard.press('ArrowRight');
    for (let i = 1; i < Number(water[1]); i += 1) await ana.page.keyboard.press('ArrowDown');
    assert.equal(await ana.page.evaluate(() => document.activeElement?.getAttribute('aria-label')), `${water}, pas encore visé`);
    await ana.page.keyboard.press('Enter');
    await aim(ana.page, water).and(ana.page.getByRole('button', { name: `${water}, dans l’eau, dernier tir` })).waitFor();
    await news(ana.page).getByText(`Dans l’eau en ${water}. Bob vise ta flotte…`).waitFor();
    await news(bob.page).getByText(`Ana tire en ${water} : dans l’eau. À toi de tirer.`).waitFor();
    await news(cleo.page).getByText(`Ana tire en ${water} : dans l’eau. Bob vise la flotte d’Ana…`).waitFor();
    await status(ana.page).getByText('Au tour de Bob.').waitFor();
    // A shot of hers out of turn sends nothing.
    await aim(ana.page, 'H8').click({ force: true });
    assert.match(/** @type {string} */ (await aim(ana.page, 'H8').getAttribute('aria-label')), /^H8, (pas encore visé|dans l’eau)$/);

    // Bob with the mouse: a hit plays again, every square of Ana's fleet in turn.
    await fire(bob.page, anaShips[0]);
    await news(bob.page).getByText(`Touché en ${anaShips[0]} ! Tu rejoues.`).waitFor();
    await news(ana.page).getByText(`Bob tire en ${anaShips[0]} : touché. Bob rejoue.`).waitFor();
    await ownFleet(ana.page).getByRole('cell', { name: `${anaShips[0]}, ton navire, touché, dernier tir` }).waitFor();
    let sunk = 0;
    for (const square of anaShips.slice(1)) {
      await fire(bob.page, square);
      const said = await news(bob.page).textContent();
      if (said?.startsWith('Coulé')) {
        sunk += 1;
        // Shown sunk to everyone, and said so in words.
        await cleoGames.getByRole('table', { name: 'Flotte d’Ana' }).getByRole('cell', { name: `${square}, coulé, dernier tir` }).waitFor();
        if (sunk < 5) await news(ana.page).getByText(new RegExp(`^Bob tire en ${square} : coulé, ton navire de \\d cases\\. Bob rejoue\\.$`)).waitFor();
      }
      if (sunk < 5) assert.deepEqual(await afloatShown(cleo.page), [], `after ${square}`);
    }
    assert.equal(sunk, 5);
    // Never a ship of the other's in what the server sent while the battle went on: for Cleo
    // neither fleet, for Bob his own only.
    assert.ok(boards.cleo.length > 0 && boards.bob.length > 0);
    for (const board of boards.cleo) assert.deepEqual(board.waters.map((waters) => waters.ships), [null, null]);
    for (const board of boards.bob) assert.equal(board.waters[0].ships, null);

    // The end: the result for each, and every ship shown to everyone, the last one sunk lit.
    await status(bob.page).getByText('Tu gagnes !').waitFor();
    await status(ana.page).getByText('Bob gagne !').waitFor();
    await status(cleo.page).getByText('Bob gagne !').waitFor();
    await news(cleo.page).getByText(new RegExp(`^Bob tire en ${anaShips.at(-1)} : coulé, un navire de \\d cases\\.$`)).waitFor();
    for (const { page } of [ana, bob, cleo]) {
      await gamesDialog(page).locator('.naval-square.ship').nth(27).waitFor();
      assert.equal(await gamesDialog(page).locator('.naval-square.ship').count(), 28);
    }
    const lit = await cleoGames.getByRole('table', { name: 'Flotte d’Ana' }).locator('.naval-square.win').count();
    assert.ok(lit >= 2 && lit <= 4, `${lit} squares lit`);
    assert.equal(await cleoGames.getByRole('table', { name: 'Flotte de Bob' }).getByRole('cell', { name: `${bobShips[0]}, navire` }).count(), 1);
    await gamesDialog(bob.page).getByRole('button', { name: 'Rejouer' }).waitFor();
  }));

test('on a phone, the grid to fire at comes first and fits the screen, and a battle is played to its end', () =>
  inRoom(browser, [{ name: 'Ana', viewport: PHONE }, { name: 'Bob', viewport: PHONE }], async (ana, bob) => {
    const { anaShips, bobShips } = await battle(ana.page, bob.page);

    for (const { page } of [ana, bob]) {
      // The grid to fire at is above one's own fleet, whole on screen, its squares large enough for a finger.
      const grid = await target(page).boundingBox();
      const own = await ownFleet(page).boundingBox();
      const square = await aim(page, 'A1').boundingBox();
      assert.ok(grid && own && square);
      assert.ok(grid.x >= 0 && grid.x + grid.width <= PHONE.width, JSON.stringify(grid));
      assert.ok(grid.y + grid.height <= PHONE.height, JSON.stringify(grid));
      assert.ok(own.y > grid.y + grid.height, 'one’s own fleet comes under the grid to fire at');
      assert.ok(square.width >= 32, `a square is ${square.width}px wide`);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    }

    // Ana misses, then Bob sinks everything.
    await fire(ana.page, /** @type {string} */ (ALL.find((square) => !bobShips.includes(square))));
    for (const square of anaShips) await fire(bob.page, square);
    await status(bob.page).getByText('Tu gagnes !').waitFor();
    await status(ana.page).getByText('Bob gagne !').waitFor();
    await gamesDialog(ana.page).getByRole('button', { name: 'Quitter' }).click();
    await gamesDialog(ana.page).waitFor({ state: 'hidden' });
  }));
