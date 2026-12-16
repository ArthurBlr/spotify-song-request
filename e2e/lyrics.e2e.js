// @ts-check
// The lyrics of the track that plays, from a fake LRCLIB: in the card of the
// right column on a wide screen, in a window on a phone, one line on the sky of
// scenery mode. A track that has none says so. Where lines of their own are
// needed, the page is given them in place of the fake LRCLIB's.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { DESKTOP, inRoom, launchBrowser, LYRICS, nowPlaying, request, until } from './harness.js';

let browser;
before(async () => {
  browser = await launchBrowser();
});
after(() => browser?.close());

const lyricsOf = (page) => page.getByRole('list', { name: 'Paroles du titre en cours' });

test('the lyrics of the track that plays show beside the page on a wide screen', () =>
  inRoom(browser, [{ name: 'Alice' }], async ({ page }) => {
    await request(page, 'nuit', 'Nuit Blanche');
    await nowPlaying(page).getByText('Nuit Blanche').waitFor();

    // The right column holds them, in place of the chat.
    await page.getByRole('group', { name: 'Chat ou paroles' }).filter({ visible: true }).getByRole('button', { name: 'Paroles' }).click();
    for (const line of LYRICS) await lyricsOf(page).getByText(line).waitFor();
    // The first line is sung from the start of the track.
    await lyricsOf(page).locator('.lit').getByText(LYRICS[0]).waitFor();

    // With that column folded away, the button of the card brings it back, on them.
    await page.getByRole('button', { name: 'Replier la colonne de droite' }).click();
    await page.getByRole('button', { name: 'Déplier la colonne de droite' }).waitFor();
    await nowPlaying(page).getByRole('button', { name: 'Paroles' }).click();
    await page.getByRole('button', { name: 'Replier la colonne de droite' }).waitFor();
    await lyricsOf(page).getByText(LYRICS[0]).waitFor();
  }));

test('on a phone the lyrics open in a window, and a track without lyrics says so', () =>
  inRoom(browser, [{ name: 'Alice', viewport: { width: 390, height: 844 } }], async ({ page }) => {
    await request(page, 'sans parole', 'Sans parole');
    await nowPlaying(page).getByText('Sans parole').waitFor();

    await nowPlaying(page).getByRole('button', { name: 'Paroles' }).click();
    const window = page.getByRole('dialog', { name: 'Paroles' });
    await window.getByText('Pas de paroles synchronisées pour ce titre.').waitFor();
    await window.getByRole('button', { name: 'Fermer les paroles' }).click();
    await window.waitFor({ state: 'hidden' });
  }));

/** The panel of the lyrics, as the page draws it: the lines, and the sentence in their place. */
const lyricsPanel = (page) => page.locator('.lyrics');

/** Whether `url` asks for the lyrics of the track that plays. */
const isLyrics = (url) => url.pathname === '/api/lyrics';

/** Gives `page` these lines, [[ms, words]], in place of LRCLIB's, for any track that has some. */
function singLines(page, lines) {
  return page.route(isLyrics, async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    await route.fulfill({ response, json: body.lines ? { ...body, lines } : body });
  });
}

/** Where the song is in the panel: the index of the lit line (-1 for none), every class in order, and the scroll. */
const panelState = (page) =>
  page.evaluate(() => {
    const list = /** @type {HTMLElement} */ (document.querySelector('.lyrics-lines'));
    const rows = [...list.children];
    return {
      lit: rows.findIndex((row) => row.classList.contains('lit')),
      classes: rows.map((row) => [...row.classList].filter((name) => name === 'lit' || name === 'sung').join(' ')),
      scrollTop: list.scrollTop,
    };
  });

/** Run in the page: whether the lit line of the panel is in sight, within the box of the list. */
function litInSight() {
  const list = /** @type {HTMLElement} */ (document.querySelector('.lyrics-lines'));
  const row = list.querySelector('.lit');
  if (!row) return false;
  const outer = list.getBoundingClientRect();
  const inner = row.getBoundingClientRect();
  return inner.top >= outer.top && inner.bottom <= outer.bottom;
}

