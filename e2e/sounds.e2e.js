// @ts-check
// The soundboard, and the menus at the top. A pad, and the whole room hears
// it: it lights up on every screen in the colour of who played it. Each person
// waits between two sounds, code holders apart, the room hears a few at most
// in a while, and someone in jail or a guest plays none. From 860px the
// soundboard opens in a panel under its button, as the options do; on a phone
// it is a card behind its tab.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { inRoom, launchBrowser, openSoundboard, until, walker, wav } from './harness.js';

let browser;
before(async () => {
  browser = await launchBrowser();
});
after(() => browser?.close());

const PHONE = { width: 390, height: 844 };

// What the admin put on the board, in most of these tests.
const LABELS = ['Bravo', 'Tada', 'Corne', 'Ding', 'Boing', 'Gong'];
const sounds = LABELS;
const HINT = 'Un appui, et toute la salle l’entend.';
const EMPTY = 'La boîte est vide pour l’instant : c’est l’admin qui y ajoute les sons.';

const soundButton = (page) => page.locator('#pop-sound');
const menuButton = (page) => page.getByRole('button', { name: 'Options' });
const panel = (page) => page.locator('#pane-sounds');
// The pads, on screen or not: a soundboard put away is still there.
const pads = (page) => page.locator('#pads > button');
const hint = (page) => page.locator('#sound-wait');
const label = (name) => `Jouer « ${name} » pour toute la salle`;
// The pad of a sound by its name, and the one lit.
const pad = (page, name) => page.locator(`#pads > button[aria-label="${label(name)}"]`);
const litPad = (page, name) => page.locator(`#pads > button.lit[aria-label="${label(name)}"]`);

/** Whether every pad of `page` is off (`off`), or on. */
const allPads = (page, off) =>
  until(page, (off) => {
    const all = [...document.querySelectorAll('#pads > button')];
    return all.length > 0 && all.every((one) => /** @type {HTMLButtonElement} */ (one).disabled === off);
  }, off);

/** Where a panel stands, and where it should: under its button, its right edge on the button's, inside the screen. */
const placing = (page, button, panel) =>
  page.evaluate(
    ([button, panel]) => {
      const at = /** @type {HTMLElement} */ (document.getElementById(button)).getBoundingClientRect();
      const box = /** @type {HTMLElement} */ (document.getElementById(panel)).getBoundingClientRect();
      const left = Math.round(Math.max(8, Math.min(at.right - box.width, innerWidth - box.width - 8)));
      return { top: box.top, left: box.left, wantedTop: Math.round(at.bottom + 8), wantedLeft: left };
    },
    [button, panel],
  );

/** Opens Options › Admin: the window. */
async function openAdmin(page) {
  await menuButton(page).click();
  await page.getByRole('button', { name: 'Admin' }).click();
  const window = page.getByRole('dialog', { name: 'Admin' });
  await window.waitFor();
  return window;
}

/** Takes out of `problems` those `expected(problem)` says were the point of the test: `count` of them. */
function expect(problems, count, expected) {
  const met = problems.filter(expected);
  assert.equal(met.length, count, problems.join('\n'));
  problems.splice(0, problems.length, ...problems.filter((problem) => !met.includes(problem)));
}

