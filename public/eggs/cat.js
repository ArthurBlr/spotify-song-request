// The cat on the rail of the rooftop pool, on the page's side: a spot over it,
// and what it does when stroked. The server counts the strokes and keeps the
// patience (lib/eggs/cat.js); this page plays its answers on the cat of the
// scenery (cat.css): it half-closes its eyes and purrs, sends a heart on the
// third stroke, or, stroked too soon, bristles and ducks out of sight behind
// the rail, its tail last.
//
// While it keeps away from this page's owner, the cat and its spot are gone.
// The page asks the server whether it is back ({ peek: true }) whenever it
// comes to the roof, when the track shown changes, and when the time it was
// told has run out.

export const id = 'cat';
export const css = true;

// As long as the animations of cat.css.
const PURR_MS = 1900;
const FLEE_MS = 2200;
const BACK_MS = 1100;
const SAYS_MS = 1900;

const PURRS = { 1: 'rrr…', 2: 'rrrrrr…' };

let away = false;
let timer = null;
let settle = null;

/** The spot of the cat, as spots.js takes it. */
export function spots({ ask, say }) {
  if (globalThis.document) watch(ask);
  return [
    {
      id: 'cat',
      place: 'roof',
      label: 'Le chat sur la rambarde',
      async onPress() {
        if (away) return;
        const { outcome, count, seconds } = await ask();
        if (outcome === 'purr') purr(PURRS[count] ?? 'rrr…');
        else if (outcome === 'content') purr('rrr…');
        else if (outcome === 'body') {
          purr('RRRrrr', true);
          say('Le chat ronronne et se frotte contre toi : te voilà chat à ton tour.');
        } else if (outcome === 'fled') leave(ask, seconds, true);
        else if (outcome === 'away') leave(ask, seconds, false);
      },
    },
  ];
}

/** The cat of the scenery. */
function catOf() {
  return document.querySelector('[data-set="roof"] .cat');
}

/** Shows `mood` on the cat for `ms`, then lets it sit as before; `mood` null clears it. */
function mood(name, ms) {
  const cat = catOf();
  if (!cat) return;
  clearTimeout(settle);
  // Taken off and put back, so that the same mood twice plays twice.
  delete cat.dataset.cat;
  void cat.getBoundingClientRect();
  if (name) cat.dataset.cat = name;
  if (ms) settle = setTimeout(() => cat.dataset.cat === name && delete cat.dataset.cat, ms);
}

/** A word over the cat, in the scene, that floats up and fades. */
function speak(text, kind = '') {
  const set = document.querySelector('[data-set="roof"]');
  if (!set) return;
  set.querySelector('.cat-says')?.remove();
  const word = document.createElement('b');
  word.className = `cat-says ${kind}`.trim();
  word.textContent = text;
  set.append(word);
  setTimeout(() => word.remove(), SAYS_MS);
}

/** A stroke that counted: eyes half closed and a purr; `heart` for the last one. */
function purr(text, heart = false) {
  mood(heart ? 'heart' : 'purr', PURR_MS);
  speak(text, heart ? 'heart' : '');
}

/** The cat keeps away: it runs off when `scared`, or is simply not there. */
function leave(ask, seconds, scared) {
  away = true;
  for (const node of document.querySelectorAll('.scene-spot[data-spot="cat"]')) node.classList.add('away');
  if (scared) {
    speak('FSHHH !', 'hiss');
    mood('fled');
    settle = setTimeout(() => away && mood('gone'), FLEE_MS);
  } else {
    mood('gone');
  }
  clearTimeout(timer);
  if (seconds) timer = setTimeout(() => peek(ask), seconds * 1000 + 500);
}

/** The cat is back for this page: it climbs back on the rail, and its spot with it. */
function comeBack() {
  away = false;
  clearTimeout(timer);
  for (const node of document.querySelectorAll('.scene-spot[data-spot="cat"]')) node.classList.remove('away');
  mood('back', BACK_MS);
}

/** Asks the server whether the cat is there for this page's owner, and shows what it says. */
async function peek(ask) {
  if (document.documentElement.dataset.place !== 'roof') return;
  try {
    const { outcome, seconds } = await ask({ peek: true });
    if (outcome === 'away') leave(ask, seconds, false);
    else if (outcome === 'here' && away) comeBack();
  } catch {
    // A guest, or a page that lost the server: the cat stays as it is.
  }
}

/** Peeks when the page comes to the roof, and while the cat is away, when the track shown changes. */
function watch(ask) {
  const root = document.documentElement;
  let place = root.dataset.place;
  new MutationObserver(() => {
    if (root.dataset.place === place) return;
    place = root.dataset.place;
    if (place === 'roof') void peek(ask);
  }).observe(root, { attributeFilter: ['data-place'] });
  if (place === 'roof') void peek(ask);
  const now = document.getElementById('now');
  if (now) new MutationObserver(() => away && peek(ask)).observe(now, { attributeFilter: ['data-shown'] });
}
