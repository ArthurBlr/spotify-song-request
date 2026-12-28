// @ts-check
// A game offered from a character: a click on someone else's character offers
// « Défier… », which unfolds the games of the room; the one chosen waits at the
// table for that person alone. They are told at once, as for a high five, and
// take it up with « Relever » or a click on the challenger's character; then
// the game is played as any other, while whoever watches sees for whom it
// waited and cannot sit. A challenge nobody takes lapses after a minute, both
// told; the picker says when the table is taken; a guest and someone in jail
// neither challenge nor are challenged. On a phone too.
//
// Someone arriving does not stir the stream of events: the others see them at
// their next poll. So whoever challenges comes last, and finds everyone there;
// the challenge stirs the room, and every page then sees everyone.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { inRoom, launchBrowser, walker } from './harness.js';

let browser;
before(async () => {
  browser = await launchBrowser();
});
after(() => browser?.close());

/** @typedef {import('playwright-core').Page} Page */

const PHONE = { width: 390, height: 844 };

const picker = (/** @type {Page} */ page) => page.locator('#gift-picker');
/** The picker, opened for the character of `name`: another one may stand in front of theirs. */
const pickerFor = (/** @type {Page} */ page, name) => page.locator('#gift-picker', { has: page.locator('#gift-for', { hasText: new RegExp(`^Pour ${name}$`) }) });
const dareButton = (/** @type {Page} */ page, name) => page.getByRole('button', { name: `Défier ${name}`, exact: true });
const notice = (/** @type {Page} */ page) => page.locator('#dare-notice');
const gamesDialog = (/** @type {Page} */ page) => page.getByRole('dialog', { name: 'Jeux' });
const status = (/** @type {Page} */ page) => gamesDialog(page).getByRole('status');
/** The square at column `col` and row `row` of the duel, counted from 1, as a screen reader names it. */
const square = (/** @type {Page} */ page, col, row) => gamesDialog(page).getByRole('button', { name: new RegExp(`^Colonne ${col}, ligne ${row}, `) });

/** Whether `locator` shows up within `ms`. */
const showsUp = (/** @type {import('playwright-core').Locator} */ locator, ms = 1200) => locator.waitFor({ timeout: ms }).then(() => true, () => false);

/**
 * Clicks the character of `name` on `page` where it stands at that moment: it
 * walks, and a button or the toast may be over it for a while. Again, until
 * `took()` says the click did what it was for, the pointer moved away in
 * between: a toast under it stays.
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

/** Opens the picker of `name` on `page`, and unfolds the games to challenge them to. */
async function unfold(page, name) {
  await tap(page, name, () => showsUp(pickerFor(page, name)));
  await dareButton(page, name).click();
  await page.locator('#dare-choices').waitFor();
}

/** Challenges `name` from `page` to the game whose words are `words`: « en duel ». */
async function dare(page, name, words) {
  await unfold(page, name);
  await page.getByRole('button', { name: `Défier ${name} ${words}` }).click();
}

/** `page` puts a token on the square at `col`, `row` of the duel, and waits for it to be theirs. */
async function put(/** @type {Page} */ page, col, row) {
  await square(page, col, row).click();
  await gamesDialog(page).getByRole('button', { name: `Colonne ${col}, ligne ${row}, toi` }).waitFor();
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

test('a duel offered from a character, told to whom it is for, taken up, and played while a third watches and cannot sit', () =>
  inRoom(browser, [{ name: 'Zoé' }, { name: 'Bob' }, { name: 'Alice' }], async (zoe, bob, alice) => {
    await walker(alice.page, 'Bob').waitFor({ state: 'attached' });
    await unfold(alice.page, 'Bob');
    // One choice per game of the room, from the list the server gives.
    const choices = await alice.page.locator('#dare-choices button').allTextContents();
    assert.deepEqual(choices, ['Défier en duel', 'Défier à la bataille navale']);
    await alice.page.getByRole('button', { name: 'Défier Bob en duel' }).click();
    assert.equal(await picker(alice.page).isHidden(), true);

    // Alice's window opens on the table that waits for Bob, a minute at most.
    await status(alice.page).getByText('En attente de Bob…').waitFor();
    await gamesDialog(alice.page).getByText('Place de Bob').waitFor();
    await gamesDialog(alice.page).getByRole('timer', { name: /^Temps pour relever le défi : (59|60) s$/ }).waitFor();

    // Bob is told at once, without anything taken over; the dot of « Jeux » lights for him alone.
    await notice(bob.page).getByText('Alice te défie en duel').waitFor();
    assert.equal(await bob.page.evaluate(() => document.activeElement?.closest('#dare-notice') ?? null), null);
    await bob.page.getByRole('button', { name: 'Jeux · un défi t’attend' }).waitFor();
    assert.equal(await walker(bob.page, 'Alice').evaluate((node) => node.classList.contains('dares-you')), true);
    assert.equal(await notice(zoe.page).isHidden(), true);
    assert.equal(await zoe.page.locator('#games-dot').isHidden(), true);

    // Zoé watches: she reads for whom the table waits, and has no seat to take.
    await zoe.page.getByRole('button', { name: /^Jeux/ }).click();
    await status(zoe.page).getByText('Alice défie Bob en duel.').waitFor();
    await gamesDialog(zoe.page).getByText('Ce défi est pour Bob : toi, tu regardes.').waitFor();
    assert.equal(await gamesDialog(zoe.page).getByRole('button', { name: 'Relever le défi' }).count(), 0);
    // Asked anyway, the server says no, in its own words.
    const refused = await zoe.page.evaluate(async () => {
      const res = await fetch('/api/game', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ join: true }) });
      return [res.status, (await res.json()).error];
    });
    assert.deepEqual(refused, [409, 'dared_other']);
    expect(zoe.problems, 2, (problem) => /^HTTP 409: .*\/api\/game$/.test(problem) || /status of 409/.test(problem));

    // « Relever »: Bob sits, his window opens on the game, and Alice plays first.
    await notice(bob.page).getByRole('button', { name: 'Relever' }).click();
    await notice(bob.page).waitFor({ state: 'hidden' });
    await status(bob.page).getByText('Au tour d’Alice.').waitFor();
    await status(alice.page).getByText('À toi de jouer.').waitFor();
    await status(zoe.page).getByText('Au tour d’Alice.').waitFor();
    await put(alice.page, 1, 1);
    await put(bob.page, 2, 1);
    await status(alice.page).getByText('À toi de jouer.').waitFor();
    await gamesDialog(zoe.page).getByRole('button', { name: 'Colonne 2, ligne 1, Bob' }).waitFor();
    assert.equal(await bob.page.locator('#games-dot').isHidden(), true);
  }));

