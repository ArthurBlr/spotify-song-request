// @ts-check
// The scene's answers to what people do: holographic fireworks over the horizon
// when the crowd is on fire (fountains of sparks on the floor where the place
// has a roof), police lights across the scene when someone is taken to jail, a
// flying light in the colour of whoever asks for a track (one that climbs when
// the track they asked for again moves up the queue).
//
// Each one is built when it happens and removed when it is over: at rest the
// layer is empty and nothing runs. One plays at a time. effects.css draws them
// and moves them; here are what each is made of, and when it may play.

const stage = /** @type {HTMLElement} */ (document.getElementById('effects'));
const lessMotion = matchMedia('(prefers-reduced-motion: reduce)');

// The floor and the city on the horizon take the bottom of the screen: the sky starts above them.
const SKYLINE = 400;
const NEONS = ['#ff4fa3', '#3df0e0', '#ffe066'];

let playing = null; // the answer on screen, one of ANSWERS
let waiting = null; // the big one that plays next: [moment, colour]
let timers = [];

/** Runs `step` in `ms`, unless the answer on screen is removed before. */
function later(ms, step) {
  timers.push(setTimeout(step, ms));
}

/** Adds one piece to the layer, or to `parent`: `set` holds its colour and the custom properties effects.css reads. */
function piece(className, set = {}, parent = stage) {
  const node = document.createElement('i');
  node.className = className;
  for (const [name, value] of Object.entries(set)) node.style.setProperty(name, value);
  parent.append(node);
  return node;
}

function clear() {
  timers.forEach(clearTimeout);
  timers = [];
  stage.replaceChildren();
  playing = null;
}

// --- Fireworks: several people send a 🔥 at once ------------------------------------------------

// Where each rocket bursts and when it leaves: [across the screen, up the sky,
// size, colour, ms]. `across` is a fraction of the width, `up` of the sky above
// the city, `colour` an index in NEONS. On a wide screen the page covers the
// middle: the show plays in the two margins and closes there with its two
// biggest. The two rockets of the middle burst low, behind the cards and clear
// of the title: they are for a page that is scrolled away, or put away in
// scenery mode, where they burst under what plays. On a phone the page
// covers all of the sky but its title: the show is smaller and plays behind
// the title's big letters, above the line of small text under it.
const WIDE = [
  [0.09, 0.36, 1, 0, 0],
  [0.91, 0.62, 0.9, 1, 170],
  [0.38, 0.36, 0.8, 2, 480],
  [0.13, 0.8, 0.7, 1, 760],
  [0.87, 0.42, 0.8, 0, 980],
  [0.62, 0.42, 0.8, 2, 1240],
  [0.09, 0.6, 1.15, 2, 1580],
  [0.91, 0.5, 1.15, 0, 1700],
];
const NARROW = [
  [0.22, 0.88, 0.8, 0, 0],
  [0.78, 0.88, 0.75, 1, 250],
  [0.5, 0.86, 0.85, 2, 700],
  [0.3, 0.9, 0.85, 1, 1200],
  [0.74, 0.87, 0.85, 0, 1350],
];
const BURST_MS = 1600; // from the burst to the last ember

function fireworks() {
  const { innerWidth: width, innerHeight: height } = window;
  const sky = Math.max(200, height - SKYLINE);
  const show = width > 620 ? WIDE : NARROW;
  const base = Math.max(62, Math.min(130, width * 0.075, sky * 0.28));
  // In scenery mode, what plays is written across the middle of the sky.
  const under = document.getElementById('ident')?.getBoundingClientRect().bottom ?? 0;
  let end = 0;
  for (const [across, up, size, colour, leaves] of show) {
    const x = Math.round(width * across);
    const middle = show === WIDE && across > 0.25 && across < 0.75;
    const y = Math.round(Math.max(sky * (1 - up), middle ? Math.min(under + base * size, sky) : 0));
    // A rocket shows above the roofs, as if it left from behind the city.
    const climb = height - SKYLINE + 40 - y;
    const rise = Math.round(Math.min(620, 340 + climb * 0.5));
    const color = NEONS[colour];
    later(leaves, () => {
      const rocket = piece('rocket', {
        left: `${x}px`,
        top: `${y}px`,
        color,
        '--climb': `${climb}px`,
        '--lean': `${Math.round((Math.random() * 2 - 1) * 26)}px`,
        '--rise': `${rise}ms`,
      });
      later(rise, () => {
        rocket.remove();
        burst(x, y, Math.round(base * size), color, NEONS[(colour + 2) % NEONS.length]);
      });
    });
    end = Math.max(end, leaves + rise + BURST_MS);
  }
  return end;
}