test('the soundboard and the options open under their button, one at a time, and go on Escape, a click elsewhere, a scroll, a resize or a choice', () =>
  inRoom(browser, [{ name: 'Alice' }], async ({ page }) => {
    await pads(page).nth(LABELS.length - 1).waitFor({ state: 'attached' });
    assert.equal(await soundButton(page).getAttribute('aria-expanded'), 'false');
    assert.equal(await menuButton(page).getAttribute('aria-expanded'), 'false');
    assert.equal(await panel(page).isVisible(), false);
    assert.equal(await page.locator('#menu').isVisible(), false);

    // The soundboard: a pad for each sound the admin added, in the server's order, each for the whole room.
    await openSoundboard(page);
    assert.equal(await soundButton(page).getAttribute('aria-expanded'), 'true');
    assert.equal(await panel(page).getAttribute('class'), 'card pane open');
    let at = await placing(page, 'pop-sound', 'pane-sounds');
    assert.equal(at.top, at.wantedTop);
    assert.equal(at.left, at.wantedLeft);
    const board = page.getByRole('group', { name: 'Boîte à sons' });
    assert.deepEqual(await board.getByRole('button').evaluateAll((all) => all.map((one) => one.getAttribute('aria-label'))), LABELS.map(label));
    assert.deepEqual(await board.locator('.pad-label').allTextContents(), LABELS);
    assert.equal(await board.locator('.pad-emoji').first().textContent(), '🔔');
    assert.equal(await pad(page, 'Tada').getAttribute('class'), 'pad');
    assert.equal(await pad(page, 'Tada').getAttribute('type'), 'button');
    assert.equal(await hint(page).textContent(), HINT);
    await allPads(page, false);

    // The keyboard goes from pad to pad, in their order.
    await pad(page, 'Bravo').focus();
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), label('Tada'));
    await page.keyboard.press('Shift+Tab');
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), label('Bravo'));
    // A click inside the panel leaves it open.
    await page.getByRole('heading', { name: 'Boîte à sons' }).click();
    assert.equal(await soundButton(page).getAttribute('aria-expanded'), 'true');

    // The options: opening them puts the soundboard away.
    await menuButton(page).click();
    assert.equal(await menuButton(page).getAttribute('aria-expanded'), 'true');
    assert.equal(await page.locator('#menu').getAttribute('class'), 'menu open');
    assert.equal(await soundButton(page).getAttribute('aria-expanded'), 'false');
    assert.equal(await panel(page).getAttribute('class'), 'card pane');
    await page.getByRole('button', { name: 'Mon avatar' }).waitFor();
    at = await placing(page, 'menu-button', 'menu');
    assert.equal(at.top, at.wantedTop);
    assert.equal(at.left, at.wantedLeft);

    // Escape puts it away, and gives the keyboard back to its button.
    await page.keyboard.press('Escape');
    assert.equal(await menuButton(page).getAttribute('aria-expanded'), 'false');
    assert.equal(await page.locator('#menu').isVisible(), false);
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'menu-button');
    await soundButton(page).click();
    await page.keyboard.press('Escape');
    assert.equal(await panel(page).isVisible(), false);
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'pop-sound');

    // Its button again puts it away; so does a click elsewhere.
    await soundButton(page).click();
    await soundButton(page).click();
    assert.equal(await soundButton(page).getAttribute('aria-expanded'), 'false');
    await soundButton(page).click();
    await page.getByRole('heading', { name: 'Demande un titre' }).click();
    assert.equal(await soundButton(page).getAttribute('aria-expanded'), 'false');
    assert.equal(await panel(page).isVisible(), false);

    // A scroll inside the panel leaves it; any other one puts it away.
    await soundButton(page).click();
    await panel(page).evaluate((node) => node.dispatchEvent(new Event('scroll')));
    assert.equal(await panel(page).isVisible(), true);
    await page.locator('#chat-list').evaluate((node) => node.dispatchEvent(new Event('scroll')));
    assert.equal(await panel(page).isVisible(), false);
    assert.equal(await soundButton(page).getAttribute('aria-expanded'), 'false');

    // So does a resize.
    await menuButton(page).click();
    await page.setViewportSize({ width: 1400, height: 900 });
    await until(page, () => document.getElementById('menu-button')?.getAttribute('aria-expanded') === 'false');
    assert.equal(await page.locator('#menu').isVisible(), false);

    // And a choice in the menu.
    await menuButton(page).click();
    await page.getByRole('button', { name: 'Mon avatar' }).click();
    await page.getByRole('dialog', { name: 'Mon avatar' }).waitFor();
    assert.equal(await menuButton(page).getAttribute('aria-expanded'), 'false');
    assert.equal(await page.locator('#menu').isVisible(), false);
  }, { sounds }));

