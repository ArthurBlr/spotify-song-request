// @ts-check
// Sound effects for what happens on the page: a
// siren when someone is taken to jail, a sad trombone for a vote to skip, a
// whoosh for a track moved to the head, an air horn when the crowd is on fire,
// a slap for a high five.
// The soundboard, where anyone plays a sound for the whole room to hear, has
// only the files the admin added.
//
// The page's own are made on the spot with the Web Audio API: no file to download. They
// play in the browsers that have the page on screen, whether or not the music
// plays there too. Each browser can turn them off; the choice is kept in it.

import { evenOut } from './loudness.js';

const STORE_KEY = 'sr_sounds';
// The volume of the page's own sounds. Those of the board have theirs (setBoardVolume).
const LOUDNESS = 0.35;
// The same sound does not start again within this time: a burst of the same deed makes one sound.
const REST_MS = 1500;

let context = null;
let master = null;
// Where the sounds of the board come out, and their volume from 0 to 1.
let board = null;
let boardVolume = 1;
let noise = null;
let enabled = readSaved();
const lastPlayed = new Map();

function readSaved() {
  try {
    return localStorage.getItem(STORE_KEY) !== 'off';
  } catch {
    return true;
  }
}

/**
 * Browsers only let a page make sounds once someone has used it: the audio
 * is set up, or woken, at each touch of the page.
 */
function wake() {
  if (!context) {
    // Older Safari only knows it by its prefixed name.
    const Context = window.AudioContext ?? /** @type {Window & { webkitAudioContext?: typeof AudioContext }} */ (window).webkitAudioContext;
    if (!Context) return;
    context = new Context();
    master = context.createGain();
    master.gain.value = LOUDNESS;
    master.connect(context.destination);
    board = boardOutput();
    for (const file of files.values()) load(file);
  }
  if (context.state === 'suspended') context.resume().catch(() => {});
}

/**
 * Plays one of the sounds below, or of the board, when this browser has them on and the page is on screen.
 * @param {string} name
 */
export function play(name) {
  const file = files.get(name);
  if ((!SOUNDS[name] && !file) || !enabled || context?.state !== 'running' || document.visibilityState !== 'visible') return;
  const now = Date.now();
  if (now - (lastPlayed.get(name) ?? 0) < REST_MS) return;
  lastPlayed.set(name, now);
  if (file) void playFile(file);
  else SOUNDS[name](context.currentTime + 0.02);
}

// --- The sounds of the board -------------------------------------------------------------
// Files the admin added (lib/board.js): each is fetched once, the first time the page
// may play it, then kept decoded, all as loud to the ear as each other (loudness.js). They
// are for the whole room to hear over the music: just above it, at the volume it has here.

/** @typedef {{ id: string, buffer: AudioBuffer | null, loading: Promise<void> | null }} BoardFile */
// name -> { id, buffer, loading }
/** @type {Map<string, BoardFile>} */
const files = new Map();
let fetchFile = (id) => fetch(`/api/board?id=${encodeURIComponent(id)}`);
// The level of a sound of the board. The songs of today are between -12 and -8 LUFS: it is as loud as the loudest.
const BOARD_LUFS = -8;
// No sample of a sound goes over this. Several at once would: past it, their sum is held down.
const CEILING_DB = -2;
const HOLD_RATIO = 20;

/**
 * What the sounds of the board go through: held under the ceiling together, then at their volume.
 * @returns {{ input: AudioNode, volume: GainNode }}
 */
function boardOutput() {
  const input = context.createDynamicsCompressor();
  input.threshold.value = CEILING_DB;
  input.knee.value = 0;
  input.ratio.value = HOLD_RATIO;
  input.attack.value = 0.002;
  input.release.value = 0.15;
  const volume = context.createGain();
  volume.gain.value = boardVolume * holdGain();
  input.connect(volume).connect(context.destination);
  return { input, volume };
}

