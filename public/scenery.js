// @ts-check
// The place behind the page: the grid, a laundromat, a seafront, a pit where
// robots box, a street at night, an arcade, a rooftop, a noodle bar, a moon, a
// metro platform, a desert, a pirate radio, a garage, a ski slope, a
// greenhouse or a temple. A new one is drawn over the last each time a track
// starts, so the room travels with the music, and the map (map.js) takes the
// whole room to any of them at once. index.html holds what each place
// is made of and scenery.css draws it; here are the change from one to the next, the road of
// the grid, the street that runs away from the crossroads, and what plays
// next, where a place says it.

const PLACES = [
  'grid', 'laundry', 'sea', 'pit', 'street', 'gamehall', 'roof', 'noodles',
  'space', 'metro', 'desert', 'radio', 'garage', 'ski', 'greenhouse', 'temple',
];
// The time the tube of light takes to cross the screen: --sweep in scenery.css.
const SWEEP_MS = 1700;
// The time the tint of a place takes to fade in or out, and a little more: .tint in scenery.css.
const TINT_MS = 2500;

const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
let scenery = null;
let sets = [];
let road = null;
let place = null; // where the page is, as an index in PLACES
let trackShown = null; // the track the place was chosen for
let settling = null;
let finish = null; // ends the sweep that is on its way, when there is one
let edges = []; // the animations of --edge, one per layer of the scene, for the time of a sweep
let fading = 0; // puts away the tints that have faded out
let pinned = false; // ?place=street in the address keeps the page in one place
let lap = 0; // how many times the room has been round the places: every other time, it is later in the day
let tripsSeen = null; // how many trips of the map the server had made at the last poll, null before the first
let shown = null; // the set on screen: that of `place`, unless this browser stepped aside
let aside = null; // a set that is none of PLACES, where this browser alone stands while the room goes on (stepAside)
let arrived = false; // whether a trip of the map has brought the page where it is, rather than a track

// --- The floor ---------------------------------------------------------------------------
// The floor of the grid and of the street is a sheet tilted 50 degrees and seen
// from 340px. A point `x` px from its middle and `d` px up from its near edge
// shows at the scale `scaleAt(d)`: `x * scale` from the middle of the screen
// and `RISE * d * scale` above its bottom. What stands there is `scale` times
// its size. The sheet is 1040px long, which puts its far edge 200px up.

const RISE = Math.cos((50 * Math.PI) / 180);
const RECEDE = Math.sin((50 * Math.PI) / 180);
const scaleAt = (d) => 340 / (340 + RECEDE * d);
const onFloor = (x, d, up = 0) => {
  const scale = scaleAt(d);
  return [x * scale, RISE * d * scale + up * scale];
};

// --- The road of the grid -------------------------------------------------------------------
// The expressway into the megacity. The car stays where it is and the road
// comes to it, one stretch after another: a megabridge over the harbour, a
// tunnel through the block at the gate of the city, the elevated road in a
// canyon of towers, then the bridge again. The road is laid in slices across
// it: each slice brings its two sides, drawn in perspective by a 3D transform
// (and in the tunnel its roof and the light on its floor), from the far end to
// behind you, and what stands on the road comes with its slice. All of it is
// placed from one clock, the odometer, so that the slices meet whatever the
// timers do.

const SPEED = 60; // px of sheet per second
const SLICE = 200;
const FAR = 1100; // where things come out of the haze
// Where the slices and what stands beside or over the road leave. The eye is
// at -444, 285px above the road, and the lower beam of a tower, 334px up, only
// leaves the top of a screen 1800px tall just before this.
const GONE = -430;
const PASSED = -260; // where a car has left the bottom of the screen
const SIDE = 660; // from the middle of the road to its sides
const ROOF = 480; // the height of the tunnel, that of its walls in scenery/grid.css
const LANES = [160, 440]; // the middles of the two lanes on each side of the barrier
const CAR_AT = 140; // how far up the sheet your car is
// The stretches, in slices, and the length of their drawing: a span of the
// bridge is five slices, a tower on the first. The trip starts on the bridge,
// a tower ahead.
const STRETCHES = [
  { name: 'span', slices: 20, drawing: 1000 },
  { name: 'bore', slices: 4, drawing: 400 },
  { name: 'downtown', slices: 15, drawing: 1200 },
];
const JOURNEY = STRETCHES.reduce((sum, { slices }) => sum + slices, 0);
const START = 650;
const NEON = ['#ff4fa3', '#3df0e0', '#ffe066'];
const SODIUM = '#ff9a3c';

/** The transform that puts a thing `d` px up the sheet, `x` across the road and `up` above it. */
const at = (x, d, up = 0) =>
  `perspective(340px) translate3d(${x}px, ${(-RISE * d - up).toFixed(1)}px, ${(-RECEDE * d).toFixed(1)}px)`;
