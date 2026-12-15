// @ts-check
// The sounds the admin adds to the soundboard (lib/board.js).
//
// GET /api/board?id=b-… -> the file of a sound, for every page that plays it. The same
//   access code as /api/queue. Its id comes from its bytes: a browser keeps it as long as it likes.
// GET /api/board -> { sounds: [{ id, label, emoji, size, durationMs, at }], max, maxBytes, maxMs },
//   for the admin's card. Anyone else gets a bare 404.
// POST /api/board, for the admin only, one of:
//   { add: { label, emoji, data, durationMs } } -> { sound }: `data` is the file as base64, and
//     `durationMs` how long the page heard it last; the server checks what the file is itself.
//   { rename: { id, label?, emoji? } } -> { sound }
//   { move: { id, to } } -> { sound }: `to` is its new place, 0 the first.
//   { remove: "b-…" } -> { sound }
//   Each one answers with the board as it is then, in `sounds`.
// The body of an { add } may weigh about 400 KB (local-server.js lets it through here only).

import { addSound, BOARD_MAX, boardFile, boardForAdmin, moveSound, removeSound, renameSound, SOUND_MAX_BYTES, SOUND_MAX_MS } from '../lib/board.js';
import { getConfig } from '../lib/config.js';
import { adminHeld, checkAccess, knownVisitor, rateLimit } from '../lib/guard.js';
import { fail, heldBytes, json, requestUrl } from '../lib/http.js';
import { note } from '../lib/room.js';

const WINDOW_MS = 10 * 60_000;

/** What the server answers for a route that does not exist (local-server.js): a bare 404. */
function nowhere() {
  return new Response(new TextEncoder().encode('Not found'), { status: 404 });
}

/** The admin behind a request, { id }, or the Response that turns anyone else away. */
function adminOnly(request) {
  const cfg = getConfig();
  const id = knownVisitor(request, cfg);
  // Checked before anything else: nobody else learns what the route does for the admin.
  if (!adminHeld(request, cfg, id)) return { denied: nowhere() };
  const denied = checkAccess(request, cfg);
  if (denied) return { denied };
  return { id };
}

function board() {
  return { sounds: boardForAdmin(), max: BOARD_MAX, maxBytes: SOUND_MAX_BYTES, maxMs: SOUND_MAX_MS };
}

export function GET(request) {
  const id = requestUrl(request).searchParams.get('id');
  if (id === null) {
    const admin = adminOnly(request);
    return admin.denied ?? json(board());
  }
  const denied = checkAccess(request, getConfig());
  if (denied) return denied;
  const file = boardFile(id);
  if (!file) return fail(404, 'no_sound', 'Ce son n’est plus dans la boîte.');
  return heldBytes(file.bytes, {
    headers: {
      'content-type': file.type,
      'content-length': String(file.bytes.length),
      // Never read as anything but a sound, even by a browser that guesses.
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; sandbox",
      // The id comes from the bytes: the same id is always the same file.
      'cache-control': 'private, max-age=31536000, immutable',
    },
  });
}

export async function POST(request) {
  const { denied, id } = adminOnly(request);
  if (denied) return denied;
  // Requiring JSON keeps other websites from posting here through a plain form.
  if (!(request.headers.get('content-type') ?? '').includes('application/json')) {
    return fail(415, 'bad_request', 'Requête invalide.');
  }
  const body = await request.json().catch(() => null);
  if (rateLimit(`admin:${id}`, 300, WINDOW_MS)) {
    return fail(429, 'rate_limited', 'Doucement, chef : réessaie dans quelques minutes.');
  }
  /**
   * @param {{ sound?: any, error?: string }} result
   * @param {(sound: any) => string} [said]
   */
  const done = ({ sound, error }, said) => {
    if (error) return fail(400, 'bad_request', error);
    if (said) note(id, said(sound), Date.now(), true);
    return json({ sound: { id: sound.id, label: sound.label, emoji: sound.emoji }, ...board() });
  };
  if (body?.add !== undefined) {
    if (rateLimit(`board-add:${id}`, 30, WINDOW_MS)) return fail(429, 'rate_limited', 'Beaucoup de sons d’un coup : réessaie dans quelques minutes.');
    return done(addSound(body.add ?? {}), (sound) => `ajoute le son « ${sound.label} » à la boîte`);
  }
  if (body?.rename !== undefined) return done(renameSound(body.rename?.id, body.rename ?? {}));
  if (body?.move !== undefined) return done(moveSound(body.move?.id, body.move?.to));
  if (body?.remove !== undefined) return done(removeSound(body.remove), (sound) => `retire le son « ${sound.label} » de la boîte`);
  return fail(400, 'bad_request', 'Requête invalide.');
}
