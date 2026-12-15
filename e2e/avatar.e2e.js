// @ts-check
// The avatar editor, « Mon avatar » in the options: the look worn, a preview
// redrawn at each choice, the choices only some people have and why, what is
// kept in this browser and what goes to the server, the keyboard, and a phone.
//
// A new look stirs nothing on the stream of events: the other pages draw it
// at their next poll, every 15 seconds. The first test waits for that poll,
// which is why the editor has a file of its own: the others run beside it.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { after, before, test } from 'node:test';

import { ADMIN_CODE, inRoom, launchBrowser, request, startRoom, until, visit, walker } from './harness.js';

let browser;
before(async () => {
  browser = await launchBrowser();
});
after(() => browser?.close());

const PHONE = { width: 390, height: 844 };
// A code for the reserved choices, and the code of an admin who is not the host.
const VIP_CODE = 'code-vip-des-tests';
const OTHER_ADMIN_CODE = 'code-second-admin-des-tests';
const sha256 = (text) => createHash('sha256').update(text).digest('hex');

/** Opens Options › Mon avatar: the editor. */
async function openEditor(page) {
  await page.getByRole('button', { name: 'Options' }).click();
  await page.getByRole('button', { name: 'Mon avatar' }).click();
  const editor = page.getByRole('dialog', { name: 'Mon avatar' });
  await editor.waitFor();
  return editor;
}

/** The choices of the editor, field by field: { style: [{ label, checked }], … }, in their order. */
const choices = (editor) =>
  editor.getByRole('radio').evaluateAll((inputs) => {
    /** @type {Record<string, { label: string | null, checked: boolean }[]>} */
    const fields = {};
    for (const input of /** @type {HTMLInputElement[]} */ (inputs)) {
      fields[input.name] = [...(fields[input.name] ?? []), { label: input.getAttribute('aria-label'), checked: input.checked }];
    }
    return fields;
  });

/** The label of the choice checked in each field. */
const checked = async (editor) =>
  Object.fromEntries(Object.entries(await choices(editor)).map(([field, list]) => [field, list.find((one) => one.checked)?.label]));

/** Chooses the choice labelled `label` with a click on its picture, as a person does. */
async function choose(editor, label) {
  const input = editor.page().getByRole('radio', { name: label, exact: true });
  await editor.locator('label.choice').filter({ has: input }).click();
  assert.equal(await editor.getByRole('radio', { name: label, exact: true }).isChecked(), true);
}

/** What a label says of its choice after its name: '' for one open to all. */
const mark = (label) => /\(([^)]*)\)$/.exec(label ?? '')?.[1] ?? '';

/** The look this browser keeps. */
const kept = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('sr_avatar') ?? 'null'));

/** The markup of the pictures of a field's choices, in their order. */
const pictures = (editor, field) => editor.locator(`#avatar-${field} .pick`).evaluateAll((picks) => picks.map((pick) => pick.innerHTML));

/** Where the focus is: the id of the element, or its name and value for a choice. */
const focused = (page) =>
  page.evaluate(() => {
    const node = /** @type {HTMLInputElement} */ (document.activeElement);
    if (node.type === 'radio') return `${node.name} ${node.getAttribute('aria-label')}`;
    return node.tagName === 'BUTTON' ? node.textContent?.trim() : node.id;
  });

/**
 * A room of its own, started with `env`: `run(room)` opens its visitors. They
 * are checked for problems and closed once it is done, whatever happened.
 */
async function inRoomWith(env, run) {
  const room = await startRoom(env);
  const visitors = [];
  const come = async (options, search = '') => {
    const visitor = await visit(browser, room, options);
    visitors.push(visitor);
    if (search) {
      await visitor.page.goto(`${room.origin}/${search}`);
      await visitor.page.locator('#crowd .walker.you').waitFor({ state: 'attached' });
    }
    return visitor;
  };
  try {
    await run(come);
    for (const visitor of visitors) assert.deepEqual(visitor.problems, []);
  } finally {
    await Promise.allSettled(visitors.map((visitor) => visitor.context.close()));
    await room.stop();
  }
}

