// The place behind the page: the grid, a seafront, a street at night or a
// rooftop. A new one is drawn over the last each time a track starts, so the
// room travels with the music. index.html holds what each place is made of and
// scenery.css draws it; here are the change from one to the next, the road of
// the grid, and the street that runs away from the crossroads.

const PLACES = ['grid', 'sea', 'street', 'roof'];
// The time the tube of light takes to cross the screen: --sweep in scenery.css.
const SWEEP_MS = 1500;

const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
let scenery = null;
let sets = [];
let road = null;
let place = null; // where the page is, as an index in PLACES
let trackShown = null; // the track the place was chosen for
let settling = null;
let finish = null; // ends the sweep that is on its way, when there is one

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
// The car stays where it is and the roadside comes to you at the pace of the
// grid, one stretch after another: palm trees, a tunnel of neon gates, then
// billboards that say what the queue holds.

const GRID_SPEED = 40; // px of sheet per second: the lines of the grid, 64px apart, pass every 1.6s
const STRETCH_MS = 16_000;
// Things appear a little past the far edge of the sheet, behind the haze.
const FAR = 1090;
const PALM = '<svg class="rpalm" viewBox="118 56 102 126"><use class="glow" href="#palm"/><use class="trunk" href="#palm"/></svg>';
const SPIKE = '<svg class="spike" viewBox="0 0 34 150"><path d="M17 3 31 148H3zM17 3v145"/></svg>';
const PYRAMID = '<svg class="pyramid" viewBox="0 0 120 90"><path d="M4 86 60 5l56 81zM60 5l18 81"/></svg>';
const GATES = ['#ff4fa3', '#3df0e0', '#ffe066'];

let signs = [['File vide', 'Demande un titre']];
let signsShown = 0;
let trip = 0; // goes up each time the road stops: what was on its way then is forgotten

function write(board) {
  const [label, words] = signs[board.dataset.turn % signs.length];
  board.querySelector('small').textContent = label;
  board.querySelector('b').textContent = words;
}

/** What the billboards of the grid say, in turn: [[label, words]]. Those on the road change too. */
export function announce(lines) {
  if (!lines.length || JSON.stringify(lines) === JSON.stringify(signs)) return;
  signs = lines;
  road?.querySelectorAll('.board').forEach(write);
}

function billboard() {
  const board = document.createElement('div');
  board.className = 'board';
  board.dataset.turn = signsShown++;
  const face = board.appendChild(document.createElement('div'));
  face.append(document.createElement('small'), document.createElement('b'));
  write(board);
  return board;
}

function drawn(markup) {
  const holder = document.createElement('template');
  holder.innerHTML = markup;
  return holder.content.firstElementChild;
}

// What each row of the roadside holds on each of the three stretches:
// [the thing, its distance from the middle of the road], or nothing.
const ROWS = {
  near: [
    () => [drawn(PALM), 235],
    (side) => [drawn(`<div class="post${side > 0 ? ' flip' : ''}"></div>`), 196],
    (side, n) => ((n + (side > 0)) % 2 ? [drawn(PALM), 235] : [billboard(), 345]),
  ],
  far: [() => [drawn(SPIKE), 640], () => null, () => [drawn(PYRAMID), 620]],
  middle: [() => null, (side, n) => [drawn(`<div class="gate" style="--c: ${GATES[n % GATES.length]}"></div>`), 0], () => null],
};

/**
 * Brings one thing of `row` from the horizon to behind you, then the next one.
 * `loop` is how far it travels, in px of sheet, and `phase` how much of the
 * way the first one has already done.
 */
function ride(row, side, n, loop, phase = 0) {
  const mine = trip;
  const duration = (loop / GRID_SPEED) * 1000;
  const born = document.timeline.currentTime - phase * duration;
  const stretch = ((Math.floor(born / STRETCH_MS) % 3) + 3) % 3;
  const made = ROWS[row][stretch](side, n);
  const next = () => mine === trip && ride(row, side, n, loop);
  if (!made) {
    if (!still) setTimeout(next, (1 - phase) * duration);
    return;
  }
  const [thing, away] = made;
  road.append(thing);
  const frames = [];
  for (let i = 0; i <= 64; i += 1) {
    const d = FAR - (loop * i) / 64;
    const [x, y] = onFloor(side * away, d);
    frames.push({
      transform: `translate(${x.toFixed(1)}px, ${(-y).toFixed(1)}px) scale(${scaleAt(d).toFixed(3)})`,
      opacity: Math.min(1, (FAR - d) / 110),
      zIndex: Math.round(scaleAt(d) * 100),
    });
  }
  const run = thing.animate(frames, { duration, iterations: 1 - phase, iterationStart: phase });
  // For those who asked for less motion, the roadside stands still.
  if (still) run.pause();
  else {
    run.onfinish = () => {
      thing.remove();
      next();
    };
  }
}

function startRoad() {
  for (let n = 0; n < 5; n += 1) {
    for (const side of [-1, 1]) {
      ride('near', side, n, 1280, n / 5);
      ride('far', side, n, 1280, (n + 0.5) / 5);
    }
  }
  for (let n = 0; n < 3; n += 1) ride('middle', 1, n, 1344, n / 3);
}