// What turns a flat thing into a side of the road, standing along it, or into
// a roof or a floor, lying across it: its width runs up the sheet.
const ALONG = ` matrix3d(0, ${-RISE}, ${-RECEDE}, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1)`;
const ACROSS = ` matrix3d(0, ${-RISE}, ${-RECEDE}, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)`;
// The right side of the road is seen from its other face: turned round, so
// that the words on it read.
const FACING = `${ALONG} translateX(${SLICE + 1}px) scaleX(-1)`;

const ONCOMING =
  '<div class="oncoming"><svg viewBox="0 0 160 120"><path class="reach" d="M18 70h124l40 50H-22z"/><path class="shell" d="M14 70q-4 0-4-4l3-22q1-6 7-8l14-4 10-18q2-3 6-3h60q4 0 6 3l10 18 14 4q6 2 7 8l3 22q0 4-4 4z"/>' +
  '<path class="glass" d="M52 16h56l10 18H42z"/><path class="lamps" d="M18 48h26v8H18zM116 48h26v8h-26z"/></svg></div>';

// A motorbike seen from behind: its tyre, its tail and the red bar of its
// light, the rider bent over the tank, arms out to the bars and their mirrors.
const BIKE =
  '<div class="biker"><svg viewBox="0 0 90 150">' +
  '<path class="tyre" d="M39 116h12v29q0 5-6 5t-6-5z"/>' +
  '<path class="fairing" d="M21 76q-3 15 9 25h6V79zM69 76q3 15-9 25h-6V79z"/>' +
  '<path class="leg" d="M37 86l-11 9 3 16M53 86l11 9-3 16"/>' +
  '<path class="arm" d="M38 58l-19 12M52 58l19 12"/>' +
  '<path class="bars" d="M13 70h10M67 70h10M17 70l-3-8M73 70l3-8"/>' +
  '<path class="mirror" d="M9 60.5q0-3 4.5-3t4.5 3-4.5 3-4.5-3zM72 60.5q0-3 4.5-3t4.5 3-4.5 3-4.5-3z"/>' +
  '<path class="pipe" d="M56 109l11-4v6l-11 3z"/><path class="flame" d="M67 108h5"/>' +
  '<path class="cowl" d="M32 112h26l-4-24q-9-5-18 0z"/>' +
  '<path class="tail" d="M37 101h16"/><path class="blink" d="M30.5 106h.1M59.5 106h.1"/>' +
  '<path class="plate" d="M40 113h10v6H40z"/>' +
  '<path class="jacket" d="M34 89q-4-21 2-34 9-6 18 0 6 13 2 34z"/><path class="spine" d="M45 57v29"/>' +
  '<circle class="lid" cx="45" cy="46" r="10.5"/><path class="spine" d="M45 35.5v8"/>' +
  '</svg></div>';
// It comes by every 20 to 30 s of driving, from behind you, between your lane
// and the outer one, and is gone into the haze: a little more than ten
// seconds on screen. On a phone it rides closer to the middle, where the
// screen still shows it. It goes over the rest of the road, under your car.
const BIKE_EVERY_MS = 20_000;
const BIKE_MORE_MS = 10_000;
const BIKE_SPEED = 110;
const BIKE_LANE = 300;
const BIKE_LANE_PHONE = 230;
const BIKE_Z = 1_500_000;
const phone = matchMedia('(max-width: 620px)');

let signs = [['File vide', 'Demande un titre']];
let signsShown = 0;
let trip = 0; // goes up each time the road stops: what was on its way then is forgotten
let odometer = null; // the time spent driving: it stands still while the road does
let laid = 0; // the next slice to lay, counted from the start of the trip
let made = 0; // how many things have stood on the road: the later, the further, the lower
let lane = null; // the car that holds the outer lane on your side, if any
let gloom = null; // the dark of the tunnel, while there is one on the road
let sheen = null; // the light that slides over the car
const runs = new Set(); // what goes at the pace of the road: the slices, the things, the waits

function write(board) {
  const [label, words] = signs[board.dataset.turn % signs.length];
  board.querySelector('small').textContent = label;
  board.querySelector('b').textContent = words;
}

/** What the billboards of the road say, in turn: [[label, words]]. Those on the road change too. */
export function announce(lines) {
  if (!lines.length || JSON.stringify(lines) === JSON.stringify(signs)) return;
  signs = lines;
  road?.querySelectorAll('.board').forEach(write);
  bill(lines);
}

/** A billboard in the water by the bridge or, with `kind`, one that hangs over the road. */
function billboard(kind = '') {
  const board = document.createElement('div');
  board.className = `board ${kind}`.trim();
  board.dataset.turn = String(signsShown++);
  const face = board.appendChild(document.createElement('div'));
  face.append(document.createElement('small'), document.createElement('b'));
  write(board);
  return board;
}

/**
 * The element `markup` draws: always written here, a single element at its root.
 * @param {string} markup
 * @returns {HTMLElement}
 */
