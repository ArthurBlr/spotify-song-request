// GET  /api/secret                    -> what the cook of the noodle counter has for this browser:
//   { question, tries, line } his question and how many answers are left;
//   { wait, line } the seconds he still has his back turned, after three wrong answers;
//   { open, line } the seconds the back room stays open to this browser, once it has answered right.
//   `line` is what he says, in French.
// POST /api/secret { answer: "…" }    -> the same, with `right`: whether that answer was the one.
// The answers are checked here and never leave the server (lib/secret.js). What is
// open is open to one browser: nobody else is told, and nothing goes to the journal.
// Only the admin's history notes, now and then, that someone went down (lib/people.js).
// In the mode « sur invitation », a guest gets 403 `guest`: no question, no back room. A VIP
// code counts as an invitation.

import { getConfig } from '../lib/config.js';
import { adminHeld, checkAccess, identify, linkOf, rateLimit, vipOf } from '../lib/guard.js';
import { clientIp, fail, json } from '../lib/http.js';
import { DIRECTORY, GUEST_MESSAGE, inviteOnly, wentDown } from '../lib/people.js';
import { jailedFor, personOf } from '../lib/room.js';
import { answer, comeTo, TRIES } from '../lib/secret.js';

const WINDOW_MS = 10 * 60_000;
// Per address in ten minutes: a whole office often shares one.
const VISITS = 120;
const ANSWERS = 30;
const LONGEST = 80;

export function howLong(seconds) {
  return seconds >= 60 ? `${Math.ceil(seconds / 60)} min` : `${seconds} s`;
}

/** What the cook says with each thing he has for a visitor. */
function said(state) {
  if (state.open) {
    const line = state.right
      ? 'C’est ça. Le rideau du fond, puis l’escalier. Et on ne s’est jamais parlé.'
      : 'Encore toi. Tu connais le chemin : le rideau du fond.';
    return { ...state, line };
  }
  if (state.wait) {
    const line = state.right === false
      ? `Trois erreurs. Je ne te connais plus. Repasse dans ${howLong(state.wait)}.`
      : `J’ai dit plus tard. Encore ${howLong(state.wait)}.`;
    return { ...state, line };
  }
  const line =
    state.right === false
      ? state.tries > 1
        ? `Raté. Il te reste ${state.tries} essais.`
        : 'Toujours pas. Dernier essai, réfléchis bien.'
      : state.tries < TRIES
        ? 'Te revoilà. La question n’a pas changé.'
        : 'Tu cherches autre chose que des nouilles ? Alors réponds-moi.';
  return { ...state, line };
}

/**
 * The visitor behind a request, or the Response that turns them back: the
 * checks of the cook, which the table downstairs makes too (api/secret-table.js).
 */
export function whoAsks(request) {
  const cfg = getConfig();
  const denied = checkAccess(request, cfg);
  if (denied) return { denied };
  const visitor = identify(request, cfg);
  const send = (response) => {
    if (visitor.cookie) response.headers.append('set-cookie', visitor.cookie);
    return response;
  };
  if (!visitor.id) return { denied: fail(429, 'rate_limited', 'Le cuistot a trop de monde : repasse dans un instant.') };
  visitor.admin = adminHeld(request, cfg, visitor.id);
  visitor.person = linkOf(request, cfg, visitor.id, null, DIRECTORY).person?.id ?? null;
  // A guest only watches: the cook has nothing for them. A VIP code counts as an invitation.
  if (!visitor.admin && !visitor.person && inviteOnly() && !vipOf(request, cfg, visitor.id).vip) {
    return { denied: send(fail(403, 'guest', GUEST_MESSAGE)) };
  }
  // In jail, at the noodle counter, is at the washing-up: no question from there.
  const jailed = jailedFor(visitor.id);
  if (jailed) {
    return { denied: send(fail(403, 'jailed', `Toi, tu es de plonge. Finis d’abord : encore ${howLong(jailed)}.`, { jailed })) };
  }
  return { visitor, send };
}

/** The page goes down to the back room with what `state` says: the admin's history notes it. */
function noteWayDown(visitor, state) {
  if (!state.open) return state;
  const name = personOf(visitor.id, visitor.id).avatar?.name ?? '';
  wentDown({ person: visitor.person, visitorId: visitor.id, admin: visitor.admin, name });
  return state;
}

export function GET(request) {
  const { denied, visitor, send } = whoAsks(request);
  if (denied) return denied;
  const wait = rateLimit(`secret-visit:${clientIp(request)}`, VISITS, WINDOW_MS);
  if (wait) return send(fail(429, 'rate_limited', 'Le cuistot a trop de monde : repasse dans un instant.', { retryAfter: wait }));
  return send(json(said(noteWayDown(visitor, comeTo(visitor.id)))));
}

export async function POST(request) {
  const { denied, visitor, send } = whoAsks(request);
  if (denied) return denied;
  // Requiring JSON keeps other websites from posting here through a plain form.
  if (!(request.headers.get('content-type') ?? '').includes('application/json')) {
    return send(fail(415, 'bad_request', 'Requête invalide.'));
  }
  const body = await request.json().catch(() => null);
  const given = typeof body?.answer === 'string' ? body.answer.trim() : '';
  if (!given || given.length > LONGEST) return send(fail(400, 'bad_request', 'Le cuistot attend une réponse, en quelques mots.'));
  const wait = rateLimit(`secret-answer:${clientIp(request)}`, ANSWERS, WINDOW_MS);
  if (wait) return send(fail(429, 'rate_limited', 'Le cuistot a trop de monde : repasse dans un instant.', { retryAfter: wait }));
  return send(json(said(noteWayDown(visitor, answer(visitor.id, given)))));
}
