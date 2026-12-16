// @ts-check
// The chat: one line at a time for the whole room, plain text, said by the
// character of who wrote it. The list follows the latest message unless one
// scrolled up to read; what comes while it is out of sight is counted on its
// tab, its side tab or its chip, depending on the screen. The admin erases
// any message, and sees the first name of whoever came with a personal link.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { giveName, inRoom, launchBrowser, until, visit, walker } from './harness.js';

let browser;
before(async () => {
  browser = await launchBrowser();
});
after(() => browser?.close());

const PHONE = { width: 390, height: 844 };
// Two columns and the chat in a dock: neither a phone nor three columns.
const MIDDLE = { width: 1024, height: 768 };

const field = (page) => page.getByRole('textbox', { name: 'Message pour toute la salle' });
const messages = (page) => page.getByRole('list', { name: 'Messages' });
const line = (page, text) => messages(page).getByRole('listitem').filter({ hasText: text });
// The same, out of sight too: a list behind its tab is not one for a screen reader.
const anyLine = (page, text) => page.locator('#chat-list > li').filter({ hasText: text });

/** Writes `text` in the chat of `page`, and waits until the field is empty again: it was sent. */
async function say(page, text) {
  await field(page).fill(text);
  await field(page).press('Enter');
  await until(page, () => /** @type {HTMLInputElement} */ (document.getElementById('chat-input')).value === '');
}

/** Whether the list of messages of `page` shows its end. */
const atEnd = (page) =>
  page.evaluate(() => {
    const list = /** @type {HTMLElement} */ (document.getElementById('chat-list'));
    return list.scrollHeight - list.scrollTop - list.clientHeight < 24;
  });

/** Opens Options › Admin: the window. */
async function openAdmin(page) {
  await page.getByRole('button', { name: 'Options' }).click();
  await page.getByRole('button', { name: 'Admin' }).click();
  const window = page.getByRole('dialog', { name: 'Admin' });
  await window.waitFor();
  return window;
}

test('a message shows for everyone as plain text, on the right for its author, and their character says it', () =>
  inRoom(browser, [{ name: 'Alice' }, { name: 'Bob' }], async (alice, bob) => {
    await walker(bob.page, 'Alice').waitFor({ state: 'attached' });
    // Nothing written yet; what comes next is read out.
    const empty = bob.page.getByText('Personne n’a encore rien écrit. À toi de lancer la conversation.');
    await empty.waitFor();
    assert.equal(await messages(bob.page).getAttribute('aria-live'), 'polite');
    const asked = [];
    alice.page.on('request', (request) => {
      if (request.method() === 'GET' && request.url().includes('/api/queue?')) asked.push(new URL(request.url()).searchParams.get('since'));
    });

    await say(alice.page, '<b>Salut</b> la salle !');
    for (const page of [alice.page, bob.page]) {
      await line(page, '<b>Salut</b> la salle !').waitFor();
      await page.locator('#chat-empty').waitFor({ state: 'hidden' });
      assert.equal(await messages(page).locator('b').count(), 0);
    }
    // Alice's own goes to the right, her name for screen readers only.
    const mine = line(alice.page, 'Salut');
    assert.equal(await mine.getAttribute('class'), 'chat-line mine');
    assert.equal(await mine.locator('.actor').textContent(), 'Alice (toi)');
    assert.equal(await mine.locator('.actor').getAttribute('class'), 'actor sr-only');
    const hers = line(bob.page, 'Salut');
    assert.equal(await hers.getAttribute('class'), 'chat-line');
    assert.equal(await hers.locator('.actor').textContent(), 'Alice');
    assert.match(await hers.locator('time.when').textContent(), /^\d\d:\d\d$/);
    assert.equal(await hers.locator('.chat-bubble').textContent(), '<b>Salut</b> la salle !');
    await walker(bob.page, 'Alice').locator('.speech', { hasText: '<b>Salut</b> la salle !' }).waitFor({ state: 'attached' });
    const first = await hers.getAttribute('data-id');

    // A long one is said cut short, and the page then asks only for what is newer.
    const long = 'Une phrase bien trop longue pour tenir dans une bulle au-dessus du personnage';
    await say(alice.page, long);
    await line(bob.page, long).waitFor();
    const cut = `${[...long].slice(0, 39).join('').trimEnd()}…`;
    await walker(bob.page, 'Alice').locator('.speech', { hasText: cut }).waitFor({ state: 'attached' });
    assert.ok(asked.includes(first), `asked since ${first}: ${asked.join(', ')}`);

    // 200 characters at most, counted as one sees them: what goes beyond is cut before it is sent.
    await field(alice.page).evaluate((input) => {
      /** @type {HTMLInputElement} */ (input).value = '😀'.repeat(250);
    });
    await field(alice.page).press('Enter');
    const smiles = line(bob.page, '😀😀😀').locator('.chat-bubble');
    await smiles.waitFor();
    assert.equal([...(await smiles.textContent() ?? '')].length, 200);
  }));

