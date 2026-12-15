// The back room under the noodle counter: a cellar two levels down, where a
// dealer keeps a blackjack table. It is one more place of the scenery, in none
// of its lists: built here and drawn by secret.css, both fetched by the browser
// that the cook let down (secret.js), and by no other. The room upstairs goes
// on meanwhile; « Remonter » brings the page back to wherever it is by then.
//
// The table is dealt by the server, which keeps the chips (api/secret-table.js):
// the page shows what it answers, and decides nothing but the bet it puts
// forward. The table is one for everyone down here: the same dealer and the
// same round, each player their own hand at their own place around the cloth
// (ui/secret/table/). Beside the table, the counter (secret-shop.js), where the
// chips buy things to wear. In the room itself, two more things answer a press:
// the old wheel on the wall, which comes down to the cloth, and the arcade
// cabinet by the vault (secret-arcade.js). The games written in Svelte are
// opened through ui/secret.js (ui/secret/), fetched with this file.

import { lookKey, portrait } from './avatars.js';
import { stepAside } from './scenery.js';
import { arcadeOpen, closeArcade, openArcade } from './secret-arcade.js';
import { closeShop, dropShop, openShop, shopOpen } from './secret-shop.js';
import {
  arrive,
  chipsFrom,
  closeGame,
  closeTable,
  depart,
  gameOpen,
  heldChips,
  openGame,
  showChips,
  showTable,
  sitDown,
  tableOpen,
  warm,
} from './ui/secret.js';

// As long as the sweep of scenery.js from one place to the next.
const SWEEP_MS = 1700;

const TINT = '<div class="sky tint secret indoor"><i class="den-fan"><i></i></i></div>';
const SET = `<div class="set" data-set="secret">
  <div class="ground den-floor"><div class="sheet far"><div class="tilted den-slabs"></div></div><div class="sheet"><div class="tilted den-slabs"></div></div><div class="den-pools"></div></div>
  <div class="den-wall"></div>
  <div class="den-crates"></div>
  <div class="den-stairs"><i></i><i></i><i></i></div>
  <div class="den-tube" data-bill><small>File vide</small><b>Demande un titre</b></div>
  <div class="den-bar"><i></i><i></i><i></i><i></i></div>
  <b class="den-neon">酒</b>
  <div class="den-vault"><i></i><u></u></div>
  <div class="den-door"><i></i><u></u></div>
  <div class="den-watch"><i></i></div>
  <div class="den-lockers"></div>
  <div class="den-heavy"></div>
  <div class="den-bucket"><i></i></div>
  <div class="den-arcade"><i></i></div>
  <div class="den-rat"></div>
  <div class="den-wheel"></div>
  <div class="den-dealer"><i></i></div>
  <div class="den-felt"></div>
  <div class="den-cone"></div>
  <div class="den-regular"></div>
  <div class="den-seat"></div>
  <div class="den-lamp"></div>
  <div class="den-smoke"><i></i><i></i><i></i></div>
</div>`;

let inside = false;
let sheet = null; // the stylesheet of the room, once it is loaded
let tint = null;
let set = null;
let hud = null;
let clearing = 0; // the wait before the room is taken out of the page, once left
let onLeft = null;

let api = null; // the page's way to the server (app.js)
let opening = false; // the table is on its way to the page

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

/** "1 000": a count of chips as the page writes its numbers. */
const count = (chips) => chips.toLocaleString('fr-FR');

// --- The way in, and the way back up ------------------------------------------------

function styled() {
  sheet ??= new Promise((done, failed) => {
    const link = el('link');
    link.rel = 'stylesheet';
    link.href = '/secret.css';
    link.addEventListener('load', done);
    link.addEventListener('error', () => {
      link.remove();
      sheet = null;
      failed(new Error('secret.css did not load'));
    });
    document.head.append(link);
  });
  return sheet;
}

