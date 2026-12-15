// @ts-check
// The small dialogs of the page: the name asked on a first visit, the personal
// link pasted where it cannot be opened (the installed app, a guest), and the
// question asked before what cannot be undone. What has the keyboard when each
// opens, what closes it and what does not, and the errors said in place.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { inRoom, launchBrowser, queueList, request, startRoom, until, visit, walker } from './harness.js';

let browser;
before(async () => {
  browser = await launchBrowser();
});
after(() => browser?.close());

const PHONE = { width: 390, height: 844 };

const welcome = (page) => page.getByRole('dialog', { name: 'Bienvenue dans la salle' });
const linkWindow = (page) => page.getByRole('dialog', { name: 'Ton lien personnel' });
const toast = (page, text) => page.locator('#toast').getByText(text, { exact: true });
const focused = (page) => page.evaluate(() => document.activeElement?.id ?? '');

/** Opens Options › Admin: the window. */
async function openAdmin(page) {
  await page.getByRole('button', { name: 'Options' }).click();
  await page.getByRole('button', { name: 'Admin' }).click();
  const window = page.getByRole('dialog', { name: 'Admin' });
  await window.waitFor();
  return window;
}

/** The admin gives `name` a personal link, and closes everything again. Returns the link. */
async function giveLink(page, name) {
  const window = await openAdmin(page);
  await window.getByRole('group', { name: 'Rubriques de l’admin' }).getByRole('button', { name: 'Accès' }).click();
  await window.getByRole('button', { name: '👥 Accès et activité' }).click();
  const people = page.getByRole('dialog', { name: 'Accès et activité' });
  await people.getByRole('textbox', { name: 'Prénom de la personne' }).fill(name);
  await people.getByRole('button', { name: 'Ajouter', exact: true }).click();
  const link = await people.locator('.people-fresh').getByRole('textbox', { name: `Lien personnel de ${name}` }).inputValue();
  await people.getByRole('button', { name: 'Fermer', exact: true }).click();
  await window.getByRole('button', { name: 'Fermer l’admin' }).click();
  return link;
}

/** The admin puts the room on invitation. */
async function inviteOnly(page) {
  const window = await openAdmin(page);
  await window.getByRole('group', { name: 'Rubriques de l’admin' }).getByRole('button', { name: 'Accès' }).click();
  await window.getByRole('button', { name: /^Passer la salle sur invitation/ }).click();
  await page.getByRole('dialog', { name: 'Passer sur invitation' }).getByRole('button', { name: 'Passer sur invitation' }).click();
  await window.getByRole('button', { name: /^Rouvrir la salle à tous/ }).waitFor();
  await window.getByRole('button', { name: 'Fermer l’admin' }).click();
}

/** Pastes `text` in the dialog of the personal link, opened from `opener`, and sends it. */
async function paste(page, opener, text) {
  await opener.click();
  await linkWindow(page).waitFor();
  await linkWindow(page).getByRole('textbox', { name: 'Ton lien' }).fill(text);
  await linkWindow(page).getByRole('button', { name: 'Valider' }).click();
}

/** Opens Options, and gives back the button of the personal link in it. */
async function optionsLink(page) {
  await page.getByRole('button', { name: 'Options' }).click();
  return page.locator('#link-button');
}

