// @ts-check
// « Accès et activité », the admin's dialog: a link for each person, what they
// did, and what happened in the room. Opened from Options › Admin › Accès.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { inRoom, launchBrowser, request } from './harness.js';

let browser;
before(async () => {
  browser = await launchBrowser();
});
after(() => browser?.close());

/** Opens Options › Admin › Accès › « Accès et activité »: the dialog. */
async function openPeople(page) {
  await page.getByRole('button', { name: 'Options' }).click();
  await page.getByRole('button', { name: 'Admin' }).click();
  const admin = page.getByRole('dialog', { name: 'Admin' });
  await admin.getByRole('group', { name: 'Rubriques de l’admin' }).getByRole('button', { name: 'Accès' }).click();
  await admin.getByRole('button', { name: '👥 Accès et activité' }).click();
  const dialog = page.getByRole('dialog', { name: 'Accès et activité' });
  await dialog.waitFor();
  return dialog;
}

test('the admin gives someone a link, another one, a new name, takes their access away and back, then deletes them', () =>
  inRoom(browser, [{ name: 'Chef', admin: true }], async ({ page }) => {
    const dialog = await openPeople(page);
    const asked = page.getByRole('dialog').filter({ has: page.getByRole('button', { name: 'Annuler', exact: true }) }).last();
    const people = dialog.getByRole('list', { name: 'Personnes' });
    const fresh = dialog.locator('.people-fresh');

    // Who may act and who is here, and what a room kept in memory risks.
    await dialog.getByText('Ouvert à tous : avec ou sans lien, chacun agit').waitFor();
    await dialog.getByText(/^1 personne en ligne · 0 avec un lien · /).waitFor();
    await dialog.getByText(/Sans base Redis, cette liste, les liens et l’activité vivent en mémoire/).waitFor();
    await dialog.getByText('Personne pour l’instant. Ajoute un prénom : la page te donne son lien, à lui envoyer.').waitFor();

    // Without a first name, the form says so and sends nothing.
    await dialog.getByRole('button', { name: 'Ajouter', exact: true }).click();
    await dialog.getByRole('alert').getByText('Écris d’abord son prénom.').waitFor();

    // A first name: the link shows this once, to copy.
    await dialog.getByRole('textbox', { name: 'Prénom de la personne' }).fill('Zoé');
    await dialog.getByRole('button', { name: 'Ajouter', exact: true }).click();
    await fresh.getByText('Lien personnel de Zoé').waitFor();
    const link = await fresh.getByRole('textbox', { name: 'Lien personnel de Zoé' }).inputValue();
    assert.match(link, /^http:\/\/127\.0\.0\.1:\d+\/\S+$/);
    assert.equal(await dialog.getByRole('textbox', { name: 'Prénom de la personne' }).inputValue(), '');
    assert.equal(await dialog.getByRole('alert').count(), 0);
    await fresh.getByRole('button', { name: 'Copier le lien de Zoé' }).click();
    await fresh.getByRole('button', { name: 'Copier le lien de Zoé' }).getByText('Copié ✓').waitFor();
    await fresh.getByRole('button', { name: 'Fermer le lien' }).click();
    await fresh.waitFor({ state: 'hidden' });

    // Her card: nothing opened yet, nothing done, one link of ten.
    const card = people.getByRole('listitem').filter({ hasText: 'Zoé' });
    await card.getByText('Lien pas encore ouvert').waitFor();
    await card.getByText('1 sur 10').waitFor();
    assert.deepEqual(await card.getByRole('columnheader').allTextContents(), ['', 'Titres', 'Votes', 'Messages', 'Sons', 'En ligne']);
    assert.deepEqual(await card.getByRole('rowheader').allTextContents(), ['Aujourd’hui', '7 jours']);
    assert.equal(await dialog.locator('.people-count').textContent(), '1');

    // One more link: another address, and the count follows.
    await card.getByRole('button', { name: /^Donner un lien de plus à Zoé/ }).click();
    await fresh.getByText('Un lien de plus pour Zoé').waitFor();
    assert.notEqual(await fresh.getByRole('textbox', { name: 'Lien personnel de Zoé' }).inputValue(), link);
    await card.getByText('2 sur 10').waitFor();

    // All her links for a new one: asked first.
    await card.getByRole('button', { name: 'Remplacer tous les liens de Zoé par un nouveau' }).click();
    await asked.getByText(/^Zoé reçoit un nouveau lien\. Ses 2 liens ne marcheront plus/).waitFor();
    await asked.getByRole('button', { name: 'Remplacer' }).click();
    await fresh.getByText('Nouveau lien pour Zoé').waitFor();
    await card.getByText('1 sur 10').waitFor();

    // A new first name, after one that was given up.
    await card.getByRole('button', { name: 'Renommer Zoé' }).click();
    await card.getByRole('textbox', { name: 'Nouveau prénom pour Zoé' }).fill('Jamais gardé');
    await card.getByRole('button', { name: 'Annuler' }).click();
    await card.getByRole('button', { name: 'Renommer Zoé' }).click();
    assert.equal(await card.getByRole('textbox', { name: 'Nouveau prénom pour Zoé' }).inputValue(), 'Zoé');
    await card.getByRole('textbox', { name: 'Nouveau prénom pour Zoé' }).fill('Zoé B.');
    await card.getByRole('button', { name: 'Renommer', exact: true }).click();
    const renamed = people.getByRole('listitem').filter({ hasText: 'Zoé B.' });
    await renamed.getByRole('button', { name: 'Renommer Zoé B.' }).waitFor();

    // Her access taken away, and given back.
    await renamed.getByRole('button', { name: 'Retirer son accès à Zoé B.' }).click();
    await page.getByText('Zoé B. n’a plus accès : ses navigateurs le perdent à leur prochaine requête.').waitFor();
    await renamed.getByText(/^Accès retiré à \d\d:\d\d$/).waitFor();
    await renamed.getByRole('button', { name: 'Rendre son accès à Zoé B.' }).click();
    await renamed.getByText('Lien pas encore ouvert').waitFor();

    // Deleted, behind a question.
    await renamed.getByRole('button', { name: 'Supprimer Zoé B.' }).click();
    await asked.getByText(/^Son lien ne marchera plus, et ses comptes s’effacent\./).waitFor();
    await asked.getByRole('button', { name: 'Supprimer' }).click();
    await dialog.getByText('Personne pour l’instant. Ajoute un prénom : la page te donne son lien, à lui envoyer.').waitFor();
    assert.equal(await people.getByRole('listitem').count(), 0);
  }));

