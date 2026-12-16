// @ts-check
// The card of what plays: the track and who asked for it, the progress bar that
// moves on between two polls, the vote to skip, the pause, the music in this
// browser and its volume, and the reactions, which this browser may put away.
// In scenery mode the same is written on the sky, with the one bar of the page.
// Where a state is hard to reach for real (the sound on its way, a server that
// fails, a track about to end), the polls of the page are changed on their way.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { inRoom, LENGTH_MS, launchBrowser, nowPlaying, request, until } from './harness.js';

let browser;
before(async () => {
  browser = await launchBrowser();
});
after(() => browser?.close());

const ALICE_AND_BOB = [{ name: 'Alice' }, { name: 'Bob' }];
const REACTIONS = ['🔥', '❤️', '😂', '👏', '💃', '🤘', '😴', '👎'];

/** Lets `patch(data)` change what the polls of `page` bring, as if the server had said it. */
async function patchPolls(page, patch) {
  const handler = async (/** @type {import('playwright-core').Route} */ route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const response = await route.fetch();
    await route.fulfill({ response, json: patch(await response.json()) });
  };
  const match = (/** @type {URL} */ url) => url.pathname === '/api/queue';
  await page.route(match, handler);
  return () => page.unroute(match, handler);
}

/** Has `visitor` write in the chat, and waits until their page has drawn it: the page has asked for the room meanwhile. */
async function pollAfterChat(visitor, text) {
  const field = visitor.page.getByRole('textbox', { name: 'Message pour toute la salle' });
  await field.fill(text);
  await field.press('Enter');
  await visitor.page.locator('#chat-list > li').filter({ hasText: text }).waitFor({ state: 'attached' });
}

/** Writes `text` in the chat of `page`, which then asks for the room. */
async function say(page, text) {
  const field = page.getByRole('textbox', { name: 'Message pour toute la salle' });
  await field.fill(text);
  await field.press('Enter');
}

/** Counts the polls `page` makes from now on: a function that says how many so far. */
function countPolls(page) {
  let count = 0;
  page.on('request', (asked) => {
    if (asked.method() === 'GET' && new URL(asked.url()).pathname === '/api/queue') count += 1;
  });
  return () => count;
}

/** Takes out of `visitor.problems` those that match `pattern`, and checks there were `count`, or some when it is not given. */
function expectProblems(visitor, pattern, count) {
  const seen = visitor.problems.filter((problem) => pattern.test(problem));
  if (count === undefined) assert.ok(seen.length > 0, visitor.problems.join('\n'));
  else assert.equal(seen.length, count, visitor.problems.join('\n'));
  visitor.problems.splice(0, visitor.problems.length, ...visitor.problems.filter((problem) => !seen.includes(problem)));
}

/** What the progress bar of `page` says: its times, its values, the share of the fill and where it is. */
const barState = (page) =>
  page.evaluate(() => {
    const bar = /** @type {HTMLElement} */ (document.getElementById('progress-bar'));
    const fill = /** @type {HTMLElement} */ (document.getElementById('progress-fill'));
    const progress = /** @type {HTMLElement} */ (document.getElementById('progress'));
    return {
      now: document.getElementById('progress-now')?.textContent,
      end: document.getElementById('progress-end')?.textContent,
      valuenow: Number(bar.getAttribute('aria-valuenow')),
      valuemax: bar.getAttribute('aria-valuemax'),
      valuetext: bar.getAttribute('aria-valuetext'),
      share: Number(fill.style.getPropertyValue('--fill-s')),
      x: Number.parseFloat(fill.style.getPropertyValue('--fill-x')),
      width: bar.getBoundingClientRect().width,
      idle: progress.classList.contains('idle'),
      hidden: progress.hidden,
      parent: progress.parentElement?.id || progress.parentElement?.className,
      after: progress.previousElementSibling?.className,
    };
  });

