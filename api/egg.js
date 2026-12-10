// POST /api/egg { egg: "<id>", … } -> what that hidden thing answers (lib/eggs.js).
//
// The page says which one was pressed, and whatever that one takes; the egg
// decides the rest on the server. Who asks is read from the cookies, as on the
// other routes. A guest of the mode « sur invitation » gets 403 `guest`, and
// someone in jail 403 `jailed`: nothing is found from there. An id nobody
// knows gets the 404 of a route that does not exist.
//
// A press also gives back the sign of luck to a browser whose owner is lucky
// and that lost it, as a restart of the server makes them do (lib/luck.js).

import { getConfig } from '../lib/config.js';
import { eggOf } from '../lib/eggs.js';
import { checkAccess, rateLimit } from '../lib/guard.js';
import { clientIp, fail, json } from '../lib/http.js';
import { showLuck } from '../lib/luck.js';
import { GUEST_MESSAGE } from '../lib/people.js';
import { jailedFor } from '../lib/room.js';
import { finderOf } from '../lib/wardrobe.js';

const WINDOW_MS = 10 * 60_000;
// In ten minutes: by one browser or person, and by one address, which a whole office often shares.
const PRESSES = 200;
const PRESSES_PER_ADDRESS = 3000;
const BUSY = 'Doucement : réessaie dans un instant.';

export async function POST(request) {
  const cfg = getConfig();
  const denied = checkAccess(request, cfg);
  if (denied) return denied;
  const finder = finderOf(request, cfg);
  const send = (response) => {
    if (finder.cookie) response.headers.append('set-cookie', finder.cookie);
    return response;
  };
  if (!finder.visitorId) return fail(429, 'rate_limited', BUSY);
  // Requiring JSON keeps other websites from posting here through a plain form.
  if (!(request.headers.get('content-type') ?? '').includes('application/json')) {
    return send(fail(415, 'bad_request', 'Requête invalide.'));
  }
  if (finder.guest) return send(fail(403, 'guest', GUEST_MESSAGE));
  const jailed = jailedFor(finder.visitorId);
  if (jailed) return send(fail(403, 'jailed', 'Pas depuis la prison.', { jailed }));
  const body = await request.json().catch(() => null);
  const egg = eggOf(typeof body?.egg === 'string' ? body.egg : '');
  if (!egg) return send(fail(404, 'not_found', 'Not found'));
  const wait =
    rateLimit(`egg:${finder.owner}`, PRESSES, WINDOW_MS) || rateLimit(`egg-address:${clientIp(request)}`, PRESSES_PER_ADDRESS, WINDOW_MS);
  if (wait) return send(fail(429, 'rate_limited', BUSY, { retryAfter: wait }));
  const now = Date.now();
  showLuck(finder, now);
  const told = await egg.press({ finder, body, now, random: Math.random });
  return send(json(told ?? {}));
}