// Many short lines, one every half second, the fifth of each ten without words.
const MANY = Array.from({ length: 90 }, (_, i) => [i * 500, i % 10 === 4 ? '' : `Ligne ${i + 1}`]);

test('the line being sung follows the music between two polls, in sight unless someone scrolls, and waits while paused', () =>
  inRoom(browser, [{ name: 'Alice' }], async ({ page }) => {
    await singLines(page, MANY);
    await request(page, 'nuit', 'Nuit Blanche');
    await nowPlaying(page).getByText('Nuit Blanche').waitFor();
    await page.getByRole('group', { name: 'Chat ou paroles' }).filter({ visible: true }).getByRole('button', { name: 'Paroles' }).click();
    await lyricsOf(page).getByText('Ligne 1', { exact: true }).waitFor();

    // A line without words shows a note, in a colour of its own.
    const pause = lyricsOf(page).locator('li').nth(4);
    assert.equal(await pause.textContent(), '♪');
    assert.deepEqual(await pause.evaluate((row) => ['lyrics-line', 'break'].map((name) => row.classList.contains(name))), [true, true]);

    // The lines go by faster than the polls: the page counts the time itself.
    await until(page, () => [...document.querySelectorAll('.lyrics-lines > li')].findIndex((row) => row.classList.contains('lit')) >= 12);
    const state = await panelState(page);
    assert.deepEqual(state.classes, MANY.map((_, i) => (i < state.lit ? 'sung' : i === state.lit ? 'lit' : '')));
    assert.ok(state.scrollTop > 0, 'the list follows the song');
    await until(page, litInSight);

    // Someone who scrolls back up reads on their own: the song goes on without them. Where
    // the browser animates the wheel too (Linux), a turn that falls while the list glides to
    // its new line is lost, and at a line every half second most do: from here the list jumps
    // to its line as it does for who asked for less motion, and they keep turning the wheel
    // until they are at the top.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await lyricsOf(page).hover();
    const atTop = () => /** @type {HTMLElement} */ (document.querySelector('.lyrics-lines')).scrollTop === 0;
    for (let turns = 0; turns < 20 && !(await page.evaluate(atTop)); turns += 1) {
      await page.mouse.wheel(0, -20_000);
      await page.waitForTimeout(300);
    }
    await until(page, atTop);
    const before = (await panelState(page)).lit;
    await page.waitForTimeout(2000);
    const held = await panelState(page);
    assert.ok(held.lit > before, `the song went on: ${before} then ${held.lit}`);
    assert.equal(held.scrollTop, 0);
    // A few seconds later the list follows the song again.
    await until(page, () => /** @type {HTMLElement} */ (document.querySelector('.lyrics-lines')).scrollTop > 0);
    await until(page, litInSight);

    // Paused, the line stays; played again, it goes on.
    await nowPlaying(page).getByRole('button', { name: 'Mettre la musique en pause' }).click();
    await nowPlaying(page).getByRole('button', { name: 'Relancer la musique' }).waitFor();
    await page.waitForTimeout(800);
    const still = (await panelState(page)).lit;
    await page.waitForTimeout(1500);
    assert.equal((await panelState(page)).lit, still);
    await nowPlaying(page).getByRole('button', { name: 'Relancer la musique' }).click();
    await until(page, (from) => [...document.querySelectorAll('.lyrics-lines > li')].findIndex((row) => row.classList.contains('lit')) > from, still);
  }));

