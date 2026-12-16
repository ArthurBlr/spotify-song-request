// @ts-check
// The frame of the page, around its cards: the screens of the setup and of the
// access code, the tabs of a phone, the two sides of three columns and their
// folds, the dock of the chat, the banners of jail and of the guests, the count
// of who is there, and the buttons of the top bar that come and go.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { DESKTOP, giveName, inRoom, launchBrowser, startRoom, until, walker } from './harness.js';

let browser;
before(async () => {
  browser = await launchBrowser();
});
after(() => browser?.close());

/** @typedef {import('playwright-core').Page} Page */

const PHONE = { width: 390, height: 844 };
// Two columns and the chat in a dock: neither a phone nor three columns.
const MIDDLE = { width: 1024, height: 768 };
// Wide enough for the open dock beside the page.
const ROOMY = { width: 1800, height: 1000 };

const focused = (/** @type {Page} */ page) => page.evaluate(() => document.activeElement?.id ?? '');
const mainView = (/** @type {Page} */ page) => page.evaluate(() => /** @type {HTMLElement} */ (document.getElementById('view-main')).dataset);
const hidden = (/** @type {Page} */ page, id) => page.evaluate((id) => /** @type {HTMLElement} */ (document.getElementById(id)).hidden, id);
const pressed = (/** @type {Page} */ page, selector) =>
  page.evaluate((selector) => [...document.querySelectorAll(selector)].map((node) => node.getAttribute('aria-pressed')), selector);
const toast = (/** @type {Page} */ page, text) => page.locator('#toast').getByText(text, { exact: true });

/** The buttons of the top bar that only the room offers. */
const ROOM_BUTTONS = ['scene-button', 'map-button', 'games-button'];

/**
 * Opens `room` in a browser context of its own, without waiting for anything:
 * the page may stop at a screen before the room. `route`, when given, answers
 * every look at the room. Returns { page, context, problems },
 * `problems` being the errors of the page.
 * @param {any} room
 * @param {{ viewport?: { width: number, height: number }, url?: string, touch?: boolean, route?: ((route: import('playwright-core').Route) => any) | null }} [options]
 */
async function open(room, { viewport = DESKTOP, url = room.origin, touch = false, route = null } = {}) {
  const context = await browser.newContext({
    viewport,
    locale: 'fr-FR',
    serviceWorkers: 'block',
    ...(touch && { hasTouch: true, isMobile: true }),
  });
  context.setDefaultTimeout(10_000);
  await context.route(
    (url) => url.origin !== room.origin,
    (route) => route.abort('blockedbyclient'),
  );
  // `route` answers in the server's place for the room.
  if (route) await context.route(/\/api\/queue/, route);
  const page = await context.newPage();
  const problems = [];
  page.on('pageerror', (err) => problems.push(`page error: ${err.message}`));
  await page.goto(url);
  return { page, context, problems };
}

/** Opens Options › Admin: the window. */
async function openAdmin(/** @type {Page} */ page) {
  await page.getByRole('button', { name: 'Options' }).click();
  await page.getByRole('button', { name: 'Admin' }).click();
  const window = page.getByRole('dialog', { name: 'Admin' });
  await window.waitFor();
  return window;
}

test('a room left unfinished shows what its settings miss, and the top bar offers nothing of the room', async () => {
  const room = await startRoom();
  // A server that has started without them would answer so: local-server.js does not get that far.
  const { page, context, problems } = await open(room, {
    route: (route) =>
      route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'not_configured', message: 'L’installation n’est pas terminée.', missing: ['LAVALINK_URL', 'LAVALINK_PASSWORD'] }),
      }),
  });
  try {
    const setup = page.locator('#view-setup');
    await setup.getByRole('heading', { name: 'Installation à terminer' }).waitFor();
    // The markup, without the comments a part may leave as its marks.
    assert.equal(
      (await setup.locator('#setup-body').innerHTML()).replaceAll('<!---->', ''),
      '<p>Il manque des variables d’environnement :</p><ul><li><code>LAVALINK_URL</code></li><li><code>LAVALINK_PASSWORD</code></li></ul><p>Ajoute-les dans les réglages de la page, puis relance-la.</p>',
    );
    for (const id of ['view-code', 'view-main', 'present', ...ROOM_BUTTONS]) assert.equal(await hidden(page, id), true, id);
    // The options stay: what they hold is of this browser.
    await page.getByRole('button', { name: 'Options' }).waitFor();
    assert.deepEqual(problems, []);
  } finally {
    await context.close();
    await room.stop();
  }
});

