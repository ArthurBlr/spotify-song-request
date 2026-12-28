// @ts-check
// Everything that talks to Lavalink: finding tracks on YouTube, and fetching
// their sound. Lavalink is a server of its own (see lavalink/), reached over
// HTTP at LAVALINK_URL with LAVALINK_PASSWORD.

import { getConfig } from './config.js';
import { fail } from './http.js';
import { inspect, soundOnly } from './mp4.js';

const SEARCH_SHOWN = 10;
// The sound of a track is fetched whole and kept in memory while it plays:
// what lasts longer than this is not offered.
export const MAX_TRACK_MS = 12 * 60_000;
const MAX_SOUND_BYTES = 80 * 1024 * 1024;
const ASK_TIMEOUT_MS = 15_000;
const SOUND_TIMEOUT_MS = 90_000;
// The sound of a track comes whole in a few seconds: its first bytes within two,
// and never a second without more (measured at a host). A request that gives
// nothing for this long is stuck, and asking again is what gets the sound.
const SOUND_START_MS = 15_000;
const SOUND_STALL_MS = 10_000;
// Lavalink reads a playlist of YouTube a hundred tracks at a time: a long one takes a while.
const PLAYLIST_TIMEOUT_MS = 60_000;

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
async function ask(path, timeout = ASK_TIMEOUT_MS, /** @type {AbortSignal | null} */ given = null) {
  const cfg = getConfig();
  let res;
  try {
    res = await fetch(cfg.lavalinkUrl + path, {
      headers: { authorization: cfg.lavalinkPassword },
      signal: given ? AbortSignal.any([AbortSignal.timeout(timeout), given]) : AbortSignal.timeout(timeout),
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

async function load(identifier, timeout) {
  const res = await ask(`/v4/loadtracks?${new URLSearchParams({ identifier })}`, timeout);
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

/**
 * A playlist or an album of YouTube, by its id: { name, tracks }, the tracks
 * as the page shows them, without those it cannot play. Null when YouTube
 * does not have it, or keeps it private.
 */
export async function loadPlaylist(id) {
  const data = await load(`https://www.youtube.com/playlist?list=${id}`, PLAYLIST_TIMEOUT_MS);
  if (data.loadType !== 'playlist') return null;
  return { name: data.data?.info?.name ?? '', tracks: (data.data?.tracks ?? []).map(toItem).filter(Boolean) };
}

// The same recording lasts the same time, give or take this much: a concert
// or a remix does not.
const SAME_LENGTH_MS = 4000;

/** A name without its accents, capitals and punctuation, to compare it with another. */
function plain(name) {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

/**
 * The track on YouTube that a playlist from elsewhere lists as
 * { name, artists, durationMs }: the search is made with the artist and the
 * title, and among what it finds, the one that looks most like the track is
 * taken. The same title counts most, then the same artist, then the same
 * length; the search's own order settles the rest. YouTube Music is asked
 * first, for its records; when none there has that title, all of YouTube is,
 * where some tracks only exist as a video. Null when neither finds anything
 * with that title or by that artist.
 */
export async function findTrack({ name, artists, durationMs }) {
  // A dash at the start of a word tells the search to leave that word out: -M- would find nothing.
  const query = [artists, name].filter(Boolean).join(' ').replace(/(^|\s)-+|-+(?=\s|$)/g, '$1');
  const search = async (where) => {
    const data = await load(`${where}:${query}`);
    if (data.loadType === 'error') throw new PlayerError(data.data?.message ?? 'search failed');
    return (data.loadType === 'search' ? data.data : []).map(toItem).filter(Boolean).slice(0, SEARCH_SHOWN);
  };

  const SAME_TITLE = 4;
  // "Rio - 2009 Remaster" and "Rio (2009 Remaster)" are the same title: what
  // follows a dash or sits between brackets is left out.
  const title = plain(name.replace(/\s-\s.*$/, '').replace(/[([][^)\]]*[)\]]/g, ''));
  // Of several artists, the first one named is the one YouTube files the track under.
  const lead = plain((artists ?? '').split(/,|&| feat/i)[0]);
  // A name of a letter or two, like -M-, is in every other name: it has to be the whole of it.
  const sameArtist = (by) => by === lead || (lead.length > 2 && by.includes(lead));
  const likeness = (item) =>
    (title && plain(item.name).includes(title) ? SAME_TITLE : 0) +
    (lead && sameArtist(plain(item.artists)) ? 2 : 0) +
    (durationMs && Math.abs(item.durationMs - durationMs) <= SAME_LENGTH_MS ? 1 : 0);

  let best = null;
  for (const where of ['ytmsearch', 'ytsearch']) {
    for (const item of await search(where)) {
      if (!best || likeness(item) > likeness(best)) best = item;
    }
    if (best && likeness(best) >= SAME_TITLE) break;
  }
  // The same length alone is another track altogether.
  return best && likeness(best) >= 2 ? remember(best) : null;
}

/** One track, as the page shows it; null when YouTube does not have it, or it cannot be played here. */
export async function getTrack(uri) {
  return seen.get(uri) ?? lookUp(uri.slice('youtube:'.length));
}

/**
 * The sound of a track, whole and without the pictures that came with it:
 * { bytes, type, durationMs }. `type` is what to tell a browser it is, and
 * `durationMs` how long it really lasts, null when the file does not say. A request that gives nothing for too long is given
 * up and made once more at once: the second one is what Lavalink answers.
 * The times are for the tests.
 */
export async function fetchSound(uri, { startMs = SOUND_START_MS, stallMs = SOUND_STALL_MS } = {}) {
  try {
    return await download(uri, startMs, stallMs);
  } catch (err) {
    if (!err.stuck) throw err;
    return download(uri, startMs, stallMs);
  }
}

async function download(uri, startMs, stallMs) {
  // Gives the request up when nothing came for too long: `startMs` for the first bytes, `stallMs` between two.
  const patience = new AbortController();
  let watch = setTimeout(() => patience.abort(), startMs);
  const stuck = () => Object.assign(new PlayerError('no sound came for too long', { status: 503, code: 'player_unreachable' }), { stuck: true });
  try {
    let res;
    try {
      res = await ask(`/youtube/stream/${uri.slice('youtube:'.length)}`, SOUND_TIMEOUT_MS, patience.signal);
    } catch (err) {
      throw patience.signal.aborted ? stuck() : err;
    }
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      throw new PlayerError(data?.message ?? `HTTP ${res.status}`, { status: res.status, code: 'unplayable' });
    }
    const chunks = [];
    let size = 0;
    try {
      for await (const chunk of res.body ?? []) {
        clearTimeout(watch);
        watch = setTimeout(() => patience.abort(), stallMs);
        size += chunk.length;
        if (size > MAX_SOUND_BYTES) throw new PlayerError('too large', { code: 'unplayable' });
        chunks.push(chunk);
      }
    } catch (err) {
      if (err instanceof PlayerError) throw err;
      // Cut because it was stuck: not a track that cannot be played, a request to make again.
      if (patience.signal.aborted) throw stuck();
      // Lavalink announces a length it does not know, then closes the connection
      // when it is done: the check below tells a whole file from a cut one.
    }
    const bytes = Buffer.concat(chunks);
    const { whole, durationMs } = inspect(bytes);
    if (!whole) throw new PlayerError(`incomplete download (${size} bytes)`, { code: 'unplayable' });
    // Without the pictures of the video, when there are some: a quarter of the file or more.
    const sound = soundOnly(bytes);
    if (sound) return { bytes: sound, type: 'audio/mp4', durationMs };
    return { bytes, type: res.headers.get('content-type')?.split(';')[0] || 'video/mp4', durationMs };
  } finally {
    clearTimeout(watch);
  }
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