test('a challenge nobody takes lapses after a minute: the table is free again, and both are told', { timeout: 120_000 }, () =>
  inRoom(browser, [{ name: 'Bob' }, { name: 'Alice' }], async (bob, alice) => {
    await walker(alice.page, 'Bob').waitFor({ state: 'attached' });
    await dare(alice.page, 'Bob', 'à la bataille navale');
    await notice(bob.page).getByText('Alice te défie à la bataille navale').waitFor();
    await status(alice.page).getByText('En attente de Bob…').waitFor();
    await gamesDialog(alice.page).getByRole('button', { name: 'Fermer' }).click();

    // While it waits, her picker says so, and does nothing.
    await tap(alice.page, 'Bob', () => showsUp(pickerFor(alice.page, 'Bob')));
    assert.equal(await dareButton(alice.page, 'Bob').isDisabled(), true);
    assert.equal(await dareButton(alice.page, 'Bob').textContent(), '⚔️ Ça attend…');
    await alice.page.keyboard.press('Escape');

    // Nobody takes it: a minute later, the table is free, and each is told in a word.
    await alice.page.locator('#toast').getByText('Temps écoulé : Bob n’a pas relevé ton défi.').waitFor({ timeout: 70_000 });
    await bob.page.locator('#toast').getByText('Temps écoulé : Alice ne te défie plus.').waitFor();
    await notice(bob.page).waitFor({ state: 'hidden' });
    await bob.page.locator('#games-dot').waitFor({ state: 'hidden' });
    assert.equal(await walker(bob.page, 'Alice').evaluate((node) => node.classList.contains('dares-you')), false);
    await alice.page.getByRole('button', { name: /^Jeux/ }).click();
    await gamesDialog(alice.page).getByRole('button', { name: 'Lancer un duel' }).waitFor();
  }));

test('while the table is taken the picker says so; free again, a challenge is taken up with a click on the challenger', () =>
  inRoom(browser, [{ name: 'Ana' }, { name: 'Cléo' }, { name: 'Bob' }], async (ana, cleo, bob) => {
    // Ana opens a duel for anyone, from « Jeux »: as it always was.
    await ana.page.getByRole('button', { name: /^Jeux/ }).click();
    await gamesDialog(ana.page).getByRole('button', { name: 'Lancer un duel' }).click();
    await status(ana.page).getByText('En attente d’un adversaire…').waitFor();
    await bob.page.getByRole('button', { name: 'Jeux · un défi t’attend' }).waitFor();

    await walker(bob.page, 'Cléo').waitFor({ state: 'attached' });
    await tap(bob.page, 'Cléo', () => showsUp(pickerFor(bob.page, 'Cléo')));
    const taken = dareButton(bob.page, 'Cléo');
    assert.equal(await taken.isDisabled(), true);
    assert.equal(await taken.textContent(), '⚔️ Table prise');
    assert.equal(await taken.getAttribute('title'), 'Une partie est déjà sur la table : attends qu’elle finisse.');
    await bob.page.keyboard.press('Escape');

    // Ana takes hers back: the table is free, and Bob challenges Cléo.
    await gamesDialog(ana.page).getByRole('button', { name: 'Annuler' }).click();
    await bob.page.locator('#games-dot').waitFor({ state: 'hidden' });
    await dare(bob.page, 'Cléo', 'à la bataille navale');
    await notice(cleo.page).getByText('Bob te défie à la bataille navale').waitFor();
    // Not for Ana: no dot for her.
    await status(ana.page).getByText('Bob défie Cléo à la bataille navale.').waitFor();
    assert.equal(await ana.page.locator('#games-dot').isHidden(), true);

    // A click on Bob takes it up, as the notice would: Cléo's window opens on the battle.
    await tap(cleo.page, 'Bob', () => notice(cleo.page).isHidden());
    await gamesDialog(cleo.page).getByRole('heading', { name: 'Bataille navale' }).waitFor();
    await status(cleo.page).getByText('Au tour de Bob.').waitFor();
    await gamesDialog(bob.page).getByText('Place ta flotte : « Mélanger » en propose une autre, « Prêt » la met à l’eau.').waitFor();
    assert.equal(await picker(cleo.page).isHidden(), true);
  }));

