// The wheel of the back room, brought down from the wall to the cloth:
// secret-room.js opens it when the old wheel by the dealer is pressed; this
// module builds it, and secret.css draws it. The server spins it
// (api/secret-roulette.js): this page lays the chips on the cloth, sends them,
// and shows the ball run round and fall into the pocket the server chose.
// The rules are those of roulette.js.

import { colorOf, covers, MAX_TOTAL, MIN_STAKE, payoutOf, totalOf, WHEEL } from './roulette.js';

const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const SPIN_MS = 5200;
const CHIPS = [10, 50, 100, 500];

const LINES = {
  welcome: 'La vieille roue. Elle tourne encore, et elle ne triche pas.',
  bets: 'Faites vos jeux.',
  empty: 'Pose d’abord un jeton sur le tapis.',
  capped: `Pas plus de ${MAX_TOTAL.toLocaleString('fr-FR')} sur le tapis à la fois.`,
  spinning: 'Rien ne va plus.',
  offline: 'La ligne est coupée là-haut. Réessaie dans un instant.',
  lost: 'Je n’ai pas compris. Réessaie.',
};

const NAMES = {
  red: 'Rouge',
  black: 'Noir',
  even: 'Pair',
  odd: 'Impair',
  low: '1 à 18',
  high: '19 à 36',
  'dozen:1': '1re douzaine',
  'dozen:2': '2e douzaine',
  'dozen:3': '3e douzaine',
  'column:1': '1re colonne',
  'column:2': '2e colonne',
  'column:3': '3e colonne',
};
const nameOf = (on) => NAMES[on] ?? `le ${on.slice(2)}`;
const COLOR_NAMES = { red: 'rouge', black: 'noir', green: 'vert' };

let api = null;
let panel = null;
let told = null; // what secret-room.js does with the chips the server gives
let onClosed = null; // what secret-room.js does when the wheel is closed from its own button
let chips = null;
let chip = CHIPS[0];
let bets = new Map(); // on -> amount, the chips on the cloth
let lastBets = [];
let busy = false;
let wheelAngle = 0; // where the wheel stands, in degrees, clockwise
let ballAngle = 0; // where the ball stands round the wheel, in degrees
let frame = 0;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(className, text, onClick) {
  const node = el('button', className, text);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}

const count = (n) => n.toLocaleString('fr-FR');
const part = (name) => panel.querySelector(`.rl-${name}`);

function say(line) {
  part('line').textContent = LINES[line] ?? line;
}

function showChips(value = chips) {
  if (value === null) return;
  chips = value;
  part('chips').lastChild.textContent = count(value);
  told?.(value);
}

// --- The wheel -------------------------------------------------------------------------------

const SVG = 'http://www.w3.org/2000/svg';
const R = 100; // the wheel, in the units of its drawing
const SLICE = 360 / WHEEL.length;

const at = (deg, r) => {
  const rad = ((deg - 90) * Math.PI) / 180;
  return [R + r * Math.cos(rad), R + r * Math.sin(rad)];
};

function svg(tag, attrs) {
  const node = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  return node;
}

/** The wheel, drawn once: its bowl, its pockets with their numbers, and the ball. */
function drawWheel() {
  const box = svg('svg', { viewBox: `0 0 ${R * 2} ${R * 2}`, class: 'rl-wheel', role: 'img', 'aria-label': 'La roue' });
  box.append(svg('circle', { cx: R, cy: R, r: R - 1, class: 'rl-rim' }), svg('circle', { cx: R, cy: R, r: R - 9, class: 'rl-track' }));
  const turning = box.appendChild(svg('g', { class: 'rl-turning' }));
  WHEEL.forEach((n, i) => {
    const [a0, a1] = [(i - 0.5) * SLICE, (i + 0.5) * SLICE];
    const [x0, y0] = at(a0, 78);
    const [x1, y1] = at(a1, 78);
    const [x2, y2] = at(a1, 52);
    const [x3, y3] = at(a0, 52);
    turning.append(svg('path', { d: `M${x0} ${y0}A78 78 0 0 1 ${x1} ${y1}L${x2} ${y2}A52 52 0 0 0 ${x3} ${y3}z`, class: `rl-pocket ${colorOf(n)}` }));
    const [tx, ty] = at(i * SLICE, 70);
    const label = svg('text', { x: tx, y: ty, transform: `rotate(${i * SLICE} ${tx} ${ty})`, class: 'rl-number' });
    label.textContent = n;
    turning.append(label);
  });
  turning.append(
    svg('circle', { cx: R, cy: R, r: 52, class: 'rl-cone' }),
    svg('circle', { cx: R, cy: R, r: 14, class: 'rl-hub' }),
    svg('path', { d: `M${R} ${R - 30}V${R + 30}M${R - 30} ${R}H${R + 30}`, class: 'rl-spokes' }),
  );
  box.append(svg('circle', { cx: R, cy: R - 88, r: 4.2, class: 'rl-ball' }));
  return box;
}

