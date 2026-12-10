// The words of the track as it plays. They come from /api/lyrics, asked once
// per track, as [[ms, words]]; a track without them, or a server that goes
// without, shows a sentence in their place.
//
// They show in two places:
// - the panel: every line, the one being sung lit and kept in sight. app.js puts
//   it in the card of the right column on a wide screen, and in a dialog elsewhere;
// - one line on the sky of scenery mode, under the progress bar, where the
//   cards are put away.
//
// Both follow the position of the track that the page already knows from the
// server: one timer waits for the next line, set again whenever the server says
// where the music is (at each poll, a pause, a new track). Paused, the line
// stays. Nothing is written to the page between two lines, and nothing at all
// while neither place is in sight.

// On the sky a line stays this long at most: past it, the singing has paused without the lyrics saying so.
const LINE_MAX_MS = 10_000;
// Each new line of the sky fades in, this fast.
const FADE_MS = 220;
// Someone who scrolls the panel reads on their own for this long before it follows the song again.
const HOLD_MS = 6_000;
// Where the line being sung is kept in the panel: this share of its height from the top.
const SIGHT = 0.38;
// What a line without words shows: the music plays on.
const BREAK = '♪';

const EMPTY = {
  idle: 'Rien en cours : les paroles s’affichent ici pendant un titre.',
  asking: 'Recherche des paroles…',
  none: 'Pas de paroles synchronisées pour ce titre.',
};

const lessMotion = matchMedia('(prefers-reduced-motion: reduce)');

let ask = null;
// The track that plays, as the page last saw it.
let trackId = null;
// Its lyrics: [[ms, words]], or null; and whether the server has still to say.
let lines = null;
let asking = false;
// Where the track was when the server last said: { ms, paused, at }, `at` on performance.now().
let clock = null;
let timer = 0;
// What the sky's line says, and which line of the panel is lit: -1 for none.
let written = '';
let lit = -1;
// Whether the panel is on screen, and until when its reader is left alone.
let inSight = false;
let heldUntil = 0;

function node(tag, className, text) {
  const made = document.createElement(tag);
  made.className = className;
  if (text !== undefined) made.textContent = text;
  return made;
}

// The line of the sky, with the one text node it ever holds.
const lyric = node('p', 'lyric');
lyric.hidden = true;
lyric.append('');

// The panel: the list of the lines, or a sentence that says why there is none.
const panel = node('div', 'lyrics');
const list = node('ol', 'lyrics-lines');
list.setAttribute('aria-label', 'Paroles du titre en cours');
list.tabIndex = 0;
list.hidden = true;
const empty = node('p', 'empty lyrics-empty', EMPTY.idle);
panel.append(list, empty);

/** The line of the sky, for app.js to put under the progress bar in scenery mode. */
export function lyricLine() {
  return lyric;
}

/** The panel, for app.js to put in the card or the dialog that shows the lyrics. */
export function lyricsPanel() {
  return panel;
}

/** Wires the lyrics to the page: `api` is the page's way to ask the server. */
export function setUpLyrics({ api }) {
  ask = api;
  // A page out of sight sets no timer; back in sight, the lines are put right at once.
  document.addEventListener('visibilitychange', place);
  new IntersectionObserver((entries) => {
    inSight = entries.at(-1).isIntersecting;
    if (!inSight) return;
    heldUntil = 0;
    lit = -1;
    place();
  }).observe(panel);
  // Whoever scrolls reads on their own for a while.
  for (const type of ['wheel', 'touchmove', 'keydown']) {
    list.addEventListener(type, () => (heldUntil = performance.now() + HOLD_MS), { passive: true });
  }
}

/**
 * What plays now, as /api/queue says it: the uri of the track, or null, and
 * `progress`, { ms, paused }. The page calls it at each answer.
 */
export function followLyrics(uri, progress) {
  clock = uri && progress ? { ms: progress.ms, paused: progress.paused, at: performance.now() } : null;
  if (uri !== trackId) {
    trackId = uri;
    lines = null;
    if (uri) {
      fetchLyrics(uri);
    } else {
      asking = false;
      fill();
    }
  }
  place();
}

/** The sky's line was put on the page, or taken off it: app.js says so. */
export function lyricMoved() {
  place();
}

async function fetchLyrics(uri) {
  asking = true;
  fill();
  let found = null;
  try {
    const data = await ask('/api/lyrics');
    // The track changed meanwhile: the next one asks for its own.
    if (uri !== trackId) return;
    if (data.id === uri && Array.isArray(data.lines) && data.lines.length) found = data.lines;
  } catch {
    if (uri !== trackId) return;
  }
  asking = false;
  lines = found;
  fill();
  place();
}

/** Writes the lines of the track in the panel, or why there is none. */
function fill() {
  lit = -1;
  list.replaceChildren(...(lines ?? []).map(([, words]) => node('li', words ? 'lyrics-line' : 'lyrics-line break', words || BREAK)));
  list.hidden = !lines;
  list.scrollTop = 0;
  empty.hidden = Boolean(lines);
  empty.textContent = !trackId ? EMPTY.idle : asking ? EMPTY.asking : EMPTY.none;
}

/** Shows the line sung now, on the sky and in the panel, and waits for the next one. */
function place() {
  clearTimeout(timer);
  const onSky = lyric.isConnected;
  const on = Boolean(lines && clock);
  if (lyric.hidden === on) lyric.hidden = !on;
  if (!on) {
    write('');
    return;
  }
  if (document.visibilityState !== 'visible' || (!onSky && !inSight)) return;
  // Under zero in the moment before the track starts.
  const at = clock.ms + (clock.paused ? 0 : performance.now() - clock.at);
  let index = -1;
  while (index + 1 < lines.length && lines[index + 1][0] <= at) index += 1;
  const current = lines[index];
  const fresh = current && at - current[0] < LINE_MAX_MS;
  if (onSky) write(fresh ? current[1] : '');
  if (inSight) light(index);
  if (clock.paused) return;
  const changes = [lines[index + 1]?.[0], onSky && fresh ? current[0] + LINE_MAX_MS : undefined].filter((ms) => ms > at);
  // A little after the moment, so that the line it finds is the new one.
  if (changes.length) timer = setTimeout(place, Math.min(...changes) - at + 15);
}

/** Writes `text` on the sky when it changes, and fades it in. */
function write(text) {
  if (text === written) return;
  written = text;
  lyric.firstChild.data = text;
  if (text && !lyric.hidden && !lessMotion.matches && document.visibilityState === 'visible') {
    lyric.animate({ opacity: [0, 1] }, { duration: FADE_MS, easing: 'ease-out' });
  }
}

/** Lights line `index` of the panel, dims those already sung, and keeps it in sight. */
function light(index) {
  if (index === lit) return;
  // The song went on by one line: the usual case. Anything else, and every line is looked at.
  const step = lit >= 0 && index === lit + 1;
  const rows = list.children;
  if (step) {
    rows[lit].classList.replace('lit', 'sung');
    rows[index]?.classList.add('lit');
  } else {
    for (let i = 0; i < rows.length; i += 1) {
      rows[i].classList.toggle('sung', i < index);
      rows[i].classList.toggle('lit', i === index);
    }
  }
  lit = index;
  if (performance.now() < heldUntil) return;
  const row = rows[Math.max(index, 0)];
  if (!row) return;
  const top = row.offsetTop + row.offsetHeight / 2 - list.clientHeight * SIGHT;
  // A jump to the place when the panel opens or the song moved far; a glide from one line to the next.
  list.scrollTo({ top, behavior: step && !lessMotion.matches ? 'smooth' : 'instant' });
}