test('a new name chosen in the avatar editor shows for the other visitor', () =>
  inRoom(browser, [{ name: 'Alice' }, { name: 'Bob' }], async (alice, bob) => {
    await walker(bob.page, 'Alice').waitFor({ state: 'attached' });

    await alice.page.getByRole('button', { name: 'Options' }).click();
    await alice.page.getByRole('button', { name: 'Mon avatar' }).click();
    const editor = alice.page.getByRole('dialog', { name: 'Mon avatar' });
    await editor.waitFor();
    assert.equal(await editor.getByLabel('Pseudo, visible par tous').inputValue(), 'Alice');
    await editor.getByLabel('Pseudo, visible par tous').fill('Zoé');
    await editor.getByRole('button', { name: 'Enregistrer' }).click();
    await editor.waitFor({ state: 'hidden' });
    assert.equal(await alice.page.locator('#crowd .walker.you .tag').textContent(), 'Zoé');

    // Bob's page draws it at its next poll: 15 seconds at most.
    await walker(bob.page, 'Zoé').waitFor({ state: 'attached', timeout: 20_000 });
    await walker(bob.page, 'Alice').waitFor({ state: 'detached' });
  }));

test('the editor opens on the look worn, redraws its preview at each choice, and keeps nothing until it is saved', () =>
  inRoom(browser, [{ name: 'Alice' }], async ({ page }) => {
    const before = await kept(page);
    let editor = await openEditor(page);
    // The focus is on the name, which is the one given.
    assert.equal(await focused(page), 'avatar-name');
    assert.equal(await editor.getByLabel('Pseudo, visible par tous').inputValue(), 'Alice');

    // The choices open to all, one group per field, named by their legend; the look worn is checked.
    const open = await choices(editor);
    assert.deepEqual(Object.keys(open), ['style', 'color', 'body', 'extra']);
    for (const [field, list] of Object.entries(open)) {
      assert.ok(list.length >= 2, field);
      assert.deepEqual(list.map((one) => mark(one.label)), list.map(() => ''), field);
      assert.equal(list.findIndex((one) => one.checked), before[field], field);
    }
    assert.deepEqual(
      (await editor.getByRole('group').evaluateAll((groups) => groups.map((group) => group.querySelector('legend')?.textContent))),
      ['Style', 'Couleur', 'Forme', 'Accessoire'],
    );
    assert.deepEqual(open.style.map((one) => one.label), ['Néon', 'Pixel']);
    // No choice is reserved for a visitor without a code, and nothing is found yet.
    assert.equal(await editor.locator('.choice.reserved, .choice.won').count(), 0);
    assert.match(await editor.locator('#avatar-found').textContent() ?? '', /^0 trouvé sur \d+$/);
    assert.equal(await editor.locator('#avatar-chips').isHidden(), true);

    // Each choice redraws the preview, in its colour; the colours are swatches, the rest pictures.
    const preview = editor.locator('#avatar-preview');
    const style = before.style === 0 ? 'Pixel' : 'Néon';
    await choose(editor, style);
    assert.equal(await preview.locator('svg.sprite.pixel').count(), style === 'Pixel' ? 1 : 0);
    assert.equal(await preview.locator('svg.sprite').count(), 1);
    const color = open.color.find((one) => !one.checked)?.label ?? '';
    await choose(editor, color);
    const swatch = await editor.getByRole('radio', { name: color }).evaluate((input) => /** @type {HTMLElement} */ (input.nextElementSibling).style.color);
    assert.equal(await preview.evaluate((node) => node.style.color), swatch);
    assert.equal(await editor.evaluate((node) => node.style.getPropertyValue('--avatar') !== ''), true);
    assert.deepEqual(await pictures(editor, 'color'), open.color.map(() => ''));
    // A shape is shown without the accessory; an accessory, on the shape chosen.
    const bodies = await pictures(editor, 'body');
    const extras = await pictures(editor, 'extra');
    await choose(editor, open.extra[1].label ?? '');
    assert.deepEqual(await pictures(editor, 'body'), bodies);
    const withExtra = await preview.innerHTML();
    const body = open.body.find((one) => !one.checked)?.label ?? '';
    await choose(editor, body);
    assert.notDeepEqual(await pictures(editor, 'extra'), extras);
    assert.notEqual(await preview.innerHTML(), withExtra);
    assert.deepEqual(await checked(editor), { style, color, body, extra: open.extra[1].label });

    // A click beside the window leaves it open; « Annuler » keeps nothing.
    await page.mouse.click(5, 5);
    assert.equal(await editor.isVisible(), true);
    await editor.getByLabel('Pseudo, visible par tous').fill('Zoé');
    await editor.getByRole('button', { name: 'Annuler' }).click();
    await editor.waitFor({ state: 'hidden' });
    assert.deepEqual(await kept(page), before);
    assert.equal(await page.locator('#crowd .walker.you .tag').textContent(), 'Alice');
    // Open again, it shows the look worn, not the one left.
    editor = await openEditor(page);
    assert.equal(await editor.getByLabel('Pseudo, visible par tous').inputValue(), 'Alice');
    assert.deepEqual(await checked(editor), Object.fromEntries(Object.entries(open).map(([field, list]) => [field, list[before[field]].label])));

    // Escape closes it, and keeps nothing either.
    await choose(editor, color);
    await editor.getByLabel('Pseudo, visible par tous').fill('Zoé');
    await page.keyboard.press('Escape');
    await editor.waitFor({ state: 'hidden' });
    assert.deepEqual(await kept(page), before);
    editor = await openEditor(page);
    assert.equal(await editor.getByLabel('Pseudo, visible par tous').inputValue(), 'Alice');
    assert.equal((await checked(editor)).color, open.color[before.color].label);
  }));