/** Puts the wheel at `wheelDeg` and the ball at `ballDeg` round it, `ballR` from the middle. */
function place(wheelDeg, ballDeg, ballR) {
  part('wheel').querySelector('.rl-turning').setAttribute('transform', `rotate(${wheelDeg} ${R} ${R})`);
  const [x, y] = at(ballDeg, ballR);
  const ball = part('wheel').querySelector('.rl-ball');
  ball.setAttribute('cx', x.toFixed(2));
  ball.setAttribute('cy', y.toFixed(2));
}

const easeOut = (t) => 1 - (1 - t) ** 3;

/**
 * The ball run: the wheel turns one way, the ball the other along the rim,
 * slows, drops off the rim, bounces over a pocket or two and settles in
 * `pocket`, where it turns with the wheel till they stop together.
 */
function run(pocket) {
  cancelAnimationFrame(frame);
  const wheelFrom = wheelAngle;
  const wheelTo = wheelFrom + 360 * 2 + Math.random() * 360;
  const target = wheelTo + pocket * SLICE; // where the pocket is once the wheel stops
  const ballFrom = ballAngle;
  // The ball runs the other way, five turns and what it takes to reach the pocket.
  const ballTo = ballFrom - 360 * 5 - (((ballFrom - target) % 360) + 360) % 360;
  if (still) {
    wheelAngle = wheelTo % 360;
    ballAngle = ballTo % 360;
    place(wheelAngle, ballAngle, 63);
    return Promise.resolve();
  }
  return new Promise((done) => {
    const start = performance.now();
    const step = (now) => {
      if (!panel) return done();
      const t = Math.min(1, (now - start) / SPIN_MS);
      const w = wheelFrom + (wheelTo - wheelFrom) * easeOut(t);
      // The ball runs faster at first, and catches the wheel at the end.
      const b = ballFrom + (ballTo - ballFrom) * (1 - (1 - t) ** 4);
      // On the rim till 60%, then down into the pockets with a bounce or two.
      const drop = Math.max(0, (t - 0.6) / 0.4);
      const bounce = drop > 0 ? Math.abs(Math.sin(drop * Math.PI * 3)) * (1 - drop) * 9 : 0;
      const r = 88 - (88 - 63) * Math.min(1, drop * 1.6) + bounce;
      place(w, b, r);
      if (t < 1) {
        frame = requestAnimationFrame(step);
      } else {
        wheelAngle = wheelTo % 360;
        ballAngle = ballTo % 360;
        done();
      }
    };
    frame = requestAnimationFrame(step);
  });
}

// --- The cloth -------------------------------------------------------------------------------

/** A box of the cloth, that takes a chip of the chosen value when pressed. */
function spot(on, text, className = '') {
  const node = button(`rl-spot ${className}`.trim(), '', () => lay(on));
  node.dataset.on = on;
  node.append(el('span', 'rl-label', text), el('b', 'rl-stake'));
  node.setAttribute('aria-label', `Miser sur ${nameOf(on)}, payé ${payoutOf(on)} pour 1`);
  return node;
}

