// The table of the back room: one table, one dealer, played together by those who are down there.
// GET  /api/secret-table                 -> { table }: the table as this browser may see it, its own hand in it.
// GET  /api/secret-table?seats=1         -> { table, seats }: the same from a page that has the table open. It
//   holds a seat for a few seconds, at a place of the table it keeps (`table.place`), and `seats` are the
//   others around it: [{ place, key, name, avatar, chips, phase, bet, doubled, cards, standing, outcome,
//   won }]. The page asks again every second: that is also what moves the round on. With &watch=1 the page only watches: the
//   cards of the others do not wait for its bet.
// POST /api/secret-table { move, … }     -> { table, seats } after the move, one of:
//   { move: 'sit', chips }   sits down; `chips` are those the browser kept before, taken the first time only;
//   { move: 'deal', bet }    puts a bet down: the cards come once everyone seated has bet, or a few seconds later;
//   { move: 'hit' }, { move: 'stand' }, { move: 'double' }   plays its own hand, while the others play theirs;
//   { move: 'borrow' }       the house lends to a player who is broke, once in a while;
//   { move: 'up' }           gets up: the seat is free at once, and a hand it was playing stands.
// A move that cannot be played gets 409 { error, message, table }: nothing changed, and
// `message` is the dealer's line. The table, its chips and its cards are the server's
// (lib/secret-table.js): the page shows them, and its numbers count for nothing but a bet.
// Nobody is sent the dealer's face-down card before the round is over.
// The table is for a browser the back room is open to (lib/secret.js), with the checks
// of the cook (api/secret.js): 403 otherwise. 503 `counting` while the server waits for
// its snapshot, 429 past a few moves a second.

import { rateLimit } from '../lib/guard.js';
import { fail, json } from '../lib/http.js';
import { passLeft } from '../lib/secret.js';
import { personOf, roomOf } from '../lib/room.js';
import { leaveSeat, look, play, seatsBeside, settlePurse, tableOpen, takeSeat } from '../lib/secret-table.js';
import { whoAsks } from './secret.js';

// Per owner: a look every second, and the few clicks of a hand.
const MOVES = 8;
const MOVES_MS = 1000;
const MOVE_NAMES = new Set(['sit', 'deal', 'hit', 'stand', 'double', 'borrow', 'up']);

/** The browser and the owner at the table behind a request, or the Response that turns them back. */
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
  return { visitor, owner, send };
}

/** The others around the table as `visitor` gets them, each as the room shows them: those seated are down there. */
function neighbours(visitor, owner) {
  const below = (id) => roomOf(id) === 'below';
  return seatsBeside(visitor.id, owner, { may: below }).map(({ visitorId, ...hand }) => {
    const { key, name, avatar } = visitorId ? personOf(visitorId, visitor.id) : { key: '', name: '', avatar: null };
    return { key, name, avatar, ...hand };
  });
}

export function GET(request) {
  const { denied, visitor, owner, send } = seat(request);
  if (denied) return denied;
  const asked = new URL(request.url).searchParams;
  if (asked.get('seats') !== '1') return send(json({ table: look(owner) }));
  takeSeat(visitor.id, owner, Date.now(), { watching: asked.get('watch') === '1' });
  return send(json({ table: look(owner), seats: neighbours(visitor, owner) }));
}

export async function POST(request) {
  // Requiring JSON keeps other websites from posting here through a plain form.
  if (!(request.headers.get('content-type') ?? '').includes('application/json')) {
    return fail(415, 'bad_request', 'Requête invalide.');
  }
  const { denied, visitor, owner, send } = seat(request);
  if (denied) return denied;
  const body = await request.json().catch(() => null);
  const move = typeof body?.move === 'string' && MOVE_NAMES.has(body.move) ? body.move : null;
  if (!move) return send(fail(400, 'bad_move', 'Je ne connais pas ce jeu-là.', { table: look(owner) }));
  if (move === 'up') {
    leaveSeat(visitor.id);
    return send(json({ table: look(owner) }));
  }
  // Whoever plays is at the table: the others wait for their bet, and see their hand.
  if (move !== 'sit') takeSeat(visitor.id, owner);
  const { error, message, table } = play(owner, move, { bet: body.bet, chips: body.chips, visitorId: visitor.id });
  if (error) return send(fail(error === 'counting' ? 503 : 409, error, message, { table }));
  return send(json({ table, seats: neighbours(visitor, owner) }));
}