test('the list follows the latest message, unless one scrolled up to read; one’s own message brings it back to the end', () =>
  inRoom(browser, [{ name: 'Chef', admin: true }, { name: 'Bob' }], async (boss, bob) => {
    // The admin does not wait between two messages.
    for (let n = 1; n <= 12; n += 1) await say(boss.page, `Message numéro ${n}`);
    await line(bob.page, 'Message numéro 12').waitFor();
    await until(bob.page, () => {
      const list = /** @type {HTMLElement} */ (document.getElementById('chat-list'));
      return list.scrollHeight > list.clientHeight + 100;
    });
    assert.equal(await atEnd(bob.page), true);

    // Bob goes up to read: what comes next leaves him there.
    await messages(bob.page).hover();
    await bob.page.mouse.wheel(0, -5000);
    await until(bob.page, () => /** @type {HTMLElement} */ (document.getElementById('chat-list')).scrollTop === 0);
    await say(boss.page, 'Encore un');
    await line(bob.page, 'Encore un').waitFor();
    await bob.page.waitForTimeout(300);
    assert.equal(await bob.page.evaluate(() => /** @type {HTMLElement} */ (document.getElementById('chat-list')).scrollTop), 0);

    // His own takes him to the end.
    await say(bob.page, 'Je suis là');
    await line(bob.page, 'Je suis là').waitFor();
    await until(bob.page, () => {
      const list = /** @type {HTMLElement} */ (document.getElementById('chat-list'));
      return list.scrollHeight - list.scrollTop - list.clientHeight < 24;
    });
    // And the next ones keep it there.
    await say(boss.page, 'Bienvenue');
    await line(bob.page, 'Bienvenue').waitFor();
    await bob.page.waitForTimeout(300);
    assert.equal(await atEnd(bob.page), true);
  }));

