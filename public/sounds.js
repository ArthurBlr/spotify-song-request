// Sound effects for what happens on the page: applause for a new request, a
// siren when someone is taken to jail, a sad trombone for a vote to skip, a
// whoosh for a track moved to the head, an air horn when the crowd is on fire.
// Those who hold a code also get a mixing desk, to play them for everyone.
//
// They are made on the spot with the Web Audio API: no file to download. They
// play in the browsers that have the page on screen, whether or not the music
// plays there too. Each browser can turn them off; the choice is kept in it.

const STORE_KEY = 'sr_sounds';
const LOUDNESS = 0.35;
// The same sound does not start again within this time: a burst of requests makes one round of applause.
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
    const Context = window.AudioContext ?? window.webkitAudioContext;
    if (!Context) return;
    context = new Context();
    master = context.createGain();
    master.gain.value = LOUDNESS;
    master.connect(context.destination);
  }
  if (context.state === 'suspended') context.resume().catch(() => {});
}

/** Plays one of the sounds below, when this browser has them on and the page is on screen. */
export function play(name) {
  if (!SOUNDS[name] || !enabled || context?.state !== 'running' || document.visibilityState !== 'visible') return;
  const now = Date.now();
  if (now - (lastPlayed.get(name) ?? 0) < REST_MS) return;
  lastPlayed.set(name, now);
  SOUNDS[name](context.currentTime + 0.02);
}

// --- Building blocks -----------------------------------------------------------------

/** One second of white noise, made once. */
function noiseBuffer() {
  if (!noise) {
    noise = context.createBuffer(1, context.sampleRate, context.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
  }
  return noise;
}

/** A volume that rises to `peak` in `attack` seconds from `at`, holds, and dies out by `end`. */
function envelope(at, end, peak, attack = 0.01, release = 0.08) {
  const gain = context.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(peak, at + attack);
  gain.gain.setValueAtTime(peak, Math.max(at + attack, end - release));
  gain.gain.exponentialRampToValueAtTime(0.0001, end);
  gain.connect(master);
  return gain;
}

function filter(type, frequency, q = 1) {
  const node = context.createBiquadFilter();
  node.type = type;
  node.frequency.value = frequency;
  node.Q.value = q;
  return node;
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
  moves.forEach((frequency, i) => needle.frequency.exponentialRampToValueAtTime(frequency, at + 0.03 + i * 0.13));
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

const SOUNDS = { siren, applause, airhorn, trombone, whoosh, rimshot, tada, laser, scratch };

/** The buttons of the mixing desk: what each sound is called, and what floats up from its player. */
export const BOARD = {
  airhorn: { emoji: '📯', label: 'Corne' },
  siren: { emoji: '🚨', label: 'Sirène' },
  applause: { emoji: '👏', label: 'Bravo' },
  trombone: { emoji: '😢', label: 'Trombone' },
  rimshot: { emoji: '🥁', label: 'Ba dum tss' },
  tada: { emoji: '🎉', label: 'Tada' },
  laser: { emoji: '💥', label: 'Pew pew' },
  scratch: { emoji: '💿', label: 'Scratch' },
};

// --- Turning them on and off -------------------------------------------------------------

/** Wires the button that turns the sounds on and off in this browser. */
export function setUpSounds(button) {
  const show = () => {
    button.textContent = enabled ? '🔊' : '🔇';
    button.setAttribute('aria-pressed', String(enabled));
    button.setAttribute('aria-label', enabled ? 'Couper les sons de la page' : 'Remettre les sons de la page');
    button.title = enabled ? 'Sons de la page activés' : 'Sons de la page coupés';
  };
  button.addEventListener('click', () => {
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
  for (const type of ['pointerdown', 'keydown']) addEventListener(type, wake, { capture: true, passive: true });
}