/** Notes, from now on, whether the fill of `page` was ever put somewhere without its glide. */
const watchJumps = (page) =>
  page.evaluate(() => {
    const fill = /** @type {HTMLElement} */ (document.getElementById('progress-fill'));
    /** @type {any} */ (window).jumps = 0;
    new MutationObserver((records) => {
      for (const record of records) if (/--fill-glide: 0s/.test(record.oldValue ?? '')) /** @type {any} */ (window).jumps += 1;
    }).observe(fill, { attributeFilter: ['style'], attributeOldValue: true });
  });
const jumps = (page) => page.evaluate(() => /** @type {any} */ (window).jumps);

test('nothing plays, then a track: the card, who asked for it, and the bar that moves on between two polls', () =>
  inRoom(browser, ALICE_AND_BOB, async (alice, bob) => {
    const card = nowPlaying(alice.page);
    // The same shape as a track, in grey; an empty bar keeps its place; no button to skip or pause.
    await card.locator('#now > .track.idle').waitFor();
    assert.equal(await card.locator('#now .title').textContent(), 'Rien en cours');
    assert.equal(await card.locator('#now .artist').textContent(), 'Demande un titre pour lancer la musique.');
    assert.equal(await card.locator('#now .cover').count(), 1);
    let bar = await barState(alice.page);
    assert.deepEqual([bar.now, bar.end, bar.valuenow, bar.valuetext, bar.idle, bar.hidden], ['–:––', '–:––', 0, 'Aucun titre', true, false]);
    assert.equal(await alice.page.locator('#skip').isHidden(), true);
    assert.equal(await alice.page.locator('#pause').isHidden(), true);

    await request(alice.page, 'nuit', 'Nuit Blanche');
    for (const [page, by] of [
      [alice.page, 'Ajouté par toi'],
      [bob.page, 'Ajouté par Alice'],
    ]) {
      const row = nowPlaying(page).locator('#now > .track');
      await row.locator('.title', { hasText: 'Nuit Blanche' }).waitFor();
      assert.equal(await row.getAttribute('class'), 'track');
      assert.equal(await row.locator('.artist').textContent(), 'Les Ondes');
      // The equalizer over the title, five bars that screen readers skip.
      assert.equal(await row.locator('.meta > .eq[aria-hidden="true"] > i').count(), 5);
      assert.equal(await row.locator('.meta > :first-child').getAttribute('class'), 'eq');
      // Who asked for it: their picture and their name; no cover, its plain square.
      const asker = row.locator('.meta > .by');
      assert.equal(await asker.textContent(), by);
      assert.equal(await asker.locator('.mini').count(), 1);
      assert.equal(await row.locator('div.cover').count(), 1);
      await page.getByRole('button', { name: /^Voter pour passer ce titre/ }).waitFor();
      await page.getByRole('button', { name: 'Mettre la musique en pause' }).waitFor();
    }

    // The bar: how long the track lasts, and where it is, which moves on every second on its own.
    await until(alice.page, () => document.getElementById('progress-end')?.textContent === '3:21');
    bar = await barState(alice.page);
    assert.equal(bar.idle, false);
    assert.equal(bar.valuemax, String(LENGTH_MS / 1000));
    assert.match(bar.valuetext ?? '', /^0:\d\d sur 3:21$/);
    const from = bar.valuenow;
    await until(alice.page, (from) => Number(document.getElementById('progress-bar')?.getAttribute('aria-valuenow')) >= from + 2, from);
    bar = await barState(alice.page);
    assert.equal(bar.now, `0:${String(bar.valuenow).padStart(2, '0')}`);
    // The end of the fill is where the track is, never shorter than its round end.
    const ms = bar.valuenow * 1000;
    assert.ok(Math.abs(bar.share - Math.max(6 / bar.width, ms / LENGTH_MS)) < 0.01, JSON.stringify(bar));
    assert.ok(Math.abs(bar.x - bar.share * bar.width) < 1, JSON.stringify(bar));

    // A poll that says the same leaves the track where it is.
    await alice.page.evaluate(() => {
      /** @type {any} */ (document.querySelector('#now > .track')).marked = true;
    });
    await pollAfterChat(alice, 'Rien de neuf');
    assert.equal(await alice.page.evaluate(() => /** @type {any} */ (document.querySelector('#now > .track')).marked), true);
  }));

