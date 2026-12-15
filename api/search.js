// @ts-check
// GET /api/search?q=... -> { tracks: [...] }
// In the mode « sur invitation », a guest gets 403 `guest`: they could not ask for what they find.
// A VIP code counts as an invitation.

import { getConfig } from '../lib/config.js';
import { adminHeld, checkAccess, knownVisitor, linkOf, rateLimit, vipOf } from '../lib/guard.js';
import { clientIp, fail, json, requestUrl } from '../lib/http.js';
import { playerFailure, searchTracks } from '../lib/lavalink.js';
import { DIRECTORY, GUEST_MESSAGE, inviteOnly } from '../lib/people.js';

export async function GET(request) {
  const cfg = getConfig();
  const denied = checkAccess(request, cfg);
  if (denied) return denied;
  if (inviteOnly()) {
    const id = knownVisitor(request, cfg);
    if (!adminHeld(request, cfg, id) && !linkOf(request, cfg, id, null, DIRECTORY).person && !vipOf(request, cfg, id).vip) {
      return fail(403, 'guest', GUEST_MESSAGE);
    }
  }

  const query = (requestUrl(request).searchParams.get('q') ?? '').trim();
  if (query.length < 2) return json({ tracks: [] });
  if (query.length > 200) return fail(400, 'bad_request', 'Recherche trop longue.');

  // Generous: a whole office often shares one public IP.
  const wait = rateLimit(`search:${clientIp(request)}`, 90, 60_000);
  if (wait) return fail(429, 'rate_limited', 'Trop de recherches, réessaie dans un instant.', { retryAfter: wait });

  try {
    return json({ tracks: await searchTracks(query) });
  } catch (err) {
    return playerFailure(err);
  }
}
