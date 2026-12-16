// @ts-check
// The synced lyrics of a track, from LRCLIB (lrclib.net), a free service that
// asks for no key. The page shows the line being sung under the artist, and on
// the sky in scenery mode (public/lyrics.js).
//
// A track is looked up by its title, its artist and its length: first exactly,
// then among the recordings a wider search finds, the one whose length is the
// closest. Lyrics are only taken when they are synced, and when they are those
// of a recording as long as the track, to within two seconds: another version
// of the song would show its lines at the wrong time, and nothing is better
// than that.
//
// What came back is kept in memory, "none" included, so a track is asked for
// once however many pages ask, and one lookup at a time. Whatever goes wrong,
// the network, the service or its answer, means no lyrics, said nowhere: the
// queue and the music never wait for them.
//
// Only the title, the artist and the length go to LRCLIB, with a User-Agent
// that names the program and nothing else. LRCLIB_URL points to another server
// of the same kind, and LYRICS=off goes without (lib/config.js).

import { getConfig } from './config.js';

// Tracks whose answer is kept: about a day of music, half a megabyte at most.
const KEPT = 100;
// A recording longer or shorter than the track by more than this is another version.
const SAME_LENGTH_S = 2;
// The whole lookup, its two requests together.
const TIMEOUT_MS = 5_000;
// A lookup that failed is not tried again for the same track before this long.
const RETRY_MS = 10 * 60_000;
const USER_AGENT = 'song-request/1.0';
// What a line may hold: anything past this is not lyrics.
const MAX_LINES = 1_000;
const MAX_TEXT = 300;

const kept = new Map(); // key of a track -> { lines, until }
const asking = new Map(); // key of a track -> the promise of its lookup

// --- The LRC format -------------------------------------------------------------

const STAMP = /^\[(\d+):(\d{1,2})(?:[.:](\d{1,3}))?\]/;
// The words of a line can carry the moment of each word: <mm:ss.xx>.
const WORD_STAMP = /<\d+:\d{1,2}(?:[.:]\d{1,3})?>/g;
// A line of notes only marks a passage without singing.
const NOTES_ONLY = /^[\s♪♫♬♩🎵🎶]*$/u;

/**
 * The lines of lyrics in the LRC format, "[mm:ss.xx] words" each, as
 * [[ms, words]] in the order they are sung. A line with several moments is
 * sung at each; one with none (a tag such as [ar:…], or text alone) is left
 * out; an empty one, or one of notes only, is a pause in the singing: ''.
 */
export function parseLrc(text) {
  /** @type {[number, string][]} */
  const lines = [];
  let offset = 0;
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    let rest = raw.trim();
    // The LRC format's own shift, in ms: a positive one makes every line come sooner.
    const shift = /^\[offset:\s*([+-]?\d+)\s*\]$/i.exec(rest);
    if (shift) {
      offset = Number(shift[1]);
      continue;
    }
    const moments = [];
    for (let stamp = STAMP.exec(rest); stamp; stamp = STAMP.exec(rest)) {
      const [whole, minutes, seconds, fraction = ''] = stamp;
      moments.push(Number(minutes) * 60_000 + Number(seconds) * 1000 + Number(fraction.padEnd(3, '0')));
      rest = rest.slice(whole.length);
    }
    if (!moments.length) continue;
    let words = rest.replace(WORD_STAMP, '').replace(/\s+/g, ' ').trim();
    if (NOTES_ONLY.test(words)) words = '';
    if (words.length > MAX_TEXT) words = `${words.slice(0, MAX_TEXT - 1).trimEnd()}…`;
    for (const at of moments) lines.push([at, words]);
    if (lines.length >= MAX_LINES) break;
  }
  return lines.map(([at, words]) => /** @type {[number, string]} */ ([Math.max(0, at - offset), words])).sort((a, b) => a[0] - b[0]);
}

// --- Titles as YouTube writes them ----------------------------------------------