/** The browser raises all that goes through such a node, by this rule of the standard (Web Audio): this undoes it. */
const holdGain = () => 10 ** ((CEILING_DB * (1 - 1 / HOLD_RATIO) * 0.6) / 20);

/**
 * The volume of the sounds of the board in this browser, from 0 to 1: that of the music.
 * @param {number} level
 */
export function setBoardVolume(level) {
  boardVolume = level;
  board?.volume.gain.setTargetAtTime(level * holdGain(), context.currentTime, 0.02);
}

/**
 * The sounds the admin added, [{ id, label, emoji }] in the order of the board: they
 * make BOARD, and those no longer there leave it. `fetcher(id)` fetches a file, with
 * whatever the server asks of this page.
 * @param {{ id: string, label: string, emoji: string }[]} [list]
 * @param {((id: string) => Promise<Response>) | null} [fetcher]
 */
export function setBoard(list = [], fetcher = null) {
  if (fetcher) fetchFile = fetcher;
  const ids = new Set(list.map((one) => one.id));
  for (const name of [...files.keys()]) {
    if (ids.has(name)) continue;
    files.delete(name);
    delete BOARD[name];
  }
  for (const { id, label, emoji } of list) {
    BOARD[id] = { emoji, label };
    if (!files.has(id)) files.set(id, { id, buffer: null, loading: null });
  }
  if (context) for (const file of files.values()) load(file);
}

/**
 * Fetches and decodes `file` once; a failure is tried again at the next play.
 * @param {BoardFile} file
 * @returns {Promise<void> | null}
 */
function load(file) {
  if (file.buffer || file.loading || !context) return file.loading;
  file.loading = (async () => {
    try {
      const res = await fetchFile(file.id);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buffer = await context.decodeAudioData(await res.arrayBuffer());
      const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
      evenOut(channels, buffer.sampleRate, BOARD_LUFS, 10 ** (CEILING_DB / 20));
      file.buffer = buffer;
    } catch {
      // Played again later, it is fetched again.
    } finally {
      file.loading = null;
    }
  })();
  return file.loading;
}

/** @param {BoardFile} file */
async function playFile(file) {
  if (!file.buffer) await load(file);
  if (!file.buffer || !files.has(file.id)) return;
  const source = context.createBufferSource();
  source.buffer = file.buffer;
  source.connect(board.input);
  source.start(context.currentTime + 0.02);
}

// --- Building blocks -----------------------------------------------------------------

/**
 * One second of white noise, made once.
 * @returns {AudioBuffer}
 */
function noiseBuffer() {
  if (!noise) {
    noise = context.createBuffer(1, context.sampleRate, context.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
  }
  return noise;
}

/**
 * A volume that rises to `peak` in `attack` seconds from `at`, holds, and dies out by `end`.
 * @param {number} at
 * @param {number} end
 * @param {number} peak
 * @returns {GainNode}
 */
function envelope(at, end, peak, attack = 0.01, release = 0.08) {
  const gain = context.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(peak, at + attack);
  gain.gain.setValueAtTime(peak, Math.max(at + attack, end - release));
  gain.gain.exponentialRampToValueAtTime(0.0001, end);
  gain.connect(master);
  return gain;
}

/**
 * @param {BiquadFilterType} type
 * @param {number} frequency
 * @returns {BiquadFilterNode}
 */
function filter(type, frequency, q = 1) {
  const node = context.createBiquadFilter();
  node.type = type;
  node.frequency.value = frequency;
  node.Q.value = q;
  return node;
}

/**
 * A pure tone struck at `at`, as a bell or a metal bar rings: it reaches
 * `peak` at once, or swells to it over `bloom` seconds, then dies away over
 * `decay` seconds.
 */
function ring(at, frequency, peak, decay, bloom = 0) {
  const tone = context.createOscillator();
  tone.frequency.value = frequency;
  const gain = context.createGain();
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(peak, at + 0.003 + bloom);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + bloom + decay);
  tone.connect(gain).connect(master);
  tone.start(at);
  tone.stop(at + bloom + decay);
}

