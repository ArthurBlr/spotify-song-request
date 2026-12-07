// Reads a playlist or an album from its link: what it is called, and the
// tracks it lists. Four places are known, and none asks for an account:
//
//   YouTube and YouTube Music   through Lavalink, which gives tracks ready to play
//   Deezer                      its public API
//   Spotify                     the page it makes to embed a playlist elsewhere
//   Apple Music                 the public page of the playlist
//
// The last three only say what each track is called, by whom, and how long it
// lasts: the track is found on YouTube when its turn comes (lib/lavalink.js).
// The pages of Spotify and Apple Music are not made to be read by a program,
// and may change: reading them fails with `source_changed` when they do.
//
// A link only chooses one of these places and the id of a playlist there:
// nothing is ever fetched from an address a visitor wrote.

import { loadPlaylist } from './lavalink.js';

/** A playlist keeps this many tracks, the first ones. */
export const MAX_TRACKS = 500;
const TIMEOUT_MS = 12_000;

const NAMES = { youtube: 'YouTube', deezer: 'Deezer', spotify: 'Spotify', apple: 'Apple Music' };

export class PlaylistError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.name = 'PlaylistError';
    this.code = code;
    this.status = status;
  }
}

const unknownLink = () =>
  new PlaylistError(
    'unknown_link',
    'Ce lien n’est pas celui d’une playlist ou d’un album YouTube, Spotify, Deezer ou Apple Music.',
  );
const notFound = () => new PlaylistError('not_found', 'Playlist introuvable : elle doit être publique.', 404);
const changed = (source) =>
  new PlaylistError('source_changed', `${NAMES[source]} ne donne plus ses playlists comme avant : la page ne sait plus les lire.`, 502);

/**
 * Which playlist a link is about: { source, kind, id }, plus `country` at
 * Apple Music. Null when it is not a link to a playlist or an album.
 */