test('a room with a code asks for it: the field has the keyboard, a wrong one is said, the right one lets in and is kept', async () => {
  const room = await startRoom({ ACCESS_CODE: 'sésame ouvre-toi' });
  const { page, context, problems } = await open(room);
  try {
    const code = page.locator('#view-code');
    await code.waitFor();
    assert.equal(await focused(page), 'code-input');
    for (const id of ['view-setup', 'view-main', 'code-error', 'present', ...ROOM_BUTTONS]) assert.equal(await hidden(page, id), true, id);

    // A wrong one, sent with the button: said, and the keyboard is left where it is.
    const field = page.getByLabel('Code d’accès');
    await field.fill('mauvais');
    await page.getByRole('button', { name: 'Entrer' }).click();
    await page.getByText('Ce code n’est pas le bon.').waitFor();
    assert.equal(await page.evaluate(() => localStorage.getItem('sr_code')), 'mauvais');
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Entrer');
    assert.equal(await code.isVisible(), true);

    // An empty field sends nothing.
    await field.fill('');
    await field.press('Enter');
    assert.equal(await page.evaluate(() => localStorage.getItem('sr_code')), 'mauvais');

    // Around the right one, spaces do not count.
    await field.fill('  sésame ouvre-toi ');
    await field.press('Enter');
    await giveName(page, 'Alice');
    await walker(page, 'Alice').waitFor({ state: 'attached' });
    assert.equal(await code.isHidden(), true);
    assert.equal(await page.locator('#view-main').isVisible(), true);
    for (const id of ROOM_BUTTONS) assert.equal(await hidden(page, id), false, id);
    assert.equal(await page.evaluate(() => localStorage.getItem('sr_code')), 'sésame ouvre-toi');

    // Kept in this browser: the next visit goes straight in.
    await page.reload();
    await page.locator('#crowd .walker.you').waitFor({ state: 'attached' });
    assert.equal(await code.isHidden(), true);
    assert.deepEqual(problems, []);
  } finally {
    await context.close();
    await room.stop();
  }
});

test('a code kept that is no longer right brings back the screen of the code, with its error, and scenery mode stays away', async () => {
  const room = await startRoom({ ACCESS_CODE: 'premier' });
  const { page, context } = await open(room, { url: `${room.origin}/?code=premier` });
  try {
    await giveName(page, 'Alice');
    await page.getByRole('button', { name: 'Mode décor' }).click();
    await until(page, () => document.documentElement.dataset.scene === 'on');
    // Another code in this browser, as if the room had changed its own: the next visit is refused.
    await page.evaluate(() => localStorage.setItem('sr_code', 'autre'));
    await page.reload();
    await page.locator('#view-code').waitFor();
    assert.equal(await page.locator('#code-error').isVisible(), true);
    assert.equal(await focused(page), 'code-input');
    assert.equal(await page.evaluate(() => document.documentElement.dataset.scene), 'off');
    for (const id of ROOM_BUTTONS) assert.equal(await hidden(page, id), true, id);
  } finally {
    await context.close();
    await room.stop();
  }
});

test('on a phone, tabs show one card at a time; the chat’s tab does not open the keyboard', async () => {
  const room = await startRoom();
  const { page, context, problems } = await open(room, { viewport: PHONE, touch: true });
  try {
    await giveName(page, 'Alice');
    const tabs = page.getByRole('group', { name: 'Affichage' });
    await tabs.waitFor();
    const panes = () => page.evaluate(() => /** @type {HTMLElement} */ (document.getElementById('panes')).dataset.tab);
    const shown = () =>
      page.evaluate(() => ['pane-search', 'pane-queue', 'pane-sounds', 'pane-chat'].filter((id) => document.getElementById(id)?.checkVisibility()));
    assert.equal(await panes(), 'search');
    assert.deepEqual(await pressed(page, '.tabs button'), ['true', 'false', 'false', 'false']);
    assert.deepEqual(await shown(), ['pane-search']);

    for (const [name, tab, pane, presses] of [
      ['File d’attente', 'queue', 'pane-queue', ['false', 'true', 'false', 'false']],
      ['Sons', 'sounds', 'pane-sounds', ['false', 'false', 'true', 'false']],
      ['Chat', 'chat', 'pane-chat', ['false', 'false', 'false', 'true']],
      ['Ajouter un titre ou une playlist', 'search', 'pane-search', ['true', 'false', 'false', 'false']],
    ]) {
      await tabs.getByRole('button', { name, exact: true }).tap();
      assert.equal(await panes(), tab);
      assert.deepEqual(await pressed(page, '.tabs button'), presses);
      assert.deepEqual(await shown(), [pane]);
      assert.notEqual(await focused(page), 'chat-input');
    }
    // The tabs of the sides are a wide screen’s: hidden here.
    assert.equal(await page.locator('.left-tabs').first().isVisible(), false);
    assert.deepEqual(problems, []);
  } finally {
    await context.close();
    await room.stop();
  }
});