test('a first visitor is asked for a name before anything else, and the window does not go without one', () =>
  inRoom(browser, [{}], async ({ page }) => {
    const dialog = welcome(page);
    await dialog.waitFor();
    const field = dialog.getByRole('textbox', { name: 'Ton pseudo' });
    // The field has the keyboard; the lead says what the name is for, and their character is shown.
    await until(page, () => document.activeElement?.id === 'name-input');
    assert.equal(await dialog.getAttribute('aria-describedby'), 'name-lead');
    assert.equal(
      await page.locator('#name-lead').textContent(),
      'Choisis un pseudo : il s’affiche au-dessus de ton personnage, dans la file et dans le chat.',
    );
    assert.equal(await field.getAttribute('aria-describedby'), 'name-error');
    assert.equal(await dialog.locator('#name-preview .mini').count(), 1);
    assert.equal(await dialog.getByLabel('Écouter la radio dans ce navigateur').isChecked(), true);

    // Neither Escape nor a click beside it closes it.
    await page.keyboard.press('Escape');
    await page.mouse.click(5, 5);
    await page.waitForTimeout(300);
    assert.equal(await dialog.isVisible(), true);

    // Spaces are no name: said in place, and the field has the keyboard again.
    await field.fill('   ');
    await dialog.getByRole('button', { name: 'C’est parti' }).click();
    const error = dialog.getByRole('alert');
    await error.getByText('Il faut un pseudo d’au moins un caractère (pas seulement des espaces).').waitFor();
    assert.equal(await field.getAttribute('aria-invalid'), 'true');
    assert.equal(await focused(page), 'name-input');
    assert.equal(await dialog.isVisible(), true);

    // Closed all the same, it comes back, the error gone.
    await page.evaluate(() => /** @type {HTMLDialogElement} */ (document.getElementById('name-dialog')).close());
    await until(page, () => /** @type {HTMLDialogElement} */ (document.getElementById('name-dialog')).open);
    assert.equal(await page.locator('#name-error').isHidden(), true);
    assert.equal(await field.getAttribute('aria-invalid'), null);
    assert.equal(await focused(page), 'name-input');

    // A name: the window goes, the character wears it, and on a computer the search is next.
    await field.fill('  Alice  ');
    await dialog.getByLabel('Écouter la radio dans ce navigateur').uncheck();
    await dialog.getByRole('button', { name: 'C’est parti' }).click();
    await dialog.waitFor({ state: 'hidden' });
    await walker(page, 'Alice').waitFor({ state: 'attached' });
    assert.equal(await focused(page), 'q');
    assert.equal(await page.getByRole('button', { name: 'Écouter la musique dans ce navigateur' }).count(), 1);
    await page.waitForTimeout(300);
    assert.equal(await dialog.isVisible(), false);

    // Kept by this browser: not asked again.
    await page.reload();
    await page.locator('#crowd .walker.you').waitFor({ state: 'attached' });
    await walker(page, 'Alice').waitFor({ state: 'attached' });
    await page.waitForTimeout(500);
    assert.equal(await dialog.isVisible(), false);
  }));

test('the choice to listen goes with the name, and is not offered to whoever listens already', () =>
  inRoom(browser, [{}, {}], async (lea, max) => {
    // Ticked, as it comes: the radio plays in this browser once the name is given.
    await welcome(lea.page).getByRole('textbox', { name: 'Ton pseudo' }).fill('Léa');
    await welcome(lea.page).getByRole('button', { name: 'C’est parti' }).click();
    await welcome(lea.page).waitFor({ state: 'hidden' });
    await lea.page.getByRole('button', { name: 'Couper la musique dans ce navigateur' }).waitFor();

    // Max listens before he has a name: the window, when it comes back, has nothing to offer.
    await welcome(max.page).waitFor();
    await max.page.evaluate(() => {
      const dialog = /** @type {HTMLDialogElement} */ (document.getElementById('name-dialog'));
      const hold = (/** @type {Event} */ event) => event.stopImmediatePropagation();
      dialog.addEventListener('close', hold, { capture: true, once: true });
      dialog.close();
    });
    await welcome(max.page).waitFor({ state: 'hidden' });
    await max.page.getByRole('button', { name: 'Écouter la musique dans ce navigateur' }).click();
    await max.page.getByRole('button', { name: 'Couper la musique dans ce navigateur' }).waitFor();
    await max.page.getByRole('textbox', { name: 'Message pour toute la salle' }).fill('Salut');
    await max.page.getByRole('textbox', { name: 'Message pour toute la salle' }).press('Enter');
    await welcome(max.page).waitFor();
    assert.equal(await max.page.locator('#name-listen-row').isHidden(), true);
    await welcome(max.page).getByRole('textbox', { name: 'Ton pseudo' }).fill('Max');
    await welcome(max.page).getByRole('button', { name: 'C’est parti' }).click();
    await welcome(max.page).waitFor({ state: 'hidden' });
    // Still on: the box, ticked but hidden, did not turn it off.
    await max.page.getByRole('button', { name: 'Couper la musique dans ce navigateur' }).waitFor();
    await walker(max.page, 'Max').waitFor({ state: 'attached' });
  }));