function drawn(markup) {
  const holder = document.createElement('template');
  holder.innerHTML = markup;
  return /** @type {HTMLElement} */ (holder.content.firstElementChild);
}

/** Where the trip has got to, in px of sheet. */
const position = () => START + (odometer.currentTime * SPEED) / 1000;

/** Puts `run` at the pace of the road, from now on. `then` is called once it has ended, unless the road stopped first. */
function keep(run, then) {
  const mine = trip;
  run.playbackRate = pace;
  runs.add(run);
  run.onfinish = () => {
    runs.delete(run);
    if (mine === trip) then?.();
  };
  // From this very frame, as the odometer counts it.
  run.startTime = document.timeline.currentTime;
}

/** Calls `then` after `ms` of driving. */
function wait(ms, then) {
  keep(road.animate([], Math.max(0, ms)), then);
}

/**
 * Puts `thing` on the road and brings it from `now` px up the sheet, where it
 * is, to `to`, `x` px across and `up` above the floor, `shape` making it a
 * side, a roof or a floor. It comes out of the haze, and leaves at the end.
 * @param {HTMLElement} thing
 * @param {{ x?: number, up?: number, shape?: string, now: number, to?: number, speed?: number, z?: number }} where
 * @returns {HTMLElement}
 */
function convey(thing, { x = 0, up = 0, shape = '', now, to = PASSED, speed = SPEED, z }) {
  thing.style.zIndex = String(z ?? 1_000_000 - made++);
  road.append(thing);
  const clear = (d) => Math.min(1, Math.max(0, (FAR - d) / 350));
  /** @type {Keyframe[]} */
  const frames = [{ transform: at(x, now, up) + shape, opacity: clear(now) }];
  // On the way, where the haze begins and where it ends.
  for (const d of now > to ? [FAR, FAR - 350] : [FAR - 350, FAR]) {
    if ((d - now) * (d - to) < 0) frames.push({ opacity: clear(d), offset: (now - d) / (now - to) });
  }
  frames.push({ transform: at(x, to, up) + shape, opacity: clear(to) });
  const run = thing.animate(frames, { duration: (Math.abs(now - to) / speed) * 1000, fill: 'both' });
  // For those who asked for less motion, the road stands still.
  if (still) run.pause();
  else keep(run, () => thing.remove());
  return thing;
}

/** Lays every slice the far end has reached, then waits for the next. */
function lay() {
  const now = position();
  for (; laid * SLICE - now <= FAR; laid += 1) {
    if (laid * SLICE - now > GONE) slice(laid, laid * SLICE - now);
  }
  if (!still) wait(((laid * SLICE - FAR - now) / SPEED) * 1000, lay);
}

