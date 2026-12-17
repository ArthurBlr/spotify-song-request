// @ts-check
// GET  /api/game                -> { games, table, may, now }
//   `games` are the games there are: { name, title, about, launch, seats, moveMs, dare }, `dare`
//   the words that follow « défier » for a game one may offer someone, null for the others. `table` is
//   the game on the table of the room as this browser may see it, null while the table is free
//   (lib/games.js tableOf): who plays, whose move it is and the milliseconds it has left, the
//   board, the result, and who watches. Asking counts as watching. `may` says what this browser
//   may do: { sit, open, clear, why? }: `sit` is false for a guest of the mode « sur invitation »
//   and for someone in jail, who watch, and `why` then says which: 'guest' or 'jailed'; `open`
//   is whether it may open a game now; `clear` is the admin's.
// POST /api/game { open: 'duel' }       -> opens a game of that name and sits down: it waits for an opponent
// POST /api/game { dare: <key>, game: 'duel' } -> opens a game of that name for the one person present
//                                        whose key that is, and sits down: it waits for them alone, a
//                                        minute at most. A rest between two to the same person
// POST /api/game { join: true }         -> takes the seat of the opponent
// POST /api/game { move: { col, row } } -> plays a move, the game's own (lib/games/<name>.js)
// POST /api/game { leave: true }        -> takes a challenge back, gives a game up, or leaves the table once it is over
// POST /api/game { clear: true }        -> the admin takes whatever is on the table away
// Each answers { ok: true, table, may } with the table as it is then. A guest, and someone in jail,
// are answered 403 as on /api/queue; what the table refuses is a 409 with its reason, or a 400
// for a move that is not one.

import { getConfig } from '../lib/config.js';
import { clear, dare, gameList, join, leave, mayOpen, open, play, seen, tableOf, watch } from '../lib/games.js';
import { GameError } from '../lib/games/base.js';
import { adminOf, checkAccess, identify, linkOf, rateLimit, vipOf } from '../lib/guard.js';
import { clientIp, fail, json } from '../lib/http.js';
import { bind, DIRECTORY, GUEST_MESSAGE, inviteOnly } from '../lib/people.js';
import { jailedFor, markPresent } from '../lib/room.js';

const WINDOW_MS = 10 * 60_000;
// What the table refuses, by its code: a 400 for what is not a move, nor a fleet, a 409 for the others.
const STATUS = { bad_move: 400, bad_fleet: 400, self_dare: 400, unknown_game: 404, unknown_person: 404, dare_rest: 429 };

function minutes(seconds) {
  return `${Math.ceil(seconds / 60)} min`;
}

/** Who calls: { id, cookie, admin, guest, jailed }, checked from the cookies, as /api/queue does. */
function caller(request, cfg) {
  const visitor = identify(request, cfg);
  const admin = adminOf(request, cfg, visitor.id).admin;
  const link = linkOf(request, cfg, visitor.id, null, DIRECTORY);
  if (link.person) bind(visitor.id, link.person);
  // In the mode « sur invitation », whoever has neither a link, nor a VIP code, nor the admin's cookie only watches.
  const guest = !admin && !link.person && inviteOnly() && !vipOf(request, cfg, visitor.id).vip;
  // The admin is never in jail.
  const jailed = visitor.id && !admin ? jailedFor(visitor.id) : 0;
  return { ...visitor, admin, guest, jailed };
}

/** What `visitor` may do at the table now, as GET says it. */
function mayOf(visitor, now = Date.now()) {
  const sit = Boolean(visitor.id) && !visitor.guest && !visitor.jailed;
  return {
    sit,
    open: sit && mayOpen(visitor.id, now),
    clear: visitor.admin,
    ...(visitor.guest ? { why: 'guest' } : visitor.jailed ? { why: 'jailed' } : {}),
  };
}

export function GET(request) {
  const cfg = getConfig();
  const denied = checkAccess(request, cfg);
  if (denied) return denied;

  const visitor = caller(request, cfg);
  const now = Date.now();
  seen(visitor.id, now);
  watch(visitor.id, now);
  const response = json({ games: gameList(), table: tableOf(visitor.id, now), may: mayOf(visitor, now), now });
  if (visitor.cookie) response.headers.append('set-cookie', visitor.cookie);
  return response;
}

export async function POST(request) {
  const cfg = getConfig();
  const denied = checkAccess(request, cfg);
  if (denied) return denied;

  // Requiring JSON keeps other websites from posting here through a plain form.
  if (!(request.headers.get('content-type') ?? '').includes('application/json')) {
    return fail(415, 'bad_request', 'Requête invalide.');
  }
  const body = await request.json().catch(() => null);
  const visitor = caller(request, cfg);
  const send = (response) => {
    if (visitor.cookie) response.headers.append('set-cookie', visitor.cookie);
    return response;
  };

  if (visitor.guest) return send(fail(403, 'guest', GUEST_MESSAGE));
  if (visitor.jailed) {
    return send(fail(403, 'jailed', `Tu es en prison : encore ${minutes(visitor.jailed)} sans rien toucher.`, { jailed: visitor.jailed }));
  }
  // A few moves a minute in a game, and an office behind one address. The admin is counted apart, per browser.
  const limited = visitor.admin
    ? rateLimit(`game:admin:${visitor.id}`, 1200, WINDOW_MS)
    : rateLimit(`game:${clientIp(request)}`, 600, WINDOW_MS) || rateLimit(`game:${visitor.id}`, 200, WINDOW_MS);
  if (!visitor.id || limited) {
    return send(fail(429, 'rate_limited', 'Doucement : réessaie dans quelques minutes.'));
  }

  const id = visitor.id;
  try {
    if (body?.open !== undefined) {
      if (typeof body.open !== 'string') return send(fail(400, 'bad_request', 'Requête invalide.'));
      open(id, body.open);
    } else if (body?.dare !== undefined) {
      if (typeof body.dare !== 'string' || typeof body.game !== 'string') return send(fail(400, 'bad_request', 'Requête invalide.'));
      // A challenge reaches someone at once: fewer of them than of moves.
      if (rateLimit(`dare:${id}`, 10, 60_000)) return send(fail(429, 'rate_limited', 'Doucement sur les défis : réessaie dans une minute.'));
      dare(id, body.dare, body.game);
    } else if (body?.join === true) {
      join(id);
    } else if (body?.move !== undefined) {
      play(id, body.move);
    } else if (body?.leave === true) {
      leave(id);
    } else if (body?.clear === true) {
      if (!visitor.admin) return send(fail(403, 'admin_only', 'Vider la table est réservé à l’admin.'));
      clear();
    } else {
      return send(fail(400, 'bad_request', 'Requête invalide.'));
    }
  } catch (err) {
    if (!(err instanceof GameError)) throw err;
    return send(fail(STATUS[err.code] ?? 409, err.code, err.message, { table: tableOf(id), may: mayOf(visitor) }));
  }
  markPresent(id);
  return send(json({ ok: true, table: tableOf(id), may: mayOf(visitor) }));
}
