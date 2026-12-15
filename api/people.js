// @ts-check
// The admin's view of the people with a personal link, and of what is done in
// the room (lib/people.js). For the admin only, from their cookie: anyone
// else gets what a route that does not exist answers, and nothing else.
//
// GET  /api/people                    -> { mode, linksMax, backup, settled, secretFixed, now, present, people,
//                                         activity }
//   `present` is { total, linked, unlinked, vips, guests }: the browsers on the page, those that
//   came in with a link, those without one (the admin apart), those of them who hold a VIP code
//   (it counts as an invitation), and the guests who only watch.
//   `people` are [{ id, name, created, revoked, lastSeen, links, online, browsers, today, week,
//   tracks }], by first name: `links` is how many links they hold, `linksMax` at most; `today` and
//   `week` count { asked, skips, messages, sounds, reactions, online }, `online` in minutes;
//   `tracks` are the last ones they asked for. `activity` is the history, the latest first:
//   [{ at, person, kind, detail?, name?, admin?, guest? }].
//   ?person=<id> keeps the activity of that person only, ?person=anon what was done without a link.
//   `settled` is false while the people are not back from Redis: nothing can change until then.
//   `secretFixed` says whether SECRET is set: without it, every link has to be opened again
//   after a restart.
// POST /api/people { add: "Jordan" }              -> { person, link }: the link, shown this once
// POST /api/people { link: <id> }                 -> { person, link }: one more link, shown this once.
//                                                    Their other links, and their browsers, go on
//                                                    working. 409 `links_full` once they hold linksMax
// POST /api/people { renew: <id> }                -> { person, link }: replaces all their links with a
//                                                    new one. The old ones stop working, and so do the
//                                                    browsers that came in with them
// POST /api/people { rename: <id>, name: "Jo" }   -> { person }
// POST /api/people { revoke: <id> }               -> { person }: their browsers lose their access at
//                                                    their next request
// POST /api/people { restore: <id> }              -> { person }: they get it back
// POST /api/people { remove: <id> }               -> { ok }: forgets them, their link and their counts
// POST /api/people { mode: "invite" | "open" }    -> { mode, changed }

import { getConfig } from '../lib/config.js';
import { adminHeld, checkAccess, knownVisitor, rateLimit } from '../lib/guard.js';
import { fail, json, publicOrigin } from '../lib/http.js';
import {
  addLink,
  addPerson,
  currentMode,
  deletePerson,
  inviteOnly,
  LINKS_MAX,
  peopleView,
  personIdOf,
  renamePerson,
  replaceLinks,
  revokePerson,
  setMode,
  settledNow,
} from '../lib/people.js';
import { leave, presentVisitors } from '../lib/room.js';
import { status } from '../lib/store.js';

const WINDOW_MS = 10 * 60_000;

/** What the server answers for a route that does not exist (local-server.js): a bare 404. */
function nowhere() {
  return new Response(new TextEncoder().encode('Not found'), { status: 404 });
}

/** The admin behind a request, { id, cfg }, or the Response that turns anyone else away. */
function adminOnly(request) {
  const cfg = getConfig();
  const id = knownVisitor(request, cfg);
  // Checked before anything else: nobody else learns that the route is there.
  if (!adminHeld(request, cfg, id)) return { denied: nowhere() };
  const denied = checkAccess(request, cfg);
  if (denied) return { denied };
  return { id, cfg };
}

/** A person as the admin's page gets them back from an action. */
function shown(person) {
  return { id: person.id, name: person.name, created: person.created, revoked: person.revoked, links: person.links.length };
}

/** The personal link for `code`: the address of the page, with the access code when there is one. */
function linkFor(request, cfg, code) {
  const params = new URLSearchParams({ ...(cfg.accessCode && { code: cfg.accessCode }), k: code });
  return `${publicOrigin(request)}/?${params}`;
}

