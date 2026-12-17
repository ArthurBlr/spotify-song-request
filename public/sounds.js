// @ts-check
// Sound effects for what happens on the page: a
// siren when someone is taken to jail, a sad trombone for a vote to skip, a
// whoosh for a track moved to the head, an air horn when the crowd is on fire,
// a slap for a high five.
// Most of them, and a few more, are also on the soundboard, where anyone
// plays one for the whole room to hear.
//
// They are made on the spot with the Web Audio API: no file to download. They
// play in the browsers that have the page on screen, whether or not the music
// plays there too. Each browser can turn them off; the choice is kept in it.

const STORE_KEY = 'sr_sounds';
const LOUDNESS = 0.35;
// The same sound does not start again within this time: a burst of the same deed makes one sound.
const REST_MS = 1500;

let context = null;
let master = null;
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
// may play it, then kept decoded. Their loudness is evened out to that of the page's own.

/** @typedef {{ id: string, buffer: AudioBuffer | null, gain: number, loading: Promise<void> | null }} BoardFile */
// name -> { id, buffer, gain, loading }
/** @type {Map<string, BoardFile>} */
const files = new Map();
let fetchFile = (id) => fetch(`/api/board?id=${encodeURIComponent(id)}`);
// The loudest a file plays at, before the page's own volume (LOUDNESS).
const FILE_PEAK = 0.9;

/**
 * The sounds the admin added, [{ id, label, emoji }] in the order of the board: they
 * join BOARD, and those no longer there leave it. `fetcher(id)` fetches a file, with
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
    BOARD[id] = { emoji, label, file: true };
    if (!files.has(id)) files.set(id, { id, buffer: null, gain: 1, loading: null });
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
      let peak = 0;
      for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
        const data = buffer.getChannelData(channel);
        for (let i = 0; i < data.length; i += 1) peak = Math.max(peak, Math.abs(data[i]));
      }
      file.gain = peak > 0.001 ? Math.min(4, FILE_PEAK / peak) : 1;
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
  const level = context.createGain();
  source.buffer = file.buffer;
  level.gain.value = file.gain;
  source.connect(level).connect(master);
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

/** A crowd clapping: many short bursts of noise, thicker in the middle. */
function applause(at) {
  const length = 2.2;
  for (let i = 0; i < 70; i += 1) {
    const t = at + (length * (Math.random() + Math.random())) / 2;
    const clap = context.createBufferSource();
    clap.buffer = noiseBuffer();
    const gain = context.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.5 + Math.random() * 0.5, t + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.06 + Math.random() * 0.05);
    clap.connect(filter('bandpass', 900 + Math.random() * 1800, 0.8 + Math.random())).connect(gain).connect(master);
    clap.start(t, Math.random() * 0.8, 0.12);
  }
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