/**
 * A burst of noise through `shape`, a filter: loud at once, gone `length` seconds later.
 * @param {number} at
 * @param {number} length
 * @param {number} peak
 * @param {BiquadFilterNode} shape
 */
function burst(at, length, peak, shape) {
  const source = context.createBufferSource();
  source.buffer = noiseBuffer();
  source.loop = true;
  const gain = context.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(peak, at + 0.002);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  source.connect(shape).connect(gain).connect(master);
  source.start(at, Math.random() * 0.5);
  source.stop(at + length);
}

// --- The sounds ------------------------------------------------------------------------

/** Two tones taking turns, like a police car in France. */
function siren(at) {
  const end = at + 2.7;
  const tone = context.createOscillator();
  tone.type = 'square';
  for (let i = 0; i < 6; i += 1) tone.frequency.setValueAtTime(i % 2 ? 580 : 435, at + i * 0.45);
  tone.connect(filter('lowpass', 1800)).connect(envelope(at, end, 0.45, 0.03, 0.2));
  tone.start(at);
  tone.stop(end);
}

/** Two hands that meet once, hard: a high five. */
function slap(at) {
  burst(at, 0.09, 0.9, filter('bandpass', 1600, 0.9));
  burst(at + 0.004, 0.05, 0.5, filter('highpass', 3200));
}

/** Short, short, long. */
function airhorn(at) {
  for (const [start, length] of [[0, 0.16], [0.22, 0.16], [0.44, 0.7]]) {
    const t = at + start;
    const end = t + length;
    const tone = filter('lowpass', 2400);
    tone.connect(envelope(t, end, 0.4, 0.01, 0.06));
    for (const [frequency, detune] of [[415, -8], [415, 8], [830, 0]]) {
      const horn = context.createOscillator();
      horn.type = 'sawtooth';
      horn.detune.value = detune;
      horn.frequency.setValueAtTime(frequency * 1.06, t);
      horn.frequency.exponentialRampToValueAtTime(frequency, t + 0.05);
      horn.connect(tone);
      horn.start(t);
      horn.stop(end);
    }
  }
}

/** Wah, wah, wah, waaah: four notes going down, the last one wobbling. */
function trombone(at) {
  const notes = [[293.66, 0.32], [277.18, 0.32], [261.63, 0.32], [246.94, 1]];
  let t = at;
  notes.forEach(([frequency, length], i) => {
    const end = t + length;
    const note = context.createOscillator();
    note.type = 'sawtooth';
    note.frequency.value = frequency;
    const mute = filter('lowpass', 300, 6);
    mute.frequency.setValueAtTime(300, t);
    mute.frequency.exponentialRampToValueAtTime(1400, t + 0.12);
    mute.frequency.exponentialRampToValueAtTime(600, end);
    if (i === notes.length - 1) {
      const wobble = context.createOscillator();
      wobble.frequency.value = 6;
      const depth = context.createGain();
      depth.gain.value = 6;
      wobble.connect(depth).connect(note.frequency);
      wobble.start(t);
      wobble.stop(end);
    }
    note.connect(mute).connect(envelope(t, end, 0.4, 0.03, 0.1));
    note.start(t);
    note.stop(end);
    t = end + 0.04;
  });
}

/** Air rushing up. */
function whoosh(at) {
  const end = at + 0.6;
  const air = context.createBufferSource();
  air.buffer = noiseBuffer();
  const sweep = filter('bandpass', 250, 2);
  sweep.frequency.setValueAtTime(250, at);
  sweep.frequency.exponentialRampToValueAtTime(3500, end);
  air.connect(sweep).connect(envelope(at, end, 0.6, 0.25, 0.25));
  air.start(at, 0, 0.6);
}