export function parseLink(link) {
  let url;
  try {
    url = new URL(/^https?:\/\//i.test(link) ? link : `https://${link}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^(www|m)\./, '');
  const path = url.pathname;

  if (host === 'youtube.com' || host === 'music.youtube.com') {
    const id = url.searchParams.get('list') ?? '';
    return /^[A-Za-z0-9_-]{10,80}$/.test(id) ? { source: 'youtube', kind: 'playlist', id } : null;
  }
  if (host === 'deezer.com') {
    const found = path.match(/^\/(?:[a-z]{2}\/)?(playlist|album)\/(\d{1,20})\/?$/);
    return found ? { source: 'deezer', kind: found[1], id: found[2] } : null;
  }
  if (host === 'open.spotify.com') {
    const found = path.match(/^\/(?:intl-[a-z-]+\/)?(?:embed\/)?(playlist|album)\/([A-Za-z0-9]{22})\/?$/);
    return found ? { source: 'spotify', kind: found[1], id: found[2] } : null;
  }
  if (host === 'music.apple.com') {
    const found = path.match(/^\/([a-z]{2})\/(playlist|album)\/(?:[^/]+\/)?(pl\.[A-Za-z0-9-]{6,80}|\d{1,20})\/?$/);
    return found ? { source: 'apple', country: found[1], kind: found[2], id: found[3] } : null;
  }
  return null;
}

/** A page or an answer of one of the music services, as text. */
async function get(source, address) {
  let res;
  try {
    res = await fetch(address, {
      headers: { accept: 'text/html,application/json', 'accept-language': 'fr-FR,fr;q=0.9,en;q=0.8' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new PlaylistError('source_unreachable', `${NAMES[source]} ne répond pas pour l’instant. Réessaie dans un instant.`, 503);
  }
  if (res.status === 404 || res.status === 400) {
    await res.body?.cancel();
    throw notFound();
  }
  if (!res.ok) {
    await res.body?.cancel();
    throw new PlaylistError('source_unreachable', `${NAMES[source]} ne répond pas pour l’instant (HTTP ${res.status}).`, 503);
  }
  return res.text();
}

function parse(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** The JSON a page carries in the <script> whose opening tag matches `opening`. */
function scriptJson(html, opening) {
  const found = html.match(new RegExp(`<script[^>]*${opening}[^>]*>([\\s\\S]*?)</script>`));
  return found ? parse(found[1]) : null;
}

const text = (value) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');

/** A track as a playlist from elsewhere lists it; null when it has no name. */
function listed(name, artists, durationMs) {
  if (!text(name)) return null;
  return {
    name: text(name).slice(0, 200),
    artists: text(artists).slice(0, 200),
    durationMs: Number.isFinite(durationMs) && durationMs > 0 ? Math.round(durationMs) : null,
  };
}

async function fromYouTube({ id }) {
  const playlist = await loadPlaylist(id);
  if (!playlist) throw notFound();
  return { name: playlist.name, image: playlist.tracks[0]?.image ?? null, tracks: playlist.tracks };
}

async function fromDeezer({ kind, id }) {
  const data = parse(await get('deezer', `https://api.deezer.com/${kind}/${id}?limit=${MAX_TRACKS}`));
  // Deezer answers 200 to everything, and says in the answer what went wrong.
  if (!data || data.error) throw notFound();
  return {
    name: data.title,
    image: data.picture_medium ?? data.cover_medium ?? null,
    tracks: (data.tracks?.data ?? []).map((track) =>
      listed(track?.title_short || track?.title, track?.artist?.name ?? data.artist?.name, track?.duration * 1000),
    ),
  };
}

async function fromSpotify({ kind, id }) {
  const html = await get('spotify', `https://open.spotify.com/embed/${kind}/${id}`);
  const props = scriptJson(html, 'id="__NEXT_DATA__"')?.props?.pageProps;
  if (!props) throw changed('spotify');
  const entity = props.state?.data?.entity;
  // The page of a playlist that is private, or is not, comes without one.
  if (!entity) throw notFound();
  if (!Array.isArray(entity.trackList)) throw changed('spotify');
  const pictures = [...(entity.coverArt?.sources ?? []), ...(entity.visualIdentity?.image ?? [])];
  return {
    name: entity.name ?? entity.title,
    image: (pictures.find((one) => one?.maxWidth === 300) ?? pictures[0])?.url ?? null,
    tracks: entity.trackList.map((track) => listed(track?.title, track?.subtitle, track?.duration)),
  };
}

/**
 * What the data an Apple Music page carries says of its playlist, wherever
 * it sits: { name, rows }, the name from the header of the page and one row
 * per track.
 */
function appleData(node, found = { name: '', rows: [] }) {
  if (Array.isArray(node)) {
    for (const one of node) appleData(one, found);
  } else if (node && typeof node === 'object') {
    if (typeof node.title === 'string' && typeof node.artistName === 'string' && typeof node.duration === 'number') {
      found.rows.push(node);
      return found;
    }
    if (!found.name && typeof node.title === 'string' && /^(playlist|album)-detail-header\b/.test(node.id)) {
      found.name = node.title;
    }
    for (const one of Object.values(node)) appleData(one, found);
  }
  return found;
}

async function fromApple({ country, kind, id }) {
  // Without the name in its address, Apple Music sends on to the full one.
  const html = await get('apple', `https://music.apple.com/${country}/${kind}/${id}`);
  const data = scriptJson(html, 'id="?serialized-server-data"?');
  if (!data) throw changed('apple');
  const { name, rows } = appleData(data);
  if (!name && !rows.length) throw changed('apple');
  const picture = html.match(/<meta property="og:image" content="(https:\/\/[^"]+)"/)?.[1] ?? null;
  return {
    name,
    // The picture comes as a wide banner: Apple cuts a square out of it when the address says so.
    image: picture?.replace(/\/[^/]+$/, '/300x300bb.jpg') ?? null,
    tracks: rows.map((row) => listed(row.title, row.artistName, row.duration)),
  };
}

const READERS = { youtube: fromYouTube, deezer: fromDeezer, spotify: fromSpotify, apple: fromApple };

/**
 * The playlist or the album at `link`: { key, source, name, image, tracks }.
 * `key` names it for good, `source` is where it is from, `image` the address
 * of its cover or null. A track from YouTube is as the page shows any track,
 * with its `uri`; from elsewhere it is { name, artists, durationMs } only.
 * Throws a PlaylistError when the link is not one, or the playlist cannot be
 * read, and whatever Lavalink throws for YouTube.
 */
export async function readPlaylist(link) {
  const where = parseLink(link);
  if (!where) throw unknownLink();
  const read = await READERS[where.source](where);
  const tracks = read.tracks.filter(Boolean).slice(0, MAX_TRACKS);
  if (!tracks.length) throw new PlaylistError('empty', 'Aucun titre lisible dans cette playlist.', 404);
  return {
    key: `${where.source}:${where.kind}:${where.id}`,
    source: where.source,
    name: text(read.name).slice(0, 80) || 'Playlist sans nom',
    image: typeof read.image === 'string' ? read.image : null,
    tracks,
  };
}