/** Lays slice `k` of the trip, its near end `d` px up the sheet, and what stands on it. */
function slice(k, d) {
  const turn = Math.floor(k / JOURNEY);
  let n = k - turn * JOURNEY;
  let stretch = 0;
  while (n >= STRETCHES[stretch].slices) n -= STRETCHES[stretch++].slices;
  const { name, drawing } = STRETCHES[stretch];
  // Each stretch lies behind the one before it: its sides under theirs, what
  // stands beside it under its own sides, the nearer of those over the further.
  const zone = -1000 * (turn * STRETCHES.length + stretch);
  const water = zone - 550 - 2 * n;
  const lie = (thing, x, up, shape, z) => convey(thing, { x, up, shape, now: d, to: GONE, z });
  for (const side of [-1, 1]) {
    const flank = drawn(`<div class="flank ${name}"></div>`);
    // On the right the drawing runs toward you; a pylon's leg still starts the span.
    const shift = side < 0 ? -n * SLICE : n * SLICE + SLICE + 1 - (name === 'span' ? 48 : 0);
    flank.style.backgroundPositionX = `${shift % drawing}px`;
    lie(flank, side * SIDE, 0, side < 0 ? ALONG : FACING, zone - 500);
  }
  if (name === 'bore') lie(drawn('<div class="soffit"></div>'), SIDE, ROOF, ACROSS, -20);
  lie(drawn(`<div class="apron${name === 'bore' ? ' bore' : ''}"></div>`), SIDE, 0, ACROSS, -10);

  // What stands on it, unless the slice was laid when that had already gone
  // by. It goes on until it is off the screen, over you or to the side.
  const stand = (thing, ahead = 0, x = 0, up = 0, /** @type {number | undefined} */ z = undefined) => d + ahead > GONE && convey(thing, { x, up, now: d + ahead, to: GONE, z });
  if (name === 'span' && n % 5 === 0) {
    stand(drawn('<div class="tower"></div>'));
    glint(NEON[0], d + 40);
  }
  // A gantry a little after each pylon, and two in the city.
  if ((name === 'span' && n % 5 === 1) || (name === 'downtown' && n % 7 === 0 && n < 14)) {
    stand(drawn('<div class="gantry"></div>'), 100);
    glint(NEON[2], d + 100);
  }
  // A billboard each side of a span, out in the water toward its far end:
  // far enough out to stay a while in the margins beside the page, and where
  // the cable, seen from the road, keeps clear of its words.
  if (name === 'span' && n % 5 === 4) {
    stand(billboard(), 0, -(SIDE + 440), 0, water);
    stand(billboard(), 100, SIDE + 440, 0, water);
  }
  if (name === 'span' && Math.random() < 0.3) {
    stand(drawn('<div class="skiff"></div>'), 100, (Math.random() < 0.5 ? -1 : 1) * (1300 + Math.random() * 1300), 0, water - 1);
  }
  if (name === 'bore') {
    glint(SODIUM, d + 50);
    glint(SODIUM, d + 150);
    // The dark comes with the first slice of the tunnel to be laid, which is
    // not its mouth when the page comes back from a hidden tab.
    if (!gloom?.isConnected) gloom = tunnel(d - n * SLICE, SLICE * STRETCHES[stretch].slices, zone - 600);
  }
  // The drone that keeps the tunnel, coming the other way over the far lanes.
  if (name === 'bore' && n === 1 && d + 100 > GONE) {
    convey(drawn('<div class="quad"></div>'), { x: -320, up: 300, now: d + 100, to: GONE, speed: SPEED + 30 });
  }
  if (name === 'bore' && n === 0) stand(drawn('<div class="portal"></div>'), 0, 0, 0, zone + 400);
  // A walkway well over the road, so that it leaves the top of the screen
  // before it comes too close to the eye to be drawn.
  if (name === 'downtown' && n % 7 === 3) {
    stand(drawn('<div class="overpass"></div>'), 100, 0, 400);
    glint(NEON[1], d + 100);
  }
  if (name === 'downtown' && n % 5 === 1) stand(billboard('hang'), 100, (n % 2 ? 1 : -1) * (SIDE - 190), 230);
  // A hologram over the outer lane, a globe on the right, a head on the left.
  if (name === 'downtown' && n % 5 === 4) {
    const side = n % 2 ? -1 : 1;
    const holo = drawn('<div class="mirage"></div>');
    holo.style.setProperty('--side', String(side));
    holo.style.setProperty('--art', `var(--road-${side > 0 ? 'globe' : 'head'})`);
    stand(holo, 100, side * 430, 140);
  }
}

/**
 * The dark of the tunnel, whose mouth is `mouth` px up the sheet (behind you
 * if it is below zero) and its exit `long` px further: it covers the top of
 * the screen from the moment the mouth is over you until the exit is, and the
 * light comes back as you get out.
 */
function tunnel(mouth, long, z) {
  const dark = drawn('<div class="gloom"></div>');
  dark.style.zIndex = z;
  road.append(dark);
  const exit = mouth + long;
  const way = exit + 270;
  // How dark it is once the road has come `r` px further.
  const ramp = (v) => Math.min(1, Math.max(0, v));
  const frame = (r) => ({ opacity: Math.min(ramp((r - mouth - 140) / 20), ramp((way - r) / 50)), offset: r / way });
  const frames = [0, mouth + 140, mouth + 160, exit + 220, way].filter((r) => r >= 0).map(frame);
  const run = dark.animate(frames, { duration: (way / SPEED) * 1000, fill: 'both' });
  if (still) run.pause();
  else keep(run, () => dark.remove());
  return dark;
}

/** Slides a light of this colour over the car as it passes under what is `d` px up the sheet. */
function glint(color, d) {
  const ms = ((d - CAR_AT) / SPEED) * 1000;
  if (still || ms < 700) return;
  const run = sheen.animate([{ opacity: 0, color }, { opacity: 1, color }, { opacity: 0, color }], { duration: 1400, delay: ms - 700 });
  keep(run);
}

/** The lines of your car, for its reflection and for the cars that pass. */
function carLines() {
  const lines = road.querySelector('.racer .body g').cloneNode(true);
  lines.querySelector('.sheen').remove();
  return lines;
}

/**
 * Another car: coming the other way in one of the two lanes over there, or in
 * the outer lane on your side, one you catch up with or one that overtakes you.
 */
function pass() {
  const pick = Math.random();
  if (pick < 0.6) {
    const inner = Math.random() < 0.5;
    convey(drawn(ONCOMING), { x: -LANES[inner ? 0 : 1], now: FAR + 60, speed: SPEED + (inner ? 90 : 60) });
    return;
  }
  if (lane?.isConnected) return;
  const car = drawn('<div class="rival"><svg viewBox="0 0 160 88"></svg></div>');
  /** @type {Element} */ (car.firstElementChild).append(carLines());
  car.style.setProperty('--rim', NEON[1 + Math.floor(Math.random() * 2)]);
  lane = pick < 0.85 ? convey(car, { x: LANES[1], now: FAR + 60, speed: 38 }) : convey(car, { x: LANES[1], now: -330, to: FAR + 60, speed: 32 });
}