test('a pad waits for the server; the others see it light up in the colour of who played it, twice when played twice, and the button of a shut soundboard flashes', () =>
  inRoom(browser, [{ name: 'Chef', admin: true }, { name: 'Bob' }, { name: 'Cléo', viewport: PHONE }], async (boss, bob, cleo) => {
    await walker(bob.page, 'Chef').waitFor({ state: 'attached' });
    await walker(cleo.page, 'Chef').waitFor({ state: 'attached' });
    // The admin holds a code: no wait of their own between two sounds.
    await openSoundboard(boss.page);
    await until(boss.page, (text) => document.getElementById('sound-wait')?.textContent === text, `${HINT} Avec ton code, pas d’attente entre deux sons.`);

    // While the server answers, every pad waits; then they are on again.
    /** @type {(value?: unknown) => void} */
    let answer = () => {};
    const held = new Promise((resolve) => (answer = resolve));
    await boss.page.route('**/api/queue', async (route) => {
      if (route.request().method() === 'POST') await held;
      await route.continue();
    });
    // On a phone the pad lights up behind its tab, and there is no button to flash.
    const onPhone = litPad(cleo.page, 'Tada').locator('.pad-who').waitFor({ state: 'attached' });
    // Bob's soundboard is shut: its button flashes a moment.
    const flashed = bob.page.locator('#pop-sound.flash').waitFor();
    await boss.page.getByRole('button', { name: label('Tada') }).click();
    await allPads(boss.page, true);
    await boss.page.waitForTimeout(300);
    assert.equal(await pad(boss.page, 'Bravo').isDisabled(), true);
    answer();
    await allPads(boss.page, false);
    await boss.page.unroute('**/api/queue');

    // On Bob's: the pad in Chef's colour, with his picture.
    const lit = pad(bob.page, 'Tada');
    await litPad(bob.page, 'Tada').locator('.pad-who').waitFor({ state: 'attached' });
    const colour = await lit.evaluate((node) => /** @type {HTMLElement} */ (node.querySelector('.pad-who')).style.color);
    assert.ok(colour);
    assert.equal(await lit.evaluate((node) => /** @type {HTMLElement} */ (node).style.getPropertyValue('--hit')), colour);
    assert.equal(await lit.getAttribute('class'), 'pad lit');
    // On his own page too; his soundboard is open: nothing to flash.
    await litPad(boss.page, 'Tada').locator('.pad-who').waitFor();
    assert.equal(await soundButton(boss.page).getAttribute('class'), 'expr-toggle');
    await onPhone;
    assert.equal(await soundButton(cleo.page).getAttribute('class'), 'expr-toggle');

    await flashed;
    assert.equal(await soundButton(bob.page).evaluate((node) => /** @type {HTMLElement} */ (node).style.getPropertyValue('--hit')), colour);
    await bob.page.locator('#pop-sound.flash').waitFor({ state: 'detached' });
    assert.equal(await soundButton(bob.page).getAttribute('class'), 'expr-toggle');
    // Two seconds later it is out, and the picture gone.
    await bob.page.locator('#pads > button.lit').waitFor({ state: 'detached' });
    assert.equal(await bob.page.locator('#pads .pad-who').count(), 0);

    // Bob opens his soundboard and plays one: he waits now, every pad resting, the shade and the count going down.
    await openSoundboard(bob.page);
    await bob.page.getByRole('button', { name: label('Corne') }).click();
    await litPad(bob.page, 'Corne').locator('.pad-who').waitFor();
    await hint(bob.page).getByText(/^Prochain son possible dans \d+ s\.$/).waitFor();
    await allPads(bob.page, true);
    assert.equal(await bob.page.locator('#pads').getAttribute('class'), 'pads resting');
    const seconds = async () => Number(/(\d+) s/.exec((await hint(bob.page).textContent()) ?? '')?.[1]);
    const rest = () => bob.page.locator('#pads').evaluate((node) => Number(/** @type {HTMLElement} */ (node).style.getPropertyValue('--rest')));
    const first = await seconds();
    const shade = await rest();
    assert.ok(first > 15 && first <= 20, String(first));
    assert.ok(shade > 0.8 && shade <= 1, String(shade));
    await until(bob.page, (first) => Number(/(\d+) s/.exec(document.getElementById('sound-wait')?.textContent ?? '')?.[1]) < first, first);
    assert.ok((await rest()) < shade);
    // A pad that rests does nothing.
    let posted = 0;
    bob.page.on('request', (request) => {
      if (request.method() === 'POST') posted += 1;
    });
    await pad(bob.page, 'Gong').click({ force: true });
    await bob.page.waitForTimeout(200);
    assert.equal(posted, 0);

    // A pad played twice in a row flashes twice, with one picture: the room's third and fourth sounds.
    await bob.page.evaluate((ding) => {
      const win = /** @type {any} */ (window);
      win.glows = 0;
      document.getElementById('pads')?.addEventListener('animationstart', (event) => {
        if (event.animationName === 'pad-glow' && /** @type {HTMLElement} */ (event.target).getAttribute('aria-label') === ding) win.glows += 1;
      });
    }, label('Ding'));
    await boss.page.getByRole('button', { name: label('Ding') }).click();
    await until(bob.page, () => /** @type {any} */ (window).glows === 1);
    await allPads(boss.page, false);
    await boss.page.getByRole('button', { name: label('Ding') }).click();
    await until(bob.page, () => /** @type {any} */ (window).glows === 2);
    assert.equal(await pad(bob.page, 'Ding').locator('.pad-who').count(), 1);
    assert.equal(await pad(bob.page, 'Ding').getAttribute('class'), 'pad lit');
    // His soundboard is open: nothing flashes.
    assert.equal(await soundButton(bob.page).getAttribute('class'), 'expr-toggle');
  }, { sounds }));

