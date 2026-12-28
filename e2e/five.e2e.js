// @ts-check
// The high five: a click on someone else's character offers them a « Tope-là »;
// they are told at once, a hand goes up over the one who offers it for
// everyone, and a click on that character or on « Tope ! » takes it, for 20
// seconds. Then everyone sees the two come to each other and clap. An offer
// nobody takes lapses; a guest and someone in jail cannot; two who offer one to
// each other at once clap. On a phone too.
//
// Someone arriving does not stir the stream of events: the others see them at
// their next poll. So whoever offers comes last, and finds everyone there; the
// offer stirs the room, and every page then sees everyone.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { inRoom, launchBrowser, until, walker } from './harness.js';

let browser;
before(async () => {
  browser = await launchBrowser();
});
after(() => browser?.close());

const PHONE = { width: 390, height: 844 };

const picker = (/** @type {import('playwright-core').Page} */ page) => page.locator('#gift-picker');
/** The picker, opened for the character of `name`: another one may stand in front of theirs. */
const pickerFor = (/** @type {import('playwright-core').Page} */ page, name) =>
  page.locator('#gift-picker', { has: page.locator('#gift-for', { hasText: new RegExp(`^Pour ${name}$`) }) });
const notice = (/** @type {import('playwright-core').Page} */ page) => page.locator('#five-notice');
const offerButton = (/** @type {import('playwright-core').Page} */ page, name) => page.getByRole('button', { name: `Proposer un tope-là à ${name}` });

/** Whether `locator` shows up within `ms`. */
const showsUp = (/** @type {import('playwright-core').Locator} */ locator, ms = 1200) => locator.waitFor({ timeout: ms }).then(() => true, () => false);

/**
 * Clicks the character of `name` on `page` where it stands at that moment: it
 * walks, and a button, the toast or another character may be over it for a
 * while. Again, until `took()` says the click did what it was for, the pointer
 * moved away in between: a toast under it stays. `took` takes its time, about a
 * second: whoever stands in the way has walked on by the next click.
 */
async function tap(page, name, took) {
  const figure = walker(page, name).locator('.figure');
  for (let tries = 1; ; tries += 1) {
    const box = await figure.boundingBox();
    if (box) await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.6);
    if (await took()) return;
    assert.ok(tries < 8, `the character of ${name} could not be clicked`);
    // The picker of someone else in front of them, if that is what opened, and a toast under the pointer, go.
    await page.keyboard.press('Escape');
    await page.mouse.move(1, 1);
  }
}

/** Offers a high five to `name` from `page`: a click on their character, then « Tope-là ». */
async function offer(page, name) {
  await tap(page, name, () => showsUp(pickerFor(page, name)));
  await offerButton(page, name).click();
}

/**
 * Has `page` note, from now on, what a clap between `one` and `two` shows and
 * does not keep: its burst, and how near the two characters are while it is
 * there. The page notes it itself, as it happens: looked at from here only now
 * and then, a second of it could go by unseen.
 *
 * How near, twice: where the page sends them, which is what it answers for,
 * and where they are drawn. A walk begins with the next picture the browser
 * draws, and a page that is not the one in front may wait more than a second
 * for it: there, the two are sent side by side and still drawn apart.
 */