test('the pause holds the music for everyone: the bar stops, the card dims, the button says what it does', () =>
  inRoom(browser, ALICE_AND_BOB, async (alice, bob) => {
    await request(alice.page, 'nuit', 'Nuit Blanche');
    for (const { page } of [alice, bob]) await nowPlaying(page).getByText('Nuit Blanche').waitFor();
    const pause = alice.page.getByRole('button', { name: 'Mettre la musique en pause' });
    assert.equal(await pause.getAttribute('title'), 'Mettre la musique en pause');
    await pause.click();
    for (const { page } of [alice, bob]) {
      const play = page.getByRole('button', { name: 'Relancer la musique' });
      await play.waitFor();
      assert.equal(await play.getAttribute('title'), 'Relancer la musique');
      await until(page, () => document.querySelector('.now')?.classList.contains('paused'));
    }
    // Paused, the bar holds.
    const held = (await barState(bob.page)).now;
    await bob.page.waitForTimeout(2200);
    assert.equal((await barState(bob.page)).now, held);

    // Bob plays it again: it goes on, for both.
    await bob.page.getByRole('button', { name: 'Relancer la musique' }).click();
    for (const { page } of [alice, bob]) {
      await page.getByRole('button', { name: 'Mettre la musique en pause' }).waitFor();
      await until(page, () => !document.querySelector('.now')?.classList.contains('paused'));
    }
    const going = (await barState(bob.page)).valuenow;
    await until(bob.page, (from) => Number(document.getElementById('progress-bar')?.getAttribute('aria-valuenow')) > from, going);
  }));

test('the vote to skip: its count and its words, the button that rests once voted, and a track that changed meanwhile', () =>
  inRoom(browser, ALICE_AND_BOB, async (alice, bob) => {
    await request(alice.page, 'nuit', 'Nuit Blanche');
    await request(alice.page, 'marche', 'Marche lente');
    for (const { page } of [alice, bob]) await nowPlaying(page).getByText('Nuit Blanche').waitFor();

    const skip = alice.page.locator('#skip');
    await alice.page.getByRole('button', { name: 'Voter pour passer ce titre : 0 vote sur 2' }).waitFor();
    assert.equal(await skip.getAttribute('title'), 'Passer le titre : le titre est passé dès que plus de la moitié des personnes en ligne ont voté.');
    assert.equal(await skip.locator('.votes').textContent(), '0/2');
    assert.equal(await skip.locator('svg').count(), 1);
    await skip.click();
    await alice.page.getByText('Vote enregistré : 1 sur 2.').waitFor();
    await alice.page.getByRole('button', { name: 'Tu as voté pour passer ce titre : 1 vote sur 2' }).waitFor();
    assert.equal(await skip.isDisabled(), true);
    assert.equal(await skip.getAttribute('class'), 'ghost icon voted');
    assert.equal(await skip.locator('.votes').textContent(), '1/2');
    assert.equal(await skip.getAttribute('title'), 'Tu as voté pour passer : le titre est passé dès que plus de la moitié des personnes en ligne ont voté.');
    // Bob sees the vote counted, and his own button is still there to press.
    await bob.page.getByRole('button', { name: 'Voter pour passer ce titre : 1 vote sur 2' }).waitFor();

    // Bob's page still shows a track that is no longer on: the server says so, and the page looks again.
    const unpatch = await patchPolls(bob.page, (data) => ({ ...data, playing: { ...data.playing, uri: 'youtube:track:gone0000000' } }));
    await pollAfterChat(bob, 'Encore là ?');
    const polls = countPolls(bob.page);
    await bob.page.locator('#skip').click();
    await bob.page.getByText("Ce titre n'est plus en cours de lecture.").waitFor();
    await until(bob.page, () => !(/** @type {HTMLButtonElement} */ (document.getElementById('skip')).disabled));
    assert.ok(polls() >= 1, 'the page looked again');
    expectProblems(bob, /^HTTP 409: .*\/api\/queue$|^console error: Failed to load resource/, 2);
    await unpatch();
    await pollAfterChat(bob, 'Le bon titre');

    // His real vote passes the track: the next one plays for both, with a new count.
    await bob.page.getByRole('button', { name: 'Voter pour passer ce titre : 1 vote sur 2' }).click();
    for (const { page } of [alice, bob]) {
      await nowPlaying(page).getByText('Marche lente').waitFor();
      await page.getByRole('button', { name: 'Voter pour passer ce titre : 0 vote sur 2' }).waitFor();
    }
  }));