test('four sounds in a row fill the room: everyone waits, the admin too, with the room’s reason', () =>
  inRoom(browser, [{ name: 'Chef', admin: true }, { name: 'Bob' }], async (boss, bob) => {
    await walker(bob.page, 'Chef').waitFor({ state: 'attached' });
    await openSoundboard(boss.page);
    // Four sounds in a row, and the room has heard its fill: everyone waits, the admin too.
    for (const name of ['Bravo', 'Tada', 'Ding', 'Gong']) {
      await allPads(boss.page, false);
      await boss.page.getByRole('button', { name: label(name) }).click();
    }
    const busy = /^Assez de bruit pour l’instant : prochain son dans \d+ s\.$/;
    await hint(boss.page).getByText(busy).waitFor();
    await allPads(boss.page, true);
    await hint(bob.page).getByText(busy).waitFor({ state: 'attached' });
    await allPads(bob.page, true);
    assert.equal(await bob.page.locator('#pads').getAttribute('class'), 'pads resting');
  }, { sounds }));

test('a sound refused says why, and the pads wait as long as the server says', () =>
  inRoom(browser, [{ name: 'Bob' }], async ({ page, problems }) => {
    await openSoundboard(page);
    // The room filled up between two looks of this page.
    await page.route('**/api/queue', (route) =>
      route.request().method() === 'POST'
        ? route.fulfill({
            status: 429,
            contentType: 'application/json',
            body: JSON.stringify({
              error: 'room_busy',
              message: 'Assez de bruit pour l’instant : prochain son possible dans 12 s.',
              retryAfter: 12,
              wait: { seconds: 12, why: 'room' },
            }),
          })
        : route.continue(),
    );
    await page.getByRole('button', { name: label('Tada') }).click();
    await page.locator('#toast.error').getByText('Assez de bruit pour l’instant : prochain son possible dans 12 s.').waitFor();
    await hint(page).getByText(/^Assez de bruit pour l’instant : prochain son dans 1[12] s\.$/).waitFor();
    await allPads(page, true);
    // Nothing played: no pad lit.
    assert.equal(await page.locator('#pads > button.lit').count(), 0);
    expect(problems, 2, (problem) => /^HTTP 429: .*\/api\/queue$/.test(problem) || /status of 429/.test(problem));
  }, { sounds }));