const watchClap = (page, one, two) =>
  page.evaluate(
    ([one, two]) => {
      const crowd = /** @type {HTMLElement} */ (document.getElementById('crowd'));
      const noted = document.body.dataset;
      const node = (name) =>
        /** @type {HTMLElement | undefined} */ ([...crowd.querySelectorAll('.walker')].find((node) => node.querySelector('.tag')?.textContent === name));
      // Where the page sends a character: the first number of the `translate` it sets.
      const sent = (name) => Number(/translate\((-?[\d.]+)px/.exec(node(name)?.style.transform ?? '')?.[1]);
      const drawn = (name) => Number(node(name)?.getBoundingClientRect().left);
      const nearest = (key, apart) => {
        if (Number.isFinite(apart) && !(Number(noted[key]) <= apart)) noted[key] = String(Math.round(apart));
      };
      const look = () => {
        // Only while the burst is there: two who walk past each other are near too.
        if (!crowd.querySelector('.five-burst')) return;
        noted.clapBurst = 'seen';
        nearest('clapSent', Math.abs(sent(one) - sent(two)));
        nearest('clapDrawn', Math.abs(drawn(one) - drawn(two)));
      };
      new MutationObserver(look).observe(crowd, { childList: true, subtree: true });
      setInterval(look, 50);
    },
    [one, two],
  );

/**
 * Waits until `page`, the screen of `whose`, has seen `one` and `two` clap
 * since watchClap: the burst, with the two sent as near as a clap brings them,
 * 40 pixels from one left side to the other. Says what it saw when that does
 * not come.
 */
async function clapSeen(page, whose, one, two) {
  try {
    await until(page, () => document.body.dataset.clapBurst === 'seen' && Number(document.body.dataset.clapSent) < 48);
  } catch {
    const { clapBurst, clapSent, clapDrawn } = await page.evaluate(() => ({ ...document.body.dataset }));
    const there = await page.evaluate(() =>
      [...document.querySelectorAll('#crowd .walker')].map((node) => `${node.querySelector('.tag')?.textContent} at ${Math.round(node.getBoundingClientRect().left)} (${node.className})`),
    );
    assert.fail(
      `on the screen of ${whose}, ${one} and ${two} did not clap: ${
        clapBurst ? `a burst, the two sent ${clapSent} px apart at the nearest and drawn ${clapDrawn} px apart` : 'no burst'
      }. There: ${there.join(', ')}`,
    );
  }
}

/** Takes out of `problems` those `expected(problem)` says were the point of the test: `count` of them. */
function expect(problems, count, expected) {
  const met = problems.filter(expected);
  assert.equal(met.length, count, problems.join('\n'));
  problems.splice(0, problems.length, ...problems.filter((problem) => !met.includes(problem)));
}

/** The admin's window: Options › Admin. */
async function openAdmin(page) {
  await page.getByRole('button', { name: 'Options' }).click();
  await page.getByRole('button', { name: 'Admin' }).click();
  const window = page.getByRole('dialog', { name: 'Admin' });
  await window.waitFor();
  return window;
}

test('a high five offered, told to whom it is for, taken with a click on the character, and seen clapping by all three', () =>
  inRoom(browser, [{ name: 'Zoé' }, { name: 'Bob' }, { name: 'Alice' }], async (zoe, bob, alice) => {
    await walker(alice.page, 'Bob').waitFor({ state: 'attached' });
    await offer(alice.page, 'Bob');
    // Her character asks it on her screen, where the toast would hide the crowd.
    await walker(alice.page, 'Alice').locator('.speech', { hasText: '✋ Tope-là, Bob ?' }).waitFor({ state: 'attached' });

    // Bob is told at once, without anything taken over: no focus moved, nothing to close.
    await notice(bob.page).getByText('Alice te propose un tope-là').waitFor();
    await notice(bob.page).getByRole('button', { name: 'Tope !' }).waitFor();
    assert.equal(await bob.page.evaluate(() => document.activeElement?.closest('#five-notice') ?? null), null);
    // A hand over Alice's head, for everyone; on Bob's screen, a ring round her to click on.
    for (const page of [zoe.page, bob.page, alice.page]) await walker(page, 'Alice').locator('.five-hand').waitFor();
    assert.equal(await walker(bob.page, 'Alice').evaluate((node) => node.classList.contains('offers-you')), true);
    assert.equal(await walker(zoe.page, 'Alice').evaluate((node) => node.classList.contains('offers-you')), false);
    // Nobody else is told.
    assert.equal(await notice(zoe.page).isHidden(), true);
    assert.equal(await notice(alice.page).isHidden(), true);

    // A click on Alice takes it: the two come to each other and clap, on every screen.
    for (const { page } of [zoe, bob, alice]) await watchClap(page, 'Alice', 'Bob');
    await tap(bob.page, 'Alice', () => notice(bob.page).waitFor({ state: 'hidden', timeout: 1200 }).then(() => true, () => false));
    for (const [whose, { page }] of Object.entries({ Zoé: zoe, Bob: bob, Alice: alice })) await clapSeen(page, whose, 'Alice', 'Bob');
    assert.equal(await picker(bob.page).isHidden(), true);

    // Then the hand is down, nothing is offered, and the two walk on, apart again.
    for (const page of [zoe.page, bob.page, alice.page]) {
      await walker(page, 'Alice').locator('.five-hand').waitFor({ state: 'hidden' });
      await page.locator('#crowd .five-burst').waitFor({ state: 'detached' });
    }
    assert.equal(await notice(bob.page).isHidden(), true);
    await until(zoe.page, () =>
      [...document.querySelectorAll('#crowd .walker')].some((node) => node.classList.contains('walking') && /^(Alice|Bob)$/.test(node.querySelector('.tag')?.textContent ?? '')),
    );
  }));

test('an offer nobody takes lapses after 20 seconds, the hand comes down, and the same one waits before offering again', { timeout: 60_000 }, () =>
  inRoom(browser, [{ name: 'Bob' }, { name: 'Alice' }], async (bob, alice) => {
    await walker(alice.page, 'Bob').waitFor({ state: 'attached' });
    await offer(alice.page, 'Bob');
    await notice(bob.page).getByText('Alice te propose un tope-là').waitFor();
    // While it is open, her hand is up on her own screen too, and her offer is off in her picker.
    await walker(alice.page, 'Alice').locator('.five-hand').waitFor();
    await tap(alice.page, 'Bob', () => showsUp(pickerFor(alice.page, 'Bob')));
    assert.equal(await offerButton(alice.page, 'Bob').isDisabled(), true);
    assert.equal(await offerButton(alice.page, 'Bob').textContent(), '✋ Ça attend…');
    await alice.page.keyboard.press('Escape');

    // Nobody takes it: it lapses on both screens.
    await notice(bob.page).waitFor({ state: 'hidden', timeout: 25_000 });
    for (const page of [bob.page, alice.page]) await walker(page, 'Alice').locator('.five-hand').waitFor({ state: 'hidden' });
    // A click on Alice now opens the picker: there is nothing left to take.
    await tap(bob.page, 'Alice', () => showsUp(pickerFor(bob.page, 'Alice')));
    await bob.page.keyboard.press('Escape');
    assert.equal(await alice.page.locator('#crowd .five-burst').count(), 0);

    // Alice waits before offering Bob another.
    await offer(alice.page, 'Bob');
    await alice.page.locator('#toast.error').getByText(/^Laisse souffler Bob : prochain tope-là possible dans \d+ s\.$/).waitFor();
    expect(alice.problems, 2, (problem) => /^HTTP 429: .*\/api\/queue$/.test(problem) || /status of 429/.test(problem));
  }));

test('someone in jail neither offers nor is offered one, an offer to them comes down, and a guest only watches', () =>
  inRoom(browser, [{ name: 'Chef', admin: true }, { name: 'Bob' }, { name: 'Cléo' }], async (boss, bob, cleo) => {
    await walker(cleo.page, 'Bob').waitFor({ state: 'attached' });
    await offer(cleo.page, 'Bob');
    await notice(bob.page).getByText('Cléo te propose un tope-là').waitFor();

    // The admin sends Bob to jail: the offer comes down, his notice goes.
    const window = await openAdmin(boss.page);
    await window.getByRole('list', { name: 'Personnes en ligne' }).getByRole('button', { name: 'Envoyer Bob en prison' }).click();
    await notice(bob.page).waitFor({ state: 'hidden' });
    for (const page of [bob.page, cleo.page]) await walker(page, 'Cléo').locator('.five-hand').waitFor({ state: 'hidden' });
    // In jail, his clicks on the others do nothing; theirs offer him no high five.
    const box = await walker(bob.page, 'Cléo').locator('.figure').boundingBox();
    if (box) await bob.page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.6);
    assert.equal(await showsUp(picker(bob.page), 800), false);
    await tap(cleo.page, 'Bob', () => showsUp(pickerFor(cleo.page, 'Bob')));
    assert.equal(await offerButton(cleo.page, 'Bob').isDisabled(), true);
    assert.equal(await offerButton(cleo.page, 'Bob').getAttribute('title'), 'En prison, pas de tope-là.');
    await cleo.page.keyboard.press('Escape');

    // Out of jail, then « sur invitation »: Bob, without a link, is a guest, and his clicks open nothing.
    await window.getByRole('list', { name: 'Personnes en ligne' }).getByRole('button', { name: 'Libérer Bob' }).click();
    await window.getByRole('group', { name: 'Rubriques de l’admin' }).getByRole('button', { name: 'Accès' }).click();
    await window.getByRole('button', { name: /^Passer la salle sur invitation/ }).click();
    await boss.page.getByRole('dialog').getByRole('button', { name: 'Passer sur invitation' }).last().click();
    await window.getByRole('button', { name: 'Fermer l’admin' }).click();
    await bob.page.locator('#guest-banner').waitFor();
    await walker(bob.page, 'Chef').waitFor({ state: 'attached' });
    const chef = await walker(bob.page, 'Chef').locator('.figure').boundingBox();
    if (chef) await bob.page.mouse.click(chef.x + chef.width / 2, chef.y + chef.height * 0.6);
    assert.equal(await showsUp(picker(bob.page), 800), false);
    // Nobody offers a guest one: he is not on the floor.
    await walker(boss.page, 'Bob').waitFor({ state: 'detached', timeout: 20_000 });
  }));