test('the reactions: what a press sends and shows at once, and the button that puts them away, kept in this browser', () =>
  inRoom(browser, ALICE_AND_BOB, async (alice, bob) => {
    const row = alice.page.getByRole('group', { name: 'Réagir' });
    await row.getByRole('button').nth(REACTIONS.length - 1).waitFor();
    assert.deepEqual(await row.getByRole('button').allTextContents(), REACTIONS);
    assert.equal(await row.getByRole('button', { name: 'Réagir avec 🔥' }).getAttribute('class'), 'react');

    // A press: the emoji rises from Alice's character at once, and the server is told.
    const sent = alice.page.waitForRequest((asked) => asked.method() === 'POST' && new URL(asked.url()).pathname === '/api/queue');
    await row.getByRole('button', { name: 'Réagir avec 😂' }).click();
    assert.deepEqual((await sent).postDataJSON(), { react: '😂' });
    await alice.page.locator('#crowd .emote', { hasText: '😂' }).first().waitFor({ state: 'attached' });
    // Bob sees it too.
    await bob.page.locator('#crowd .emote', { hasText: '😂' }).first().waitFor({ state: 'attached' });

    // The button that puts them away: its words, and the choice kept for the next visit.
    const toggle = alice.page.locator('#react-toggle');
    assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
    assert.equal(await toggle.getAttribute('aria-label'), 'Masquer les réactions');
    assert.equal(await toggle.getAttribute('title'), 'Masquer les réactions');
    assert.equal(await toggle.getAttribute('aria-controls'), 'reactions');
    assert.equal(await toggle.locator('svg').count(), 1);
    await toggle.click();
    await row.waitFor({ state: 'hidden' });
    assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
    assert.equal(await toggle.getAttribute('aria-label'), 'Afficher les réactions');
    assert.equal(await toggle.getAttribute('title'), 'Afficher les réactions');
    assert.equal(await alice.page.evaluate(() => localStorage.getItem('sr_reactions')), 'off');
    await alice.page.reload();
    await alice.page.locator('#react-toggle[aria-pressed="false"]').waitFor();
    assert.equal(await alice.page.locator('#reactions').isHidden(), true);
    await alice.page.locator('#react-toggle').click();
    await row.waitFor();
    assert.equal(await alice.page.evaluate(() => localStorage.getItem('sr_reactions')), 'on');
    // Bob's choice is his own.
    assert.equal(await bob.page.getByRole('group', { name: 'Réagir' }).isVisible(), true);
  }));

test('the music in this browser: the button that turns it on and off, and the volume, kept', () =>
  inRoom(browser, [{ name: 'Alice' }], async ({ page }) => {
    const listen = page.locator('#listen');
    await page.getByRole('button', { name: 'Écouter la musique dans ce navigateur' }).waitFor();
    assert.equal(await listen.getAttribute('title'), 'Écouter la musique dans ce navigateur');
    assert.equal(await listen.getAttribute('class'), 'ghost icon call');
    assert.equal(await page.locator('#volume').isHidden(), true);

    await listen.click();
    await page.getByRole('button', { name: 'Couper la musique dans ce navigateur' }).waitFor();
    assert.equal(await listen.getAttribute('class'), 'ghost icon');
    assert.equal(await listen.getAttribute('title'), 'Couper la musique dans ce navigateur');
    const volume = page.getByRole('group', { name: 'Volume' });
    await volume.waitFor();
    assert.equal(await page.locator('#volume-level').textContent(), '60 %');
    assert.equal(await page.locator('#volume-slider').inputValue(), '60');

    await page.locator('#volume-slider').fill('35');
    await until(page, () => document.getElementById('volume-level')?.textContent === '35 %');
    const slider = page.locator('#volume-slider');
    assert.equal(await slider.getAttribute('aria-valuetext'), '35 %');
    assert.equal(await slider.evaluate((node) => node.style.getPropertyValue('--v')), '35%');
    assert.equal(await page.evaluate(() => localStorage.getItem('sr_volume')), '35');

    // The next visit finds it as it was left.
    await page.reload();
    await page.getByRole('button', { name: 'Couper la musique dans ce navigateur' }).waitFor();
    assert.equal(await page.locator('#volume-level').textContent(), '35 %');
    assert.equal(await page.locator('#volume-slider').inputValue(), '35');
    await page.locator('#listen').click();
    await page.getByRole('button', { name: 'Écouter la musique dans ce navigateur' }).waitFor();
    await volume.waitFor({ state: 'hidden' });
  }));