test('someone who came with their personal link is offered the first name the admin gave them', () =>
  inRoom(browser, [{ name: 'Chef', admin: true }], async (boss) => {
    const link = await giveLink(boss.page, 'Zoé');
    const zoe = await visit(browser, { origin: new URL(boss.page.url()).origin });
    try {
      await zoe.page.goto(link);
      const dialog = welcome(zoe.page);
      await dialog.waitFor();
      await zoe.page.locator('#crowd .walker.you').waitFor({ state: 'attached' });
      assert.equal(
        await zoe.page.locator('#name-lead').textContent(),
        'L’admin a noté ton prénom, Zoé. Garde-le comme pseudo ou choisis-en un autre : il s’affiche au-dessus de ton personnage, dans la file et dans le chat.',
      );
      // In the field, chosen as a whole: typing replaces it.
      const field = dialog.getByRole('textbox', { name: 'Ton pseudo' });
      assert.equal(await field.inputValue(), 'Zoé');
      assert.equal(await focused(zoe.page), 'name-input');
      assert.deepEqual(
        await field.evaluate((input) => [/** @type {HTMLInputElement} */ (input).selectionStart, /** @type {HTMLInputElement} */ (input).selectionEnd]),
        [0, 3],
      );
      await dialog.getByLabel('Écouter la radio dans ce navigateur').uncheck();
      await dialog.getByRole('button', { name: 'C’est parti' }).click();
      await dialog.waitFor({ state: 'hidden' });
      await walker(zoe.page, 'Zoé').waitFor({ state: 'attached' });
      assert.deepEqual(zoe.problems, []);
    } finally {
      await zoe.context.close();
    }
  }));

test('on a phone the name is asked the same way, and the keyboard does not jump to the search after it', async () => {
  const room = await startRoom();
  // A phone for real: a finger, no mouse.
  const context = await browser.newContext({ viewport: PHONE, hasTouch: true, isMobile: true, locale: 'fr-FR', serviceWorkers: 'block' });
  try {
    const page = await context.newPage();
    const problems = [];
    page.on('pageerror', (err) => problems.push(`page error: ${err.message}`));
    await page.goto(room.origin);
    const dialog = welcome(page);
    await dialog.waitFor();
    await until(page, () => document.activeElement?.id === 'name-input');
    const box = await dialog.boundingBox();
    assert.ok(box && box.x >= 0 && box.x + box.width <= PHONE.width, `inside the screen: ${JSON.stringify(box)}`);
    await dialog.getByRole('textbox', { name: 'Ton pseudo' }).fill('Nina');
    await dialog.getByLabel('Écouter la radio dans ce navigateur').uncheck();
    await dialog.getByRole('button', { name: 'C’est parti' }).tap();
    await dialog.waitFor({ state: 'hidden' });
    await walker(page, 'Nina').waitFor({ state: 'attached' });
    assert.notEqual(await focused(page), 'q');
    assert.deepEqual(problems, []);
  } finally {
    await context.close();
    await room.stop();
  }
});