/**
 * One burst of radius `r` around (x, y): streaks that fly out and fade, the
 * embers at their tips, which hang a little longer, a ring of `second` colour
 * inside, and its light on the floor below.
 */
function burst(x, y, r, color, second) {
  const count = r > 90 ? 18 : 14;
  const turn = Math.random() * Math.PI * 2;
  const spoke = (i, n) => turn + ((i + (Math.random() - 0.5) * 0.35) / n) * Math.PI * 2;
  const at = (angle, reach) => [(Math.cos(angle) * reach).toFixed(1), (Math.sin(angle) * reach).toFixed(1)];
  let streaks = '';
  const embers = [];
  for (let i = 0; i < count; i += 1) {
    const angle = spoke(i, count);
    const reach = r * (0.78 + Math.random() * 0.18);
    // A long streak with an ember at its tip, and a short one beside it.
    const short = spoke(i + 0.5, count);
    streaks +=
      `M${at(angle, reach * 0.45).join(' ')}L${at(angle, reach).join(' ')}` +
      `M${at(short, reach * 0.4).join(' ')}L${at(short, reach * 0.66).join(' ')}`;
    const [ex, ey] = at(angle, reach + r * 0.1);
    embers.push(`${ex}px ${ey}px 0 0.5px #fff`, `${ex}px ${ey}px 7px 1.5px ${color}`);
  }
  for (let i = 0; i < count / 2; i += 1) {
    const [ex, ey] = at(spoke(i + 0.5, count / 2), r * 0.34);
    embers.push(`${ex}px ${ey}px 0 0 ${second}`, `${ex}px ${ey}px 6px 1px ${second}`);
  }

  const shell = piece('shell', { left: `${x}px`, top: `${y}px`, color, '--r': `${r}px` });
  // Numbers only: nothing a visitor typed goes through here.
  shell.innerHTML = `<svg class="streaks" viewBox="${-r} ${-r} ${r * 2} ${r * 2}"><path d="${streaks}"/></svg>`;
  piece('embers', { 'box-shadow': embers.join(',') }, shell);
  const glint = piece('glint', { left: `${x}px`, color });
  later(BURST_MS, () => {
    shell.remove();
    glint.remove();
  });
}

// --- Fountains of sparks: the fireworks of a place with a roof ----------------------------------

// Under a roof no rocket flies. The same show is played by fountains that
// stand on the floor behind the crowd, at the same places across the screen
// and in the same order, and stop short of the ceiling.
const SPOUT_MS = 1900; // from the first spark to the last

const indoors = () => document.documentElement.hasAttribute('data-indoor');

function fountains() {
  const { innerWidth: width, innerHeight: height } = window;
  const wide = width > 620;
  const foot = wide ? 118 : 96;
  const base = Math.max(110, Math.min(250, (height - foot) * 0.36));
  let end = 0;
  for (const [across, , size, colour, leaves] of wide ? WIDE : NARROW) {
    later(leaves, () => fountain(Math.round(width * across), foot, Math.round(base * size), NEONS[colour]));
    end = Math.max(end, leaves + SPOUT_MS);
  }
  return end;
}

/**
 * One fountain `h` high, its foot at `x`, `foot` above the bottom of the
 * screen: a column of light, its pool on the floor, and three sprays of
 * sparks one after the other, each laid out as the shadows of one point.
 */