test('what the card says while the sound is on its way, and when the server fails', () =>
  inRoom(browser, [{ name: 'Alice' }], async (alice) => {
    const { page } = alice;
    const card = nowPlaying(page);
    await card.getByText('Rien en cours').waitFor();

    const unpatch = await patchPolls(page, (data) => ({ ...data, loading: true }));
    await pollAfterChat(alice, 'Ça vient ?');
    await card.locator('#now > .track.idle .title', { hasText: 'Chargement…' }).waitFor();
    assert.equal(await card.locator('#now .artist').textContent(), 'Ça arrive : le premier titre se charge.');
    await unpatch();
    await say(page, 'Le voilà');
    await card.locator('#now .title', { hasText: 'Rien en cours' }).waitFor();

    // A track plays, then the server fails: the card says why, and puts its buttons away.
    await request(page, 'nuit', 'Nuit Blanche');
    await card.getByText('Nuit Blanche').waitFor();
    const fail = (/** @type {import('playwright-core').Route} */ route) =>
      route.request().method() === 'GET'
        ? route.fulfill({ status: 500, json: { error: 'down', message: 'Le serveur est en panne.' } })
        : route.fallback();
    const match = (/** @type {URL} */ url) => url.pathname === '/api/queue';
    await page.route(match, fail);
    await say(page, 'Allô ?');
    const error = card.locator('#now > p.error');
    await error.waitFor();
    assert.equal(await error.textContent(), 'Le serveur est en panne.');
    assert.equal(await card.locator('#now > *').count(), 1);
    for (const id of ['skip', 'pause', 'react-toggle', 'reactions']) assert.equal(await page.locator(`#${id}`).isHidden(), true, id);
    const bar = await barState(page);
    assert.deepEqual([bar.now, bar.end, bar.valuetext, bar.idle], ['–:––', '–:––', 'Aucun titre', true]);
    assert.equal(await page.evaluate(() => document.querySelector('.now')?.classList.contains('paused')), false);

    // In scenery mode, the sky says it too.
    await page.getByRole('button', { name: 'Mode décor' }).click();
    const ident = page.locator('#ident');
    await ident.waitFor();
    assert.equal(await ident.getAttribute('data-state'), 'off');
    assert.equal(await page.locator('#ident-state').textContent(), 'Hors antenne');
    assert.equal(await page.locator('#ident-track .ident-title').textContent(), 'Signal perdu');
    assert.equal(await page.locator('#ident-track .ident-note').textContent(), 'Le serveur est en panne.');
    await page.keyboard.press('Escape');
    await ident.waitFor({ state: 'hidden' });

    await page.unroute(match, fail);
    await say(page, 'Revoilà');
    await card.getByText('Nuit Blanche').waitFor();
    await page.getByRole('group', { name: 'Réagir' }).waitFor();
    expectProblems(alice, /^HTTP 500: .*\/api\/queue(\?|$)|^console error: Failed to load resource/);
  }));