test('three columns: each side shows one of its two cards, the chat’s field takes the keyboard, and the tabs say which', () =>
  inRoom(browser, [{ name: 'Alice' }], async ({ page }) => {
    assert.equal((await mainView(page)).left, 'search');
    assert.equal((await mainView(page)).right, 'chat');
    assert.equal(await page.locator('.tabs').isVisible(), false);
    assert.deepEqual(await pressed(page, '.left-tabs button'), ['true', 'false', 'false', 'true']);
    assert.deepEqual(await pressed(page, '.right-tabs button'), ['true', 'false', 'false', 'true']);

    const left = page.getByRole('group', { name: 'Ajouter ou file d’attente' }).filter({ visible: true });
    await left.getByRole('button', { name: /^File d’attente/ }).click();
    assert.equal((await mainView(page)).left, 'queue');
    assert.deepEqual(await pressed(page, '.left-tabs button'), ['false', 'true', 'false', 'true']);
    assert.equal(await page.locator('#pane-queue').isVisible(), true);
    assert.equal(await page.locator('#pane-search').isVisible(), false);
    await left.getByRole('button', { name: 'Ajouter' }).click();
    assert.equal((await mainView(page)).left, 'search');
    assert.equal(await page.locator('#pane-search').isVisible(), true);

    const right = page.getByRole('group', { name: 'Chat ou paroles' }).filter({ visible: true });
    await right.getByRole('button', { name: 'Paroles' }).click();
    assert.equal((await mainView(page)).right, 'lyrics');
    assert.deepEqual(await pressed(page, '.right-tabs button'), ['false', 'true', 'false', 'true']);
    assert.equal(await page.locator('#pane-chat').isVisible(), false);
    await right.getByRole('button', { name: 'Chat' }).click();
    assert.equal((await mainView(page)).right, 'chat');
    assert.equal(await page.locator('#pane-chat').isVisible(), true);
    // A mouse: the field has the keyboard.
    assert.equal(await focused(page), 'chat-input');
  }));

