// The words of the track as it plays: the line being sung, under the artist on
// the card, and bigger on the sky in scenery mode. They come from
// /api/lyrics, asked once per track, as [[ms, words]]; nothing shows for a track
// without them, in a pause of the singing, or when the server goes without.
//
// The line follows the position of the track that the page already knows from
// the server: one timer waits for the next line, set again whenever the server
// says where the music is (at each poll, a pause, a new track). Paused, the line
// stays. Nothing is written to the page between two lines.
//
// Anyone can hide them from the menu; the choice is kept in this browser.

const STORE_KEY = 'sr_lyrics';
// A line stays this long at most: past it, the singing has paused without the lyrics saying so.
const LINE_MAX_MS = 10_000;
// Each new line fades in, this fast.
const FADE_MS = 220;

const lessMotion = matchMedia('(prefers-reduced-motion: reduce)');

let shown = saved() !== 'off';
let ask = null;
// The track that plays, as the page last saw it, and the one whose lyrics were asked for.
let trackId = null;
let askedFor = null;
// Its lyrics: [[ms, words]], or null.
let lines = null;
// Where the track was when the server last said: { ms, paused, at }, `at` on performance.now().
let clock = null;
let timer = 0;
let written = '';

/** A line of lyrics, with the one text node it ever holds. */
function line(className) {
  const node = document.createElement('p');
  node.className = className;
  node.hidden = true;
  node.append('');
  return node;
}

// Under the artist, on the card and on the sky of scenery mode: app.js puts them
// in each track it draws, and they keep their words from one drawing to the next.
const cardLine = line('lyric');
const identLine = line('ident-lyric');

function saved() {
  try {
    return localStorage.getItem(STORE_KEY);
  } catch {
    return null;
  }
}

/** The line of the card, for app.js to put under the artist of the track it shows. */
export function nowLyric() {
  return cardLine;
}

/** The same in scenery mode, under the artist written on the sky. */
export function identLyric() {
  return identLine;
}

/** Wires the lyrics to the page: `api` is the page's way to ask the server, `button` the choice in the menu. */
export function setUpLyrics({ api, button }) {
  ask = api;
  const render = () => {
    button.setAttribute('aria-pressed', String(shown));
    button.title = shown ? 'Masquer les paroles' : 'Afficher les paroles du titre en cours';
  };
  button.addEventListener('click', () => {
    shown = !shown;
    try {
      localStorage.setItem(STORE_KEY, shown ? 'on' : 'off');
    } catch {
      // Storage is blocked: the choice then only lasts for this page view.
    }
    render();
    if (shown && trackId && askedFor !== trackId) fetchLyrics(trackId);
    place();
  });
  render();
  // A page out of sight sets no timer; back in sight, the line is put right at once.
  document.addEventListener('visibilitychange', place);
}

/**
 * What plays now, as /api/queue says it: the uri of the track, or null, and
 * `progress`, { ms, paused }. The page calls it at each answer.
 */
export function followLyrics(uri, progress) {
  clock = uri && progress ? { ms: progress.ms, paused: progress.paused, at: performance.now() } : null;
  if (uri !== trackId) {
    trackId = uri;
    askedFor = null;
    lines = null;
    if (uri && shown) fetchLyrics(uri);
  }
  place();
}

async function fetchLyrics(uri) {
  askedFor = uri;
  try {
    const data = await ask('/api/lyrics');
    // The track changed meanwhile: the next one asks for its own.
    if (uri !== trackId || data.id !== uri) return;
    lines = Array.isArray(data.lines) && data.lines.length ? data.lines : null;
  } catch {
    // No lyrics for this track, then.
    return;
  }
  place();
}

/** Shows the line sung now, and waits for the next one. */
function place() {
  clearTimeout(timer);
  const on = Boolean(shown && lines && clock);
  for (const node of [cardLine, identLine]) {
    if (node.hidden === on) node.hidden = !on;
  }
  if (!on) {
    write('');
    return;
  }
  // Under zero in the moment before the track starts.
  const at = clock.ms + (clock.paused ? 0 : performance.now() - clock.at);
  let index = -1;
  while (index + 1 < lines.length && lines[index + 1][0] <= at) index += 1;
  const current = lines[index];
  const fresh = current && at - current[0] < LINE_MAX_MS;
  write(fresh ? current[1] : '');
  if (clock.paused || document.visibilityState !== 'visible') return;
  const changes = [lines[index + 1]?.[0], fresh ? current[0] + LINE_MAX_MS : undefined].filter((ms) => ms > at);
  // A little after the moment, so that the line it finds is the new one.
  if (changes.length) timer = setTimeout(place, Math.min(...changes) - at + 15);
}

/** Writes `text` on both lines when it changes, and fades it in where it is on screen. */
function write(text) {
  if (text === written) return;
  written = text;
  const scene = document.documentElement.dataset.scene === 'on';
  for (const node of [cardLine, identLine]) {
    node.firstChild.data = text;
    const seen = !node.hidden && (node === identLine) === scene;
    if (text && seen && !lessMotion.matches && document.visibilityState === 'visible') {
      node.animate({ opacity: [0, 1] }, { duration: FADE_MS, easing: 'ease-out' });
    }
  }
}