test('the keyboard goes from the name to each field, the arrows choose, and Enter saves', () =>
  inRoom(browser, [{ name: 'Alice' }], async ({ page }) => {
    const before = await kept(page);
    const editor = await openEditor(page);
    const open = await choices(editor);
    const stops = [];
    for (let i = 0; i < 6; i += 1) {
      await page.keyboard.press('Tab');
      stops.push(await focused(page));
    }
    assert.deepEqual(stops, [
      ...['style', 'color', 'body', 'extra'].map((field) => `${field} ${open[field][before[field]].label}`),
      'Annuler',
      'Enregistrer',
    ]);
    // Back to the style: an arrow chooses the next one, and the preview follows.
    for (let i = 0; i < 5; i += 1) await page.keyboard.press('Shift+Tab');
    assert.equal(await focused(page), `style ${open.style[before.style].label}`);
    await page.keyboard.press(before.style === 0 ? 'ArrowRight' : 'ArrowLeft');
    const style = 1 - before.style;
    assert.equal(await focused(page), `style ${open.style[style].label}`);
    assert.equal(await editor.locator('#avatar-preview svg.sprite.pixel').count(), style === 1 ? 1 : 0);
    // Enter in the name saves.
    await editor.getByLabel('Pseudo, visible par tous').press('Enter');
    await editor.waitFor({ state: 'hidden' });
    assert.deepEqual(await kept(page), { ...before, style });
  }));

test('a look saved is kept in this browser, sent at once with a poll, and worn on the floor and in the menu', () =>
  inRoom(browser, [{ name: 'Alice' }], async ({ page }) => {
    const before = await kept(page);
    const editor = await openEditor(page);
    const open = await choices(editor);
    const look = { name: 'Zoé Lou', style: 1 - before.style, color: (before.color + 1) % open.color.length, body: 1 - before.body, extra: 1 };
    await choose(editor, open.style[look.style].label ?? '');
    await choose(editor, open.color[look.color].label ?? '');
    await choose(editor, open.body[look.body].label ?? '');
    await choose(editor, open.extra[look.extra].label ?? '');
    // The name is one line, its spaces squeezed, 16 characters at most.
    const name = editor.getByLabel('Pseudo, visible par tous');
    await name.fill('Abcdefghijklmnopqrstuvwxyz');
    assert.equal(await name.inputValue(), 'Abcdefghijklmnop');
    await name.fill('  Zoé   Lou ');
    const preview = await editor.locator('#avatar-preview').innerHTML();

    // Saved: the next poll goes at once, and carries the look in its header.
    const sent = page.waitForRequest((req) => req.url().includes('/api/queue') && req.method() === 'GET' && Boolean(req.headers()['x-avatar']), { timeout: 5000 });
    const at = Date.now();
    await editor.getByRole('button', { name: 'Enregistrer' }).click();
    await editor.waitFor({ state: 'hidden' });
    const header = JSON.parse(decodeURIComponent((await sent).headers()['x-avatar']));
    assert.ok(Date.now() - at < 5000);
    assert.deepEqual(header, look);
    assert.deepEqual(Object.keys(header), ['name', 'style', 'color', 'body', 'extra']);
    assert.deepEqual(await kept(page), look);

    // This browser's character wears it at once, and so does the picture of the menu.
    const mine = page.locator('#crowd .walker.you');
    assert.equal(await mine.locator('.tag').textContent(), 'Zoé Lou');
    assert.equal(await mine.locator('.figure .skin').evaluate((node) => node.outerHTML), preview);
    assert.equal(await page.locator('#avatar-mini').getAttribute('data-shown'), JSON.stringify(look));
    assert.equal(await page.locator('#avatar-mini').innerHTML(), preview);
    // The editor opens on it the next time.
    const again = await openEditor(page);
    assert.equal(await again.getByLabel('Pseudo, visible par tous').inputValue(), 'Zoé Lou');
    assert.deepEqual(await checked(again), Object.fromEntries(Object.entries(open).map(([field, list]) => [field, list[look[field]].label])));
  }));