/** Ta-daaa: a short chord, then a long one, played by brass. */
function tada(at) {
  const chord = (t, notes, length) => {
    const brass = filter('lowpass', 900, 2);
    brass.frequency.setValueAtTime(900, t);
    brass.frequency.exponentialRampToValueAtTime(3000, t + 0.08);
    brass.connect(envelope(t, t + length, 0.3, 0.02, Math.min(0.3, length / 2)));
    for (const frequency of notes) {
      const voice = context.createOscillator();
      voice.type = 'sawtooth';
      voice.frequency.value = frequency;
      voice.connect(brass);
      voice.start(t);
      voice.stop(t + length);
    }
  };
  chord(at, [523.25, 659.25, 783.99], 0.14);
  chord(at + 0.18, [523.25, 659.25, 783.99, 1046.5], 1.1);
}

/** A record pushed back and forth under the needle. */
function scratch(at) {
  const end = at + 0.6;
  const record = context.createBufferSource();
  record.buffer = noiseBuffer();
  const needle = filter('bandpass', 400, 5);
  const moves = [400, 2600, 500, 2200, 300];
  needle.frequency.setValueAtTime(400, at);
  for (const [i, frequency] of moves.entries()) needle.frequency.exponentialRampToValueAtTime(frequency, at + 0.03 + i * 0.13);
  const hand = envelope(at, end, 0.9, 0.01, 0.08);
  for (let i = 1; i < moves.length; i += 1) {
    // The record stops for an instant each time it changes way.
    hand.gain.setValueAtTime(0.9, at + i * 0.13 - 0.02);
    hand.gain.linearRampToValueAtTime(0.15, at + i * 0.13);
    hand.gain.linearRampToValueAtTime(0.9, at + i * 0.13 + 0.02);
  }
  record.connect(needle).connect(hand);
  record.start(at, 0, 0.6);
}

/** A bell on a desk, struck twice: the right answer. */
function ding(at) {
  for (const [start, peak] of [[0, 0.26], [0.17, 0.3]]) {
    const t = at + start;
    burst(t, 0.012, 0.25, filter('highpass', 3000));
    // The partials of a struck metal bar: the higher, the sooner they die.
    for (const [ratio, level, decay] of [[1, 1, 1.5], [2.76, 0.45, 0.7], [5.4, 0.2, 0.35], [8.93, 0.1, 0.18]]) {
      ring(t, 1318.5 * ratio, peak * level, decay);
    }
  }
}

/** @type {Record<string, (at: number) => void>} */
const SOUNDS = { siren, airhorn, trombone, whoosh, tada, scratch, ding, slap };

/**
 * The pads of the soundboard, the sounds the admin added (setBoard): what each
 * is called, and what floats up from whoever played it. The page shows them in
 * the order the server lists.
 * @type {Record<string, { emoji: string, label: string }>}
 */
export const BOARD = {};

// --- Turning them on and off -------------------------------------------------------------

/**
 * Wakes the sounds on the first touch. With a `button`, it also turns them on and off in this browser.
 * @param {HTMLElement | null} [button]
 */
export function setUpSounds(button = null) {
  const show = () => {
    if (!button) return;
    button.textContent = enabled ? '🔊' : '🔇';
    button.setAttribute('aria-pressed', String(enabled));
    button.setAttribute('aria-label', enabled ? 'Couper les sons de la page' : 'Remettre les sons de la page');
    button.title = enabled ? 'Sons de la page activés' : 'Sons de la page coupés';
  };
  button?.addEventListener('click', () => {
    enabled = !enabled;
    try {
      localStorage.setItem(STORE_KEY, enabled ? 'on' : 'off');
    } catch {
      // Storage is blocked: the choice then only lasts for this page view.
    }
    show();
    play('whoosh');
  });
  show();
  // A finger's pointerdown does not count as a use of the page, a mouse's does: on a phone, the
  // sounds wake when the finger lifts (touchend), or with the click that follows.
  for (const type of ['pointerdown', 'keydown', 'touchend', 'click']) addEventListener(type, wake, { capture: true, passive: true });
}