/** Puts the room among the places of the scenery: its ceiling with their skies, its set with theirs. */
function build() {
  const scenery = document.getElementById('scenery');
  const draft = document.createElement('template');
  draft.innerHTML = TINT + SET;
  [tint, set] = draft.content.children;
  scenery.querySelector('.moon').before(tint);
  scenery.querySelector('.beam').before(set);
}

/**
 * Takes this browser down to the back room: drawn over the place on screen
 * behind the tube of light when `sweep`, at once otherwise. `api` is the
 * page's way to the server (app.js); `left` is called when it goes back up.
 */
export async function enter({ sweep = true, api: server, left } = {}) {
  if (inside) return;
  inside = true;
  onLeft = left;
  api = server;
  try {
    await styled();
  } catch (err) {
    inside = false;
    throw err;
  }
  clearTimeout(clearing);
  // The files of the games come now, as their code did: each opens at once when pressed.
  warm({ portrait, lookKey });
  if (!set) build();
  stepAside(set, sweep);

  // Three chips over the floor: the table, the counter, and the stairs.
  hud = el('div', 'den-hud');
  const sit = hud.appendChild(button('chip den-sit', '♠ La table · ', toggleTable));
  sit.setAttribute('aria-expanded', 'false');
  sit.setAttribute('aria-label', 'La table de blackjack');
  sit.append(el('b', '', heldChips() === null ? '…' : count(heldChips())));
  const shop = hud.appendChild(button('chip den-shop-chip', '◆ Comptoir', toggleShop));
  shop.setAttribute('aria-expanded', 'false');
  shop.setAttribute('aria-label', 'Le comptoir');
  hud.append(button('chip den-up', '↑ Remonter', leave));
  (document.getElementById('crowd') ?? document.body.lastElementChild).before(hud);
  addProps();
  arrive({ api, chips: showHeld, flick });
  // The chips on the button are the server's, from the first look.
  sitDown().then(() => showChips(), () => {});
  sayBelow();
}

/** Back up to wherever the room is by now: « Remonter », or the map (secret.js). */
export function leave() {
  if (!inside) return;
  inside = false;
  // A hand left in the middle stands: the others at the table do not wait for it.
  depart();
  closeGame('table');
  dropShop();
  closeGame('wheel');
  closeArcade();
  removeProps();
  hud.remove();
  hud = null;
  clearTimeout(saying);
  tell(false);
  stepAside(null);
  // Once the place upstairs is drawn over it, the room leaves the page.
  clearing = setTimeout(() => {
    tint.remove();
    set.remove();
    tint = null;
    set = null;
  }, SWEEP_MS + 200);
  onLeft?.();
}

// --- Who is down here --------------------------------------------------------------------
// The back room is a room apart: the people drawn at the foot of the page are
// those who are down here, and upstairs does not see them. The server is told
// on the way down, every SAY_MS while the page stays, and on the way back up
// (api/secret.js): it sends the people accordingly.

const SAY_MS = 20_000;
// Sooner when the server did not take it: the page had not been seen yet, or the network dropped.
const SAY_AGAIN_MS = 3_000;
let saying = null;

function tell(below) {
  return api('/api/secret', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ below }) }).catch(() => null);
}

/** Says « I am down here », now and for as long as the page stays. */
async function sayBelow() {
  clearTimeout(saying);
  if (!inside) return;
  const told = await tell(true);
  if (inside) saying = setTimeout(sayBelow, told?.below ? SAY_MS : SAY_AGAIN_MS);
}

// --- The table ----------------------------------------------------------------------------
// Drawn and played by ui/secret/table/: the room opens it from its chip, and
// shows on that chip the count of chips the server gives.

/** The count of chips on the chip of the table: the server's. */
function showHeld(chips) {
  hud?.querySelector('.den-sit b').replaceChildren(count(chips));
}

/** The dealer in the room flicks his cards too (secret.css). */
function flick() {
  set?.classList.add('dealing');
  setTimeout(() => set?.classList.remove('dealing'), 1400);
}