/** Now and then, another car on the road. */
function traffic() {
  wait(3000 + Math.random() * 9000, () => {
    pass();
    traffic();
  });
}

/** Now and then, the motorbike, overtaking you from behind. */
function bikes() {
  wait(BIKE_EVERY_MS + Math.random() * BIKE_MORE_MS, () => {
    const x = phone.matches ? BIKE_LANE_PHONE : BIKE_LANE;
    convey(drawn(BIKE), { x, now: PASSED - 70, to: FAR + 60, speed: BIKE_SPEED, z: BIKE_Z });
    bikes();
  });
}

function startRoad() {
  odometer = road.animate([], { duration: 1000, iterations: Infinity });
  if (still) odometer.pause();
  else keep(odometer);
  laid = Math.ceil((START + GONE) / SLICE);
  lay();
  if (!still) {
    traffic();
    bikes();
  }
}

function stopRoad() {
  trip += 1;
  for (const run of runs) run.cancel();
  runs.clear();
  odometer.cancel();
  for (const thing of [...road.children]) {
    if (!thing.classList.contains('racer')) thing.remove();
  }
}

// The road follows the music: it eases to a stop when the music is paused and
// picks up speed again with it. `pace` is how fast it goes, from 0 to 1.

let pace = 1;
let throttle = 1; // where the pace is heading from, from 0 to 1
let driving = true;
let easing = 0;
let stepped = 0;
// The animations of scenery/grid.css that are the road going by.
const ROAD_MOVES = new Set(['scene-road-lanes', 'scene-road-ripple', 'scene-road-cruise', 'scene-road-purr']);

function setPace() {
  pace = throttle * throttle * (3 - 2 * throttle);
  for (const run of runs) run.updatePlaybackRate(pace);
  for (const run of sets[0].getAnimations?.({ subtree: true }) ?? []) {
    if (ROAD_MOVES.has(run.animationName)) run.updatePlaybackRate(pace);
  }
}

function ease(now) {
  if (now - stepped >= 60) {
    const by = Math.min(now - stepped, 120) / (driving ? 2600 : 2000);
    stepped = now;
    throttle = driving ? Math.min(1, throttle + by) : Math.max(0, throttle - by);
    setPace();
  }
  easing = throttle === (driving ? 1 : 0) ? 0 : requestAnimationFrame(ease);
}

/** Sets the road going, or brings it to rest. */
function drive(go) {
  if (go === driving) return;
  driving = go;
  if (still || !scenery) return;
  stepped = performance.now();
  if (!easing) easing = requestAnimationFrame(ease);
}

// --- The crossroads of the street -----------------------------------------------------------
// The buildings stand 420px up the sheet. Past them the street runs on, beyond
// the far edge of the sheet: this draws that part, the side of the two corner
// buildings, which are 122px tall on screen, their reflection on the wet
// ground, and the wires strung between them.

function crossStreet() {
  const FRONT = 420;
  const END = 2400;
  const WALL = 180; // from the middle of the street to the buildings
  const KERB = 130; // and to the edge of the road
  const SHEET = 1040;
  const TALL = 122 / scaleAt(FRONT);
  // One path per paint, in the order they are drawn: nothing of one side overlaps the other.
  /** @type {Record<string, string>} */
  const paths = { road: '', dashes: '', walk: '', wall: '', lit: '', dark: '', pink: '', cyan: '', 'tube pink': '', 'tube cyan': '', 'pink mirror': '', 'cyan mirror': '', 'tube pink mirror': '', 'tube cyan mirror': '', wire: '' };
  const line = (list) => `M${list.map(([x, y]) => `${x.toFixed(1)},${(-y).toFixed(1)}`).join(' ')}`;
  const shape = (list) => `${line(list)}z`;
  const onWall = (side, d, height) => onFloor(side * WALL, d, TALL * height);
  /** @type {(side: number, along: number[], up: number[]) => string} */
  const pane = (side, [d1, d2], [low, high]) => shape([onWall(side, d1, low), onWall(side, d1, high), onWall(side, d2, high), onWall(side, d2, low)]);

  // The sheet ends at SHEET: the road is drawn from a little before, so that no gap shows.
  const from = SHEET - 8;
  paths.road = shape([onFloor(-KERB, from), onFloor(KERB, from), onFloor(KERB, END), onFloor(-KERB, END)]);
  paths.dashes = line([onFloor(0, SHEET), onFloor(0, END)]);
  for (const [side, glow] of /** @type {[number, string][]} */ ([[-1, 'pink'], [1, 'cyan']])) {
    paths.walk += shape([onFloor(side * WALL, from), onFloor(side * KERB, from), onFloor(side * KERB, END), onFloor(side * WALL, END)]);
    paths.wall += shape([onWall(side, FRONT, 0), onWall(side, FRONT, 1), onWall(side, END, 1), onWall(side, END, 0)]);
    // Two floors of windows, some lit, over a shop window and a door.
    [[455, 520], [575, 660], [730, 840], [930, 1080], [1210, 1420], [1600, 1900]].forEach((span, i) => {
      [[0.46, 0.62], [0.72, 0.88]].forEach((floor, row) => {
        paths[(i + row + Number(side > 0)) % 3 ? 'lit' : 'dark'] += pane(side, span, floor);
      });
    });
    paths[glow] += pane(side, [470, 760], [0.04, 0.28]);
    paths.dark += pane(side, [860, 960], [0, 0.28]);
    paths[`tube ${glow}`] += line([onWall(side, FRONT, 0.36), onWall(side, END, 0.36)]);
    // The wet ground gives back the shop window and the tube, upside down.
    paths[`${glow} mirror`] += pane(side, [470, 760], [-0.28, -0.04]);
    paths[`tube ${glow} mirror`] += line([onWall(side, FRONT, -0.36), onWall(side, END, -0.36)]);
  }
  // Wires and bundles of cable slung across the street from one corner building to the other.
  for (const [d, height, sag] of [[430, 0.86, 14], [440, 0.7, 19], [446, 0.72, 18], [520, 0.93, 11], [600, 0.64, 13], [660, 0.8, 7], [790, 0.9, 6]]) {
    const [x, y] = onWall(1, d, height);
    paths.wire += `M${(-x).toFixed(1)} ${(-y).toFixed(1)}Q0 ${(2 * sag - y).toFixed(1)} ${x.toFixed(1)} ${(-y).toFixed(1)}`;
  }
  return Object.entries(paths).map(([paint, d]) => `<path class="${paint}" d="${d}"/>`).join('');
}