test('a guest pastes their personal link: what is not one is said in place, a wrong one in a toast, theirs lets them in', () =>
  inRoom(browser, [{ name: 'Chef', admin: true }, { name: 'Bob' }], async (boss, bob) => {
    const link = await giveLink(boss.page, 'Robert');
    await inviteOnly(boss.page);
    const page = bob.page;
    const banner = page.locator('#guest-banner');
    await banner.getByText('Tu regardes en invité : demande ton lien personnel à l’admin pour participer.').waitFor();
    const here = page.getByRole('button', { name: 'J’ai mon lien' });
    assert.equal(await here.getAttribute('aria-haspopup'), 'dialog');

    // Opened from the banner: the field has the keyboard, and Escape closes it.
    await here.click();
    const dialog = linkWindow(page);
    await dialog.waitFor();
    assert.equal(await dialog.getAttribute('aria-describedby'), 'link-lead');
    assert.equal(
      await page.locator('#link-lead').textContent(),
      'Colle ici le lien que l’admin t’a donné : cette app te reconnaîtra ensuite toute seule.',
    );
    const field = dialog.getByRole('textbox', { name: 'Ton lien' });
    assert.equal(await field.getAttribute('aria-describedby'), 'link-error');
    assert.equal(await focused(page), 'link-input');
    await page.mouse.click(5, 5);
    await page.waitForTimeout(300);
    assert.equal(await dialog.isVisible(), true);
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });

    // From the options too. What is not a link is said in place.
    const fromMenu = await optionsLink(page);
    assert.equal(await fromMenu.isVisible(), true);
    await fromMenu.click();
    await dialog.waitFor();
    await field.fill('mon lien stp');
    await dialog.getByRole('button', { name: 'Valider' }).click();
    await dialog
      .getByRole('alert')
      .getByText('Ce n’est pas un lien personnel : il finit par ?k= suivi de cinq groupes de quatre caractères.')
      .waitFor();
    assert.equal(await field.getAttribute('aria-invalid'), 'true');
    assert.equal(await focused(page), 'link-input');
    // Annuler: nothing sent. Opened again, it starts afresh.
    await dialog.getByRole('button', { name: 'Annuler' }).click();
    await dialog.waitFor({ state: 'hidden' });
    await here.click();
    await dialog.waitFor();
    assert.equal(await field.inputValue(), '');
    assert.equal(await page.locator('#link-error').isHidden(), true);
    assert.equal(await field.getAttribute('aria-invalid'), null);
    await dialog.getByRole('button', { name: 'Annuler' }).click();

    // A code of the right shape that is nobody's.
    await paste(page, here, 'aaaa-bbbb-cccc-dddd-eeee');
    await dialog.waitFor({ state: 'hidden' });
    await toast(page, 'Ce lien personnel n’est pas valable, ou plus : demande le bon à l’admin.').waitFor();
    assert.equal(await banner.isVisible(), true);

    // Theirs, with words around it: welcome.
    await paste(page, here, `Voilà : ${link} merci`);
    await toast(page, 'Lien reconnu : te voilà, Robert.').waitFor();
    await banner.waitFor({ state: 'hidden' });
    assert.equal(await page.evaluate(() => localStorage.getItem('sr_key')), '');
    // Known by its link: nowhere to paste one any more.
    assert.equal(await page.locator('#link-button').isHidden(), true);

    // Their access taken away: a guest again, told why, and the banner no longer offers to paste it.
    const window = await openAdmin(boss.page);
    await window.getByRole('group', { name: 'Rubriques de l’admin' }).getByRole('button', { name: 'Accès' }).click();
    await window.getByRole('button', { name: '👥 Accès et activité' }).click();
    const people = boss.page.getByRole('dialog', { name: 'Accès et activité' });
    await people.getByRole('button', { name: 'Retirer son accès à Robert' }).click();
    await banner
      .getByText('L’admin a désactivé ton lien personnel : tu regardes en invité. Demande-lui pour participer de nouveau.')
      .waitFor({ timeout: 20_000 });
    assert.equal(await here.isHidden(), true);
    // Pasted again from the options, it is refused for that reason.
    await paste(page, await optionsLink(page), link);
    await toast(page, 'L’admin a désactivé ce lien personnel.').waitFor();
  }));