/** Ba dum tss: a snare, a tom, a cymbal. */
function rimshot(at) {
  const drum = (t, from, to, length) => {
    const skin = context.createOscillator();
    skin.frequency.setValueAtTime(from, t);
    skin.frequency.exponentialRampToValueAtTime(to, t + length);
    skin.connect(envelope(t, t + length, 0.7, 0.003, length - 0.01));
    skin.start(t);
    skin.stop(t + length);
  };
  const hiss = (t, length, low, peak) => {
    const source = context.createBufferSource();
    source.buffer = noiseBuffer();
    source.connect(filter('highpass', low)).connect(envelope(t, t + length, peak, 0.003, length - 0.01));
    source.start(t, Math.random() * 0.3, length);
  };
  drum(at, 260, 160, 0.12);
  hiss(at, 0.12, 1500, 0.5);
  drum(at + 0.18, 150, 80, 0.22);
  hiss(at + 0.42, 1.1, 6000, 0.45);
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

/** Pew pew. */
function laser(at) {
  for (const start of [0, 0.24]) {
    const t = at + start;
    const beam = context.createOscillator();
    beam.type = 'square';
    beam.frequency.setValueAtTime(1800, t);
    beam.frequency.exponentialRampToValueAtTime(110, t + 0.2);
    beam.connect(filter('lowpass', 3000)).connect(envelope(t, t + 0.2, 0.3, 0.005, 0.1));
    beam.start(t);
    beam.stop(t + 0.2);
  }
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

/** A crash cymbal: metal ringing at many unrelated pitches at once, high and long. */
function crash(at, length, peak) {
  const metal = filter('highpass', 6500);
  metal.connect(envelope(at, at + length, peak, 0.003, length - 0.01));
  // Square waves at pitches that are not in tune with each other beat like metal does.
  for (const frequency of [205.3, 304.4, 369.6, 522.7, 540, 800]) {
    const plate = context.createOscillator();
    plate.type = 'square';
    plate.frequency.value = frequency;
    plate.connect(metal);
    plate.start(at);
    plate.stop(at + length);
  }
  burst(at, length, peak * 1.6, filter('highpass', 4500));
}

/** A drum roll: a snare rolled faster and louder, then one last hit and a crash cymbal. */
function drumroll(at) {
  const roll = 1.45;
  // The wires under the snare: noise, struck at every stroke. The skin: a short knock.
  const wires = context.createBufferSource();
  wires.buffer = noiseBuffer();
  wires.loop = true;
  const strokes = context.createGain();
  strokes.gain.setValueAtTime(0, at);
  const skin = context.createOscillator();
  skin.frequency.value = 185;
  const knocks = context.createGain();
  knocks.gain.setValueAtTime(0, at);
  for (let t = 0, hand = 0; t < roll; hand += 1) {
    // Louder as it goes, one hand a little softer than the other.
    const level = (0.2 + 0.95 * (t / roll) ** 1.6) * (hand % 2 ? 0.82 : 1);
    const hit = at + t + Math.random() * 0.004;
    strokes.gain.setValueAtTime(level, hit);
    strokes.gain.exponentialRampToValueAtTime(level * 0.05, hit + 0.026);
    knocks.gain.setValueAtTime(level * 0.5, hit);
    knocks.gain.exponentialRampToValueAtTime(0.0001, hit + 0.02);
    // Faster as it goes, from 22 strokes a second to 30.
    t += 1 / (22 + 8 * (t / roll));
  }
  wires.connect(filter('bandpass', 4200, 0.6)).connect(strokes).connect(master);
  skin.connect(knocks).connect(master);
  wires.start(at);
  wires.stop(at + roll + 0.03);
  skin.start(at);
  skin.stop(at + roll + 0.03);

  // The last hit: snare, bass drum and cymbal together.
  const last = at + roll + 0.08;
  burst(last, 0.24, 0.55, filter('bandpass', 3200, 0.7));
  const kick = context.createOscillator();
  kick.frequency.setValueAtTime(140, last);
  kick.frequency.exponentialRampToValueAtTime(48, last + 0.3);
  kick.connect(envelope(last, last + 0.32, 0.6, 0.003, 0.3));
  kick.start(last);
  kick.stop(last + 0.32);
  crash(last, 1.2, 0.28);
}

/** The buzzer of a quiz, for a wrong answer: a low, rough drone. */
function buzzer(at) {
  const end = at + 0.85;
  const tone = filter('lowpass', 3200, 1.5);
  // The volume flutters fast: the rasp of an electric buzzer.
  const rasp = context.createGain();
  rasp.gain.value = 0.7;
  const flutter = context.createOscillator();
  flutter.type = 'square';
  flutter.frequency.value = 48;
  const depth = context.createGain();
  depth.gain.value = 0.3;
  flutter.connect(depth).connect(rasp.gain);
  tone.connect(rasp).connect(envelope(at, end, 0.34, 0.008, 0.05));
  // Three voices a little out of tune with each other.
  for (const [frequency, type] of /** @type {[number, OscillatorType][]} */ ([[147, 'sawtooth'], [150.5, 'sawtooth'], [145.5, 'square']])) {
    const voice = context.createOscillator();
    voice.type = type;
    voice.frequency.value = frequency;
    voice.connect(tone);
    voice.start(at);
    voice.stop(end);
  }
  flutter.start(at);
  flutter.stop(end);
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

/** Crickets in the night: the silence after a joke that fell flat. */
function crickets(at) {
  const length = 2.6;
  // Two crickets, each with its own pitch and its own pace.
  for (const [frequency, start, every] of [[4300, 0.05, 0.58], [4850, 0.33, 0.67]]) {
    const song = context.createOscillator();
    song.frequency.value = frequency;
    const chirps = context.createGain();
    chirps.gain.setValueAtTime(0, at);
    for (let chirp = at + start; chirp < at + length - 0.15; chirp += every) {
      // A chirp is three quick pulses, each one sliding down a little.
      for (let pulse = 0; pulse < 3; pulse += 1) {
        const t = chirp + pulse * 0.042;
        song.frequency.setValueAtTime(frequency * 1.015, t);
        song.frequency.linearRampToValueAtTime(frequency * 0.985, t + 0.026);
        chirps.gain.setValueAtTime(0, t);
        chirps.gain.linearRampToValueAtTime(0.28, t + 0.005);
        chirps.gain.setValueAtTime(0.28, t + 0.018);
        chirps.gain.linearRampToValueAtTime(0, t + 0.026);
      }
    }
    song.connect(chirps).connect(master);
    song.start(at);
    song.stop(at + length);
  }
}

/** A spring let go: a twang that wobbles as it dies away. */
function boing(at) {
  const end = at + 1.1;
  const spring = context.createOscillator();
  spring.type = 'sawtooth';
  spring.frequency.setValueAtTime(80, at);
  spring.frequency.exponentialRampToValueAtTime(170, at + 0.06);
  // The wobble: fast and wide at first, then slower and narrower.
  const wobble = context.createOscillator();
  wobble.frequency.setValueAtTime(14, at);
  wobble.frequency.linearRampToValueAtTime(9, end);
  const swing = context.createGain();
  swing.gain.setValueAtTime(30, at);
  swing.gain.exponentialRampToValueAtTime(1, end);
  wobble.connect(swing).connect(spring.frequency);
  // A band that opens and closes with the wobble: oi-oi-oing.
  const mouth = filter('bandpass', 350, 4);
  mouth.frequency.setValueAtTime(350, at);
  mouth.frequency.exponentialRampToValueAtTime(1300, at + 0.08);
  mouth.frequency.exponentialRampToValueAtTime(700, end);
  const vowel = context.createGain();
  vowel.gain.setValueAtTime(200, at);
  vowel.gain.exponentialRampToValueAtTime(20, end);
  wobble.connect(vowel).connect(mouth.frequency);
  const gain = context.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(2.2, at + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.85, at + 0.45);
  gain.gain.exponentialRampToValueAtTime(0.0001, end);
  spring.connect(mouth).connect(gain).connect(master);
  for (const node of [spring, wobble]) {
    node.start(at);
    node.stop(end);
  }
}

/** A till: two keys, the drawer rattling out, and its bell, with coins in the tray. */
function register(at) {
  for (const [start, peak] of [[0, 0.5], [0.08, 0.45]]) burst(at + start, 0.035, peak, filter('bandpass', 2200, 1.2));
  // The drawer: a ratchet that clicks as it slides out.
  const slide = at + 0.16;
  const rattle = context.createBufferSource();
  rattle.buffer = noiseBuffer();
  const teeth = context.createGain();
  teeth.gain.setValueAtTime(0, slide);
  for (let t = 0; t < 0.22; t += 0.022) {
    teeth.gain.setValueAtTime(0.5, slide + t);
    teeth.gain.exponentialRampToValueAtTime(0.02, slide + t + 0.015);
  }
  teeth.gain.setValueAtTime(0, slide + 0.24);
  rattle.connect(filter('bandpass', 1200, 1.5)).connect(teeth).connect(master);
  rattle.start(slide, Math.random() * 0.5, 0.26);
  // Ching: a small bright bell, two strings of it a hair apart so that it shimmers.
  const bell = at + 0.3;
  burst(bell, 0.03, 0.3, filter('highpass', 4000));
  for (const [ratio, level, decay] of [[1, 1, 1], [1.002, 0.8, 1], [1.51, 0.55, 0.7], [2.26, 0.45, 0.55], [2.98, 0.3, 0.4], [3.92, 0.2, 0.3]]) {
    ring(bell, 2637 * ratio, 0.26 * level, decay);
  }
  // Coins settling in the tray.
  for (let i = 0; i < 6; i += 1) {
    ring(bell + 0.12 + Math.random() * 0.45, 4500 + Math.random() * 3000, 0.07 + Math.random() * 0.07, 0.06 + Math.random() * 0.06);
  }
}

/** A large gong: the soft thud of the mallet, then a low, rich hum that swells and fades. */
function gong(at) {
  const length = 2.85;
  // Its partials are not in tune with each other, and the higher ones swell a moment
  // after the hit: [pitch, level, how long it takes to swell].
  const partials = [
    [1, 0.3, 0], [1.52, 0.3, 0.02], [2.11, 0.4, 0.06], [2.118, 0.25, 0.08], [2.59, 0.3, 0.1], [3.36, 0.4, 0.18],
    [4.17, 0.35, 0.25], [5.28, 0.3, 0.3], [6.83, 0.22, 0.36], [8.35, 0.16, 0.4], [11.2, 0.1, 0.38],
  ];
  for (const [ratio, level, bloom] of partials) {
    ring(at, 98 * ratio * (1 + (Math.random() - 0.5) * 0.004), level * 0.55, length - bloom, bloom);
  }
  burst(at, 0.06, 0.5, filter('lowpass', 500));
}

/** A referee's whistle: a short blow, then a long one, trilled by the ball inside it. */
function whistle(at) {
  for (const [start, length] of [[0, 0.16], [0.27, 0.75]]) {
    const t = at + start;
    const end = t + length;
    const tone = context.createOscillator();
    tone.frequency.setValueAtTime(2650, t);
    tone.frequency.exponentialRampToValueAtTime(2900, t + 0.04);
    // The ball rattles in the whistle: the pitch and the volume tremble fast.
    const ball = context.createOscillator();
    ball.frequency.value = 34;
    const pitch = context.createGain();
    pitch.gain.value = 120;
    ball.connect(pitch).connect(tone.frequency);
    const tremble = context.createGain();
    tremble.gain.value = 0.75;
    const depth = context.createGain();
    depth.gain.value = 0.25;
    ball.connect(depth).connect(tremble.gain);
    tone.connect(tremble).connect(envelope(t, end, 0.28, 0.012, 0.05));
    // The breath around the note.
    const breath = context.createBufferSource();
    breath.buffer = noiseBuffer();
    breath.connect(filter('bandpass', 2900, 3)).connect(envelope(t, end, 0.16, 0.012, 0.05));
    breath.start(t, Math.random() * 0.2, length);
    for (const node of [tone, ball]) {
      node.start(t);
      node.stop(end);
    }
  }
}

/** @type {Record<string, (at: number) => void>} */
const SOUNDS = {
  siren, applause, airhorn, trombone, whoosh, rimshot, tada, laser, scratch,
  drumroll, buzzer, ding, crickets, boing, register, gong, whistle, slap,
};

/**
 * The pads of the soundboard: what each sound is called, and what floats up
 * from whoever played it. The page shows them in the order the server lists.
 * Those the admin added (setBoard) are marked `file`.
 * @type {Record<string, { emoji: string, label: string, file?: boolean }>}
 */
export const BOARD = {
  applause: { emoji: '👏', label: 'Bravo' },
  tada: { emoji: '🎉', label: 'Tada' },
  airhorn: { emoji: '📯', label: 'Corne' },
  drumroll: { emoji: '🥁', label: 'Roulement' },
  ding: { emoji: '🛎️', label: 'Ding' },
  buzzer: { emoji: '❌', label: 'Buzzer' },
  rimshot: { emoji: '🎤', label: 'Ba dum tss' },
  crickets: { emoji: '🦗', label: 'Grillons' },
  trombone: { emoji: '😢', label: 'Trombone' },
  boing: { emoji: '🤪', label: 'Boing' },
  laser: { emoji: '💥', label: 'Pew pew' },
  scratch: { emoji: '💿', label: 'Scratch' },
  register: { emoji: '💰', label: 'Ka-ching' },
  gong: { emoji: '🔔', label: 'Gong' },
  whistle: { emoji: '⚽', label: 'Sifflet' },
  siren: { emoji: '🚨', label: 'Sirène' },
};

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
