// @ts-check
// Whether the page can do its work, for whoever watches it from outside: the
// host restarts a server that stops, not one that answers badly.
//
// It is told from what the server already knows: answering makes no call to
// Lavalink or to Redis, so asking often costs nothing and says nothing new.

import { failureOf } from './audio.js';
import { getConfig, missingSettings } from './config.js';
import { copyStatus } from './copies.js';
import { onAir, upNext } from './lineup.js';
import { isSilent } from './playlists.js';
import { status } from './store.js';

const STARTED = Date.now();
// The sound of the next track is asked for again every ten seconds. After this
// many failures in a row, about two minutes, the music is down and not just late.
export const TRIES_BEFORE_DOWN = 12;
// A Redis that has taken no write for this long leaves the room unsaved.
export const SAVE_LATE_MS = 2 * 60_000;

/**
 * { ok, since, music, saved, copy, settings }.
 *   `since`     when this server started: it changes when a new version is in service.
 *   `music`     'playing', 'silent' when nothing was asked for, 'waiting' while
 *               the sound of the next track is on its way, 'down' when it has
 *               not come for about two minutes, or that of several tracks in a
 *               row of a playlist (Lavalink or YouTube).
 *   `saved`     'on', 'off' when no Redis is set, 'waiting' when Redis has just
 *               gone away, 'late' when it has been for two minutes: a restart
 *               would lose what happened since.
 *   `copy`      the copies of the room kept in a bucket (lib/copies.js): 'on',
 *               'off' when none is made, 'failing' when the storage refused
 *               the last time, 'late' after two days without one.
 *   `settings`  false when a setting the server needs is missing.
 * `ok` is false for 'down', 'late' or missing settings.
 */
export function health(now = Date.now()) {
  const settings = missingSettings(getConfig()).length === 0;

  const next = upNext();
  const failure = next ? failureOf(next.uri) : null;
  let music = 'silent';
  // One track asked for again and again, or one after the other of a playlist.
  if ((failure && failure.count >= TRIES_BEFORE_DOWN) || (next?.playlist && isSilent())) music = 'down';
  else if (onAir(now)) music = 'playing';
  else if (next) music = 'waiting';

  const store = status();
  let saved = 'on';
  if (store.state === 'off') saved = 'off';
  else if (store.state !== 'active') saved = now - (store.since ?? STARTED) >= SAVE_LATE_MS ? 'late' : 'waiting';

  const copy = copyStatus().state;

  return {
    ok: settings && music !== 'down' && saved !== 'late' && copy !== 'late',
    since: new Date(STARTED).toISOString(),
    music,
    saved,
    copy,
    settings,
  };
}