test('in jail or as a guest, the pads are off and say why; out of it, on again', () =>
  inRoom(browser, [{ name: 'Chef', admin: true }, { name: 'Bob' }], async (boss, bob) => {
    await until(bob.page, (text) => document.getElementById('sound-wait')?.textContent === text, HINT);
    await allPads(bob.page, false);

    const window = await openAdmin(boss.page);
    const people = window.getByRole('list', { name: 'Personnes en ligne' });
    // A message of Bob's stirs the room: the admin's page sees him at once.
    await bob.page.getByRole('textbox', { name: 'Message pour toute la salle' }).fill('Salut');
    await bob.page.getByRole('textbox', { name: 'Message pour toute la salle' }).press('Enter');
    await people.getByRole('button', { name: 'Envoyer Bob en prison' }).click();
    await until(bob.page, () => document.getElementById('sound-wait')?.textContent === 'En prison, pas de son : la boîte attendra ta sortie.');
    await allPads(bob.page, true);
    // Not resting: there is no wait to show.
    assert.equal(await bob.page.locator('#pads').getAttribute('class'), 'pads');
    await people.getByRole('button', { name: 'Libérer Bob' }).click();
    await until(bob.page, (text) => document.getElementById('sound-wait')?.textContent === text, HINT);
    await allPads(bob.page, false);

    const tabs = window.getByRole('group', { name: 'Rubriques de l’admin' });
    await tabs.getByRole('button', { name: 'Accès' }).click();
    await window.getByRole('button', { name: /^Passer la salle sur invitation/ }).click();
    await boss.page.getByRole('dialog').getByRole('button', { name: 'Passer sur invitation' }).last().click();
    await until(bob.page, () => document.getElementById('sound-wait')?.textContent === 'En invité, tu entends la boîte sans en jouer : il faut ton lien personnel.');
    await allPads(bob.page, true);
    await window.getByRole('button', { name: /^Rouvrir la salle à tous/ }).click();
    await boss.page.getByRole('dialog').getByRole('button', { name: 'Rouvrir', exact: true }).last().click();
    await until(bob.page, (text) => document.getElementById('sound-wait')?.textContent === text, HINT);
    await allPads(bob.page, false);
  }, { sounds }));

test('the board is empty until the admin adds a sound, which joins everyone’s, changes name there, and leaves it', () =>
  inRoom(browser, [{ name: 'Chef', admin: true }, { name: 'Bob' }], async (boss, bob) => {
    await until(bob.page, (text) => document.getElementById('sound-wait')?.textContent === text, EMPTY);
    assert.equal(await pads(bob.page).count(), 0);
    const fetched = bob.page.waitForRequest((request) => new URL(request.url()).pathname === '/api/board');
    const window = await openAdmin(boss.page);
    await window.getByRole('group', { name: 'Rubriques de l’admin' }).getByRole('button', { name: 'Sons' }).click();
    await window.locator('input[type="file"]').setInputFiles({ name: 'pouet.wav', mimeType: 'audio/wav', buffer: wav() });
    await window.getByRole('button', { name: '▶ Écouter', disabled: false }).waitFor();
    await window.getByRole('textbox', { name: 'Emoji du son' }).fill('🎺');
    await window.getByRole('textbox', { name: 'Nom du son' }).fill('Pouet');
    await window.getByRole('button', { name: 'Ajouter' }).click();
    const added = window.getByRole('list', { name: 'Sons ajoutés' });
    await added.getByText('Pouet').waitFor();

    // The only one there; its file asked for with the page's code.
    const first = pads(bob.page).first();
    await first.waitFor({ state: 'attached' });
    assert.equal(await pads(bob.page).count(), 1);
    assert.equal(await hint(bob.page).textContent(), HINT);
    assert.equal(await first.getAttribute('aria-label'), label('Pouet'));
    assert.equal(await first.locator('.pad-emoji').textContent(), '🎺');
    assert.equal(await first.locator('.pad-label').textContent(), 'Pouet');
    const id = await first.getAttribute('data-sound');
    assert.match(id ?? '', /^b-/);
    assert.ok('x-access-code' in (await fetched).headers());

    // Renamed: the same pad says it.
    await added.getByRole('button', { name: 'Renommer « Pouet »' }).click();
    await added.getByRole('textbox', { name: 'Nom du son' }).fill('Pouic');
    await added.getByRole('textbox', { name: 'Nom du son' }).press('Enter');
    await added.getByText('Pouic').waitFor();
    // Bob's page sees it at its next look: asked for now, as when it comes back on screen.
    await bob.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await until(bob.page, () => document.querySelector('#pads > button .pad-label')?.textContent === 'Pouic');
    assert.equal(await first.getAttribute('aria-label'), label('Pouic'));
    assert.equal(await first.getAttribute('data-sound'), id);

    // Taken off: gone from everyone's board.
    await added.getByRole('button', { name: 'Retirer « Pouic »' }).click();
    await boss.page.getByRole('dialog').filter({ has: boss.page.getByRole('button', { name: 'Annuler' }) }).getByRole('button', { name: 'Retirer' }).click();
    await added.getByText('Pouic').waitFor({ state: 'detached' });
    await bob.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await until(bob.page, () => document.querySelectorAll('#pads > button').length === 0);
    assert.equal(await hint(bob.page).textContent(), EMPTY);
  }));

