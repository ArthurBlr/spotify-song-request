// @ts-check
// GET /api/events -> a stream of server-sent events: "data: change" each time
//   something happens in the room that the others should see or hear at
//   once. The page then asks /api/queue. Same access code as the other routes.

import { getConfig } from '../lib/config.js';
import { openStream } from '../lib/events.js';
import { checkAccess, identify, rateLimit } from '../lib/guard.js';
import { clientIp, fail } from '../lib/http.js';

export function GET(request) {
  const cfg = getConfig();
  const denied = checkAccess(request, cfg);
  if (denied) return denied;

  const visitor = identify(request, cfg);
  // A page opens one when it shows, and again when it shows after being hidden.
  if (!visitor.id || rateLimit(`events:${visitor.id}`, 30, 10 * 60_000)) {
    return fail(429, 'rate_limited', 'Trop de connexions en ce moment, la page se rafraîchira toute seule.');
  }
  const body = openStream(visitor.id, clientIp(request));
  if (!body) return fail(429, 'too_many_streams', 'Trop de pages ouvertes : celle-ci se rafraîchira toute seule.');

  const response = new Response(body, {
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      // Not kept, not compressed, not held back by a proxy (x-accel-buffering is nginx's).
      'cache-control': 'no-cache, no-transform',
      'x-accel-buffering': 'no',
    },
  });
  if (visitor.cookie) response.headers.append('set-cookie', visitor.cookie);
  return response;
}