test('what the others write while the chat is out of sight is counted on its tab, its side tab or its chip, until it is opened', () =>
  inRoom(
    browser,
    [{ name: 'Chef', admin: true }, { name: 'Bob' }, { name: 'Cléo', viewport: PHONE }, { name: 'Dan', viewport: MIDDLE }],
    async (boss, bob, cleo, dan) => {
      // Three columns: the chat shares the right card with the lyrics. Bob looks at the lyrics,
      // in this page and in another one of his.
      const other = await bob.context.newPage();
      await other.goto(bob.page.url());
      await other.locator('#crowd .walker.you').waitFor({ state: 'attached' });
      for (const page of [bob.page, other]) {
        await page.getByRole('group', { name: 'Chat ou paroles' }).filter({ visible: true }).getByRole('button', { name: 'Paroles' }).click();
      }
      // On a phone, the chat waits behind its tab; in two columns, behind its chip, closed.
      const chip = dan.page.locator('#chat-chip');
      assert.equal(await chip.getAttribute('aria-expanded'), 'false');
      assert.equal(await dan.page.locator('#pane-chat').isVisible(), false);

      // His own message, written in his other page, is not news to him.
      await bob.page.getByRole('group', { name: 'Chat ou paroles' }).filter({ visible: true }).getByRole('button', { name: 'Chat' }).click();
      await say(bob.page, 'Moi');
      await anyLine(other, 'Moi').waitFor({ state: 'attached' });
      // For Dan it is.
      await anyLine(dan.page, 'Moi').waitFor({ state: 'attached' });
      assert.equal(await chip.getAttribute('aria-label'), 'Chat, 1 nouveau message');
      assert.equal(await dan.page.locator('#chat-count').textContent(), '1');
      await bob.page.getByRole('group', { name: 'Chat ou paroles' }).filter({ visible: true }).getByRole('button', { name: 'Paroles' }).click();

      await say(boss.page, 'Premier');
      await say(boss.page, 'Second');
      for (const page of [bob.page, cleo.page, dan.page, other]) await anyLine(page, 'Second').waitFor({ state: 'attached' });
      // Bob's own counted nothing.
      assert.equal(await other.locator('#chat-tab-count').textContent(), '2');
      assert.equal(await bob.page.locator('#chat-tab-count').textContent(), '2');
      await bob.page.locator('#chat-tab-count').waitFor();
      assert.equal(await cleo.page.locator('#chat-tab').getAttribute('aria-label'), 'Chat, nouveaux messages');
      await cleo.page.locator('#chat-dot').waitFor();
      assert.equal(await chip.getAttribute('aria-label'), 'Chat, 3 nouveaux messages');
      assert.equal(await dan.page.locator('#chat-count').textContent(), '3');
      await dan.page.locator('#chat-count').waitFor();
      // Chef wrote them, with the chat in sight: nothing for him.
      for (const id of ['chat-tab-count', 'chat-dot', 'chat-count']) assert.equal(await boss.page.locator(`#${id}`).isHidden(), true);

      // Opened, the marks go, the list shows its end, and the field has the keyboard where there is a mouse.
      await bob.page.getByRole('group', { name: 'Chat ou paroles' }).filter({ visible: true }).getByRole('button', { name: 'Chat' }).click();
      await bob.page.locator('#chat-tab-count').waitFor({ state: 'hidden' });
      await until(bob.page, () => document.activeElement?.id === 'chat-input');
      assert.equal(await other.locator('#chat-tab-count').isVisible(), true);

      await cleo.page.locator('#chat-tab').click();
      await cleo.page.locator('#chat-dot').waitFor({ state: 'hidden' });
      assert.equal(await cleo.page.locator('#chat-tab').getAttribute('aria-label'), null);
      await line(cleo.page, 'Second').waitFor();
      assert.equal(await atEnd(cleo.page), true);

      await chip.click();
      assert.equal(await chip.getAttribute('aria-expanded'), 'true');
      await dan.page.locator('#chat-count').waitFor({ state: 'hidden' });
      assert.equal(await chip.getAttribute('aria-label'), null);
      await until(dan.page, () => document.activeElement?.id === 'chat-input');
      await line(dan.page, 'Second').waitFor();
      // The dock stays as it was left, in this browser.
      assert.equal(await dan.page.evaluate(() => localStorage.getItem('sr_chat')), 'open');
      await chip.click();
      assert.equal(await chip.getAttribute('aria-expanded'), 'false');
      assert.equal(await dan.page.evaluate(() => localStorage.getItem('sr_chat')), 'closed');

      // What was written before a page opened is not news: neither said nor counted.
      const eve = await visit(browser, { origin: new URL(boss.page.url()).origin }, { name: 'Eve', viewport: PHONE });
      try {
        await anyLine(eve.page, 'Second').waitFor({ state: 'attached' });
        assert.equal(await eve.page.locator('#chat-list').getAttribute('aria-live'), 'polite');
        await eve.page.waitForTimeout(500);
        assert.equal(await eve.page.locator('#chat-dot').isHidden(), true);
        assert.equal(await walker(eve.page, 'Chef').locator('.speech').count(), 0);
        assert.deepEqual(eve.problems, []);
      } finally {
        await eve.context.close();
      }
      await other.close();
    },
  ));