// --- What plays next, where a place says it ------------------------------------------------
// The sign of the drive-in by its road and a card between two reels of its
// film say what the queue holds, as the billboards of the grid do. So does
// any element a place marks data-bill, in its <small> and its <b>.

/** Writes the first of [[label, words]] on each of them, with the second under it on the card of the film. */
function bill(lines) {
  const [[label, words], [more, also] = []] = lines;
  // Each of them has a <small> and a <b>, as the comment above says (index.html).
  for (const holder of document.querySelectorAll('#scenery :is(.billing, .take:nth-child(6), [data-bill])')) {
    /** @type {HTMLElement} */ (holder.querySelector('small')).textContent = label;
    /** @type {HTMLElement} */ (holder.querySelector('b')).textContent = words;
  }
  const under = document.querySelector('#scenery .take:nth-child(6) i');
  if (under) under.textContent = also ? `${more} ${also}` : '';
}

// --- The sheets of the places -----------------------------------------------------------------
// scenery.css holds what every place shares; each place has a sheet of its own,
// scenery/<name>.css, loaded the first time the page goes there and kept. The
// next place of the round is loaded a while after each arrival, a trip of the
// map as soon as someone asks for it (app.js), and a change waits for the sheet
// of the place it brings before it shows.

// The order the sheets stand in, after scenery.css and before the sheets that
// follow it in index.html: where a rule of one overrides a rule of another, the
// later one wins, as when they were sections of one file in this order.
const SHEETS = [
  'grid', 'sea', 'street', 'roof', 'space', 'desert', 'pit', 'noodles',
  'laundry', 'ski', 'greenhouse', 'garage', 'gamehall', 'metro', 'radio', 'temple',
];
// How long a change waits for a sheet that is late: past this, it shows anyway,
// and the place takes its look when the sheet arrives. A sheet weighs about 20 kB.
const LATE_MS = 4000;
// How long after a place has come the next one of the round is loaded: well
// clear of the change itself, and long before the track ends.
const NEXT_AFTER_MS = 10_000;

/** @type {Map<string, { link: HTMLLinkElement, ready: Promise<void> }>} */
const sheets = new Map(); // name -> { link, ready: a promise, done once loaded or failed }
const loaded = new Set(); // the names whose sheet is there
let changes = 0; // counts the changes asked for: only the last one shows
let nextSheet = 0;

/**
 * Loads the sheet of the place `name`, once: a promise of when it can be drawn.
 * @param {string} name
 * @returns {Promise<void>}
 */
export function preparePlace(name) {
  if (!SHEETS.includes(name)) return Promise.resolve();
  const known = sheets.get(name);
  if (known) return known.ready;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = `/scenery/${name}.css`;
  /** @type {Promise<void>} */
  const ready = new Promise((resolve) => {
    link.onload = () => {
      loaded.add(name);
      resolve();
    };
    // Gone with the network: tried again the next time the page goes there.
    link.onerror = () => {
      sheets.delete(name);
      link.remove();
      resolve();
    };
  });
  // After scenery.css and the sheets that come before it in SHEETS, before the others.
  const rank = SHEETS.indexOf(name);
  const before = [...sheets].filter(([other]) => SHEETS.indexOf(other) < rank).sort(([a], [b]) => SHEETS.indexOf(a) - SHEETS.indexOf(b));
  (before.at(-1)?.[1].link ?? /** @type {HTMLLinkElement} */ (document.querySelector('link[href="/scenery.css"]'))).after(link);
  sheets.set(name, { link, ready });
  return ready;
}