/** Sits down at the table, or gets up: a hand left in play stands. */
async function toggleTable() {
  if (!inside || opening) return;
  const sit = hud.querySelector('.den-sit');
  if (shopOpen()) foldShop(false);
  closeProps();
  if (tableOpen()) {
    closeTable();
    sit.setAttribute('aria-expanded', 'false');
    sit.focus();
    return;
  }
  const built = !gameOpen('table');
  if (built) {
    opening = true;
    try {
      await openGame('table', hud, { fold: toggleTable });
    } finally {
      opening = false;
    }
    if (!inside) return;
  }
  showTable(built);
  sit.setAttribute('aria-expanded', 'true');
}

// --- The counter, beside the table --------------------------------------------------------

/** Closes the counter; `focus` puts the keyboard back on its chip. */
function foldShop(focus = true) {
  const chip = hud?.querySelector('.den-shop-chip');
  closeShop();
  chip?.setAttribute('aria-expanded', 'false');
  if (focus) chip?.focus();
}

/** The chips the counter has from the server: the table and its chip show them too. */
const chipsFromShop = (chips) => chipsFrom(chips);

/** Goes to the counter, the table left as it is; or comes away from it. */
function toggleShop() {
  if (!inside) return;
  if (shopOpen()) {
    foldShop();
    return;
  }
  foldTable();
  closeProps();
  hud.querySelector('.den-shop-chip').setAttribute('aria-expanded', 'true');
  openShop({ api, before: hud, chips: chipsFromShop, fold: () => foldShop() }).catch(() => {});
}

/** Closes the table, if it is open: its seat is let go. */
function foldTable() {
  if (!tableOpen()) return;
  closeTable();
  hud.querySelector('.den-sit').setAttribute('aria-expanded', 'false');
}

// --- The wheel on the wall, and the cabinet by the vault -----------------------------------
// Two things of the drawing that answer a press, laid over it as the spots of
// spots.js are: one box under the page for the pointer, one after it for the
// keyboard. They are in the page only while this browser is down here.

const PROPS = [
  { id: 'den-wheel', label: 'La vieille roue au mur', open: toggleRoulette },
  { id: 'den-arcade', label: 'La borne d’arcade', open: toggleArcade },
];
let props = [];

function addProps() {
  removeProps();
  const pads = document.getElementById('spots');
  const keys = document.getElementById('spot-keys');
  for (const { id, label, open } of PROPS) {
    for (const [holder, forKeys] of [[pads, false], [keys, true]]) {
      if (!holder) continue;
      const node = el('button', 'scene-spot');
      node.type = 'button';
      node.dataset.spot = id;
      node.dataset.place = 'secret';
      if (forKeys) {
        node.setAttribute('aria-label', label);
      } else {
        node.tabIndex = -1;
        node.setAttribute('aria-hidden', 'true');
        node.append(el('i'));
      }
      node.addEventListener('click', open);
      holder.append(node);
      props.push(node);
    }
  }
}

function removeProps() {
  for (const node of props) node.remove();
  props = [];
}

/** Closes the wheel and the cabinet. */
function closeProps() {
  closeGame('wheel');
  closeArcade();
}

/** Brings the wheel down to the cloth, the table and the counter put away; or puts it back. */
function toggleRoulette() {
  if (!inside) return;
  if (gameOpen('wheel')) return closeGame('wheel');
  foldTable();
  if (shopOpen()) foldShop(false);
  closeArcade();
  openGame('wheel', hud, { api, chips: chipsFromShop }).catch(() => {});
}

/** Opens the cabinet, everything else put away; or closes it. */
function toggleArcade() {
  if (!inside) return;
  if (arcadeOpen()) return closeArcade();
  foldTable();
  if (shopOpen()) foldShop(false);
  closeGame('wheel');
  openArcade({ before: hud });
}