test('the reserved choices show to whom the server lets wear them, each saying why', () =>
  inRoomWith(
    { VIP_CODE_HASHES: sha256(VIP_CODE), ADMIN_CODE_HASHES: `${sha256(ADMIN_CODE)},${sha256(OTHER_ADMIN_CODE)}` },
    async (come) => {
      const plain = await come({ name: 'Alice' });
      const vip = await come({ name: 'Vic' }, `?vip=${VIP_CODE}`);
      const host = await come({ name: 'Chef', admin: true });
      const other = await come({ name: 'Adjoint' }, `?admin=${OTHER_ADMIN_CODE}`);
      await until(other.page, () => !document.getElementById('admin-button')?.hidden);

      /** What each field's choices say after their name, in their order, the marks of the same kind once. */
      const marks = async (page) => {
        const editor = await openEditor(page);
        const fields = await choices(editor);
        await page.keyboard.press('Escape');
        await editor.waitFor({ state: 'hidden' });
        return Object.fromEntries(
          Object.entries(fields).map(([field, list]) => [field, list.map((one) => mark(one.label)).filter((one, i, all) => one !== all[i - 1]).join(' ')]),
        );
      };
      assert.deepEqual(await marks(plain.page), { style: '', color: '', body: '', extra: '' });
      assert.deepEqual(await marks(vip.page), { style: '', color: ' réservé', body: ' réservé', extra: ' réservé' });
      // The host, the owner of the page, has the admin's choices and one of their own.
      assert.deepEqual(await marks(host.page), { style: '', color: ' réservé', body: ' réservé admin', extra: ' réservé propriétaire' });
      assert.deepEqual(await marks(other.page), { style: '', color: ' réservé', body: ' réservé admin', extra: ' réservé' });

      // Marked in the page too, for the style sheet.
      const editor = await openEditor(host.page);
      const classes = await editor.locator('.choice').evaluateAll((labels) => [...new Set(labels.map((label) => label.className))]);
      assert.deepEqual(classes, ['choice', 'choice reserved vip', 'choice reserved admin', 'choice reserved host']);
      // The first time this browser is the admin, it wears the admin's shape.
      assert.equal(mark((await checked(editor)).body), 'admin');
      assert.equal((await kept(host.page)).body >= 200, true);
      await host.page.keyboard.press('Escape');

      // A reserved choice, saved, is worn: the server passes it on.
      const reserved = await openEditor(vip.page);
      const color = (await choices(reserved)).color.find((one) => mark(one.label) === 'réservé')?.label ?? '';
      await choose(reserved, color);
      const worn = (await kept(vip.page)).color;
      const answer = vip.page.waitForResponse(
        (res) => res.url().includes('/api/queue?') && JSON.parse(decodeURIComponent(res.request().headers()['x-avatar'] ?? 'null'))?.color >= 100,
        { timeout: 5000 },
      );
      await reserved.getByRole('button', { name: 'Enregistrer' }).click();
      await reserved.waitFor({ state: 'hidden' });
      const look = await kept(vip.page);
      assert.ok(look.color >= 100 && look.color !== worn);
      const people = (await (await answer).json()).people;
      assert.equal(people.find((person) => person.you).avatar.color, look.color);
    },
  ));