test('the admin erases a message for everyone, sees the first names, and marks their own; « Vue de tous » puts that away', () =>
  inRoom(browser, [{ name: 'Chef', admin: true }, { name: 'Bob' }], async (boss, bob) => {
    // A personal link for Zoé, who comes in with it under another pseudo.
    await boss.page.getByRole('button', { name: 'Options' }).click();
    await boss.page.getByRole('button', { name: 'Admin' }).click();
    const window = boss.page.getByRole('dialog', { name: 'Admin' });
    await window.getByRole('group', { name: 'Rubriques de l’admin' }).getByRole('button', { name: 'Accès' }).click();
    await window.getByRole('button', { name: '👥 Accès et activité' }).click();
    const people = boss.page.getByRole('dialog', { name: 'Accès et activité' });
    await people.getByRole('textbox', { name: 'Prénom de la personne' }).fill('Zoé');
    await people.getByRole('button', { name: 'Ajouter', exact: true }).click();
    const link = await people.locator('.people-fresh').getByRole('textbox', { name: 'Lien personnel de Zoé' }).inputValue();
    await people.getByRole('button', { name: 'Fermer', exact: true }).click();
    await window.getByRole('button', { name: 'Fermer l’admin' }).click();
    const zoe = await visit(browser, { origin: new URL(boss.page.url()).origin });
    try {
      await zoe.page.goto(link);
      await giveName(zoe.page, 'Zozo');
      await say(zoe.page, 'Coucou de Zozo');
      await say(bob.page, 'Coucou de Bob');
      await say(boss.page, 'Bonjour à tous');

      // Only the admin sees Zoé's first name, and the erase buttons.
      const fromZoe = line(boss.page, 'Coucou de Zozo');
      await fromZoe.waitFor();
      assert.equal(await fromZoe.locator('.real-name').textContent(), ' (Zoé)');
      assert.equal(await fromZoe.locator('.real-name').getAttribute('title'), 'Son prénom, que toi seul vois');
      await line(boss.page, 'Coucou de Bob').getByRole('button', { name: 'Effacer le message de Bob' }).waitFor();
      assert.equal(await messages(boss.page).getByRole('button', { name: /^Effacer le message de / }).count(), 3);
      assert.equal(await line(boss.page, 'Coucou de Bob').locator('.chat-erase').getAttribute('title'), 'Effacer ce message');
      await line(bob.page, 'Coucou de Zozo').waitFor();
      assert.equal(await messages(bob.page).locator('.real-name').count(), 0);
      assert.equal(await messages(bob.page).getByRole('button').count(), 0);
      // What the admin writes carries their mark, for everyone.
      const mark = line(bob.page, 'Bonjour à tous').locator('.admin-mark');
      await mark.waitFor();
      assert.equal(await mark.textContent(), 'admin');
      assert.equal(await mark.getAttribute('title'), 'Fait par l’admin');
      assert.equal(await line(bob.page, 'Coucou de Zozo').locator('.admin-mark').count(), 0);

      // The page as everyone sees it: no first names, no erase buttons; then back.
      await openAdmin(boss.page);
      await window.getByRole('button', { name: 'Vue de tous' }).click();
      await messages(boss.page).getByRole('button').first().waitFor({ state: 'detached' });
      assert.equal(await messages(boss.page).locator('.real-name').count(), 0);
      assert.equal(await line(boss.page, 'Bonjour à tous').locator('.admin-mark').count(), 1);
      await window.getByRole('button', { name: 'Vue de tous' }).click();
      await line(boss.page, 'Coucou de Bob').getByRole('button', { name: 'Effacer le message de Bob' }).waitFor();
      await fromZoe.locator('.real-name').waitFor();
      await window.getByRole('button', { name: 'Fermer l’admin' }).click();

      // Erased: gone for everyone.
      await line(boss.page, 'Coucou de Bob').getByRole('button', { name: 'Effacer le message de Bob' }).click();
      for (const page of [boss.page, bob.page, zoe.page]) await line(page, 'Coucou de Bob').waitFor({ state: 'detached' });
      assert.equal(await messages(bob.page).getByRole('listitem').count(), 2);
      assert.deepEqual(zoe.problems, []);
    } finally {
      await zoe.context.close();
    }
  }));