test('on a phone the soundboard is a card behind its tab, without a button; the options still open under theirs', () =>
  inRoom(browser, [{ name: 'Alice', viewport: PHONE }], async ({ page }) => {
    await pads(page).nth(LABELS.length - 1).waitFor({ state: 'attached' });
    assert.equal(await soundButton(page).isVisible(), false);
    assert.equal(await panel(page).isVisible(), false);
    await page.getByRole('group', { name: 'Affichage' }).getByRole('button', { name: 'Sons' }).click();
    await panel(page).waitFor();
    assert.equal(await panel(page).getAttribute('class'), 'card pane');
    const board = page.getByRole('group', { name: 'Boîte à sons' });
    assert.equal(await board.getByRole('button').count(), LABELS.length);
    assert.equal(await hint(page).textContent(), HINT);

    await board.getByRole('button', { name: label('Boing') }).click();
    await hint(page).getByText(/^Prochain son possible dans \d+ s\.$/).waitFor();
    await allPads(page, true);
    await litPad(page, 'Boing').locator('.pad-who').waitFor();

    await menuButton(page).click();
    assert.equal(await menuButton(page).getAttribute('aria-expanded'), 'true');
    const at = await placing(page, 'menu-button', 'menu');
    assert.equal(at.top, at.wantedTop);
    assert.equal(at.left, at.wantedLeft);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#menu').isVisible(), false);
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'menu-button');
  }, { sounds }));

test('a page that cannot reach the room loses its pads, and finds them again', () =>
  inRoom(browser, [{ name: 'Alice' }], async ({ page, problems }) => {
    await pads(page).nth(LABELS.length - 1).waitFor({ state: 'attached' });
    await page.route('**/api/queue?*', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"oops","message":"Le serveur a un souci."}' }));
    // The page looks again as it comes back on screen.
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await until(page, () => document.querySelectorAll('#pads > button').length === 0);
    await page.unroute('**/api/queue?*');
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await pads(page).nth(LABELS.length - 1).waitFor({ state: 'attached' });
    assert.equal(await hint(page).textContent(), HINT);
    expect(problems, 2, (problem) => /^HTTP 500: .*\/api\/queue\?/.test(problem) || /status of 500/.test(problem));
  }, { sounds }));

test('a sound of the board comes out at the volume of the music in this browser', () =>
  inRoom(browser, [{ name: 'Alice', admin: true }], async ({ page }) => {
    // The strongest sample among all that the page sends to the speakers.
    await page.addInitScript(() => {
      const all = /** @type {any} */ (window);
      all.strongest = 0;
      const connect = AudioNode.prototype.connect;
      AudioNode.prototype.connect = /** @type {any} */ (function (/** @type {any[]} */ ...to) {
        if (to[0] instanceof AudioDestinationNode) {
          const meter = this.context.createAnalyser();
          const samples = new Float32Array(meter.fftSize);
          Reflect.apply(connect, this, [meter]);
          setInterval(() => {
            meter.getFloatTimeDomainData(samples);
            for (const one of samples) all.strongest = Math.max(all.strongest, Math.abs(one));
          }, 10);
        }
        return Reflect.apply(connect, this, to);
      });
    });
    await page.reload();
    await page.locator('#listen').click();
    await page.getByRole('group', { name: 'Volume' }).waitFor();

    /** Plays the sound named `name` with the music at `percent`: the strongest sample that came out. */
    const heardAt = async (percent, name) => {
      await page.locator('#volume-slider').fill(String(percent));
      if ((await soundButton(page).getAttribute('aria-expanded')) !== 'true') await openSoundboard(page);
      // The volume has slid to where it goes.
      await page.waitForTimeout(300);
      await page.evaluate(() => {
        /** @type {any} */ (window).strongest = 0;
      });
      await pad(page, name).click();
      await page.waitForTimeout(900);
      return page.evaluate(() => /** @type {any} */ (window).strongest);
    };
    const loud = await heardAt(100, 'Bravo');
    assert.ok(loud > 0.5 && loud <= 0.8, `at 100 %: ${loud}`);
    const low = await heardAt(20, 'Tada');
    assert.ok(Math.abs(low / loud - 0.2) < 0.04, `at 20 %: ${low}, for ${loud} at 100 %`);
    assert.ok((await heardAt(0, 'Corne')) < 0.001);
  }, { sounds }));