test('a guest watches: other words when nothing plays, and no button to skip, pause or react; in jail the buttons take no press', () =>
  inRoom(browser, [{ name: 'Chef', admin: true }, { name: 'Bob' }], async (boss, bob) => {
    const window = boss.page.getByRole('dialog', { name: 'Admin' });
    await boss.page.getByRole('button', { name: 'Options' }).click();
    await boss.page.getByRole('button', { name: 'Admin' }).click();
    await window.getByRole('group', { name: 'Rubriques de l’admin' }).getByRole('button', { name: 'Accès' }).click();
    await window.getByRole('button', { name: /^Passer la salle sur invitation/ }).click();
    await boss.page.getByRole('dialog').getByRole('button', { name: 'Passer sur invitation' }).last().click();

    const card = nowPlaying(bob.page);
    await card.locator('#now .artist', { hasText: 'La musique reprend dès que quelqu’un demande un titre.' }).waitFor();
    assert.equal(await bob.page.locator('#react-toggle').isHidden(), true);
    assert.equal(await bob.page.locator('#reactions').isHidden(), true);

    await window.getByRole('button', { name: 'Fermer l’admin' }).click();
    await request(boss.page, 'nuit', 'Nuit Blanche');
    await card.getByText('Nuit Blanche').waitFor();
    await card.getByText('Ajouté par Chef').waitFor();
    for (const id of ['skip', 'pause', 'react-toggle', 'reactions']) assert.equal(await bob.page.locator(`#${id}`).isHidden(), true, id);
    // The admin has them all.
    for (const id of ['skip', 'pause', 'react-toggle', 'reactions']) assert.equal(await boss.page.locator(`#${id}`).isVisible(), true, id);

    // Open again, then Bob in jail: he sees the buttons, and only the music, the reactions' and the lyrics' take a press.
    await boss.page.getByRole('button', { name: 'Options' }).click();
    await boss.page.getByRole('button', { name: 'Admin' }).click();
    await window.getByRole('group', { name: 'Rubriques de l’admin' }).getByRole('button', { name: 'Accès' }).click();
    await window.getByRole('button', { name: /^Rouvrir la salle à tous/ }).click();
    await boss.page.getByRole('dialog').getByRole('button', { name: 'Rouvrir', exact: true }).last().click();
    await bob.page.locator('#skip').waitFor();
    await window.getByRole('group', { name: 'Rubriques de l’admin' }).getByRole('button', { name: 'Salle' }).click();
    // Bob counts again among those present once the admin's page has looked.
    await boss.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await window.getByRole('list', { name: 'Personnes en ligne' }).getByRole('button', { name: 'Envoyer Bob en prison' }).click();
    await until(bob.page, () => document.body.classList.contains('in-jail'));
    const press = (id) => bob.page.locator(`#${id}`).evaluate((node) => getComputedStyle(node).pointerEvents);
    assert.deepEqual(
      [await press('skip'), await press('pause'), await press('listen'), await press('react-toggle'), await press('lyrics-button')],
      ['none', 'none', 'auto', 'auto', 'auto'],
    );
    assert.equal(await bob.page.locator('#reactions .react').first().evaluate((node) => getComputedStyle(node).pointerEvents), 'none');
  }));

