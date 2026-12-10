// GET  /api/secret-table                 -> { table }: the table of the back room as this browser may see it.
// POST /api/secret-table { move, … }     -> { table } after the move, one of:
//   { move: 'sit', chips }   sits down; `chips` are those the browser kept before, taken the first time only;
//   { move: 'deal', bet }    bets and deals;
//   { move: 'hit' }, { move: 'stand' }, { move: 'double' };
//   { move: 'borrow' }       the house lends to a player who is broke, once in a while.
// A move that cannot be played gets 409 { error, message, table }: nothing changed, and
// `message` is the dealer's line. The table, its chips and its cards are the server's
// (lib/secret-table.js): the page shows them, and its numbers count for nothing but a bet.
// The table is for a browser the back room is open to (lib/secret.js), with the checks
// of the cook (api/secret.js): 403 otherwise. 503 `counting` while the server waits for
// its snapshot, 429 past a few moves a second.

import { rateLimit } from '../lib/guard.js';
import { fail, json } from '../lib/http.js';
import { passLeft } from '../lib/secret.js';
import { look, play, settlePurse, tableOpen } from '../lib/secret-table.js';
import { whoAsks } from './secret.js';

// Per owner: a hand takes a few clicks, each waiting for the cards.
const MOVES = 5;
const MOVES_MS = 1000;
const MOVE_NAMES = new Set(['sit', 'deal', 'hit', 'stand', 'double', 'borrow']);

/** The owner at the table behind a request, or the Response that turns them back. */
function seat(request) {
  const { denied, visitor, send } = whoAsks(request);
  if (denied) return { denied };
  if (!passLeft(visitor.id)) {
    return { denied: send(fail(403, 'closed', 'Cette table n’est pas pour toi. Le cuistot ne t’a pas fait descendre.')) };
  }
  if (!tableOpen()) {
    return { denied: send(fail(503, 'counting', 'Le croupier recompte la caisse. Reviens dans un instant.', { retryAfter: 2 })) };
  }
  const owner = settlePurse(visitor.id, visitor.person);
  const wait = rateLimit(`secret-table:${owner}`, MOVES, MOVES_MS);
  if (wait) return { denied: send(fail(429, 'rate_limited', 'Doucement. Une chose à la fois.', { retryAfter: wait })) };
  return { owner, send };
}

export function GET(request) {
  const { denied, owner, send } = seat(request);
  if (denied) return denied;
  return send(json({ table: look(owner) }));
}

export async function POST(request) {
  // Requiring JSON keeps other websites from posting here through a plain form.
  if (!(request.headers.get('content-type') ?? '').includes('application/json')) {
    return fail(415, 'bad_request', 'Requête invalide.');
  }
  const { denied, owner, send } = seat(request);
  if (denied) return denied;
  const body = await request.json().catch(() => null);
  const move = typeof body?.move === 'string' && MOVE_NAMES.has(body.move) ? body.move : null;
  if (!move) return send(fail(400, 'bad_move', 'Je ne connais pas ce jeu-là.', { table: look(owner) }));
  const { error, message, table } = play(owner, move, { bet: body.bet, chips: body.chips });
  if (error) return send(fail(error === 'counting' ? 503 : 409, error, message, { table }));
  return send(json({ table }));
}
