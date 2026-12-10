// GET  /api/secret-shop                 -> { shop }: the counter of the back room as this browser may see it,
//   { chips, pieces: [{ id, list, n, name, rare, price, owned }] }, the chips being the server's.
// POST /api/secret-shop { buy: "<id>" } -> { shop, bought: { id, name, rare } } once the piece is paid for
//   and handed over (lib/secret-shop.js).
// A purchase that cannot be made gets 409 { error, message, shop }: `unknown`, `owned`, `short`.
// Nothing changed, and `message` is the line of the man behind the counter.
// The counter is for a browser the back room is open to (lib/secret.js), with the checks of the
// cook (api/secret.js), as the table is: 403 otherwise. 503 `counting` while the server waits for
// its snapshot, 429 past a few requests a second.

import { rateLimit } from '../lib/guard.js';
import { fail, json } from '../lib/http.js';
import { passLeft } from '../lib/secret.js';
import { buy, counterOf } from '../lib/secret-shop.js';
import { settlePurse, tableOpen } from '../lib/secret-table.js';
import { settleOwner } from '../lib/wardrobe.js';
import { whoAsks } from './secret.js';

// Per owner: the counter is looked at when it opens, and after each purchase.
const ASKS = 4;
const ASKS_MS = 1000;

/** The owner at the counter behind a request, with who they are, or the Response that turns them back. */
function counter(request) {
  const { denied, visitor, send } = whoAsks(request);
  if (denied) return { denied };
  if (!passLeft(visitor.id)) {
    return { denied: send(fail(403, 'closed', 'Le comptoir n’est pas pour toi. Le cuistot ne t’a pas fait descendre.')) };
  }
  if (!tableOpen()) {
    return { denied: send(fail(503, 'counting', 'Le croupier recompte la caisse. Reviens dans un instant.', { retryAfter: 2 })) };
  }
  const owner = settlePurse(visitor.id, visitor.person);
  settleOwner(visitor.id, visitor.person);
  const wait = rateLimit(`secret-shop:${owner}`, ASKS, ASKS_MS);
  if (wait) return { denied: send(fail(429, 'rate_limited', 'Doucement. Une chose à la fois.', { retryAfter: wait })) };
  return { owner, visitor, send };
}

export function GET(request) {
  const { denied, owner, send } = counter(request);
  if (denied) return denied;
  return send(json({ shop: counterOf(owner) }));
}

export async function POST(request) {
  // Requiring JSON keeps other websites from posting here through a plain form.
  if (!(request.headers.get('content-type') ?? '').includes('application/json')) {
    return fail(415, 'bad_request', 'Requête invalide.');
  }
  const { denied, owner, visitor, send } = counter(request);
  if (denied) return denied;
  const body = await request.json().catch(() => null);
  const { item, error, message } = buy({ visitorId: visitor.id, personId: visitor.person, admin: visitor.admin }, body?.buy);
  if (error) return send(fail(error === 'counting' ? 503 : 409, error, message, { shop: counterOf(owner) }));
  return send(json({ shop: counterOf(owner), bought: { id: item.id, name: item.name, rare: item.rare } }));
}