test('in scenery mode what plays is written on the sky, with the one bar of the page, moved there and back without starting again', () =>
  inRoom(browser, [{ name: 'Alice' }], async (alice) => {
    const { page } = alice;
    const scene = page.getByRole('button', { name: 'Mode décor' });
    const ident = page.locator('#ident');

    // Nothing plays: radio silence, and no bar.
    await nowPlaying(page).getByText('Rien en cours').waitFor();
    await scene.click();
    await ident.waitFor();
    assert.equal(await ident.getAttribute('data-state'), 'off');
    assert.equal(await page.locator('#ident-state').textContent(), 'Hors antenne');
    assert.equal(await page.locator('#ident-track .ident-title').textContent(), 'Silence radio');
    assert.equal(await page.locator('#ident-track .ident-note').textContent(), 'Rien pour l’instant. Les demandes passeront dès que la musique tourne.');
    assert.equal((await barState(page)).parent, 'ident-body');
    await page.keyboard.press('Escape');
    await ident.waitFor({ state: 'hidden' });
    assert.equal((await barState(page)).after, 'now-row');

    await request(page, 'nuit', 'Nuit Blanche');
    await nowPlaying(page).getByText('Nuit Blanche').waitFor();
    await until(page, () => Number(document.getElementById('progress-bar')?.getAttribute('aria-valuenow')) >= 5);
    await page.evaluate(() => {
      /** @type {any} */ (document.getElementById('progress')).marked = true;
    });
    await watchJumps(page);
    const before = await barState(page);

    await scene.click();
    await until(page, () => document.getElementById('ident')?.dataset.state === 'on');
    assert.equal(await page.locator('#ident-state').textContent(), '');
    const title = page.locator('#ident-track .ident-title');
    assert.equal(await title.textContent(), 'Nuit Blanche');
    assert.equal(await title.getAttribute('class'), 'ident-title');
    assert.equal(await page.locator('#ident-track .ident-artist').textContent(), 'Les Ondes');
    const by = page.locator('#ident-track p.by');
    assert.equal(await by.textContent(), 'Demandé par toi');
    assert.equal(await by.locator('.mini').count(), 1);
    assert.equal(await page.locator('#ident .ident-cover').count(), 0);
    // The same bar, under the track, at once where it was: no glide back from the start.
    await until(page, () => document.getElementById('progress')?.parentElement?.id === 'ident-body');
    assert.equal(await page.evaluate(() => /** @type {any} */ (document.getElementById('progress')).marked), true);
    await until(page, () => {
      const bar = /** @type {HTMLElement} */ (document.getElementById('progress-bar'));
      const fill = /** @type {HTMLElement} */ (document.getElementById('progress-fill'));
      const x = Number.parseFloat(fill.style.getPropertyValue('--fill-x'));
      return Math.abs(x - Number(fill.style.getPropertyValue('--fill-s')) * bar.getBoundingClientRect().width) < 1;
    });
    const there = await barState(page);
    assert.notEqual(there.width, before.width);
    assert.ok(Math.abs(there.share - there.valuenow / (LENGTH_MS / 1000)) < 0.01, `${before.share} then ${JSON.stringify(there)}`);
    assert.ok((await jumps(page)) >= 1, 'the new width is taken without a glide');

    // Paused, the sky says so.
    const unpatch = await patchPolls(page, (data) => ({ ...data, progress: { ...data.progress, paused: true }, pause: { paused: true } }));
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await until(page, () => document.getElementById('ident')?.dataset.state === 'paused');
    assert.equal(await page.locator('#ident-state').textContent(), 'En pause');
    await unpatch();
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await until(page, () => document.getElementById('ident')?.dataset.state === 'on');

    // Back on the cards, the bar goes back after the track, the same node.
    await page.keyboard.press('Escape');
    await ident.waitFor({ state: 'hidden' });
    const back = await barState(page);
    assert.equal(back.after, 'now-row');
    assert.equal(await page.evaluate(() => /** @type {any} */ (document.getElementById('progress')).marked), true);
  }));