test('three columns: a side folds to its edge, out of reach, kept so in this browser; unfolded, the chat is read', () =>
  inRoom(browser, [{ name: 'Alice' }, { name: 'Bob' }], async (alice, bob) => {
    const { page } = bob;
    await walker(page, 'Alice').waitFor({ state: 'attached' });
    const inert = (ids) => page.evaluate((ids) => ids.map((id) => /** @type {HTMLElement} */ (document.getElementById(id)).inert), ids);

    const foldLeft = page.locator('#fold-left');
    assert.equal(await foldLeft.getAttribute('aria-expanded'), 'true');
    await page.getByRole('button', { name: 'Replier la colonne de gauche' }).click();
    assert.equal((await mainView(page)).foldLeft, '');
    assert.equal(await foldLeft.getAttribute('aria-expanded'), 'false');
    assert.equal(await foldLeft.getAttribute('aria-label'), 'Déplier la colonne de gauche');
    assert.deepEqual(await inert(['pane-search', 'pane-queue', 'pane-chat', 'pane-lyrics']), [true, true, false, false]);
    assert.equal(await page.evaluate(() => localStorage.getItem('sr_fold_left')), '1');

    // The right one, while the chat is on it: what Alice writes meanwhile is counted.
    await page.getByRole('button', { name: 'Replier la colonne de droite' }).click();
    assert.deepEqual(await inert(['pane-search', 'pane-queue', 'pane-chat', 'pane-lyrics']), [true, true, true, true]);
    assert.equal(await page.evaluate(() => localStorage.getItem('sr_fold_right')), '1');
    const field = alice.page.getByRole('textbox', { name: 'Message pour toute la salle' });
    await field.fill('Coucou');
    await field.press('Enter');
    await page.locator('#chat-list > li').filter({ hasText: 'Coucou' }).waitFor({ state: 'attached' });
    assert.equal(await page.locator('#chat-tab-count').textContent(), '1');
    assert.equal(await hidden(page, 'chat-tab-count'), false);

    // Kept for the next visit.
    await page.reload();
    await page.locator('#crowd .walker.you').waitFor({ state: 'attached' });
    assert.equal((await mainView(page)).foldLeft, '');
    assert.equal((await mainView(page)).foldRight, '');
    assert.equal(await page.locator('#fold-right').getAttribute('aria-label'), 'Déplier la colonne de droite');
    assert.deepEqual(await inert(['pane-search', 'pane-queue', 'pane-chat', 'pane-lyrics']), [true, true, true, true]);

    // Narrower than three columns, nothing folds: the cards are in reach again, and back to it as they were.
    await page.setViewportSize(MIDDLE);
    await until(page, () => !document.getElementById('pane-search')?.inert);
    assert.deepEqual(await inert(['pane-search', 'pane-queue', 'pane-chat', 'pane-lyrics']), [false, false, false, false]);
    assert.equal((await mainView(page)).foldLeft, '');
    await page.setViewportSize(DESKTOP);
    await until(page, () => Boolean(document.getElementById('pane-search')?.inert));

    // Unfolded: the cards come back, and the chat on its side is read.
    await field.fill('Encore');
    await field.press('Enter');
    await page.locator('#chat-list > li').filter({ hasText: 'Encore' }).waitFor({ state: 'attached' });
    assert.equal(await page.locator('#chat-tab-count').textContent(), '1');
    await page.getByRole('button', { name: 'Déplier la colonne de droite' }).click();
    assert.equal('foldRight' in (await mainView(page)), false);
    assert.equal(await page.locator('#fold-right').getAttribute('aria-expanded'), 'true');
    assert.equal(await hidden(page, 'chat-tab-count'), true);
    assert.deepEqual(await inert(['pane-search', 'pane-queue', 'pane-chat', 'pane-lyrics']), [true, true, false, false]);
    assert.equal(await page.evaluate(() => localStorage.getItem('sr_fold_right')), '0');
    await page.getByRole('button', { name: 'Déplier la colonne de gauche' }).click();
    assert.deepEqual(await inert(['pane-search', 'pane-queue', 'pane-chat', 'pane-lyrics']), [false, false, false, false]);
  }));

test('the dock of the chat opens by itself where the screen has room for it, until this browser chooses', async () => {
  const room = await startRoom();
  try {
    for (const [viewport, stored, opened] of /** @type {const} */ ([
      [ROOMY, null, true],
      [MIDDLE, null, false],
      [MIDDLE, 'open', true],
      [ROOMY, 'closed', false],
    ])) {
      const { page, context, problems } = await open(room, { viewport });
      try {
        if (stored) {
          await page.evaluate((stored) => localStorage.setItem('sr_chat', stored), stored);
          await page.reload();
        }
        await giveName(page, 'Alice');
        const label = `${viewport.width}px, ${stored}`;
        assert.equal((await mainView(page)).chat, opened ? 'open' : undefined, label);
        assert.equal(await page.locator('#chat-chip').getAttribute('aria-expanded'), String(opened), label);
        // Nothing is kept until a choice is made.
        assert.equal(await page.evaluate(() => localStorage.getItem('sr_chat')), stored, label);
        if (viewport === MIDDLE) assert.equal(await page.locator('#pane-chat').isVisible(), opened, label);
        assert.deepEqual(problems, []);
      } finally {
        await context.close();
      }
    }
  } finally {
    await room.stop();
  }
});