function fountain(x, foot, h, color) {
  const gerb = piece('gerb', { left: `${x}px`, bottom: `${foot}px`, color, '--h': `${h}px` });
  for (let wave = 0; wave < 3; wave += 1) {
    const sparks = [];
    for (let i = 0; i < 16; i += 1) {
      const lean = (Math.random() * 2 - 1) * 0.3;
      const reach = h * (0.35 + Math.random() * 0.65);
      const at = `${(Math.sin(lean) * reach).toFixed(1)}px ${(-Math.cos(lean) * reach).toFixed(1)}px`;
      sparks.push(`${at} 0 0.5px #fff`, `${at} 6px 1px ${color}`);
    }
    piece('spray', { 'box-shadow': sparks.join(','), 'animation-delay': `${wave * 380}ms` }, gerb);
  }
  later(SPOUT_MS, () => gerb.remove());
}

// --- Police lights: someone is taken to jail ----------------------------------------------------

/** A wash of blue light, then one of red, then blue again, leave the jail and cross the scene. */
function police() {
  piece('wash blue');
  piece('wash red');
  return 2900;
}

// --- A flying light: someone asks for a track ---------------------------------------------------

/**
 * A drone in `color` comes in from the edge of the screen, crosses the upper
 * sky of one of the margins beside the page and stops short of the cards, where
 * a marker locks onto it; `rising`, it climbs instead of falling. Where the
 * page leaves no margin wide enough, as on a phone, or where the place has a
 * roof, there is no sky to see it in: it does not play.
 */
function star(color, rising) {
  if (indoors()) return 0;
  const { innerWidth: width, innerHeight: height } = window;
  const page = document.querySelector('.app')?.getBoundingClientRect();
  // The margin ends where the page's text starts, past its padding.
  const margin = page?.width ? page.left + 16 : width / 2;
  if (margin < 140) return 0;
  const end = margin * (0.86 - Math.random() * 0.1);
  const run = Math.round(Math.min(520, margin * 0.75));
  const drop = run * (0.18 + Math.random() * 0.2);
  const lean = (Math.asin(drop / run) * 180) / Math.PI;
  const right = Math.random() < 0.5; // in the right margin, mirrored: it flies to the left
  const start = Math.round(end - run);
  const y = 30 + Math.random() * Math.min(130, (height - SKYLINE) * 0.3) + (rising ? drop : 0);
  const path = piece('star', {
    left: `${right ? width - start : start}px`,
    top: `${Math.round(y)}px`,
    color,
    transform: `${right ? 'scaleX(-1) ' : ''}rotate(${(rising ? -lean : lean).toFixed(1)}deg)`,
    '--run': `${run}px`,
    '--tail': `${Math.round(Math.min(170, run * 0.7))}px`,
  });
  piece('streak', {}, path);
  piece('twinkle', {}, path);
  return 1500;
}

// --- When each one plays -------------------------------------------------------------------------

// What the scene answers to. A small one is dropped when another answer is on
// screen. A big one takes the place of a small one, and waits for the end of
// another big one; the same big one asked twice plays once.
const ANSWERS = {
  hype: { play: () => (indoors() ? fountains() : fireworks()), big: true },
  jailed: { play: police, big: true },
  add: { play: (color) => star(color, false) },
  bump: { play: (color) => star(color, true) },
};

/**
 * The scene answers a moment of the room: 'hype', or something an avatar did,
 * as avatars.js names it ('add', 'bump', 'jailed'). `color` is the colour of
 * that avatar. Nothing plays off screen, nor for those who asked their system
 * for less motion.
 */
export function answer(moment, color = '#fff') {
  const next = Object.hasOwn(ANSWERS, moment) && ANSWERS[moment];
  if (!next || !stage || lessMotion.matches || document.visibilityState !== 'visible') return;
  if (playing) {
    if (!next.big) return;
    if (playing.big) {
      if (playing !== next) waiting = [moment, color];
      return;
    }
    clear();
  }
  playing = next;
  later(next.play(color), () => {
    const queued = waiting;
    waiting = null;
    clear();
    if (queued) answer(...queued);
  });
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' || !playing) return;
  waiting = null;
  clear();
});
