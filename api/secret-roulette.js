// The wheel of the back room: each player spins their own.
// GET  /api/secret-roulette                       -> { chips }: what this browser may put on the cloth.
// POST /api/secret-roulette { bets: [{ on, amount }] } -> { spin: { number, color, pocket, staked, back, won, chips } }
//   once the bets are taken, the ball stopped and what won paid (lib/secret-roulette.js). The bets
//   are those of lib/secret/roulette.js.
// A spin that cannot be made gets 409 { error, message, chips }: `bad_bet`, `short`. Nothing
// changed, and `message` is the croupier's line.
// The wheel is for a browser the back room is open to (lib/secret.js), with the checks of the
// cook (api/secret.js), as the table is: 403 otherwise. 503 `counting` while the server waits
// for its snapshot, 429 past a few spins a second.

import { rateLimit } from '../lib/guard.js';
import { fail, json } from '../lib/http.js';
import { passLeft } from '../lib/secret.js';
import { chipsFor, spin } from '../lib/secret-roulette.js';
import { settlePurse, tableOpen } from '../lib/secret-table.js';
import { whoAsks } from './secret.js';

// Per owner: a spin takes a few seconds to watch.
const SPINS = 3;
const SPINS_MS = 1000;

/** The player at the wheel behind a request, or the Response that turns them back. */
function wheel(request) {
  const { denied, visitor, send } = whoAsks(request);
  if (denied) return { denied };
  if (!passLeft(visitor.id)) {
    return { denied: send(fail(403, 'closed', 'Cette roue n’est pas pour toi. Le cuistot ne t’a pas fait descendre.')) };
  }
  if (!tableOpen()) {
    return { denied: send(fail(503, 'counting', 'Le croupier recompte la caisse. Reviens dans un instant.', { retryAfter: 2 })) };
  }
  const owner = settlePurse(visitor.id, visitor.person);
  const wait = rateLimit(`secret-roulette:${owner}`, SPINS, SPINS_MS);
  if (wait) return { denied: send(fail(429, 'rate_limited', 'Doucement. La bille tourne encore.', { retryAfter: wait })) };
  return { player: { visitorId: visitor.id, personId: visitor.person }, send };
}

export function GET(request) {
  const { denied, player, send } = wheel(request);
  if (denied) return denied;
  return send(json({ chips: chipsFor(player) }));
}

export async function POST(request) {
  // Requiring JSON keeps other websites from posting here through a plain form.
  if (!(request.headers.get('content-type') ?? '').includes('application/json')) {
    return fail(415, 'bad_request', 'Requête invalide.');
  }
  const { denied, player, send } = wheel(request);
  if (denied) return denied;
  const body = await request.json().catch(() => null);
  const { spin: done, error, message } = spin(player, body?.bets);
  if (error) return send(fail(error === 'counting' ? 503 : 409, error, message, { chips: chipsFor(player) }));
  return send(json({ spin: done }));
}