test('the items found show among the choices, with how many there are and the chips held; one lost gives way', () =>
  inRoom(browser, [{ name: 'Alice' }, { name: 'Bob' }], async (alice, bob) => {
    const { page } = alice;
    // The items, as this page knows them: what the server would say this browser owns is made up here.
    const items = await page.evaluate(
      async (file) => (await import(file)).WON_ITEMS.map(({ id, list, n, name, rare, bonus }) => ({ id, list, n, name, rare, bonus })),
      '/won.js',
    );
    const counted = items.filter((item) => !item.bonus);
    const found = counted.find((item) => !item.rare);
    const rare = counted.find((item) => item.rare);
    assert.ok(found && rare);
    let owns = [found.id, rare.id];
    let chips = 1234;
    await page.route(/\/api\/queue\?/, async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      const response = await route.fetch();
      const json = await response.json();
      await route.fulfill({ response, json: { ...json, owns, chips } });
    });
    await page.reload();
    await page.locator('#crowd .walker.you').waitFor({ state: 'attached' });

    const editor = await openEditor(page);
    const fields = await choices(editor);
    assert.deepEqual(fields[found.list].filter((one) => mark(one.label).startsWith('trouvé')).map((one) => one.label), [`${found.name} (trouvé)`, ...(rare.list === found.list ? [`${rare.name} (trouvé, rare)`] : [])]);
    assert.ok(fields[rare.list].some((one) => one.label === `${rare.name} (trouvé, rare)`));
    // After the choices of its list.
    assert.equal(mark(fields[found.list].at(rare.list === found.list ? -2 : -1)?.label), 'trouvé');
    assert.deepEqual(await editor.locator('.choice.won').evaluateAll((labels) => labels.map((label) => label.className).sort()), ['choice won', 'choice won rare']);
    assert.equal(await editor.locator('#avatar-found').textContent(), `2 trouvés sur ${counted.length}`);
    assert.match(await editor.locator('#avatar-chips').textContent() ?? '', /^1\s234 jetons$/);

    // Worn in the preview…
    const drawn = () => editor.locator('#avatar-preview').evaluate((node) => node.outerHTML);
    await choose(editor, fields[found.list][0].label ?? '');
    const preview = await drawn();
    await choose(editor, `${found.name} (trouvé)`);
    assert.notEqual(await drawn(), preview);
    // …and lost while the editor is open: the choice goes, the first one of its list is checked instead.
    owns = [];
    chips = 1;
    // Something Bob does makes Alice's page ask again at once.
    await request(bob.page, 'nuit', 'Nuit Blanche');
    await editor.locator('.choice.won').first().waitFor({ state: 'detached' });
    const left = await choices(editor);
    assert.equal(left[found.list].findIndex((one) => one.checked), 0);
    assert.equal(await editor.locator('#avatar-found').textContent(), `0 trouvé sur ${counted.length}`);
    assert.equal(await editor.locator('#avatar-chips').textContent(), '1 jeton');
    assert.equal(await drawn(), preview);
    // Without a purse, no chips are said.
    chips = /** @type {any} */ (null);
    await request(bob.page, 'ciel', 'Ciel de néon');
    await editor.locator('#avatar-chips').waitFor({ state: 'hidden' });
    await page.keyboard.press('Escape');
  }));

test('on a phone the editor fits the screen, and scrolls to its buttons', () =>
  inRoom(browser, [{ name: 'Chef', admin: true, viewport: PHONE }], async ({ page }) => {
    const editor = await openEditor(page);
    const box = await editor.boundingBox();
    assert.ok(box);
    assert.equal(box.x, (PHONE.width - box.width) / 2);
    assert.ok(box.width <= PHONE.width - 32);
    assert.ok(box.y >= 16 && box.y + box.height <= PHONE.height - 16);
    // Every choice is within the window, the rows wrapping.
    const right = await editor.locator('.pick').evaluateAll((picks) => Math.max(...picks.map((pick) => pick.getBoundingClientRect().right)));
    assert.ok(right <= box.x + box.width);
    // The buttons are at the end: reached by scrolling, as any other part of it.
    const save = editor.getByRole('button', { name: 'Enregistrer' });
    await save.scrollIntoViewIfNeeded();
    const saveBox = await save.boundingBox();
    assert.ok(saveBox && saveBox.y + saveBox.height <= PHONE.height - 16);
    await save.click();
    await editor.waitFor({ state: 'hidden' });
  }));
