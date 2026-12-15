// @ts-check
// GET /api/lyrics -> { id, lines }: the synced lyrics of the track that plays.
//   `lines` is [[ms, words]], the moment each line starts and what it says, ''
//   where the singing pauses; null when there are none to trust, or LYRICS=off
//   (lib/lyrics.js). `id` is the uri of the track they belong to, null when
//   nothing plays: the page asks once per track, and leaves an answer about
//   another one aside. They are not in /api/queue, which every page asks for
//   all the time and stays small.
//   The same access code as /api/queue: whoever sees the title sees its lyrics.

import { getConfig } from '../lib/config.js';
import { checkAccess } from '../lib/guard.js';
import { json } from '../lib/http.js';
import { onAir } from '../lib/lineup.js';
import { lyricsOf } from '../lib/lyrics.js';

export async function GET(request) {
  const cfg = getConfig();
  const denied = checkAccess(request, cfg);
  if (denied) return denied;

  const playing = onAir();
  if (!playing) return json({ id: null, lines: null });
  return json({ id: playing.uri, lines: await lyricsOf(playing.track) });
}