// Words that say what kind of upload a video is, not what the song is called.
const UPLOAD =
  'official|oficial|officiel(?:le)?|vid[eé]o|audio|lyrics?|paroles|letra|visuali[sz]er|remaster(?:ed)?|hd|hq|4k|mv|m/v|clip';
// Between brackets, one of them is enough: (Official Video), [Official Audio], (Remastered 2011).
const NOISE = new RegExp(`\\b(?:${UPLOAD})\\b`, 'i');
// After a dash, the part must say nothing else: "- Remastered 2009", but not "- Video Killed the Radio Star".
const NOISE_ONLY = new RegExp(`^(?:(?:${UPLOAD}|music|version|full|\\d{4})(?:\\s+|$))+$`, 'i');
const FEATURING = /^(?:feat\.?|ft\.?|featuring)\s/i;
// A part after a dash that names a version of the song, not its artist.
const VERSION =
  /\b(?:live|acoustic|edit|version|mix|remix|from|bonus|demo|mono|stereo|instrumental|session|single|radio|extended|unplugged|reprise)\b/i;
const DASH = /\s+[-–—]\s+/;

/** Letters and digits only, in lower case and without accents: what two spellings of a name share. */
function squash(text) {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
}

/** Whether two names are the same artist, written one way or another ("Tame Impala", "TameImpala"). */
function sameName(a, b) {
  const [x, y] = [squash(a), squash(b)];
  if (!x || !y) return false;
  return x === y || (Math.min(x.length, y.length) >= 4 && (x.includes(y) || y.includes(x)));
}

/** `text` without "feat. Someone" and what follows it. */
function withoutFeaturing(text) {
  return text.replace(/\s+(?:feat\.?|ft\.?|featuring)\s.*$/i, '').trim();
}

/**
 * The title and the artist to look a track up by, from what YouTube says of
 * it: { title, artist, lead }, `lead` being the first of several artists. The
 * name of a video often holds the artist too ("Artist - Title (Official
 * Video)"), and its channel is not always the artist's ("ArtistVEVO").
 */
export function cleanTrack(name, artists) {
  let artist = String(artists ?? '')
    .replace(/\s+-\s+Topic$/i, '')
    .replace(/\s*VEVO$/i, '')
    .replace(/\s+(?:official|officiel)$/i, '')
    .trim();
  // What stands between brackets and only describes the upload, or names a guest.
  let title = String(name ?? '')
    .replace(/\s*[([【]([^)\]】]*)[)\]】]/g, (whole, inside) => (NOISE.test(inside) || FEATURING.test(inside.trim()) ? ' ' : whole))
    .replace(/\s+/g, ' ')
    .trim();
  // Then the parts after a dash: "- Remastered 2009" goes, and "Artist - Title" is split.
  const parts = title.split(DASH).filter((part) => part && !NOISE_ONLY.test(part));
  if (parts.length > 1) {
    const [first, ...others] = parts;
    const rest = others.join(' - ');
    if (sameName(first, artist) || !artist) [artist, title] = [first, rest];
    else if (sameName(rest, artist)) title = first;
    else if (VERSION.test(rest)) title = parts.join(' - ');
    // The way most videos are named.
    else [artist, title] = [first, rest];
  } else {
    title = parts[0] ?? title;
  }
  title = withoutFeaturing(title).replace(/^["“«]\s*|\s*["”»]$/g, '').trim();
  artist = withoutFeaturing(artist);
  const lead = artist.split(/\s*(?:,|&|\s+x\s+)\s*/i)[0].trim() || artist;
  return { title, artist, lead };
}

// --- Choosing among recordings ----------------------------------------------------