test('in scenery mode the line being sung shows on the sky, under the progress bar, ten seconds at most', () =>
  inRoom(browser, [{ name: 'Alice' }], async ({ page }) => {
    await singLines(page, [[0, 'Le ciel commence'], [1500, 'Le ciel continue']]);
    const scene = page.getByRole('button', { name: 'Mode décor' });
    const sky = page.locator('#ident-body > .lyric');

    // Nothing plays: the line is on the sky, out of sight.
    await scene.click();
    await sky.waitFor({ state: 'attached' });
    assert.equal(await sky.isHidden(), true);
    await page.keyboard.press('Escape');
    await page.locator('.lyric').waitFor({ state: 'detached' });

    await request(page, 'nuit', 'Nuit Blanche');
    await nowPlaying(page).getByText('Nuit Blanche').waitFor();
    await scene.click();
    await sky.getByText('Le ciel continue').waitFor();
    assert.equal(await sky.evaluate((line) => line.previousElementSibling?.id), 'progress');
    // Past ten seconds on one line, the singing has paused: the line goes, its place stays.
    await page.waitForFunction(() => document.querySelector('#ident-body > .lyric')?.textContent === '', null, { timeout: 15_000 });
    assert.equal(await sky.isHidden(), false);

    // Back on the cards, the line leaves the page with the sky.
    await page.keyboard.press('Escape');
    await page.locator('.lyric').waitFor({ state: 'detached' });
  }));

test('the one list of lyrics goes from its window to its card and back as the screen widens or narrows', () =>
  inRoom(browser, [{ name: 'Alice', viewport: { width: 390, height: 844 } }], async ({ page }) => {
    await request(page, 'nuit', 'Nuit Blanche');
    await nowPlaying(page).getByText('Nuit Blanche').waitFor();
    await nowPlaying(page).getByRole('button', { name: 'Paroles' }).click();
    const dialog = page.getByRole('dialog', { name: 'Paroles' });
    await dialog.getByRole('list', { name: 'Paroles du titre en cours' }).locator('.lit').getByText(LYRICS[0]).waitFor();
    const list = await page.evaluateHandle(() => document.querySelector('.lyrics-lines'));

    // Wide enough for three columns: the window closes, and the list is in the card of the right column.
    await page.setViewportSize(DESKTOP);
    await dialog.waitFor({ state: 'hidden' });
    await page.locator('#pane-lyrics .lyrics .lyrics-lines').waitFor({ state: 'attached' });
    await page.getByRole('group', { name: 'Chat ou paroles' }).filter({ visible: true }).getByRole('button', { name: 'Paroles' }).click();
    await lyricsOf(page).locator('.lit').getByText(LYRICS[0]).waitFor();

    // Narrow again: it goes back to its window, which stays closed until asked.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('#lyrics-dialog .lyrics .lyrics-lines').waitFor({ state: 'attached' });
    assert.equal(await dialog.isHidden(), true);
    await nowPlaying(page).getByRole('button', { name: 'Paroles' }).click();
    await dialog.getByText(LYRICS[0]).waitFor();
    // The same list all along: moved, never drawn again.
    assert.equal(await page.evaluate((first) => first === document.querySelector('.lyrics-lines'), list), true);
    assert.equal(await lyricsPanel(page).count(), 1);
  }));

test('the window of the lyrics says when nothing plays and while they are looked for, and closes from outside', () =>
  inRoom(browser, [{ name: 'Alice', viewport: { width: 390, height: 844 } }], async ({ page }) => {
    const dialog = page.getByRole('dialog', { name: 'Paroles' });
    await nowPlaying(page).getByRole('button', { name: 'Paroles' }).click();
    await dialog.getByText('Rien en cours : les paroles s’affichent ici pendant un titre.').waitFor();
    assert.equal(await dialog.getByRole('list', { name: 'Paroles du titre en cours' }).isHidden(), true);
    // A tap beside the window closes it.
    await page.mouse.click(8, 8);
    await dialog.waitFor({ state: 'hidden' });

    // The server is slow to find them.
    /** @type {() => void} */
    let release = () => {};
    const found = new Promise((done) => {
      release = () => done(undefined);
    });
    await page.route(isLyrics, async (route) => {
      await found;
      await route.continue();
    });
    await request(page, 'nuit', 'Nuit Blanche');
    await nowPlaying(page).getByText('Nuit Blanche').waitFor();
    await nowPlaying(page).getByRole('button', { name: 'Paroles' }).click();
    await dialog.getByText('Recherche des paroles…').waitFor();
    release();
    await dialog.locator('.lit').getByText(LYRICS[0]).waitFor();
    assert.equal(await dialog.getByText('Recherche des paroles…').isHidden(), true);
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
  }));