function drawCloth() {
  const cloth = el('div', 'rl-cloth');
  cloth.append(spot('n:0', '0', 'green zero'));
  const grid = cloth.appendChild(el('div', 'rl-grid'));
  // Three rows, the top one the third column: the cloth as a croupier faces it.
  for (let row = 3; row >= 1; row -= 1) {
    for (let col = 0; col < 12; col += 1) {
      const n = col * 3 + row;
      grid.append(spot(`n:${n}`, String(n), colorOf(n)));
    }
  }
  const columns = cloth.appendChild(el('div', 'rl-columns'));
  for (let c = 3; c >= 1; c -= 1) columns.append(spot(`column:${c}`, '2:1', 'outside'));
  const dozens = cloth.appendChild(el('div', 'rl-dozens'));
  for (let d = 1; d <= 3; d += 1) dozens.append(spot(`dozen:${d}`, `${d === 1 ? '1re' : `${d}e`} 12`, 'outside'));
  const evens = cloth.appendChild(el('div', 'rl-evens'));
  evens.append(
    spot('low', '1-18', 'outside'),
    spot('even', 'Pair', 'outside'),
    spot('red', '◆', 'outside red'),
    spot('black', '◆', 'outside black'),
    spot('odd', 'Impair', 'outside'),
    spot('high', '19-36', 'outside'),
  );
  return cloth;
}

function showBets() {
  for (const node of panel.querySelectorAll('.rl-spot')) {
    const amount = bets.get(node.dataset.on) ?? 0;
    node.querySelector('.rl-stake').textContent = amount ? count(amount) : '';
    node.classList.toggle('staked', amount > 0);
  }
  const total = totalOf([...bets].map(([on, amount]) => ({ on, amount })));
  part('total').textContent = total ? `${count(total)} sur le tapis` : '';
  part('spin').disabled = busy || total === 0;
  part('clear').disabled = busy || total === 0;
  part('again').disabled = busy || lastBets.length === 0;
}

function lay(on) {
  if (busy) return;
  const total = [...bets.values()].reduce((sum, amount) => sum + amount, 0);
  if (total + chip > MAX_TOTAL) return say('capped');
  if (chips !== null && total + chip > chips) return say(`Il te reste ${count(chips)} jetons, pas de quoi poser ça.`);
  bets.set(on, (bets.get(on) ?? 0) + chip);
  for (const node of panel.querySelectorAll('.rl-spot.won')) node.classList.remove('won');
  showBets();
}

function clearBets() {
  if (busy) return;
  bets = new Map();
  showBets();
  say('bets');
}

function sameAgain() {
  if (busy || !lastBets.length) return;
  bets = new Map(lastBets.map(({ on, amount }) => [on, amount]));
  showBets();
}

/** The line for a spin that is over: where the ball stopped, and what came back. */
function resultLine({ number, color, staked, back, won }) {
  const where = number === 0 ? 'Zéro, vert.' : `${number}, ${COLOR_NAMES[color]}.`;
  if (!back) return `${where} La maison ramasse ${count(staked)}.`;
  const best = won.reduce((a, b) => (b.back > a.back ? b : a));
  const net = back - staked;
  if (net > 0) return `${where} Gagné sur ${nameOf(best.on)} : +${count(net)}. Pas un mot là-haut.`;
  if (net === 0) return `${where} Tu rentres dans tes frais.`;
  return `${where} ${count(back)} reviennent, mais tu en laisses ${count(-net)}.`;
}