test('two who offer one to each other at the same moment clap', () =>
  inRoom(browser, [{ name: 'Bob' }, { name: 'Alice' }], async (bob, alice) => {
    // A word from Alice stirs the room: Bob sees her at once.
    const field = alice.page.getByRole('textbox', { name: 'Message pour toute la salle' });
    await field.fill('Salut');
    await field.press('Enter');
    await walker(bob.page, 'Alice').waitFor({ state: 'attached' });

    await tap(alice.page, 'Bob', () => showsUp(pickerFor(alice.page, 'Bob')));
    await tap(bob.page, 'Alice', () => showsUp(pickerFor(bob.page, 'Alice')));
    for (const { page } of [bob, alice]) await watchClap(page, 'Alice', 'Bob');
    await Promise.all([offerButton(alice.page, 'Bob').click(), offerButton(bob.page, 'Alice').click()]);
    for (const [whose, { page }] of Object.entries({ Bob: bob, Alice: alice })) await clapSeen(page, whose, 'Alice', 'Bob');
    // One offer, the other taking it: nothing is left open, and nobody is told to take one.
    for (const page of [bob.page, alice.page]) {
      for (const name of ['Alice', 'Bob']) await walker(page, name).locator('.five-hand').waitFor({ state: 'hidden' });
    }
    assert.equal(await notice(bob.page).isHidden(), true);
    assert.equal(await notice(alice.page).isHidden(), true);
  }));