// --- From one place to the next ---------------------------------------------------------------

/**
 * Shows the place `index`, once its sheet is there: drawn over the last one
 * behind a tube of light, or at once. A change asked for in the meantime
 * takes its turn.
 */
function show(index, sweep) {
  changes += 1;
  const mine = changes;
  place = index;
  const name = PLACES[index];
  if (loaded.has(name)) {
    draw(index, sweep);
    return;
  }
  let waited = false;
  const late = setTimeout(() => {
    waited = true;
    if (mine === changes) draw(index, sweep);
  }, LATE_MS);
  preparePlace(name).then(() => {
    clearTimeout(late);
    if (!waited && mine === changes) draw(index, sweep);
  });
}

/** Draws the place `index`, over the last one behind a tube of light, or at once. */
function draw(index, sweep) {
  // A browser that stepped aside stays there: only where the room is gets noted.
  if (aside && shown === aside) {
    place = index;
    return;
  }
  // A sweep still on its way ends at once.
  finish?.();
  // Without a sweep, as when the page opens, the sky, the sun and the city take
  // the hour of the place at once, rather than settling into it (scenery.css).
  scenery.classList.toggle('opening', !sweep);
  const from = shown;
  const to = aside ?? sets[index];
  const leftGrid = from === sets[0];
  // The tints of the two places: indoors they are swept as the sets are (scenery.css).
  const going = from && scenery.querySelector(`.tint.${from.dataset.set}`);
  const coming = scenery.querySelector(`.tint.${to.dataset.set}`);
  place = index;
  shown = to;
  to.classList.add('on');
  // The next place of the round, ready long before it comes.
  clearTimeout(nextSheet);
  nextSheet = setTimeout(() => preparePlace(PLACES[(index + 1) % PLACES.length]), NEXT_AFTER_MS);
  // A tint that is not drawn (`gone`, scenery.css) comes back at its opacity of 0, to fade in from there.
  if (coming?.classList.contains('gone')) {
    coming.classList.remove('gone');
    void getComputedStyle(coming).opacity;
  }
  // Once the old tint has faded out, only the one of this place is drawn.
  clearTimeout(fading);
  fading = setTimeout(() => {
    for (const tint of scenery.querySelectorAll(':scope > .tint')) tint.classList.toggle('gone', tint !== coming);
  }, TINT_MS);
  document.documentElement.dataset.place = to.dataset.set;
  // A place may keep a second hour for every other time round, <html data-late> (scenery.css).
  document.documentElement.toggleAttribute('data-late', lap % 2 === 1);
  // A place with a roof says so: the crowd and the effects have no sky to play in there.
  document.documentElement.toggleAttribute('data-indoor', Boolean(coming?.classList.contains('indoor')));
  // A place not shown is not drawn (scenery.css): the road's own moves start
  // again with it, and take the pace of the music from here.
  if (to === sets[0]) {
    startRoad();
    setPace();
  }
  finish = () => {
    clearTimeout(settling);
    finish = null;
    from?.classList.remove('on');
    to.classList.remove('enter');
    going?.classList.remove('going');
    coming?.classList.remove('coming');
    scenery.classList.remove('sweep');
    for (const edge of edges) edge.cancel();
    edges = [];
    // The road of the grid only runs while the grid is on screen.
    if (leftGrid) stopRoad();
  };
  if (!sweep || still || !from) {
    finish();
    // The place takes its style before the class goes, so that nothing moves.
    void scenery.offsetWidth;
    scenery.classList.remove('opening');
    return;
  }
  // `sweep` moves the edge between the two places, and the tube of light with it.
  void scenery.offsetWidth;
  to.classList.add('enter');
  going?.classList.add('going');
  coming?.classList.add('coming');
  scenery.classList.add('sweep');
  // The edge crosses the scene on every layer that reads it, each with its own copy of
  // the number, all on the same clock: -120px to 120px past the right (scenery.css).
  const ease = getComputedStyle(scenery).getPropertyValue('--ease').trim();
  edges = [...scenery.children].map((layer) =>
    layer.animate(
      { '--edge': ['-120px', 'calc(100% + 120px)'] },
      { duration: SWEEP_MS, easing: ease || 'ease-in-out', fill: 'both' },
    ),
  );
  settling = setTimeout(finish, SWEEP_MS);
}