test('the installed app offers to paste the link it cannot open, until too many wrong ones were tried', () =>
  inRoom(browser, [{ name: 'Chef', admin: true }, { name: 'Bob' }], async (boss, bob) => {
    const link = await giveLink(boss.page, 'Robert');
    const page = bob.page;
    // An ordinary browser, in a room open to all: nothing to paste.
    assert.equal(await page.locator('#link-button').isHidden(), true);
    // The same page, opened from the home screen of an iPhone.
    await bob.context.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
    await page.reload();
    await page.locator('#crowd .walker.you').waitFor({ state: 'attached' });
    const opener = await optionsLink(page);
    await opener.waitFor();
    assert.equal(await page.locator('#guest-banner').isHidden(), true);

    // Twenty wrong codes from one place, then even the right one waits.
    for (let n = 1; n <= 20; n += 1) {
      await paste(page, n === 1 ? opener : await optionsLink(page), `${String(n).padStart(4, '0')}-bbbb-cccc-dddd-eeee`);
      await until(page, () => localStorage.getItem('sr_key') === '');
    }
    await paste(page, await optionsLink(page), link);
    await toast(page, 'Trop de liens essayés d’ici : rouvre le tien dans quelques minutes.').waitFor();
    // Still not known by a link: the button stays in the options.
    assert.equal(await page.locator('#link-button').getAttribute('hidden'), null);
  }));

test('before what cannot be undone the page asks: Annuler has the keyboard, Escape says no, a click beside it nothing', () =>
  inRoom(browser, [{ name: 'Chef', admin: true }, { name: 'Bob' }], async ({ page }) => {
    await request(page, 'nuit', 'Nuit Blanche');
    await request(page, 'marche', 'Marche lente');
    const window = await openAdmin(page);
    const tab = (name) => window.getByRole('group', { name: 'Rubriques de l’admin' }).getByRole('button', { name });
    await tab('Salle').click();
    await window.getByText('1 titre demandé', { exact: true }).waitFor();
    const clear = window.getByRole('button', { name: '🧹 Vider la file' });
    const asked = page.getByRole('dialog', { name: 'Vider la file' });

    await clear.click();
    await asked.waitFor();
    assert.equal(
      await asked.locator('.confirm-text').textContent(),
      'Les 1 titre demandé sortent de la file, pour tout le monde. La playlist en fond, s’il y en a une, continue.',
    );
    assert.equal(await asked.getAttribute('aria-describedby'), null);
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Annuler');
    await page.mouse.click(5, 5);
    await page.waitForTimeout(300);
    assert.equal(await asked.isVisible(), true);
    await page.keyboard.press('Escape');
    await asked.waitFor({ state: 'hidden' });
    // No: nothing went, and the keyboard is back on the button.
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), '🧹 Vider la file');
    await page.waitForTimeout(300);
    await window.getByText('1 titre demandé', { exact: true }).waitFor();

    // A second question while the first is open takes its place; the one answer goes to both.
    await clear.click();
    await asked.waitFor();
    await tab('Accès').evaluate((button) => /** @type {HTMLButtonElement} */ (button).click());
    await window.getByRole('button', { name: /^Passer la salle sur invitation/ }).evaluate((button) => /** @type {HTMLButtonElement} */ (button).click());
    const second = page.getByRole('dialog', { name: 'Passer sur invitation' });
    await second.waitFor();
    assert.equal(await asked.count(), 0);
    assert.match(await second.locator('.confirm-text').textContent() ?? '', /^Seuls les navigateurs entrés avec un lien personnel/);
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Annuler');
    await second.getByRole('button', { name: 'Passer sur invitation' }).click();
    await second.waitFor({ state: 'hidden' });
    await window.getByRole('button', { name: /^Rouvrir la salle à tous/ }).waitFor();
    await tab('Salle').click();
    await window.getByText('file vide', { exact: true }).waitFor();
    await window.getByRole('button', { name: 'Fermer l’admin' }).click();
    await until(page, () => !document.querySelector('#next li'));
    assert.equal(await queueList(page).getByRole('listitem').count(), 0);
  }));