test('a long title, a cover and a cover that does not come, in the card and on the sky', () =>
  inRoom(browser, [{ name: 'Alice' }], async (alice) => {
    const { page } = alice;
    await request(page, 'nuit', 'Nuit Blanche');
    await nowPlaying(page).getByText('Nuit Blanche').waitFor();
    const long = `Une chanson au titre très long ${'la '.repeat(30)}fin`;
    let unpatch = await patchPolls(page, (data) => ({ ...data, playing: { ...data.playing, name: long, image: '/icons/icon-192.png' } }));
    await pollAfterChat(alice, 'Un long titre');
    const cover = nowPlaying(page).locator('#now img.cover');
    await cover.waitFor();
    assert.deepEqual(await cover.evaluate((img) => [img.getAttribute('src'), img.getAttribute('alt'), img.getAttribute('loading')]), ['/icons/icon-192.png', '', 'lazy']);
    assert.equal(await nowPlaying(page).locator('#now .title').textContent(), long);

    await page.getByRole('button', { name: 'Mode décor' }).click();
    const title = page.locator('#ident-track .ident-title');
    await title.waitFor();
    assert.equal(await title.textContent(), `${long.slice(0, 88).trimEnd()}…`);
    assert.equal(await title.getAttribute('class'), 'ident-title long longer');
    const sky = page.locator('#ident > img.ident-cover');
    await sky.waitFor();
    assert.equal(await sky.getAttribute('alt'), '');
    assert.equal(await page.evaluate(() => document.getElementById('ident')?.firstElementChild?.className), 'ident-cover');
    await page.keyboard.press('Escape');
    await unpatch();

    // A title of 30 letters is written smaller; a cover that does not come leaves its square, and nothing on the sky.
    unpatch = await patchPolls(page, (data) => ({ ...data, playing: { ...data.playing, name: 'Un titre de taille moyenne ici', image: '/icons/none.png' } }));
    await pollAfterChat(alice, 'Pas de pochette');
    await nowPlaying(page).getByText('Un titre de taille moyenne ici').waitFor();
    await nowPlaying(page).locator('#now div.cover').waitFor();
    assert.equal(await nowPlaying(page).locator('#now img').count(), 0);
    await page.getByRole('button', { name: 'Mode décor' }).click();
    await until(page, () => document.querySelector('#ident-track .ident-title')?.textContent === 'Un titre de taille moyenne ici');
    assert.equal(await title.getAttribute('class'), 'ident-title long');
    await until(page, () => !document.querySelector('#ident .ident-cover'));
    await page.keyboard.press('Escape');
    await unpatch();
    expectProblems(alice, /^HTTP 404: .*\/icons\/none\.png$|^console error: Failed to load resource/);
  }));

test('the bar jumps without its glide to a new track, holds while paused, and the page looks again when the track ends', () =>
  inRoom(browser, ALICE_AND_BOB, async (alice, bob) => {
    const { page } = alice;
    await request(page, 'nuit', 'Nuit Blanche');
    await request(page, 'marche', 'Marche lente');
    await nowPlaying(page).getByText('Nuit Blanche').waitFor();
    await until(page, () => Number(document.getElementById('progress-bar')?.getAttribute('aria-valuenow')) >= 3);
    await watchJumps(page);
    // Ticks glide.
    await page.waitForTimeout(1500);
    assert.equal(await jumps(page), 0);
    // A new track starts from the left at once.
    await page.getByRole('button', { name: 'Voter pour passer ce titre : 0 vote sur 2' }).click();
    await bob.page.getByRole('button', { name: 'Voter pour passer ce titre : 1 vote sur 2' }).click();
    await nowPlaying(page).getByText('Marche lente').waitFor();
    await until(page, () => /** @type {any} */ (window).jumps >= 1);
    assert.ok((await barState(page)).valuenow <= 2);

    // The track is about to end: the page asks again then, without waiting for its next poll.
    const near = LENGTH_MS - 1500;
    let unpatch = await patchPolls(page, (data) => ({ ...data, progress: { ...data.progress, ms: near } }));
    await pollAfterChat(alice, 'Bientôt fini');
    const polls = countPolls(page);
    await until(page, () => document.getElementById('progress-now')?.textContent?.startsWith('3:1'));
    await page.waitForTimeout(4000);
    assert.ok(polls() >= 2, `asked ${polls()} times`);
    await unpatch();

    // Paused near the end: nothing to wait for.
    unpatch = await patchPolls(page, (data) => ({ ...data, progress: { ms: near, paused: true }, pause: { paused: true } }));
    await pollAfterChat(alice, 'En pause');
    await until(page, () => document.querySelector('.now')?.classList.contains('paused'));
    // The stream may bring one more look at the chat: past it, the page is quiet.
    await page.waitForTimeout(1000);
    const quiet = countPolls(page);
    const held = (await barState(page)).now;
    await page.waitForTimeout(3500);
    assert.equal(quiet(), 0);
    assert.equal((await barState(page)).now, held);
    await unpatch();
  }));
