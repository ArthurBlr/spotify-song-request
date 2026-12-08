// The admin's view of the people with a personal link, and of what is done in
// the room (lib/people.js). For the admin only, from their cookie: anyone
// else gets what a route that does not exist answers, and nothing else.
//
// GET  /api/people                    -> { mode, backup, settled, secretFixed, now, present, people, activity }
//   `present` is { total, linked, unlinked, guests }: the browsers on the page, those that came
//   in with a link, those without one (the admin apart), and the guests who only watch.
//   `people` are [{ id, name, created, revoked, lastSeen, online, browsers, today, week, tracks }],
//   by first name: `today` and `week` count { asked, skips, messages, sounds, reactions, online },
//   `online` in minutes; `tracks` are the last ones they asked for. `activity` is the history,
//   the latest first: [{ at, person, kind, detail?, name?, admin?, guest? }].
//   ?person=<id> keeps the activity of that person only, ?person=anon what was done without a link.
//   `settled` is false while the people are not back from Redis: nothing can change until then.
//   `secretFixed` says whether SECRET is set: without it, every link has to be opened again
//   after a restart.
// POST /api/people { add: "Jordan" }              -> { person, link }: the link, shown this once
// POST /api/people { renew: <id> }                -> { person, link }: a new link. The old one stops
//                                                    working, and so do the browsers that came in with it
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
  addPerson,
  currentMode,
  deletePerson,
  inviteOnly,
  peopleView,
  personIdOf,
  renamePerson,
  renewCode,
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
  return { id: person.id, name: person.name, created: person.created, revoked: person.revoked };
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
  if (body?.renew !== undefined) {
    if (!isId(body.renew)) return answer('bad');
    const { outcome, person, code } = renewCode(body.renew);
    return answer(outcome, () => json({ person: shown(person), link: linkFor(request, cfg, code) }));
  }
  if (body?.rename !== undefined) {
    if (!isId(body.rename) || typeof body.name !== 'string') return answer('bad');
    const { outcome, person } = renamePerson(body.rename, body.name);
    return answer(outcome, () => json({ person: shown(person) }));
  }
  for (const [field, revoked] of [['revoke', true], ['restore', false]]) {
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
    // Whoever is here without a link steps out of the room at once: no longer
    // drawn nor counted, and their votes stop counting. Their page says why at once.
    if (outcome === 'done' && inviteOnly()) {
      for (const one of presentVisitors()) if (!one.admin && !personIdOf(one.id)) leave(one.id);
    }
    return answer(outcome, () => json({ mode: currentMode(), changed: true }));
  }
  return answer('bad');
}