function stopRoad() {
  trip += 1;
  for (const thing of [...road.children]) {
    if (!thing.classList.contains('racer')) thing.remove();
  }
}

// --- The crossroads of the street -----------------------------------------------------------
// The buildings stand 420px up the sheet. Past them the street runs on, beyond
// the far edge of the sheet: this draws that part, and the side of the two
// corner buildings, which are 122px tall on screen.

function crossStreet() {
  const FRONT = 420;
  const END = 2400;
  const WALL = 180; // from the middle of the street to the buildings
  const KERB = 130; // and to the edge of the road
  const SHEET = 1040;
  const TALL = 122 / scaleAt(FRONT);
  const points = (list) => list.map(([x, y]) => `${x.toFixed(1)},${(-y).toFixed(1)}`).join(' ');
  const onWall = (side, d, height) => onFloor(side * WALL, d, TALL * height);
  const pane = (side, [d1, d2], [low, high], paint) =>
    `<polygon class="${paint}" points="${points([onWall(side, d1, low), onWall(side, d1, high), onWall(side, d2, high), onWall(side, d2, low)])}"/>`;

  // The sheet ends at SHEET: the road is drawn from a little before, so that no gap shows.
  const from = SHEET - 8;
  let drawing =
    `<polygon class="road" points="${points([onFloor(-KERB, from), onFloor(KERB, from), onFloor(KERB, END), onFloor(-KERB, END)])}"/>` +
    `<path class="dashes" d="M0 ${(-onFloor(0, SHEET)[1]).toFixed(1)}V${(-onFloor(0, END)[1]).toFixed(1)}"/>`;
  for (const [side, glow] of [[-1, 'pink'], [1, 'cyan']]) {
    drawing +=
      `<polygon class="walk" points="${points([onFloor(side * WALL, from), onFloor(side * KERB, from), onFloor(side * KERB, END), onFloor(side * WALL, END)])}"/>` +
      `<polygon class="wall" points="${points([onWall(side, FRONT, 0), onWall(side, FRONT, 1), onWall(side, END, 1), onWall(side, END, 0)])}"/>`;
    // Two floors of windows, some lit, over a shop window and a door.
    [[455, 520], [575, 660], [730, 840], [930, 1080], [1210, 1420], [1600, 1900]].forEach((span, i) => {
      [[0.46, 0.62], [0.72, 0.88]].forEach((floor, row) => {
        drawing += pane(side, span, floor, (i + row + (side > 0)) % 3 ? 'lit' : 'dark');
      });
    });
    drawing +=
      pane(side, [470, 760], [0.04, 0.28], glow) +
      pane(side, [860, 960], [0, 0.28], 'dark') +
      `<polyline class="tube ${glow}" points="${points([onWall(side, FRONT, 0.36), onWall(side, END, 0.36)])}"/>`;
  }
  return drawing;
}

// --- From one place to the next ---------------------------------------------------------------

/** Shows the place `index`: drawn over the last one behind a tube of light, or at once. */
function show(index, sweep) {
  // A sweep still on its way ends at once.
  finish?.();
  const from = place === null ? null : sets[place];
  const to = sets[index];
  const leftGrid = place !== null && PLACES[place] === 'grid';
  place = index;
  to.classList.add('on');
  document.documentElement.dataset.place = PLACES[index];
  if (PLACES[index] === 'grid') startRoad();
  finish = () => {
    clearTimeout(settling);
    finish = null;
    from?.classList.remove('on');
    to.classList.remove('enter');
    // The road of the grid only runs while the grid is on screen.
    if (leftGrid) stopRoad();
  };
  if (!sweep || still || !from) {
    finish();
    return;
  }
  const beam = scenery.querySelector('.beam');
  beam.classList.remove('run');
  void beam.offsetWidth;
  to.classList.add('enter');
  beam.classList.add('run');
  settling = setTimeout(finish, SWEEP_MS);
}

/**
 * Follows the music: `uri` is the track that is playing, and `turn` how many
 * tracks the server has seen start. Each new track takes the room to the next
 * place; everyone on the same server is in the same one.
 */
export function travel(uri, turn = 0) {
  if (!scenery || !uri || uri === trackShown) return;
  const first = trackShown === null;
  trackShown = uri;
  let next = turn % PLACES.length;
  // A server that started again counts from zero: the place changes all the same.
  if (!first && next === place) next = (next + 1) % PLACES.length;
  // The page opens where the room is; after that, each place is drawn over the last.
  if (next !== place) show(next, !first);
}

/** Sets the scene up on the grid, where the page waits for the first track. */
export function setUpScenery() {
  scenery = document.getElementById('scenery');
  if (!scenery) return;
  sets = PLACES.map((name) => scenery.querySelector(`[data-set="${name}"]`));
  road = scenery.querySelector('.roadside');
  scenery.querySelector('.cross').innerHTML = crossStreet();
  show(0, false);
}
