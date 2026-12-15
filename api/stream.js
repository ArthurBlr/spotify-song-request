// @ts-check
// GET /api/stream?uri=...&until=...&sig=... -> the sound of a track
//
// The browsers on the page play it from here. The address is handed out by
// /api/queue, for the track that is playing and the one that comes next, and
// carries its own pass: a browser's player cannot send the access code. Only
// those two sounds are here, so this cannot be used to fetch any video.
//
// A browser asks for the part of the file it needs (Range), which is how it
// starts in the middle of a track. The bytes go out from the sound kept in
// memory, without a copy per request (heldBytes): a listener that reads
// slowly holds nothing more than a reference.

import { soundOf } from '../lib/audio.js';
import { getConfig } from '../lib/config.js';
import { soundAllowed } from '../lib/guard.js';
import { fail, heldBytes, requestUrl } from '../lib/http.js';

/**
 * The bytes a Range header asks for, as [first, last]; null when there is no
 * header, or one this does not serve (several ranges), in which case the whole
 * file is sent; false when the range is outside the file.
 */
function rangeOf(header, size) {
  const [, from, to] = /^bytes=(\d*)-(\d*)$/.exec(header ?? '') ?? [];
  if (from === undefined || (from === '' && to === '')) return null;
  // "-500" is the last 500 bytes.
  const first = from === '' ? Math.max(0, size - Number(to)) : Number(from);
  const last = from === '' || to === '' ? size - 1 : Math.min(Number(to), size - 1);
  return first > last || first >= size ? false : [first, last];
}

export function GET(request) {
  const params = requestUrl(request).searchParams;
  const uri = params.get('uri') ?? '';
  if (!soundAllowed(uri, params.get('until'), params.get('sig'), getConfig())) {
    return fail(403, 'forbidden', 'Ce lien n’est plus valable.');
  }
  const sound = soundOf(uri);
  if (!sound) return fail(404, 'gone', 'Ce titre n’est plus en cours de lecture.');

  const size = sound.bytes.length;
  const headers = {
    'content-type': sound.type,
    'accept-ranges': 'bytes',
    // The sound of a track does not change: a browser need not ask twice.
    'cache-control': 'private, max-age=3600',
  };
  const range = rangeOf(request.headers.get('range'), size);
  if (range === false) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } });
  if (!range) return heldBytes(sound.bytes, { headers: { ...headers, 'content-length': String(size) } });
  const [first, last] = range;
  return heldBytes(sound.bytes.subarray(first, last + 1), {
    status: 206,
    headers: { ...headers, 'content-range': `bytes ${first}-${last}/${size}`, 'content-length': String(last - first + 1) },
  });
}
