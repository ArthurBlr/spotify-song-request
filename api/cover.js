// GET /api/cover?uri=... -> the cover of a track in the room
//
// The browsers on the page show it from here (see lib/covers.js for why).
// The address is handed out by /api/queue. It needs no access code, which an
// <img> could not send: only the covers of the track that is playing and of
// those in the queue are here, so this cannot be used to fetch any picture.

import { coverOf } from '../lib/covers.js';
import { fail, requestUrl } from '../lib/http.js';
import { onAir, queued } from '../lib/lineup.js';

export async function GET(request) {
  const uri = requestUrl(request).searchParams.get('uri') ?? '';
  const track = [onAir(), ...queued()].find((one) => one?.uri === uri)?.track;
  const cover = track?.image ? await coverOf(track.image) : null;
  if (!cover) return fail(404, 'no_cover', 'Pas de pochette pour ce titre.');
  return new Response(cover.bytes, {
    headers: {
      'content-type': cover.type,
      'content-length': String(cover.bytes.length),
      // The cover of a track does not change: a browser need not ask twice.
      'cache-control': 'private, max-age=86400',
    },
  });
}
