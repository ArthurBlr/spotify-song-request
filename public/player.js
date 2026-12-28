// @ts-check
// The music, in this browser. The server says which track is on and how far
// into it the music is; this plays the sound of that track from that point,
// and stays there. Everyone who listens hears the same thing at the same time.
//
// A browser only lets a page make sound once someone has asked for it: the
// music starts with a press on "Écouter", and the choice is kept for the next
// visit. The volume is this browser's own.

const STORE_ON = 'sr_listen';
const STORE_VOLUME = 'sr_volume';
// Further than this from where the server says the music is, the sound jumps there.
const DRIFT_MS = 1500;
// Once the sound has started, it is set right to within this: getting it took a moment.
const START_DRIFT_MS = 250;
const CHECK_MS = 2000;

function saved(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function save(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // The choice then only lasts for this page view.
  }
}

function savedVolume() {
  const percent = Number.parseInt(saved(STORE_VOLUME) ?? '', 10);
  return percent >= 0 && percent <= 100 ? percent : 60;
}

// The deck plays. The spare one never does: it fetches the sound of the next
// track ahead, so that the deck finds it in the browser's cache.
//
// Nothing is fetched for a browser that does not play the music: the deck only
// loads when it is asked to play, and a browser that refuses to make sound
// refuses before loading anything. The spare waits until sound has come out
// here once, so a page left open without a press costs only the queue's polls.
const deck = new Audio();
const spare = new Audio();
deck.preload = 'none';
spare.preload = 'auto';

let wanted = saved(STORE_ON) === 'on';
// The browser refused to start the sound: it wants a press on the page first.
let blocked = false;
// Sound has come out of this browser since the music was last turned on here.
let heard = false;
let volume = savedVolume();
// What the server last said: { uri, stream, ms, paused, at }, `at` being when it said so.
let said = null;
let startTimer = 0;
// The sound is starting: it is set right once, when it does.
let aligning = false;
let changed = () => {};

deck.volume = volume / 100;

// On an iPhone or an iPad the volume is the device's own, under its buttons: a page cannot set
// it, and reads 1 whatever it set. There, the page offers no volume of its own.
const adjustable = (() => {
  const probe = new Audio();
  probe.volume = 0.5;
  return probe.volume !== 1;
})();

/** How far into the track the music is right now, going by the server. */
function position() {
  return said.paused ? said.ms : said.ms + (performance.now() - said.at);
}

function start() {
  aligning = true;
  deck.play().then(
    () => {
      if (!blocked) return;
      blocked = false;
      changed();
    },
    (err) => {
      // NotAllowedError: no press on the page yet. Anything else passes: the next look tries again.
      if (err.name !== 'NotAllowedError' || blocked) return;
      blocked = true;
      changed();
    },
  );
}

/** Lets go of both sounds, so that the browser stops fetching them. */
function silence() {
  heard = false;
  for (const player of [deck, spare]) {
    if (!player.hasAttribute('src')) continue;
    player.pause();
    player.removeAttribute('src');
    delete player.dataset.uri;
    player.load();
  }
}

/** Brings the sound to where the server says the music is. */
function follow() {
  clearTimeout(startTimer);
  if (!wanted) {
    silence();
    return;
  }
  if (!said) {
    deck.pause();
    return;
  }
  if (deck.dataset.uri !== said.uri) {
    deck.dataset.uri = said.uri;
    deck.src = said.stream;
  }
  const ms = position();
  // The moment before a track starts: everyone waits for its first note.
  if (ms < 0) {
    deck.pause();
    if (deck.currentTime > 0) deck.currentTime = 0;
    startTimer = setTimeout(follow, -ms);
    return;
  }
  const ended = Number.isFinite(deck.duration) && ms >= deck.duration * 1000;
  if (!deck.seeking && !ended && Math.abs(deck.currentTime * 1000 - ms) > DRIFT_MS) deck.currentTime = ms / 1000;
  if (said.paused || ended) deck.pause();
  else if (deck.paused) start();
}

// A sound that could not be read, a connection cut: the same track is asked for again.
deck.addEventListener('error', () => {
  // From the address the server gives now: the one the spare used may be too old.
  if (spare.dataset.uri === deck.dataset.uri) delete spare.dataset.uri;
  delete deck.dataset.uri;
});
// Some browsers only take a place in the track once they know how long it is.
deck.addEventListener('loadedmetadata', follow);
deck.addEventListener('playing', () => {
  heard = true;
  if (!aligning || !said) return;
  aligning = false;
  const ms = position();
  if (ms > 0 && Math.abs(deck.currentTime * 1000 - ms) > START_DRIFT_MS) deck.currentTime = ms / 1000;
});
setInterval(follow, CHECK_MS);

/**
 * What the server says is on: `playing` is the track, with the address of its
 * sound in `stream`, `progress` is { ms, paused }, and `next` the track that
 * follows, when its sound is ready.
 */
export function tune(playing, progress, next) {
  // The address of a sound changes with the hour: at the one the spare fetched it from, it is in the cache.
  const fetched = playing && spare.dataset.uri === playing.uri ? spare.getAttribute('src') : null;
  said = playing?.stream && progress ? { uri: playing.uri, stream: fetched ?? playing.stream, ...progress, at: performance.now() } : null;
  if (wanted && heard && next?.stream && spare.dataset.uri !== next.uri) {
    spare.dataset.uri = next.uri;
    spare.src = next.stream;
  }
  follow();
}

/** Turns the music on or off in this browser. Call it from a press on the page. */
export function toggleListening() {
  wanted = !wanted || blocked;
  blocked = false;
  save(STORE_ON, wanted ? 'on' : 'off');
  follow();
  changed();
}

/** Sets the volume of this browser, from 0 to 100. */
export function setVolume(level) {
  volume = Math.max(0, Math.min(100, Math.round(Number(level) || 0)));
  deck.volume = volume / 100;
  save(STORE_VOLUME, String(volume));
  changed();
}

/** Where the music stands in this browser: { on, blocked, volume, adjustable }, `adjustable` false where only the device sets the volume. */
export function listening() {
  return { on: wanted && !blocked, blocked: wanted && blocked, volume, adjustable };
}

/** `onChange` is called whenever what `listening` says has changed. */
export function setUpPlayer(onChange) {
  changed = onChange;
  changed();
}