test('the count of who is there says the people and the guests; a guest and a prisoner each get their banner', () =>
  // Bob first: the admin finds him there.
  inRoom(browser, [{ name: 'Bob' }, { name: 'Chef', admin: true }], async (bob, boss) => {
    await walker(boss.page, 'Bob').waitFor({ state: 'attached' });
    const present = boss.page.locator('#present');
    await until(boss.page, () => document.getElementById('present-count')?.textContent === '2');
    assert.equal(await boss.page.locator('#present-label').textContent(), '2 personnes en ligne');
    assert.equal(await present.getAttribute('title'), '2 personnes en ligne');
    assert.equal(await present.isVisible(), true);
    for (const id of ['jail-banner', 'guest-banner']) assert.equal(await hidden(bob.page, id), true, id);

    // In jail: a banner says for how long, and the page touches nothing.
    const window = await openAdmin(boss.page);
    await window.getByRole('group', { name: 'Rubriques de l’admin' }).getByRole('button', { name: 'Salle' }).click();
    await window.getByRole('button', { name: 'Envoyer Bob en prison' }).click();
    await window.getByRole('button', { name: 'Libérer Bob' }).waitFor();
    const jail = bob.page.locator('#jail-banner');
    await jail.waitFor();
    assert.match(/** @type {string} */ (await jail.textContent()), /^🚔 Les autres t’ont envoyé en prison : encore \d+ min\. Tu vois tout, tu ne touches à rien\.$/);
    assert.equal(await jail.getAttribute('role'), 'status');
    assert.equal(await bob.page.evaluate(() => document.body.classList.contains('in-jail')), true);
    await window.getByRole('button', { name: 'Libérer Bob' }).click();
    await jail.waitFor({ state: 'hidden' });
    assert.equal(await bob.page.evaluate(() => document.body.classList.contains('in-jail')), false);

    // On invitation, Bob has no link: a guest, counted apart.
    await window.getByRole('group', { name: 'Rubriques de l’admin' }).getByRole('button', { name: 'Accès' }).click();
    await window.getByRole('button', { name: /^Passer la salle sur invitation/ }).click();
    await boss.page.getByRole('dialog').getByRole('button', { name: 'Passer sur invitation' }).click();
    await window.getByRole('button', { name: /^Rouvrir la salle à tous/ }).waitFor();
    await window.getByRole('button', { name: 'Fermer l’admin' }).click();
    await bob.page.reload();
    const banner = bob.page.locator('#guest-banner');
    await banner.getByText('Tu regardes en invité : demande ton lien personnel à l’admin pour participer.').waitFor();
    assert.equal(await banner.getAttribute('role'), 'status');
    assert.equal(await bob.page.evaluate(() => document.body.classList.contains('guest')), true);
    assert.equal(await bob.page.getByRole('button', { name: 'J’ai mon lien' }).isVisible(), true);

    // Someone arriving does not stir the stream of events: the admin's page counts the guest at its next poll.
    await boss.page.waitForFunction(() => document.getElementById('present-count')?.textContent === '1 + 1', null, { timeout: 20_000 });
    assert.equal(await boss.page.locator('#present-label').textContent(), '1 personne en ligne + 1 invité');
    assert.equal(
      await present.getAttribute('title'),
      '1 personne en ligne + 1 invité. Les invités regardent et écoutent, sans lien personnel : ils ne peuvent rien faire.',
    );
  }));

test('the browsers that offer to install the page get a button in the options, which goes once the page is installed', () =>
  inRoom(browser, [{ name: 'Alice' }], async ({ page }) => {
    const install = page.locator('#install-button');
    assert.equal(await hidden(page, 'install-button'), true);
    // What Chromium sends when it would install the page: the page keeps it for its button.
    const offer = () =>
      page.evaluate(() => {
        const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
          prompt: () => {
            window.prompted = (window.prompted ?? 0) + 1;
          },
          userChoice: Promise.resolve({ outcome: 'accepted' }),
        });
        window.dispatchEvent(event);
        return event.defaultPrevented;
      });
    assert.equal(await offer(), true);
    await page.getByRole('button', { name: 'Options' }).click();
    await page.getByRole('button', { name: 'Installer l’app' }).click();
    assert.equal(await page.evaluate(() => window.prompted), 1);
    // Once the browser has asked, the offer is spent.
    await until(page, () => document.getElementById('install-button')?.hidden);
    await page.getByRole('button', { name: 'Options' }).click();
    assert.equal(await install.isHidden(), true);
    await page.keyboard.press('Escape');

    // Installed from the browser's own menu: the button goes, and the page says where it is now.
    assert.equal(await offer(), true);
    assert.equal(await hidden(page, 'install-button'), false);
    await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
    await toast(page, 'Song request est installée : elle s’ouvre depuis ton écran d’accueil.').waitFor();
    assert.equal(await hidden(page, 'install-button'), true);
  }));

test('the admin’s button shows in the options of the admin only', () =>
  inRoom(browser, [{ name: 'Chef', admin: true }, { name: 'Bob' }], async (boss, bob) => {
    await until(boss.page, () => !document.getElementById('admin-button')?.hidden);
    assert.equal(await boss.page.locator('#admin-button').getAttribute('aria-haspopup'), 'dialog');
    assert.equal(await hidden(bob.page, 'admin-button'), true);
    for (const id of ROOM_BUTTONS) assert.equal(await hidden(bob.page, id), false, id);
  }));
