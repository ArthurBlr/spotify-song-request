// @ts-check
// GET /api/health -> { ok, since, music, saved, copy, settings } (lib/health.js):
//   200 when the page can do its work, 503 when it cannot, so that a watcher
//   that only reads the status knows. No access code: it says nothing of who
//   is here or of what plays, and whoever watches has no code.

import { health } from '../lib/health.js';
import { json } from '../lib/http.js';

export function GET() {
  const state = health();
  return json(state, state.ok ? 200 : 503);
}