test('the activity says what happened in the room since someone has a link, for everyone or for one person', () =>
  inRoom(browser, [{ name: 'Chef', admin: true }], async ({ page }) => {
    let dialog = await openPeople(page);
    const lines = () => dialog.getByRole('list', { name: 'Ce qui s’est passé, le plus récent d’abord' });
    const filter = () => dialog.getByRole('combobox', { name: 'Montrer l’activité de' });

    // Nothing is written down while nobody has a link.
    await dialog.getByText('Rien pour l’instant.').waitFor();
    assert.deepEqual(await filter().getByRole('option').allTextContents(), ['Toute la salle', 'Sans lien']);
    await dialog.getByRole('textbox', { name: 'Prénom de la personne' }).fill('Zoé');
    await dialog.getByRole('button', { name: 'Ajouter', exact: true }).click();
    await dialog.locator('.people-fresh').getByText('Lien personnel de Zoé').waitFor();
    assert.deepEqual(await filter().getByRole('option').allTextContents(), ['Toute la salle', 'Sans lien', 'Zoé']);
    await dialog.getByRole('button', { name: 'Fermer', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: 'Fermer l’admin' }).click();

    await request(page, 'nuit', 'Nuit Blanche');

    // Opened again: the link that was shown is gone, and the request is there, under the day.
    dialog = await openPeople(page);
    await dialog.locator('.people-fresh').waitFor({ state: 'hidden' });
    await lines().getByText('Aujourd’hui', { exact: true }).waitFor();
    await lines().getByRole('listitem').filter({ hasText: /^\d\d:\d\dAdmin Chef demande « Nuit Blanche »/ }).waitFor();

    // Zoé did nothing yet.
    await dialog.getByRole('button', { name: 'Voir l’activité de Zoé' }).click();
    await dialog.getByText('Rien pour l’instant.').waitFor();
    assert.equal(await filter().inputValue(), await filter().getByRole('option', { name: 'Zoé' }).getAttribute('value'));
    assert.equal(await lines().getByRole('listitem').count(), 0);

    // Back to the whole room.
    await filter().selectOption({ label: 'Toute la salle' });
    await lines().getByRole('listitem').filter({ hasText: 'demande « Nuit Blanche »' }).waitFor();
  }));
