// @ts-check
// GET /api/cover?uri=...  -> the cover of a track in the room
// GET /api/cover?list=... -> the cover of a playlist, by its id
//
// The browsers on the page show them from here (see lib/covers.js for why).
// The addresses are handed out by /api/queue. They need no access code, which
// an <img> could not send: only the covers of the track that is playing, of
// those in the queue and of the playlists are here, so this cannot be used to
// fetch any picture.

import { coverOf } from '../lib/covers.js';
import { fail, heldBytes, requestUrl } from '../lib/http.js';
import { onAir, queued } from '../lib/lineup.js';
import { playlistOf } from '../lib/playlists.js';

export async function GET(request) {
  const { searchParams } = requestUrl(request);
  const uri = searchParams.get('uri') ?? '';
  const image = searchParams.has('list')
    ? playlistOf(searchParams.get('list'))?.image
    : [onAir(), ...queued()].find((one) => one?.uri === uri)?.track.image;
  const cover = image ? await coverOf(image) : null;
  if (!cover) return fail(404, 'no_cover', 'Pas de pochette ici.');
  return heldBytes(cover.bytes, {
    headers: {
      'content-type': cover.type,
      'content-length': String(cover.bytes.length),
      // The cover of a track does not change: a browser need not ask twice.
      'cache-control': 'private, max-age=86400',
    },
  });
}
