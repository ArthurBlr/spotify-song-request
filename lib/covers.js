// @ts-check
// The covers of the tracks in the room and of the playlists, fetched by this
// server and kept in memory. Browsers read them from here: YouTube's image
// server turns away a browser that asks it for too many pictures (HTTP 429),
// and a page that polls and redraws its queue soon does.
//
// Like the queue, they live in the memory of one server.

const KEPT = 200;
const MAX_BYTES = 600_000;
const TIMEOUT_MS = 8_000;
// A picture that did not come is not asked for again before this long.
const RETRY_MS = 60_000;
// Where YouTube keeps its pictures, then Deezer, Spotify and Apple Music for
// the covers of their playlists: nothing is ever fetched from anywhere else.
const HOSTS = /(^|\.)(googleusercontent\.com|ggpht\.com|ytimg\.com|dzcdn\.net|scdn\.co|spotifycdn\.com|mzstatic\.com)$/;

const covers = new Map(); // address of the picture -> { bytes, type }
const fetching = new Map(); // address -> the promise of a fetch under way
const failed = new Map(); // address -> when the last fetch failed

/** The address at which a browser on the page reads the cover of a track. */
export function coverUrl(uri) {
  return `/api/cover?${new URLSearchParams({ uri })}`;
}

/** The same for the cover of the playlist whose id is `list`. */
export function playlistCoverUrl(list) {
  return `/api/cover?${new URLSearchParams({ list })}`;
}

function allowed(address) {
  try {
    const url = new URL(address);
    return url.protocol === 'https:' && HOSTS.test(url.hostname);
  } catch {
    return false;
  }
}

async function fetchCover(address) {
  const res = await fetch(address, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  const type = res.headers.get('content-type') ?? '';
  if (!res.ok || !type.startsWith('image/')) {
    await res.body?.cancel();
    throw new Error(`HTTP ${res.status}`);
  }
  const bytes = Buffer.from(await res.arrayBuffer());
  if (!bytes.length || bytes.length > MAX_BYTES) throw new Error('unexpected size');
  return { bytes, type };
}

/**
 * The picture at `address`, at one of the hosts above: { bytes, type }. Null
 * when it is somewhere else, or did not come.
 */
export function coverOf(address, now = Date.now()) {
  const kept = covers.get(address);
  if (kept) return Promise.resolve(kept);
  if (!allowed(address) || now - (failed.get(address) ?? -Infinity) < RETRY_MS) return Promise.resolve(null);
  if (!fetching.has(address)) {
    const task = fetchCover(address)
      .then(
        (cover) => {
          failed.delete(address);
          covers.set(address, cover);
          // The oldest go first: a room never shows this many at once.
          if (covers.size > KEPT) covers.delete(covers.keys().next().value);
          return cover;
        },
        () => {
          failed.set(address, now);
          if (failed.size > KEPT) failed.delete(failed.keys().next().value);
          return null;
        },
      )
      .finally(() => fetching.delete(address));
    fetching.set(address, task);
  }
  return fetching.get(address);
}

/** Forgets everything. Tests start from here. */
export function resetCovers() {
  covers.clear();
  fetching.clear();
  failed.clear();
}
