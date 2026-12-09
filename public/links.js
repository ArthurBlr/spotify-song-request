// Which playlist or album a link is about, as the page and the server both read it.
// Pure, with no network: a link only chooses one of the known places and an id there.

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

/**
 * Whether what was typed in the search field is the link of a playlist or an
 * album, to bring it instead of searching. A link to one video is a title even
 * when it carries the `list` it was opened from: the one asking wants that title.
 */
export function isPlaylistLink(text) {
  const where = parseLink(text.trim());
  if (!where) return false;
  if (where.source !== 'youtube') return true;
  try {
    const url = new URL(/^https?:\/\//i.test(text.trim()) ? text.trim() : `https://${text.trim()}`);
    return !url.searchParams.has('v');
  } catch {
    return false;
  }
}