test('too many messages in a row are refused, and a guest may not write', () =>
  inRoom(browser, [{ name: 'Chef', admin: true }, { name: 'Bob' }], async (boss, bob) => {
    // Five in a row, then a breath: the sixth is refused, and stays in the field.
    for (let n = 1; n <= 5; n += 1) await say(bob.page, `Vite ${n}`);
    await field(bob.page).fill('Vite 6');
    await field(bob.page).press('Enter');
    await bob.page.locator('#toast.error').getByText('Doucement sur le chat : attends quelques secondes.').waitFor();
    assert.equal(await field(bob.page).inputValue(), 'Vite 6');
    assert.equal(await bob.page.locator('#chat-send').isEnabled(), true);
    // That refusal was the point: the browser says it in the console too.
    const expected = ['console error: Failed to load resource: the server responded with a status of 429 (Too Many Requests)'];
    const refused = bob.problems.filter((problem) => /^HTTP 429: .*\/api\/queue$/.test(problem) || expected.includes(problem));
    assert.equal(refused.length, 2, bob.problems.join('\n'));
    bob.problems.splice(0, bob.problems.length, ...bob.problems.filter((problem) => !refused.includes(problem)));

    // On invitation, Bob only watches: no field to write in.
    const window = await openAdmin(boss.page);
    await window.getByRole('group', { name: 'Rubriques de l’admin' }).getByRole('button', { name: 'Accès' }).click();
    await window.getByRole('button', { name: /^Passer la salle sur invitation/ }).click();
    await boss.page.getByRole('dialog').getByRole('button', { name: 'Passer sur invitation' }).last().click();
    await until(bob.page, () => /** @type {HTMLInputElement} */ (document.getElementById('chat-input')).disabled);
    assert.equal(await field(bob.page).getAttribute('placeholder'), 'Avec ton lien personnel');
    assert.equal(await bob.page.locator('#chat-send').isDisabled(), true);
    await window.getByRole('button', { name: /^Rouvrir la salle à tous/ }).click();
    await boss.page.getByRole('dialog').getByRole('button', { name: 'Rouvrir', exact: true }).last().click();
    await until(bob.page, () => !(/** @type {HTMLInputElement} */ (document.getElementById('chat-input')).disabled));
    assert.equal(await field(bob.page).getAttribute('placeholder'), 'Écris à la salle…');
    assert.equal(await bob.page.locator('#chat-send').isEnabled(), true);
  }));

test('someone without a name is asked for one when they send, and nothing goes', () =>
  inRoom(browser, [{}], async ({ page }) => {
    const welcome = page.getByRole('dialog', { name: 'Bienvenue dans la salle' });
    await welcome.waitFor();
    // The window opens again by itself when it closes without a name: kept closed here, for the field to be reached.
    await page.evaluate(() => {
      const dialog = /** @type {HTMLDialogElement} */ (document.getElementById('name-dialog'));
      const hold = (/** @type {Event} */ event) => event.stopImmediatePropagation();
      dialog.addEventListener('close', hold, { capture: true, once: true });
      dialog.close();
    });
    await welcome.waitFor({ state: 'hidden' });
    await page.waitForTimeout(200);
    assert.equal(await welcome.isHidden(), true);
    let posted = 0;
    page.on('request', (request) => {
      if (request.method() === 'POST') posted += 1;
    });
    await field(page).fill('Qui suis-je ?');
    await field(page).press('Enter');
    await welcome.waitFor();
    assert.equal(posted, 0);
    assert.equal(await field(page).inputValue(), 'Qui suis-je ?');
  }));
