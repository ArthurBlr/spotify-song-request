// « Accès et activité », the admin's dialog: the people with a personal link,
// what each did today and over seven days, and what happened in the room.
// Fetched by the page the first time the admin opens it, with its own sheet
// (people.css): nobody else pays for it. Everything here is checked again by
// the server (api/people.js), which answers the admin only.

let page = null; // { api, toast, confirm }: the page's own ways
let dialog = null;
let refreshTimer = 0;
let filter = ''; // the person whose activity shows: '' for everyone, 'anon' for those without a link
let renaming = null; // the id of the person whose name is being changed: their card is left alone meanwhile
let last = null; // what the server said last
let loading = null;

const REFRESH_MS = 15_000;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(text, className, label, run) {
  const node = el('button', className, text);
  node.type = 'button';
  if (label) node.setAttribute('aria-label', label);
  node.addEventListener('click', run);
  return node;
}

const part = (name) => dialog.querySelector(`[data-part="${name}"]`);

// --- Times and counts, as people read them ----------------------------------------------------

const time = (at) => new Date(at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
const dayStart = (at) => new Date(at).setHours(0, 0, 0, 0);

/** When something happened: 14:05 today, hier 14:05, lun. 14:05 within the week, 3 déc. 14:05 before. */
function when(at, now) {
  const days = Math.round((dayStart(now) - dayStart(at)) / 86_400_000);
  if (days <= 0) return time(at);
  if (days === 1) return `hier ${time(at)}`;
  const date = new Date(at);
  if (days < 7) return `${date.toLocaleDateString('fr-FR', { weekday: 'short' })} ${time(at)}`;
  return `${date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })} ${time(at)}`;
}

/** Where a person stands: [state, words]. */
function standing(person, now) {
  if (person.revoked) return ['revoked', `Accès retiré ${when(person.revoked, now).replace(/^(\d)/, 'à $1')}`];
  if (person.online) return ['online', person.browsers > 1 ? `En ligne · ${person.browsers} navigateurs` : 'En ligne'];
  if (!person.lastSeen) return ['never', 'Lien pas encore ouvert'];
  const minutes = Math.floor((now - person.lastSeen) / 60_000);
  const seen = minutes < 1 ? 'à l’instant' : minutes < 60 ? `il y a ${minutes} min` : when(person.lastSeen, now).replace(/^(\d)/, 'à $1');
  return ['away', `Vu ${seen}${person.browsers > 1 ? ` · ${person.browsers} navigateurs` : ''}`];
}

/** A time online, in minutes: 1 h 20, 12 min, or a dash. */
function online(minutes) {
  if (!minutes) return '—';
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} h${rest ? ` ${String(rest).padStart(2, '0')}` : ''}`;
}

const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;

// --- What was done ---------------------------------------------------------------------------

const quoted = (detail) => `« ${detail?.title ?? '?'} »`;

/** What an entry of the history says, after the one who did it. */
function deed({ kind, detail, admin, guest }) {
  switch (kind) {
    case 'in':
      return guest ? 'regarde en invité' : 'entre dans la salle';
    case 'add':
      return detail?.moved ? `redemande ${quoted(detail)}, qui remonte en tête` : `demande ${quoted(detail)}${detail?.artist ? ` · ${detail.artist}` : ''}`;
    case 'remove':
      return `retire ${quoted(detail)} de la file`;
    case 'skip':
      return `vote pour passer ${quoted(detail)}`;
    case 'pause':
      return 'met la musique en pause';
    case 'play':
      return 'relance la musique';
    case 'travel':
      return `emmène la salle ${detail?.where ?? 'ailleurs'}`;
    case 'playlist':
      return detail?.updated ? `met à jour la playlist « ${detail?.name} »` : `ajoute la playlist « ${detail?.name} » (${detail?.count ?? '?'} titres)`;
    case 'launch':
      return `lance la playlist « ${detail?.name} »`;
    case 'stop':
      return `arrête la playlist « ${detail?.name} »`;
    case 'drop':
      return `supprime la playlist « ${detail?.name} »`;
    case 'jail':
      return admin ? `envoie ${detail?.target} en prison` : `vote pour envoyer ${detail?.target} en prison`;
    case 'jailed':
      return detail?.by === 'admin' ? 'part en prison, sur décision de l’admin' : 'part en prison, sur un vote de la salle';
    case 'release':
      return `libère ${detail?.target}`;
    case 'backroom':
      return 'descend dans l’arrière-salle du cuistot';
    case 'pass':
      return `passe ${quoted(detail)}`;
    case 'bump':
      return `remonte ${quoted(detail)} en tête`;
    case 'clear':
      return `vide la file (${plural(detail?.count ?? 0, 'titre', 'titres')})`;
    case 'erase':
      return `efface un message de ${detail?.target}`;
    default:
      return kind;
  }
}

/** Who did it: the first name for a person, and the pseudo they had then, beside it. */
function doer(entry, names) {
  const who = el('span', 'act-who');
  if (entry.person) {
    who.append(el('b', '', names.get(entry.person) ?? 'Personne supprimée'));
    if (entry.name) who.append(el('span', 'act-pseudo', ` ${entry.name}`));
  } else if (entry.admin) {
    who.append(el('b', 'act-admin', 'Admin'));
    if (entry.name) who.append(el('span', 'act-pseudo', ` ${entry.name}`));
  } else {
    who.append(el('b', 'act-anon', entry.name || 'Anonyme'));
    who.append(el('span', 'act-pseudo', entry.guest ? ' invité' : ' sans lien'));
  }
  return who;
}

// --- Drawing ----------------------------------------------------------------------------------------

function build() {
  dialog = el('dialog', 'card dialog people-dialog');
  dialog.setAttribute('aria-labelledby', 'people-title');
  dialog.innerHTML = `
    <header class="people-head">
      <div>
        <h2 id="people-title" class="eyebrow">Accès et activité</h2>
        <p class="people-lead" data-part="lead"></p>
      </div>
      <button type="button" class="people-close" data-part="close" aria-label="Fermer">✕</button>
    </header>
    <p class="people-warn" data-part="warn" hidden></p>
    <div class="people-body">
      <section class="people-side" aria-labelledby="people-list-title">
        <h3 id="people-list-title" class="eyebrow sub">Personnes <span class="people-count" data-part="count"></span></h3>
        <form class="people-add" data-part="add" novalidate>
          <label class="sr-only" for="people-name">Prénom de la personne</label>
          <input id="people-name" type="text" maxlength="40" placeholder="Prénom de la personne" autocomplete="off" autocapitalize="words" spellcheck="false" enterkeyhint="done">
          <button class="admin-button" type="submit">Ajouter</button>
        </form>
        <p class="error people-error" data-part="error" role="alert" hidden></p>
        <section class="people-fresh" data-part="fresh" aria-live="polite" hidden></section>
        <ul class="people-list" data-part="list" aria-labelledby="people-list-title"></ul>
        <p class="empty" data-part="none" hidden>Personne pour l’instant. Ajoute un prénom : la page te donne son lien, à lui envoyer.</p>
      </section>
      <section class="people-activity" data-part="activity" aria-labelledby="people-activity-title">
        <div class="activity-head">
          <h3 id="people-activity-title" class="eyebrow sub">Activité</h3>
          <label class="sr-only" for="people-filter">Montrer l’activité de</label>
          <select id="people-filter" data-part="filter"></select>
        </div>
        <ol class="activity-list" data-part="lines" aria-label="Ce qui s’est passé, le plus récent d’abord"></ol>
        <p class="empty" data-part="quiet" hidden>Rien pour l’instant.</p>
        <p class="activity-note">Les 30 derniers jours, 5 000 lignes au plus. Messages, réactions et sons sont comptés, jamais gardés.</p>
      </section>
    </div>`;
  document.body.append(dialog);

  part('close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    clearInterval(refreshTimer);
    // A link is shown once: it does not come back when the dialog opens again.
    part('fresh').hidden = true;
    part('fresh').replaceChildren();
    renaming = null;
  });
  part('add').addEventListener('submit', (event) => {
    event.preventDefault();
    add();
  });
  part('filter').addEventListener('change', () => {
    filter = part('filter').value;
    load();
  });
}

/** The line at the top: who may act, and who is here. */
function renderLead(data) {
  const { total, linked, unlinked, vips = 0, guests } = data.present;
  const mode =
    data.mode === 'invite'
      ? 'Sur invitation : seuls les liens personnels et les codes VIP agissent'
      : 'Ouvert à tous : avec ou sans lien, chacun agit';
  const here = [
    plural(total, 'personne en ligne', 'personnes en ligne'),
    `${linked} avec un lien`,
    // A VIP code counts as an invitation: those who hold one act without a link.
    `${unlinked} sans lien${vips ? ` dont ${vips} VIP` : ''}`,
    ...(guests ? [plural(guests, 'invité', 'invités')] : []),
  ].join(' · ');
  const lead = part('lead');
  lead.replaceChildren(el('span', data.mode === 'invite' ? 'people-mode invite' : 'people-mode', mode), el('span', 'people-here', here));

  // What can be lost: said plainly, once, at the top.
  const warnings = [];
  if (data.backup === 'off') warnings.push('Sans base Redis, cette liste, les liens et l’activité vivent en mémoire : un redémarrage les efface.');
  else if (!data.settled) warnings.push('La sauvegarde n’est pas encore relue : la liste revient dans un instant, rien ne peut changer d’ici là.');
  else if (data.backup === 'waiting') warnings.push('Sauvegarde en attente : ce qui change maintenant est gardé en mémoire, et écrit dès que Redis répond.');
  if (!data.secretFixed) warnings.push('SECRET n’est pas fixé : à chaque redémarrage, chacun devra rouvrir son lien.');
  part('warn').hidden = !warnings.length;
  part('warn').textContent = warnings.join(' ');
}

/** The table of what a person did: today, and over the seven last days. */
function stats(person) {
  const table = el('table', 'person-stats');
  const head = el('tr');
  head.append(el('th', ''), ...['Titres', 'Votes', 'Messages', 'Sons', 'En ligne'].map((name) => el('th', '', name)));
  const rows = [['Aujourd’hui', person.today], ['7 jours', person.week]].map(([label, counts]) => {
    const row = el('tr');
    const title = el('th', '', label);
    title.scope = 'row';
    row.append(title, ...[counts.asked, counts.skips, counts.messages, counts.sounds].map((n) => el('td', n ? '' : 'zero', String(n))));
    row.append(el('td', counts.online ? 'time' : 'time zero', online(counts.online)));
    return row;
  });
  const thead = el('thead');
  thead.append(head);
  const tbody = el('tbody');
  tbody.append(...rows);
  table.append(thead, tbody);
  return table;
}

/** One person: where they stand, what they did, their last tracks, and what the admin can do. */
function card(person, now) {
  const [state, words] = standing(person, now);
  const item = el('li', `person-card ${state}`);
  item.dataset.id = person.id;
  const head = el('div', 'person-card-head');
  head.append(el('span', 'person-dot'), el('strong', 'person-card-name', person.name), el('span', 'person-card-state', words));
  item.append(head);

  if (renaming === person.id) {
    const form = el('form', 'person-rename');
    const input = el('input');
    input.type = 'text';
    input.maxLength = 40;
    input.value = person.name;
    input.setAttribute('aria-label', `Nouveau prénom pour ${person.name}`);
    const save = el('button', 'admin-button', 'Renommer');
    save.type = 'submit';
    form.append(input, save, button('Annuler', 'ghost', null, () => {
      renaming = null;
      render(last);
    }));
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      act({ rename: person.id, name: input.value }, () => {
        renaming = null;
        return `${person.name} s’appelle maintenant ${input.value.trim()}.`;
      });
    });
    item.append(form);
    queueMicrotask(() => input.focus());
    return item;
  }

  item.append(stats(person));
  if (person.tracks.length) {
    const tracks = el('p', 'person-tracks');
    tracks.append(el('span', 'person-tracks-label', 'Derniers titres '));
    tracks.append(person.tracks.map(({ title }) => `« ${title} »`).join(' · '));
    item.append(tracks);
  }
  // How many links they hold, and what happens once they hold as many as they may.
  const most = last?.linksMax ?? 10;
  const full = person.links >= most;
  const links = el('p', full ? 'person-links full' : 'person-links');
  links.append(el('span', 'person-tracks-label', 'Liens '));
  links.append(full ? `${person.links} sur ${most}, le maximum : pour lui en donner un autre, remplace ses liens.` : `${person.links} sur ${most}`);
  item.append(links);
  const more = button('Ajouter un lien', 'person-action', `Donner un lien de plus à ${person.name} : ses autres liens marchent toujours`, () => addLink(person));
  more.disabled = full;
  if (full) more.title = `${most} liens au plus : « Remplacer ses liens » les annule tous et en donne un nouveau.`;
  const actions = el('div', 'person-actions');
  actions.append(
    button('Son activité', 'person-action', `Voir l’activité de ${person.name}`, () => {
      filter = person.id;
      load().then(() => part('activity').scrollIntoView({ block: 'start', behavior: 'smooth' }));
    }),
    more,
    button('Remplacer ses liens', 'person-action replace', `Remplacer tous les liens de ${person.name} par un nouveau`, () => replace(person)),
    button('Renommer', 'person-action', `Renommer ${person.name}`, () => {
      renaming = person.id;
      render(last);
    }),
    person.revoked
      ? button('Rétablir', 'person-action restore', `Rendre son accès à ${person.name}`, () =>
          act({ restore: person.id }, () => `${person.name} retrouve son accès.`),
        )
      : button('Retirer l’accès', 'person-action revoke', `Retirer son accès à ${person.name}`, () =>
          act({ revoke: person.id }, () => `${person.name} n’a plus accès : ses navigateurs le perdent à leur prochaine requête.`),
        ),
    button('Supprimer', 'person-action delete', `Supprimer ${person.name}`, () => remove(person)),
  );
  item.append(actions);
  return item;
}

/** The history, the latest first, with the day written where it changes. */
function renderLines(data, names) {
  const lines = part('lines');
  const now = data.now;
  let day = '';
  const items = [];
  for (const entry of data.activity) {
    const thisDay = new Date(entry.at).toDateString();
    if (thisDay !== day) {
      day = thisDay;
      const days = Math.round((dayStart(now) - dayStart(entry.at)) / 86_400_000);
      const label = days <= 0 ? 'Aujourd’hui' : days === 1 ? 'Hier' : new Date(entry.at).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
      items.push(el('li', 'activity-day', label));
    }
    const line = el('li', `activity-line kind-${entry.kind}`);
    line.append(el('time', 'act-time', time(entry.at)));
    const what = el('span', 'act-what');
    what.append(doer(entry, names), ` ${deed(entry)}`);
    line.append(what);
    items.push(line);
  }
  lines.replaceChildren(...items);
  part('quiet').hidden = data.activity.length > 0;
}

/** The choice of whose activity shows: everyone, those without a link, or one person. */
function renderFilter(data) {
  const select = part('filter');
  const options = [['', 'Toute la salle'], ['anon', 'Sans lien'], ...data.people.map((person) => [person.id, person.name])];
  if (filter && !options.some(([id]) => id === filter)) filter = '';
  const shown = JSON.stringify(options);
  if (select.dataset.shown !== shown) {
    select.dataset.shown = shown;
    select.replaceChildren(
      ...options.map(([id, name]) => {
        const option = el('option', '', name);
        option.value = id;
        return option;
      }),
    );
  }
  select.value = filter;
}

function render(data) {
  if (!data) return;
  last = data;
  renderLead(data);
  const names = new Map(data.people.map((person) => [person.id, person.name]));
  part('count').textContent = String(data.people.length);
  part('none').hidden = data.people.length > 0;
  part('add').querySelector('input').disabled = !data.settled;
  part('add').querySelector('button').disabled = !data.settled;
  part('list').replaceChildren(...data.people.map((person) => card(person, data.now)));
  renderFilter(data);
  renderLines(data, names);
}

// --- Asking the server ------------------------------------------------------------------------

async function load() {
  if (loading) return loading;
  loading = (async () => {
    try {
      render(await page.api(`/api/people${filter ? `?person=${encodeURIComponent(filter)}` : ''}`));
    } catch (err) {
      page.toast(err.message, 'error');
    } finally {
      loading = null;
    }
  })();
  return loading;
}

function send(body) {
  return page.api('/api/people', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

/** Sends an action, says `done(data)` once it went, and draws the list again. */
async function act(body, done) {
  try {
    const data = await send(body);
    page.toast(done(data));
  } catch (err) {
    page.toast(err.message, 'error');
  }
  await load();
}

// What the box of a link says it is, and what came of the others: for someone
// just added, for one more link, and for a link that replaces all the others.
const FRESH = {
  added: ['Lien personnel de ', ''],
  more: ['Un lien de plus pour ', ' Ses autres liens marchent toujours, et ses navigateurs déjà entrés restent entrés.'],
  replaced: ['Nouveau lien pour ', ' Ses anciens liens ne marchent plus, et ses navigateurs déjà entrés doivent ouvrir celui-ci.'],
};

/** The link of a person, shown this once, with a button to copy it. `kind` is a key of FRESH. */
function showLink(name, link, kind) {
  const [heading, others] = FRESH[kind];
  const box = part('fresh');
  const title = el('p', 'fresh-title');
  title.append(heading, el('b', '', name));
  const field = el('input', 'fresh-link');
  field.type = 'text';
  field.readOnly = true;
  field.value = link;
  field.setAttribute('aria-label', `Lien personnel de ${name}`);
  field.addEventListener('focus', () => field.select());
  const copy = button('Copier', 'admin-button', `Copier le lien de ${name}`, async () => {
    try {
      await navigator.clipboard.writeText(link);
    } catch {
      // Without the clipboard (an address in http://, an old browser): the field is selected for a copy by hand.
      field.focus();
      field.select();
      document.execCommand?.('copy');
    }
    copy.textContent = 'Copié ✓';
  });
  const row = el('div', 'fresh-row');
  row.append(field, copy);
  const note = el(
    'p',
    'fresh-note',
    `Il ne s’affichera plus : copie-le maintenant, et envoie-le à ${name} seulement. Qui l’ouvre entre à son nom.${others}`,
  );
  const done = button('C’est envoyé', 'ghost fresh-done', 'Fermer le lien', () => {
    box.hidden = true;
    box.replaceChildren();
  });
  box.replaceChildren(title, row, note, done);
  box.hidden = false;
  field.focus();
}

async function add() {
  const input = part('add').querySelector('input');
  const error = part('error');
  error.hidden = true;
  if (!input.value.trim()) {
    error.textContent = 'Écris d’abord son prénom.';
    error.hidden = false;
    input.focus();
    return;
  }
  try {
    const { person, link } = await send({ add: input.value });
    input.value = '';
    await load();
    showLink(person.name, link, 'added');
  } catch (err) {
    error.textContent = err.message;
    error.hidden = false;
    input.focus();
  }
}

/** One more link, for another device or a lost message: nothing else changes, so nothing to confirm. */
async function addLink(person) {
  try {
    const { link } = await send({ link: person.id });
    await load();
    showLink(person.name, link, 'more');
  } catch (err) {
    page.toast(err.message, 'error');
  }
}

/** A new link in place of all the others, for a link that went round: every browser of theirs is out. */
async function replace(person) {
  const theirs = person.links > 1 ? `Ses ${person.links} liens ne marcheront plus` : 'Son lien actuel ne marchera plus';
  const sure = await page.confirm(
    `Remplacer les liens de ${person.name}`,
    `${person.name} reçoit un nouveau lien. ${theirs}, et ses navigateurs déjà entrés devront ouvrir le nouveau. À faire si un lien a circulé : pour un appareil de plus, « Ajouter un lien » suffit.`,
    'Remplacer',
  );
  if (!sure) return;
  try {
    const { link } = await send({ renew: person.id });
    await load();
    showLink(person.name, link, 'replaced');
  } catch (err) {
    page.toast(err.message, 'error');
  }
}

async function remove(person) {
  const sure = await page.confirm(
    `Supprimer ${person.name}`,
    `${person.links > 1 ? 'Ses liens ne marcheront plus' : 'Son lien ne marchera plus'}, et ses comptes s’effacent. Les lignes de l’activité restent jusqu’à leurs 30 jours, sans son prénom. Pour lui couper l’accès sans rien effacer, « Retirer l’accès » suffit.`,
    'Supprimer',
  );
  if (!sure) return;
  await act({ remove: person.id }, () => `${person.name} n’est plus dans la liste.`);
}

/**
 * Opens the dialog over the page. `handlers` are the page's: api(path,
 * options) asks the server with the access code, toast(text, kind) says a
 * word, confirm(title, question, yes) asks before what cannot be undone.
 */
export function openPeople(handlers) {
  page = handlers;
  if (!document.querySelector('link[href="/people.css"]')) {
    const sheet = document.head.appendChild(el('link'));
    sheet.rel = 'stylesheet';
    sheet.href = '/people.css';
  }
  if (!dialog) build();
  if (!dialog.open) dialog.showModal();
  // On a phone the keyboard would cover the list: the field waits for a tap.
  if (matchMedia('(min-width: 620px)').matches) part('add').querySelector('input').focus();
  load();
  clearInterval(refreshTimer);
  // While it is open, the list follows the room; not the card being renamed.
  refreshTimer = setInterval(() => {
    if (document.visibilityState === 'visible' && !renaming) load();
  }, REFRESH_MS);
}
