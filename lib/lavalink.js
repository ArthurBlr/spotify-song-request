// Everything that talks to Lavalink: finding tracks on YouTube, and fetching
// their sound. Lavalink is a server of its own (see lavalink/), reached over
// HTTP at LAVALINK_URL with LAVALINK_PASSWORD.

import { getConfig } from './config.js';
import { fail } from './http.js';
import { inspect } from './mp4.js';

const SEARCH_SHOWN = 10;
// The sound of a track is fetched whole and kept in memory while it plays:
// what lasts longer than this is not offered.
export const MAX_TRACK_MS = 12 * 60_000;
const MAX_SOUND_BYTES = 80 * 1024 * 1024;
const ASK_TIMEOUT_MS = 15_000;
const SOUND_TIMEOUT_MS = 90_000;

/** How the page names a track: the id of its YouTube video. */
export const TRACK_URI = /^youtube:[A-Za-z0-9_-]{11}$/;
const VIDEO_LINK =
  /(?:youtube\.com\/(?:watch\?(?:[^#\s]*&)?v=|shorts\/|live\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})(?![A-Za-z0-9_-])/;

export class PlayerError extends Error {
  constructor(message, { status = 502, code = 'player_error' } = {}) {
    super(message);
    this.name = 'PlayerError';
    this.status = status;
    this.code = code;
  }
}

/** A call to Lavalink: the response, whatever its status. */
async function ask(path, timeout = ASK_TIMEOUT_MS) {
  const cfg = getConfig();
  let res;
  try {
    res = await fetch(cfg.lavalinkUrl + path, {
      headers: { authorization: cfg.lavalinkPassword },
      signal: AbortSignal.timeout(timeout),
    });
  } catch (err) {
    throw new PlayerError(err.cause?.code ?? err.message, { status: 503, code: 'player_unreachable' });
  }
  if (res.status === 401 || res.status === 403) {
    await res.body?.cancel();
    throw new PlayerError(`HTTP ${res.status}`, { status: res.status, code: 'player_refused' });
  }
  return res;
}

async function load(identifier) {
  const res = await ask(`/v4/loadtracks?${new URLSearchParams({ identifier })}`);
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.loadType) throw new PlayerError(data?.message ?? `HTTP ${res.status}`, { status: res.status });
  return data;
}

function artwork(url) {
  if (!url) return null;
  // YouTube Music hands out covers a thousand pixels wide: the page shows them in a small square.
  return url.replace(/=w\d+-h\d+(?=$|-)/, '=w160-h160');
}

/** Trims a Lavalink track down to what the page shows; null for what it cannot play. */
function toItem(track) {
  const info = track?.info;
  if (!info?.identifier || !info.title || info.sourceName !== 'youtube') return null;
  if (info.isStream || !(info.length > 0) || info.length > MAX_TRACK_MS) return null;
  return {
    uri: `youtube:${info.identifier}`,
    name: info.title,
    // The channel YouTube makes for an artist's records is named "Artist - Topic".
    artists: (info.author ?? '').replace(/ - Topic$/, ''),
    image: artwork(info.artworkUrl),
    durationMs: info.length,
  };
}

// The tracks the page has shown lately: asking for one of them needs no second
// call to Lavalink.
const SEEN_KEPT = 300;
const seen = new Map();

function remember(item) {
  seen.delete(item.uri);
  seen.set(item.uri, item);
  if (seen.size > SEEN_KEPT) seen.delete(seen.keys().next().value);
  return item;
}

async function lookUp(id) {
  const data = await load(`https://www.youtube.com/watch?v=${id}`);
  // An `error` here is a video YouTube does not have, or will not give.
  const item = data.loadType === 'track' ? toItem(data.data) : null;
  return item ? remember(item) : null;
}

/** Free-text search, as on YouTube Music, or a direct lookup when the query is a YouTube link. */
export async function searchTracks(query) {
  const id = query.match(VIDEO_LINK)?.[1];
  if (id) {
    const item = await lookUp(id);
    return item ? [item] : [];
  }
  const data = await load(`ytmsearch:${query}`);
  if (data.loadType === 'error') throw new PlayerError(data.data?.message ?? 'search failed');
  const found = data.loadType === 'search' ? data.data : [];
  return found.map(toItem).filter(Boolean).slice(0, SEARCH_SHOWN).map(remember);
}

/** One track, as the page shows it; null when YouTube does not have it, or it cannot be played here. */
export async function getTrack(uri) {
  return seen.get(uri) ?? lookUp(uri.slice('youtube:'.length));
}

/**
 * The sound of a track, whole: { bytes, type, durationMs }. `type` is what to
 * tell a browser it is, and `durationMs` how long it really lasts, null when
 * the file does not say.
 */
export async function fetchSound(uri) {
  const res = await ask(`/youtube/stream/${uri.slice('youtube:'.length)}`, SOUND_TIMEOUT_MS);
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new PlayerError(data?.message ?? `HTTP ${res.status}`, { status: res.status, code: 'unplayable' });
  }
  const chunks = [];
  let size = 0;
  try {
    for await (const chunk of res.body) {
      size += chunk.length;
      if (size > MAX_SOUND_BYTES) throw new PlayerError('too large', { code: 'unplayable' });
      chunks.push(chunk);
    }
  } catch (err) {
    if (err instanceof PlayerError) throw err;
    // Lavalink announces a length it does not know, then closes the connection
    // when it is done: the check below tells a whole file from a cut one.
  }
  const bytes = Buffer.concat(chunks);
  const { whole, durationMs } = inspect(bytes);
  if (!whole) throw new PlayerError(`incomplete download (${size} bytes)`, { code: 'unplayable' });
  return { bytes, type: res.headers.get('content-type')?.split(';')[0] || 'video/mp4', durationMs };
}

/** The version of the Lavalink that answers, to check it is there. */
export async function playerVersion() {
  const res = await ask('/version', 5000);
  const text = (await res.text()).trim();
  if (!res.ok) throw new PlayerError(`HTTP ${res.status}`, { status: res.status });
  return text;
}

// --- Errors shown to visitors --------------------------------------------------

const FAILURES = {
  player_unreachable: {
    status: 503,
    message: 'Le lecteur de musique ne répond pas pour l’instant. Réessaie dans un instant.',
  },
  player_refused: {
    status: 503,
    message: 'Le lecteur de musique refuse la page : la personne qui la gère doit vérifier LAVALINK_PASSWORD.',
  },
  unplayable: {
    status: 502,
    message: 'YouTube ne laisse pas lire ce titre pour l’instant.',
  },
};

/**
 * What to tell visitors about anything thrown by the calls above:
 * { status, code, message }.
 */
export function describeFailure(err) {
  if (!(err instanceof PlayerError)) {
    return { status: 500, code: 'server_error', message: 'Erreur inattendue du serveur.' };
  }
  const known = FAILURES[err.code];
  return {
    status: known?.status ?? 502,
    code: err.code,
    message: known?.message ?? 'Le lecteur de musique a renvoyé une erreur. Réessaie dans un instant.',
  };
}

/** Turns anything thrown by the calls above into the JSON error for the page. */
export function playerFailure(err) {
  if (err instanceof PlayerError) console.error(`Lavalink error ${err.status} (${err.code}): ${err.message}`);
  else console.error('Unexpected error', err);
  const { status, code, message } = describeFailure(err);
  return fail(status, code, message);
}

/** Forgets the tracks seen. Tests start from here. */
export function resetSeen() {
  seen.clear();
}