/** The lines of `entry`, an answer of LRCLIB, when they fit a track of `seconds`; null otherwise. */
function linesOf(entry, seconds) {
  if (!entry || entry.instrumental || typeof entry.syncedLyrics !== 'string') return null;
  if (!(Math.abs(Number(entry.duration) - seconds) <= SAME_LENGTH_S)) return null;
  const lines = parseLrc(entry.syncedLyrics);
  // A recording whose lines go on past its end is not the one it says.
  if (!lines.some(([, words]) => words) || /** @type {any[]} */ (lines.at(-1))[0] > (seconds + SAME_LENGTH_S) * 1000) return null;
  return lines;
}

/**
 * Of the recordings LRCLIB found, the lines of the one closest in length to a
 * track of `seconds` that has synced lyrics; null when none is close enough.
 */
export function closestLines(entries, seconds) {
  const near = (Array.isArray(entries) ? entries : [])
    .filter((entry) => entry && typeof entry.syncedLyrics === 'string' && Number.isFinite(Number(entry.duration)))
    .sort((a, b) => Math.abs(Number(a.duration) - seconds) - Math.abs(Number(b.duration) - seconds));
  for (const entry of near) {
    const lines = linesOf(entry, seconds);
    if (lines) return lines;
  }
  return null;
}

// --- Asking LRCLIB --------------------------------------------------------------

/** An answer of LRCLIB at `path`: its JSON, or null when it has nothing (404). Throws when it fails. */
async function ask(base, path, params, signal) {
  const res = await fetch(`${base}${path}?${new URLSearchParams(params)}`, {
    headers: { accept: 'application/json', 'user-agent': USER_AGENT },
    signal,
  });
  if (res.status === 404) {
    await res.body?.cancel();
    return null;
  }
  if (!res.ok) {
    await res.body?.cancel();
    throw new Error(`HTTP ${res.status}`);
  }
  return res.json();
}

async function lookUp(base, { name, artists, durationMs }) {
  const seconds = durationMs / 1000;
  const { title, artist, lead } = cleanTrack(name, artists);
  if (!title) return null;
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  // LRCLIB wants an artist for the exact lookup; without one, only the search is left.
  if (artist) {
    const exact = await ask(base, '/api/get', { track_name: title, artist_name: artist, duration: Math.round(seconds) }, signal);
    // A track without words, as LRCLIB knows it.
    if (exact?.instrumental && Math.abs(Number(exact.duration) - seconds) <= SAME_LENGTH_S) return null;
    const lines = linesOf(exact, seconds);
    if (lines) return lines;
  }
  const found = await ask(base, '/api/search', { track_name: title, ...(lead && { artist_name: lead }) }, signal);
  return closestLines(found, seconds);
}

/**
 * The synced lyrics of a track, { name, artists, durationMs } as lib/lavalink.js
 * gives it: [[ms, words]], each line with the moment it starts, '' where the
 * singing pauses. Null when there are none to trust, or LYRICS=off.
 */
export function lyricsOf(track, now = Date.now()) {
  const cfg = getConfig();
  if (!cfg.lyrics || !track?.name || !(track.durationMs > 0)) return Promise.resolve(null);
  const key = JSON.stringify([cfg.lyricsUrl, track.name, track.artists ?? '', Math.round(track.durationMs / 1000)]);
  const known = kept.get(key);
  if (known && now < known.until) {
    // The latest asked for are the last to go.
    kept.delete(key);
    kept.set(key, known);
    return Promise.resolve(known.lines);
  }
  if (!asking.has(key)) {
    const keep = (lines, until) => {
      kept.delete(key);
      kept.set(key, { lines, until });
      if (kept.size > KEPT) kept.delete(kept.keys().next().value);
      return lines;
    };
    const task = lookUp(cfg.lyricsUrl, track)
      .then(
        (lines) => keep(lines, Infinity),
        () => keep(null, now + RETRY_MS),
      )
      .finally(() => asking.delete(key));
    asking.set(key, task);
  }
  return asking.get(key);
}

/** Forgets everything. Tests start from here. */
export function resetLyrics() {
  kept.clear();
  asking.clear();
}