test('someone in jail is neither challenged nor challenges, a challenge to them falls, and a guest only watches', () =>
  inRoom(browser, [{ name: 'Chef', admin: true }, { name: 'Bob' }, { name: 'Cléo' }], async (boss, bob, cleo) => {
    await walker(cleo.page, 'Bob').waitFor({ state: 'attached' });
    await dare(cleo.page, 'Bob', 'en duel');
    await notice(bob.page).getByText('Cléo te défie en duel').waitFor();

    // The admin sends Bob to jail: the challenge falls, and both are told.
    const window = await openAdmin(boss.page);
    await window.getByRole('list', { name: 'Personnes en ligne' }).getByRole('button', { name: 'Envoyer Bob en prison' }).click();
    await notice(bob.page).waitFor({ state: 'hidden' });
    await cleo.page.locator('#toast').getByText('Bob part en prison : ton défi tombe.').waitFor();
    await bob.page.locator('#toast').getByText('En prison : le défi tombe.').waitFor();
    // His clicks on the others open nothing; theirs offer him no game.
    const box = await walker(bob.page, 'Cléo').locator('.figure').boundingBox();
    if (box) await bob.page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.6);
    assert.equal(await showsUp(picker(bob.page), 800), false);
    await tap(cleo.page, 'Bob', () => showsUp(pickerFor(cleo.page, 'Bob')));
    assert.equal(await dareButton(cleo.page, 'Bob').isDisabled(), true);
    assert.equal(await dareButton(cleo.page, 'Bob').getAttribute('title'), 'En prison, pas de défi.');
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
    // Nobody challenges a guest: he is not on the floor.
    await walker(boss.page, 'Bob').waitFor({ state: 'detached', timeout: 20_000 });
  }));

test('on a phone, the picker and the notices fit the screen, a high five and a game at once', () =>
  inRoom(browser, [{ name: 'Bob', viewport: PHONE }, { name: 'Alice', viewport: PHONE }], async (bob, alice) => {
    await walker(alice.page, 'Bob').waitFor({ state: 'attached' });
    await unfold(alice.page, 'Bob');
    const pick = await picker(alice.page).boundingBox();
    assert.ok(pick && pick.x >= 0 && pick.x + pick.width <= PHONE.width && pick.y >= 0, `the picker inside the screen: ${JSON.stringify(pick)}`);
    for (const choice of await alice.page.locator('#dare-choices button').all()) {
      const box = await choice.boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= PHONE.width, `a choice inside the screen: ${JSON.stringify(box)}`);
    }
    await alice.page.getByRole('button', { name: 'Défier Bob en duel' }).click();
    await status(alice.page).getByText('En attente de Bob…').waitFor();
    await gamesDialog(alice.page).getByRole('button', { name: 'Fermer' }).click();
    // And a high five on top of it.
    await tap(alice.page, 'Bob', () => showsUp(pickerFor(alice.page, 'Bob')));
    await alice.page.getByRole('button', { name: 'Proposer un tope-là à Bob' }).click();

    const game = notice(bob.page);
    const five = bob.page.locator('#five-notice');
    await game.getByText('Alice te défie en duel').waitFor();
    await five.getByText('Alice te propose un tope-là').waitFor();
    const [one, two, crowd] = [await game.boundingBox(), await five.boundingBox(), await bob.page.locator('#crowd').boundingBox()];
    assert.ok(one && two && crowd);
    for (const box of [one, two]) assert.ok(box.x >= 0 && box.x + box.width <= PHONE.width, `a notice inside the screen: ${JSON.stringify(box)}`);
    // One above the other, the game on top, both above the heads of the crowd.
    assert.ok(one.y + one.height <= two.y, `the notices stacked: ${JSON.stringify([one, two])}`);
    assert.ok(two.y + two.height <= crowd.y + 8, `the notices above the crowd: ${JSON.stringify([two, crowd])}`);

    await game.getByRole('button', { name: 'Relever' }).click();
    await status(bob.page).getByText('Au tour d’Alice.').waitFor();
    // The high five still waits for him.
    assert.equal(await five.isVisible(), true);
  }));