test('on a phone, the picker and the notice fit the screen, and « Tope ! » takes it', () =>
  inRoom(browser, [{ name: 'Bob', viewport: PHONE }, { name: 'Alice', viewport: PHONE }], async (bob, alice) => {
    await walker(alice.page, 'Bob').waitFor({ state: 'attached' });
    await tap(alice.page, 'Bob', () => showsUp(pickerFor(alice.page, 'Bob')));
    const pick = await picker(alice.page).boundingBox();
    assert.ok(pick && pick.x >= 0 && pick.x + pick.width <= PHONE.width, `the picker inside the screen: ${JSON.stringify(pick)}`);
    await offerButton(alice.page, 'Bob').click();

    const told = notice(bob.page);
    await told.getByText('Alice te propose un tope-là').waitFor();
    const box = await told.boundingBox();
    assert.ok(box && box.x >= 0 && box.x + box.width <= PHONE.width, `the notice inside the screen: ${JSON.stringify(box)}`);
    // Above the heads of the crowd, so that the one who offers it stays in sight.
    const crowd = await bob.page.locator('#crowd').boundingBox();
    assert.ok(box && crowd && box.y + box.height <= crowd.y + 8, `the notice above the crowd: ${JSON.stringify([box, crowd])}`);

    for (const { page } of [bob, alice]) await watchClap(page, 'Alice', 'Bob');
    await told.getByRole('button', { name: 'Tope !' }).click();
    await told.waitFor({ state: 'hidden' });
    for (const [whose, { page }] of Object.entries({ Bob: bob, Alice: alice })) await clapSeen(page, whose, 'Alice', 'Bob');
  }));

test('with less motion, nobody walks and nothing bursts: the two say it where they stand', () =>
  inRoom(browser, [{ name: 'Bob' }, { name: 'Alice' }], async (bob, alice) => {
    for (const { page } of [bob, alice]) await page.emulateMedia({ reducedMotion: 'reduce' });
    await walker(alice.page, 'Bob').waitFor({ state: 'attached' });
    await offer(alice.page, 'Bob');
    await notice(bob.page).getByRole('button', { name: 'Tope !' }).click();
    for (const { page } of [bob, alice]) {
      for (const name of ['Alice', 'Bob']) await walker(page, name).locator('.speech', { hasText: '🙌 Tope !' }).waitFor({ state: 'attached' });
      assert.equal(await page.locator('#crowd .five-burst').count(), 0);
    }
  }));
