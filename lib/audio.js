// @ts-check
// The sound of the tracks, kept in memory: the one that is playing and the
// one that comes next. Every browser on the page reads them from here, and
// can start anywhere in a track, which Lavalink alone does not allow.
//
// Like the queue, it lives in the memory of one server.

import { fetchSound } from './lavalink.js';

const sounds = new Map(); // uri -> { bytes, type, durationMs }
const fetching = new Map(); // uri -> the promise of a fetch under way
const failures = new Map(); // uri -> { error, count, at }: the fetches that failed

/** The sound of a track when it is here: { bytes, type, durationMs }; null otherwise. */
export function soundOf(uri) {
  return sounds.get(uri) ?? null;
}

/** Whether the sound of a track is being fetched right now. */
export function isFetching(uri) {
  return fetching.has(uri);
}

/** How the last fetch of a track failed: { error, count, at }, `count` times in a row; null when it did not. */
export function failureOf(uri) {
  return failures.get(uri) ?? null;
}

/**
 * Fetches the sound of a track, unless it is here or on its way. Resolves to
 * true once it is here, and to false when the fetch failed: `failureOf` then
 * says how.
 */
export function fetchAhead(uri, now = Date.now) {
  if (sounds.has(uri)) return Promise.resolve(true);
  if (!fetching.has(uri)) {
    const task = fetchSound(uri)
      .then(
        (sound) => {
          failures.delete(uri);
          // Dropped from the queue while it was on its way: not kept.
          if (fetching.get(uri) === task) sounds.set(uri, sound);
          return true;
        },
        (error) => {
          failures.set(uri, { error, count: (failures.get(uri)?.count ?? 0) + 1, at: now() });
          return false;
        },
      )
      .finally(() => {
        if (fetching.get(uri) === task) fetching.delete(uri);
      });
    fetching.set(uri, task);
  }
  return fetching.get(uri);
}

/** Lets go of every sound but those of `uris`, and of what is known about the others. */
export function keepOnly(uris) {
  for (const map of [sounds, fetching, failures]) {
    for (const uri of map.keys()) {
      if (!uris.includes(uri)) map.delete(uri);
    }
  }
}

/** Forgets everything. Tests start from here. */
export function resetAudio() {
  sounds.clear();
  fetching.clear();
  failures.clear();
}