/**
 * Follows the music: `uri` is the track that is playing, and `turn` how many
 * tracks the server has seen start. Each new track takes the room to the next
 * place; everyone on the same server is in the same one.
 *
 * `trip` is there once someone has taken the room somewhere with the map
 * (map.js): { stop, trips }, the count of places the room has been through,
 * the tracks and the trips together, and how many trips there were. A new
 * trip takes the page there at once, whatever plays; the tracks then count
 * from that place. Until someone uses the map, the page goes as it always did.
 * @param {string | null | undefined} uri
 * @param {number} [turn]
 * @param {{ stop: number, trips: number } | null} [trip]
 */
export function travel(uri, turn = 0, trip = null) {
  if (!scenery || pinned) return;
  const trips = trip?.trips ?? 0;
  const tripped = trips !== tripsSeen;
  const opening = tripsSeen === null;
  tripsSeen = trips;
  // A server that started again has forgotten its trips: the tracks alone lead, as before.
  if (tripped && trips) {
    if (uri) trackShown = uri;
    arrived = true;
    // `trips` is not 0 only when `trip` is there, here and below.
    go(/** @type {{ stop: number }} */ (trip).stop, !opening);
    return;
  }
  if (!uri || uri === trackShown) return;
  const first = trackShown === null && !arrived;
  trackShown = uri;
  const stop = trips ? /** @type {{ stop: number }} */ (trip).stop : turn;
  let next = stop % PLACES.length;
  lap = Math.floor(stop / PLACES.length);
  // A server that started again counts from zero: the place changes all the same.
  // Not after a trip: the first track the room hears there may well start there.
  if (!first && !trips && next === place) next = (next + 1) % PLACES.length;
  // The page opens where the room is; after that, each place is drawn over the last.
  if (next !== place) show(next, !first);
}

/** Takes the page to the place the room has reached after `stop` places, drawn over the last one or at once. */
function go(stop, sweep) {
  const next = stop % PLACES.length;
  const later = Math.floor(stop / PLACES.length) % 2 === 1;
  if (next === place && later === (lap % 2 === 1)) return;
  lap = Math.floor(stop / PLACES.length);
  show(next, sweep);
}

/**
 * Takes this browser, and no other, to `set`: a place that is none of PLACES,
 * built by whoever calls (the back room under the noodle counter, secret.js),
 * with its tint beside the others. It is drawn over the place on screen, and
 * stays while the room goes on from place to place. `null` brings the page
 * back to wherever the room is by then.
 */
export function stepAside(set, sweep = true) {
  if (!scenery || place === null || set === aside) return;
  // On the way back, `show` no longer finds the page aside: it draws the place of the room over the one left.
  aside = set;
  // What plays next is written on whatever it marks data-bill, as in every place.
  if (set) bill(signs);
  show(place, sweep);
}

/** The place this page shows, by its name in PLACES: where the room is, unless this browser chose one for itself. */
export function placeShown() {
  return place === null ? PLACES[0] : PLACES[place];
}

/**
 * Tells the scene whether music is playing: <html data-music="on|off">, for
 * scenery.css to let each place rest while the music is paused. The road of
 * the grid comes to a stop with it.
 */
export function setMusic(playing) {
  document.documentElement.dataset.music = playing ? 'on' : 'off';
  drive(playing);
}

/** Sets the scene up on the grid, where the page waits for the first track. */
export function setUpScenery() {
  scenery = document.getElementById('scenery');
  if (!scenery) return;
  sets = PLACES.map((name) => scenery.querySelector(`[data-set="${name}"]`));
  // The road, its mirror and the crossroads are in index.html.
  road = /** @type {HTMLElement} */ (scenery.querySelector('.roadside'));
  sheen = road.querySelector('.sheen');
  /** @type {Element} */ (road.querySelector('.mirror')).append(carLines());
  /** @type {Element} */ (scenery.querySelector('.cross')).innerHTML = crossStreet();
  // For a good look at one place: …/?place=street stays there whatever plays.
  const asked = /** @type {(string | null)[]} */ (PLACES).indexOf(new URLSearchParams(location.search).get('place'));
  pinned = asked >= 0;
  // …/?place=sea&late shows it at its second hour.
  if (new URLSearchParams(location.search).has('late')) lap = 1;
  // Until the sheet of the place has come, only the sky that every place shares is drawn.
  show(pinned ? asked : 0, false);
  if (HOME.includes(location.hostname)) offerNextPlace();
}

// On the computer that runs the page, a button draws the next place without
// waiting for the next track. It moves this browser only: the others follow the music.
const HOME = ['127.0.0.1', 'localhost', '[::1]'];

function offerNextPlace() {
  // At the end of the page's row of chips; scenery.css moves it into the margin where there is one.
  const button = (document.querySelector('.top .who') ?? document.body).appendChild(document.createElement('button'));
  button.type = 'button';
  button.className = 'chip next-place';
  button.textContent = 'Décor suivant';
  button.addEventListener('click', () => {
    if (place === PLACES.length - 1) lap += 1;
    show((place + 1) % PLACES.length, true);
  });
}