async function spinNow() {
  if (busy || !bets.size) return say('empty');
  busy = true;
  showBets();
  const sent = [...bets].map(([on, amount]) => ({ on, amount }));
  say('spinning');
  panel.classList.add('spinning');
  let answer;
  try {
    answer = await api('/api/secret-roulette', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ bets: sent }) });
  } catch (err) {
    busy = false;
    panel?.classList.remove('spinning');
    if (!panel) return;
    say(err.code === 'network' ? LINES.offline : (err.data?.message ?? LINES.lost));
    if (Number.isSafeInteger(err.data?.chips)) showChips(err.data.chips);
    showBets();
    return;
  }
  const { spin } = answer;
  // The rest of the room learns the count at once; this panel shows it once the ball stops.
  told?.(spin.chips);
  if (!panel) return;
  part('chips').lastChild.textContent = count(spin.chips - spin.back);
  await run(spin.pocket);
  if (!panel) return;
  panel.classList.remove('spinning');
  lastBets = sent;
  bets = new Map();
  busy = false;
  showChips(spin.chips);
  part('result').textContent = String(spin.number);
  part('result').className = `rl-result ${spin.color}`;
  const history = part('history');
  const mark = el('span', `rl-past ${spin.color}`, String(spin.number));
  history.prepend(mark);
  while (history.children.length > 12) history.lastChild.remove();
  showBets();
  for (const node of panel.querySelectorAll('.rl-spot')) node.classList.toggle('won', covers(node.dataset.on, spin.number));
  say(resultLine(spin));
}

// --- Opening and closing ---------------------------------------------------------------------

function build(before) {
  panel = el('dialog', 'den-roulette');
  panel.setAttribute('aria-label', 'La roulette');
  const head = panel.appendChild(el('div', 'bj-head'));
  head.append(el('p', 'eyebrow', 'La roulette'));
  const purse = head.appendChild(el('p', 'bj-chips rl-chips', 'Jetons '));
  purse.append(el('b', '', chips === null ? '…' : count(chips)));
  const fold = head.appendChild(button('bj-fold', '✕', () => {
    closeRoulette();
    onClosed?.();
  }));
  fold.setAttribute('aria-label', 'Fermer la roulette');

  const stage = panel.appendChild(el('div', 'rl-stage'));
  stage.append(drawWheel());
  const side = stage.appendChild(el('div', 'rl-side'));
  side.append(el('span', 'rl-result', '–'));
  side.append(el('div', 'rl-history'));
  const line = side.appendChild(el('p', 'rl-line'));
  line.setAttribute('role', 'status');

  panel.append(drawCloth());

  const controls = panel.appendChild(el('div', 'rl-controls'));
  const pick = controls.appendChild(el('div', 'rl-pick'));
  pick.setAttribute('role', 'radiogroup');
  pick.setAttribute('aria-label', 'Valeur du jeton');
  for (const value of CHIPS) {
    const one = pick.appendChild(button('rl-chip', String(value), () => {
      chip = value;
      for (const other of pick.children) other.setAttribute('aria-checked', String(other === one));
    }));
    one.setAttribute('role', 'radio');
    one.setAttribute('aria-checked', String(value === chip));
  }
  controls.append(el('span', 'rl-total'));
  const actions = controls.appendChild(el('div', 'rl-actions'));
  actions.append(
    button('ghost rl-clear', 'Effacer', clearBets),
    button('ghost rl-again', 'Même mise', sameAgain),
    button('button rl-spin', 'Lancer la bille', spinNow),
  );
  before.before(panel);
  place(wheelAngle, ballAngle, 88);
}

/** Whether the wheel is open. */
export const rouletteOpen = () => Boolean(panel?.open);

/**
 * Opens the wheel just before `before` (the chips over the floor). `api` is
 * the page's way to the server; `chips` is told the count of chips each time
 * the server gives one, for the table and its chip to show it too;
 * `closed` when it is closed from its own button.
 */
export async function openRoulette({ api: server, before, chips: onChips, closed }) {
  api = server;
  told = onChips;
  onClosed = closed;
  if (!panel) build(before);
  panel.show();
  say('welcome');
  showBets();
  try {
    const { chips: now } = await api('/api/secret-roulette');
    if (panel) showChips(now);
  } catch (err) {
    if (panel) say(err.code === 'network' ? LINES.offline : (err.data?.message ?? LINES.lost));
  }
}

/** Closes the wheel; a spin on its way still pays, on the server. */
export function closeRoulette() {
  cancelAnimationFrame(frame);
  panel?.close();
  panel?.remove();
  panel = null;
  busy = false;
  bets = new Map();
}