const REFUSALS = {
  later: [503, 'later', 'La liste n’est pas encore relue depuis la sauvegarde : réessaie dans quelques secondes.'],
  name: [400, 'bad_name', 'Il faut un prénom, d’au moins un caractère.'],
  taken: [409, 'name_taken', 'Quelqu’un a déjà ce prénom : ajoute une initiale.'],
  full: [409, 'full', 'La liste est pleine : supprime quelqu’un avant.'],
  links: [409, 'links_full', `${LINKS_MAX} liens au plus par personne : pour en donner un autre, remplace ses liens.`],
  unknown: [404, 'unknown_person', 'Cette personne n’est plus dans la liste.'],
  bad: [400, 'bad_request', 'Requête invalide.'],
};

/** The answer to an action of the admin: `done()` when it went, else why not. */
function answer(outcome, done) {
  if (outcome === 'added' || outcome === 'done') return done();
  const [code, error, message] = REFUSALS[outcome] ?? REFUSALS.bad;
  return fail(code, error, message);
}

export function GET(request) {
  const { denied, id } = adminOnly(request);
  if (denied) return denied;
  if (rateLimit(`people-view:${id}`, 600, WINDOW_MS)) {
    return fail(429, 'rate_limited', 'Doucement, chef : réessaie dans quelques minutes.');
  }
  const person = new URL(request.url).searchParams.get('person') || null;
  return json({
    ...peopleView(presentVisitors(), { person }),
    backup: status().state,
    settled: settledNow(),
    secretFixed: Boolean((process.env.SECRET ?? '').trim()),
    now: Date.now(),
  });
}

export async function POST(request) {
  const { denied, id, cfg } = adminOnly(request);
  if (denied) return denied;
  // Requiring JSON keeps other websites from posting here through a plain form.
  if (!(request.headers.get('content-type') ?? '').includes('application/json')) {
    return fail(415, 'bad_request', 'Requête invalide.');
  }
  const body = await request.json().catch(() => null);
  if (rateLimit(`admin:${id}`, 300, WINDOW_MS)) {
    return fail(429, 'rate_limited', 'Doucement, chef : réessaie dans quelques minutes.');
  }
  const isId = (value) => typeof value === 'string' && value.length > 0 && value.length < 40;

  if (body?.add !== undefined) {
    if (typeof body.add !== 'string') return answer('bad');
    const { outcome, person, code } = addPerson(body.add);
    return answer(outcome, () => json({ person: shown(person), link: linkFor(request, cfg, code) }));
  }
  for (const [field, give] of /** @type {[string, typeof addLink][]} */ ([['link', addLink], ['renew', replaceLinks]])) {
    if (body?.[field] === undefined) continue;
    if (!isId(body[field])) return answer('bad');
    const { outcome, person, code } = give(body[field]);
    return answer(outcome, () => json({ person: shown(person), link: linkFor(request, cfg, code) }));
  }
  if (body?.rename !== undefined) {
    if (!isId(body.rename) || typeof body.name !== 'string') return answer('bad');
    const { outcome, person } = renamePerson(body.rename, body.name);
    return answer(outcome, () => json({ person: shown(person) }));
  }
  for (const [field, revoked] of /** @type {[string, boolean][]} */ ([['revoke', true], ['restore', false]])) {
    if (body?.[field] === undefined) continue;
    if (!isId(body[field])) return answer('bad');
    const { outcome, person } = revokePerson(body[field], revoked);
    return answer(outcome, () => json({ person: shown(person) }));
  }
  if (body?.remove !== undefined) {
    if (!isId(body.remove)) return answer('bad');
    const { outcome } = deletePerson(body.remove);
    return answer(outcome, () => json({ ok: true }));
  }
  if (body?.mode !== undefined) {
    const { outcome } = setMode(body.mode);
    if (outcome === 'same') return json({ mode: currentMode(), changed: false });
    // Whoever is here with neither a link nor a VIP code steps out of the room at
    // once: no longer drawn nor counted, and their votes stop counting. Their page says why at once.
    if (outcome === 'done' && inviteOnly()) {
      for (const one of presentVisitors()) if (!one.admin && !one.vip && !personIdOf(one.id)) leave(one.id);
    }
    return answer(outcome, () => json({ mode: currentMode(), changed: true }));
  }
  return answer('bad');
}
