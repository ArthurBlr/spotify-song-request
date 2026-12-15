// The back room under the noodle counter: a cellar two levels down, where a
// dealer keeps a blackjack table. It is one more place of the scenery, in none
// of its lists: built here and drawn by secret.css, both fetched by the browser
// that the cook let down (secret.js), and by no other. The room upstairs goes
// on meanwhile; « Remonter » brings the page back to wherever it is by then.
//
// The table is dealt by the server, which keeps the chips (api/secret-table.js):
// this page shows what it answers, and decides nothing but the bet it puts
// forward. blackjack.js gives the totals it writes; here are the cards, the
// dealer and his lines. The table is one for everyone down here: the same
// dealer and the same round, each player their own hand at their own place
// around the cloth. Beside the table, the counter (secret-shop.js), where the
// chips buy things to wear. In the room itself, two more things answer a press:
// the old wheel on the wall, which comes down to the cloth, and the arcade
// cabinet by the vault (secret-arcade.js). The games written in Svelte are
// opened through ui/secret.js (ui/secret/), fetched with this file.

import { portrait } from './avatars.js';
import * as bj from './blackjack.js';
import { stepAside } from './scenery.js';
import { arcadeOpen, closeArcade, openArcade } from './secret-arcade.js';
import { closeShop, dropShop, openShop, shopOpen } from './secret-shop.js';
import { closeGame, gameOpen, openGame, warm } from './ui/secret.js';

// As long as the sweep of scenery.js from one place to the next.
const SWEEP_MS = 1700;
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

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

// The four suits, drawn once and used by every card.
const SUIT_SHAPES = `<svg class="bj-defs" aria-hidden="true">
  <symbol id="bj-suit-0" viewBox="0 0 24 24"><path d="M12 2C8 7 3 10 3 14.2 3 16.9 5 18.8 7.5 18.8c1.5 0 2.7-.6 3.5-1.7-.2 1.9-1 3.7-2.5 4.9h7c-1.5-1.2-2.3-3-2.5-4.9.8 1.1 2 1.7 3.5 1.7 2.5 0 4.5-1.9 4.5-4.6C21 10 16 7 12 2z"/></symbol>
  <symbol id="bj-suit-1" viewBox="0 0 24 24"><path d="M12 21.5C5 15.5 2 12 2 8.3 2 5.4 4.2 3.2 6.9 3.2c2 0 3.9 1.1 5.1 3 1.2-1.9 3.1-3 5.1-3 2.7 0 4.9 2.2 4.9 5.1 0 3.7-3 7.2-10 13.2z"/></symbol>
  <symbol id="bj-suit-2" viewBox="0 0 24 24"><path d="M12 1.5 20.5 12 12 22.5 3.5 12z"/></symbol>
  <symbol id="bj-suit-3" viewBox="0 0 24 24"><circle cx="12" cy="7" r="4.6"/><circle cx="6.4" cy="13.8" r="4.6"/><circle cx="17.6" cy="13.8" r="4.6"/><path d="M11 10h2c0 5 .8 9 2.5 12h-7c1.7-3 2.5-7 2.5-12z"/></symbol>
</svg>`;

const RANK_NAMES = { A: 'As', V: 'Valet', D: 'Dame', R: 'Roi' };
const SUIT_NAMES = ['pique', 'cœur', 'carreau', 'trèfle'];
const RESULTS = { blackjack: 'Blackjack', win: 'Gagné', push: 'Égalité', lose: 'Perdu', bust: 'Sauté' };

// What the dealer says.
const LINES = {
  welcome: 'Installe-toi. Ici, on joue des jetons, rien d’autre.',
  back: 'Te revoilà. Ta place est restée chaude.',
  bets: 'Faites vos jeux.',
  staked: 'C’est noté. On attend les mises des autres.',
  dealt: 'Les jeux sont faits. Carte, ou tu restes ?',
  watching: 'Les jeux sont faits. Tu entres à la prochaine.',
  natural: 'Blackjack. Laisse finir les autres, et je te paie.',
  waits: 'Tu restes. On attend les autres.',
  shuffled: 'Je mélange. Ça arrive aux meilleurs sabots.',
  doubled: 'Tu doubles. Une carte, pas une de plus.',
  twentyOne: 'Vingt et un. À moi de jouer.',
  stands: 'Tu restes. Voyons ce que j’ai là-dessous.',
  capped: `La table est plafonnée à ${bj.MAX_BET.toLocaleString('fr-FR')}.`,
  bust: 'Trop gourmand. Ça saute.',
  dealerBust: 'La banque saute. Ça reste entre nous.',
  win: 'Bien joué. Ne t’y habitue pas.',
  lose: 'La maison gagne. Elle fait ça très bien.',
  push: 'Égalité. Personne n’a rien vu.',
  blackjack: 'Blackjack. Trois pour deux, et pas un mot là-haut.',
  dealerBlackjack: 'Blackjack pour la banque. Désolé, c’est le métier.',
  broke: `Plus un jeton ? La maison t’avance ${bj.LOAN}. Tu paieras en nouilles.`,
  offline: 'La ligne est coupée là-haut. Réessaie dans un instant.',
  lost: 'Je n’ai pas compris. Réessaie.',
};

/** The dealer, when the house has lent to this player not long ago. */
const waitLine = (seconds) =>
  `Plus un jeton, et la maison t’a déjà avancé de quoi jouer. Repasse dans ${seconds >= 60 ? `${Math.ceil(seconds / 60)} min` : `${seconds} s`}.`;

// The chips this browser kept when the table lived in it: the server takes
// them over the first time it sits down, then they are forgotten here.
const KEPT = 'sr_chips';
const kept = {
  get() {
    try {
      const text = localStorage.getItem(KEPT);
      const chips = text === null ? NaN : Number(text);
      return Number.isSafeInteger(chips) && chips >= 0 ? chips : null;
    } catch {
      return null;
    }
  },
  forget() {
    try {
      localStorage.removeItem(KEPT);
    } catch {
      // Then the server, which took them once, ignores them from now on.
    }
  },
};

let inside = false;
let sheet = null; // the stylesheet of the room, once it is loaded
let tint = null;
let set = null;
let hud = null;
let panel = null;
let clearing = 0; // the wait before the room is taken out of the page, once left
let onLeft = null;

let api = null; // the page's way to the server (app.js)
let table = null; // the table as the server last told it
let bet = 0; // the chips put forward for the next hand
let lastBet = 0;
let busy = false; // an answer or cards are on their way: the buttons wait
let first = true; // the first time this page sits at the table
let lending = 0; // the countdown to the next loan of the house
let retrying = 0;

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

// What a hand in progress meets when its player has gone back up meanwhile.
const LEFT = new Error('left the table');

/**
 * A beat between two cards; none for those who asked their system for less
 * motion. It ends the hand in progress if the table is gone when it is over.
 */
async function beat(ms) {
  const here = panel;
  if (!still) await new Promise((done) => setTimeout(done, ms));
  if (panel !== here) throw LEFT;
}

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
  warm();
  if (!set) build();
  stepAside(set, sweep);

  // Three chips over the floor: the table, the counter, and the stairs.
  hud = el('div', 'den-hud');
  const sit = hud.appendChild(button('chip den-sit', '♠ La table · ', toggleTable));
  sit.setAttribute('aria-expanded', 'false');
  sit.setAttribute('aria-label', 'La table de blackjack');
  sit.append(el('b', '', table ? count(table.chips) : '…'));
  const shop = hud.appendChild(button('chip den-shop-chip', '◆ Comptoir', toggleShop));
  shop.setAttribute('aria-expanded', 'false');
  shop.setAttribute('aria-label', 'Le comptoir');
  hud.append(button('chip den-up', '↑ Remonter', leave));
  (document.getElementById('crowd') ?? document.body.lastElementChild).before(hud);
  addProps();
  // The chips on the button are the server's, from the first look.
  sitDown().then(() => showChips(), () => {});
  sayBelow();
}

/** Back up to wherever the room is by now: « Remonter », or the map (secret.js). */
export function leave() {
  if (!inside) return;
  inside = false;
  getUp();
  panel?.close();
  panel?.remove();
  panel = null;
  dropShop();
  closeGame('wheel');
  closeArcade();
  removeProps();
  hud.remove();
  hud = null;
  clearInterval(lending);
  clearTimeout(retrying);
  clearTimeout(saying);
  tell(false);
  // A hand left in the middle stands (getUp): the others at the table do not wait for it.
  bet = 0;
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

// --- The table, close up ---------------------------------------------------------------
// One table for everyone down here (api/secret-table.js): one dealer, one round
// at a time, each player their own hand. The page holds a seat while the table
// is open and looks at it every LOOK_MS: what the server answers is laid on the
// cloth, the new cards one after the other, and the others' hands at their places.

const LOOK_MS = 1000;
// Between two cards of a deal, and between two the dealer draws.
const DEAL_MS = 280;
const DRAW_MS = 520;
// A page that let this many rounds go by only watches: the others stop waiting for its bet.
const WATCHES_AFTER = 2;

let others = []; // the others around the table, as the server last told them
let watching = 0;
let seated = false; // whether the server was told this page is at the table
let sent = 0; // the moves sent so far: a look that crossed one is left aside
let fresh = true; // the table was just opened: it is laid as it stands, without the show
let laidRound = -1; // the round whose deal is on the cloth
let shownEnd = -1; // the round whose end this page has shown
let revealing = 0; // the wait while the dealer turns his card and draws
let queued = null; // what the server said meanwhile
let missed = 0; // the rounds dealt without this page since it last bet
const totals = { bank: [], mine: [] }; // the totals to come, one per card on its way

const part = (name) => panel.querySelector(`.bj-${name}`);
const cardKey = ({ rank, suit }) => `${rank}${suit}`;

function card({ rank, suit }) {
  const index = bj.SUITS.indexOf(suit);
  const node = el('span', index === 1 || index === 2 ? 'bj-card red' : 'bj-card');
  node.dataset.card = cardKey({ rank, suit });
  node.setAttribute('role', 'img');
  node.setAttribute('aria-label', `${RANK_NAMES[rank] ?? rank} de ${SUIT_NAMES[index]}`);
  const shape = `<svg aria-hidden="true"><use href="#bj-suit-${index}"/></svg>`;
  node.innerHTML = `<b aria-hidden="true"></b>${shape}${shape}`;
  node.firstChild.textContent = rank;
  return node;
}

/** The dealer's second card, face down until everyone is done. */
function faceDown() {
  const node = el('span', 'bj-card back');
  node.setAttribute('role', 'img');
  node.setAttribute('aria-label', 'Carte cachée');
  return node;
}

function say(line) {
  part('line').textContent = LINES[line] ?? line;
}

/** A hand as its owner reads it: "7/17" while an ace can still count for one. */
function reading(cards) {
  const { total, soft } = bj.handValue(cards);
  return soft && total < 21 ? `${total - 10}/${total}` : String(total);
}

function showTotal(name, cards, final = false) {
  const node = part(name);
  const { total } = bj.handValue(cards);
  node.textContent = cards.length ? (final ? String(total) : reading(cards)) : '';
  node.classList.toggle('over', total > 21);
  node.classList.toggle('best', total === 21);
}

/**
 * Brings the hand `name`, 'bank' or 'mine', to `cards`: the cards already there
 * stay, the new ones land one after the other, `step` apart from `start` on,
 * and the total follows them. `hole` lays one more face down; without it, a
 * card that lay face down is turned first. `final` writes the total as it
 * counts in the end. Returns the wait until the last one is down.
 */
function layHand(name, cards, { hole = false, final = false, start = 0, step = DRAW_MS } = {}) {
  const node = part(name);
  const here = panel;
  let faces = [...node.children].filter((one) => !one.classList.contains('back'));
  let back = node.querySelector('.back');
  const follows = faces.length <= cards.length && faces.every((one, i) => one.dataset.card === cardKey(cards[i])) && !(back && hole && faces.length !== cards.length);
  if (!follows) {
    node.replaceChildren();
    faces = [];
    back = null;
  }
  for (const timer of totals[name].splice(0)) clearTimeout(timer);
  const pace = (ms) => (still ? 0 : ms);
  let shown = faces.length;
  let at = pace(start);
  const totalAt = (held, when) => {
    const write = () => panel === here && showTotal(`${name}-total`, cards.slice(0, held), final && held === cards.length);
    if (when) totals[name].push(setTimeout(write, when));
    else write();
  };
  totalAt(shown, 0);
  if (back && !hole) {
    if (cards.length > shown) {
      const turned = card(cards[shown]);
      turned.classList.add('turned');
      back.replaceWith(turned);
      shown += 1;
      totalAt(shown, 0);
      at = pace(DRAW_MS);
    } else {
      back.remove();
    }
  }
  for (; shown < cards.length; shown += 1) {
    const one = node.appendChild(card(cards[shown]));
    one.style.animationDelay = `${at}ms`;
    totalAt(shown + 1, at);
    at += pace(step);
  }
  if (hole && !node.querySelector('.back')) {
    node.appendChild(faceDown()).style.animationDelay = `${at}ms`;
    at += pace(step);
  }
  return at;
}

/** The count of chips, on the table and on its button: the server's. */
function showChips(chips = table?.chips) {
  if (chips === undefined) return;
  if (panel) part('chips').lastChild.textContent = count(chips);
  hud?.querySelector('.den-sit b').replaceChildren(count(chips));
}

/** Whether the end of the round on the table has been shown here: its results may be written. */
const settledHere = () => table.round.phase === 'done' && shownEnd === table.round.n && !revealing;

/** The bet, beside the dealer: what is put forward, what is down, then what the hand brought. */
function showPot() {
  const pot = part('pot');
  const down = table.phase === 'play' || table.staked || (table.phase === 'done' && !settledHere());
  pot.firstChild.textContent = down && table.doubled ? 'Mise doublée' : 'Mise';
  pot.children[0].textContent = down ? count(table.bet) : bet ? count(bet) : '—';
  let brought = '';
  if (table.phase === 'done' && settledHere()) {
    const net = table.won - table.bet;
    brought = net > 0 ? `+${count(net)}` : net < 0 ? `−${count(-net)}` : 'rendue';
    pot.children[1].classList.toggle('lost', net < 0);
  }
  pot.children[1].textContent = brought;
}

/** What the table waits for, when there is nothing to press: null when there is. */
function waitingFor() {
  const { round } = table;
  if (revealing) return 'La banque joue.';
  if (round.phase === 'play') {
    if (table.phase !== 'play') return 'Main en cours. Tu joues la prochaine.';
    return table.standing ? `On attend les autres joueurs · ${round.endsIn} s` : null;
  }
  return table.staked ? `Mise posée. Les cartes dans ${round.dealsIn} s.` : null;
}

/** Which buttons are there, and which can be pressed. */
function showControls(focus = false) {
  const [bets, moves, wait] = panel.querySelectorAll('.bj-controls');
  const waited = table ? waitingFor() : 'Le croupier arrive.';
  const playing = table?.phase === 'play' && !waited;
  wait.hidden = !waited;
  wait.textContent = waited ?? '';
  bets.hidden = Boolean(waited) || playing;
  moves.hidden = !playing;
  if (!table) return;
  for (const chip of bets.querySelectorAll('.bj-chip')) chip.disabled = busy || bet + Number(chip.dataset.chip) > table.most;
  part('clear').disabled = busy || !bet;
  part('deal').disabled = busy || !table.most || !bj.canBet(table, bet);
  for (const name of ['hit', 'stand']) part(name).disabled = busy;
  part('double').disabled = busy || !table.canDouble;
  // The keyboard follows the hand: from the bet to the card, and back.
  if (focus && !busy && !waited) (playing ? part('hit') : part('deal').disabled ? bets.querySelector('.bj-chip:not(:disabled)') : part('deal'))?.focus();
  showPot();
}

function stake(chip) {
  if (busy || !table || bet + chip > table.most) return;
  bet += chip;
  missed = 0;
  if (bet === bj.MAX_BET) say('capped');
  showControls();
  if (part('deal').disabled === false && document.activeElement?.disabled) part('deal').focus();
}

// --- The others at the table --------------------------------------------------------------

/** What a neighbour's hand comes to: the bet while it is played, then what it brought. */
function seatState({ phase, bet: staked, doubled, won, outcome, standing }) {
  if (phase === 'done') {
    const net = won - staked;
    return net > 0 ? `+${count(net)}` : net < 0 ? `−${count(-net)}` : 'rendue';
  }
  if (outcome === 'bust') return 'sauté';
  if (phase === 'play') return `${doubled ? 'doublé' : 'mise'} ${count(staked)}${standing ? ' ✓' : ''}`;
  if (staked) return `mise ${count(staked)}`;
  return table.round.phase === 'play' ? 'regarde' : 'mise…';
}

// The places around the table (lib/secret-table.js). This page's own is drawn at the
// bottom, with its cards large; the others follow round the table from there.
const PLACES = 7;
const spotsShown = new WeakMap(); // spot -> what it shows, as the server sent it

/** Shows at `spot` the neighbour `seat`, or a free place without one: the cards already down stay, the new ones land. */
function fillSpot(spot, seat) {
  const told = seat ? JSON.stringify([seat, table.round.phase]) : '';
  if (spotsShown.get(spot) === told) return;
  spotsShown.set(spot, told);
  spot.classList.toggle('free', !seat);
  spot.dataset.outcome = seat?.outcome ?? '';
  if (!seat) {
    spot.replaceChildren();
    spot.dataset.key = '';
    spot.removeAttribute('aria-label');
    return;
  }
  const name = seat.name || 'Anonyme';
  if (spot.dataset.key !== seat.key || !spot.firstChild) {
    // Someone else sits here now.
    spot.dataset.key = seat.key;
    const hand = el('span', 'bj-spot-hand');
    hand.appendChild(el('span', 'bj-spot-cards')).setAttribute('role', 'group');
    hand.append(el('span', 'bj-spot-total'));
    const who = el('span', 'bj-spot-who');
    who.append(el('span'), el('span', 'bj-spot-name'));
    spot.replaceChildren(hand, who, el('span', 'bj-spot-state'), el('b', 'bj-spot-chips'));
  }
  const [hand, who, state, chips] = spot.children;
  const [cards, sum] = hand.children;
  spot.setAttribute('aria-label', name);
  who.firstChild.replaceWith(portrait(seat));
  who.lastChild.textContent = name;
  cards.setAttribute('aria-label', `La main de ${name}`);
  const down = [...cards.children];
  if (down.length > seat.cards.length || down.some((one, i) => one.dataset.card !== cardKey(seat.cards[i]))) cards.replaceChildren();
  for (let i = cards.children.length; i < seat.cards.length; i += 1) cards.append(card(seat.cards[i]));
  const { total } = bj.handValue(seat.cards);
  sum.hidden = !seat.cards.length;
  sum.textContent = seat.phase === 'done' ? String(total) : reading(seat.cards);
  sum.classList.toggle('over', total > 21);
  sum.classList.toggle('best', total === 21);
  state.textContent = seatState(seat);
  if (seat.outcome) state.setAttribute('aria-label', `${RESULTS[seat.outcome]}, ${state.textContent}`);
  else state.removeAttribute('aria-label');
  chips.textContent = count(seat.chips);
  chips.setAttribute('aria-label', `${count(seat.chips)} jetons`);
}

/** Shows the others around the table, each at their place as seen from this one. */
function showSeats() {
  const mine = table.place;
  // Without a place of its own (the table is full), this page looks from the side: the seven are all others.
  part('felt').classList.toggle('looking', mine === null);
  const around = new Map(others.map((seat) => [mine === null ? seat.place : (seat.place - mine + PLACES) % PLACES, seat]));
  for (const spot of panel.querySelectorAll('.bj-spot')) {
    const at = Number(spot.dataset.at);
    spot.hidden = at === 0 && mine !== null;
    fillSpot(spot, spot.hidden ? null : around.get(at));
  }
}

// --- What the server says --------------------------------------------------------------

/** A trouble with the server, as the dealer tells it: `table`, when it came with one, is the truth. */
class Refused extends Error {
  constructor(line, table) {
    super(line);
    this.table = table;
  }
}

/** Sends `move` to the table, or looks at it without one: { table, seats } as the server has them after. */
async function ask(move) {
  if (move) sent += 1;
  // A page that only watches says so: the others' cards do not wait for its bet.
  const look = `/api/secret-table?seats=1${missed >= WATCHES_AFTER ? '&watch=1' : ''}`;
  try {
    return await (move ? api('/api/secret-table', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(move) }) : api(look));
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    const line = err.code === 'network' ? LINES.offline : err.data?.message ?? LINES.lost;
    throw new Refused(line, err.data?.table ?? null);
  }
}

/** Sits down: the chips this browser kept come along the first time, and are forgotten once the server has them. */
async function sitDown() {
  const chips = kept.get();
  ({ table } = await ask({ move: 'sit', ...(chips !== null && { chips }) }));
  if (table.seated) kept.forget();
  return table;
}

/** The end of a round, once the dealer's cards have said it: his line, and the same bet put forward again. */
function conclude() {
  // Who only watched is asked in for the next one.
  if (table.phase !== 'done') {
    say('bets');
    return;
  }
  const { outcome } = table;
  if (outcome === 'win' && bj.isBust(table.dealer)) say('dealerBust');
  else if (outcome === 'lose' && bj.isBlackjack(table.dealer)) say('dealerBlackjack');
  else say(outcome);
  lastBet = table.doubled ? table.bet / 2 : table.bet;
  bet = bj.canBet(table, lastBet) ? lastBet : 0;
  if (table.broke) {
    during(async () => {
      await beat(1400);
      await lend();
    });
  }
}

/** The dealer in the room flicks his cards too (secret.css). */
function flick() {
  set?.classList.add('dealing');
  setTimeout(() => set?.classList.remove('dealing'), 1400);
}

/** Lays the table as the server has it: the deal and the dealer's draw are shown card by card, the rest at once. */
function render() {
  if (!panel || !table) return;
  const { round } = table;
  const done = round.phase === 'done';
  const here = panel;
  if (fresh) {
    // Just opened: whatever is on the cloth lies there already.
    fresh = false;
    if (round.phase !== 'bet') laidRound = round.n;
    shownEnd = Math.max(table.last?.n ?? -1, done ? round.n : -1);
    layHand('mine', table.player, { final: done, step: 0 });
    layHand('bank', table.dealer, { hole: table.hole, final: done, step: 0 });
  } else if (done && shownEnd !== round.n) {
    // The round is over: the dealer turns his card and draws, then the hands are paid.
    let lead = 0;
    if (laidRound !== round.n) {
      // Dealt and over at once: the deal is shown first.
      laidRound = round.n;
      layHand('mine', table.player.slice(0, 2), { step: 2 * DEAL_MS });
      layHand('bank', table.dealer.slice(0, 1), { hole: true, start: DEAL_MS, step: 2 * DEAL_MS });
      say(table.shuffled ? 'shuffled' : 'bets');
      flick();
      lead = still ? 0 : 4 * DEAL_MS + 300;
    }
    revealing = setTimeout(() => {
      if (panel !== here) return;
      layHand('mine', table.player);
      const took = layHand('bank', table.dealer);
      revealing = setTimeout(() => {
        if (panel !== here) return;
        revealing = 0;
        shownEnd = round.n;
        conclude();
        const next = queued;
        queued = null;
        if (next) take(next);
        else render();
      }, took + (still ? 0 : 350));
    }, lead);
  } else if (round.phase === 'play' && laidRound !== round.n) {
    // The cards are dealt: one each, then the second, the dealer's face down.
    laidRound = round.n;
    layHand('mine', table.player, { step: 2 * DEAL_MS });
    layHand('bank', table.dealer, { hole: table.hole, start: DEAL_MS, step: 2 * DEAL_MS });
    flick();
    if (table.phase !== 'play') {
      missed += 1;
      say('watching');
    } else if (table.standing) {
      say('natural');
    } else {
      missed = 0;
      say(table.shuffled ? 'shuffled' : 'dealt');
    }
  } else {
    layHand('mine', table.player, { final: done });
    layHand('bank', table.dealer, { hole: table.hole, final: done });
  }
  const result = part('result');
  const outcome = table.outcome && (table.outcome === 'bust' || settledHere()) ? table.outcome : '';
  if (result.dataset.outcome !== outcome) {
    result.dataset.outcome = outcome;
    result.textContent = outcome ? RESULTS[outcome] : '';
  }
  // While the dealer draws, the chips are those of before he paid, and the neighbours wait for him too.
  showChips(done && !settledHere() ? table.chips - table.won : table.chips);
  if (!revealing) showSeats();
  if (round.phase === 'bet' && round.dealsIn && !table.staked && !table.broke && !busy) say(`Faites vos jeux. Les cartes dans ${round.dealsIn} s.`);
  if (bet && !bj.canBet(table, bet)) bet = 0;
  showControls();
}

/** Takes what the server said, { table, seats }: held back while the end of a round is being shown. */
function take(told) {
  if (!told?.table) return;
  if (revealing) {
    queued = told;
    return;
  }
  table = told.table;
  if (Array.isArray(told.seats)) others = told.seats;
  if (!panel) return;
  // A hand that ended while this page was not looking: the dealer says how.
  const { last, round } = table;
  if (!fresh && last && last.n > shownEnd && !(round.n === last.n && round.phase === 'done')) {
    shownEnd = last.n;
    say(last.outcome);
  }
  render();
}

/** Holds the seat and looks at the table, now and every LOOK_MS while it is open. */
async function watch() {
  clearTimeout(watching);
  if (!inside || !panel?.open) return;
  const here = panel;
  const before = sent;
  seated = true;
  const told = busy ? null : await ask().catch(() => null);
  if (panel !== here || !here.open) return;
  if (told && before === sent && !busy) take(told);
  watching = setTimeout(watch, LOOK_MS);
}

/** Gets up from the table: the seat is free for the others to see at once, and a hand in play stands. */
function getUp() {
  clearTimeout(watching);
  clearTimeout(revealing);
  revealing = 0;
  queued = null;
  if (!seated) return;
  seated = false;
  api('/api/secret-table', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ move: 'up' }) }).catch(() => {});
}

/** The house lends to a player who is broke; when it lent not long ago, the dealer says how long until it does again. */
async function lend() {
  clearInterval(lending);
  if (!table?.broke) return;
  if (!table.loanIn) {
    take(await ask({ move: 'borrow' }));
    say('broke');
    bet = 0;
    return;
  }
  const until = Date.now() + table.loanIn * 1000;
  const tick = () => {
    const left = Math.ceil((until - Date.now()) / 1000);
    if (panel && left > 0) {
      if (!busy) say(waitLine(left));
      return;
    }
    clearInterval(lending);
    if (!panel) return;
    // The wait is over: the server says so, and lends.
    during(async () => {
      take(await ask());
      await lend();
    });
  };
  tick();
  lending = setInterval(tick, 1000);
}

/** Runs one step at the table: nothing else is taken while its answer is on its way. */
async function during(step) {
  if (busy || !panel) return;
  const keyboard = panel.contains(document.activeElement);
  busy = true;
  showControls();
  try {
    await step();
  } catch (err) {
    if (err === LEFT) return;
    if (!(err instanceof Refused)) throw err;
    // The table stays as the server has it, and the dealer says what went wrong.
    if (!panel) return;
    if (err.table) take({ table: err.table });
    say(err.message);
    // Never told the table at all: he tries again in a moment.
    if (!table) retrying = setTimeout(() => during(join), 3000);
  } finally {
    busy = false;
    if (panel) showControls(keyboard);
  }
}

/** Puts the bet down: the cards come once everyone seated has bet, at once for a player alone. */
const dealHand = () =>
  during(async () => {
    if (!table.most || !bj.canBet(table, bet)) return;
    missed = 0;
    take(await ask({ move: 'deal', bet }));
    if (table.staked) say('staked');
  });

/** A card for the player, asked for or bought by doubling. */
const draw = (move, line) =>
  during(async () => {
    take(await ask({ move }));
    if (table.outcome === 'bust') say('bust');
    else if (line) say(line);
    else if (table.standing || table.phase === 'done') say('twentyOne');
  });

const standHand = () =>
  during(async () => {
    take(await ask({ move: 'stand' }));
    say(table.standing ? 'waits' : 'stands');
  });

function buildTable() {
  panel = el('dialog', 'den-table');
  panel.setAttribute('aria-label', 'Table de blackjack');
  panel.innerHTML = SUIT_SHAPES;

  const head = panel.appendChild(el('div', 'bj-head'));
  head.append(el('h2', 'eyebrow', 'Blackjack'));
  const chips = head.appendChild(el('p', 'bj-chips', 'Jetons '));
  chips.append(el('b'));
  const fold = head.appendChild(button('bj-fold', '▾', toggleTable));
  fold.setAttribute('aria-label', 'Quitter la table');

  const felt = panel.appendChild(el('div', 'bj-felt'));
  felt.appendChild(el('span', 'bj-dealer')).setAttribute('aria-hidden', 'true');
  felt.appendChild(el('div', 'bj-cloth')).setAttribute('aria-hidden', 'true');
  const pot = felt.appendChild(el('p', 'bj-pot', 'Mise'));
  pot.append(el('b'), el('i'));
  felt.appendChild(el('p', 'bj-line')).setAttribute('role', 'status');
  for (const [name, who, label] of [
    ['bank', 'Banque', 'La main de la banque'],
    ['mine', 'Toi', 'Ta main'],
  ]) {
    const row = felt.appendChild(el('div', `bj-row ${name}`));
    row.appendChild(el('span', 'bj-who', who)).setAttribute('aria-hidden', 'true');
    const hand = row.appendChild(el('div', `bj-hand bj-${name}`));
    hand.setAttribute('role', 'group');
    hand.setAttribute('aria-label', label);
    row.append(el('span', `bj-total bj-${name}-total`));
  }
  felt.appendChild(el('p', 'bj-result')).setAttribute('role', 'status');

  // The places of the others around the table: free until someone sits there.
  const around = felt.appendChild(el('div', 'bj-spots'));
  around.setAttribute('role', 'group');
  around.setAttribute('aria-label', 'Les autres joueurs à la table');
  for (let at = 0; at < PLACES; at += 1) around.appendChild(el('div', 'bj-spot free')).dataset.at = at;

  const bets = panel.appendChild(el('div', 'bj-controls'));
  for (const value of bj.CHIPS) {
    const chip = bets.appendChild(button('bj-chip', String(value), () => stake(value)));
    chip.dataset.chip = value;
    chip.setAttribute('aria-label', `Miser ${value} de plus`);
  }
  const clear = bets.appendChild(
    button('bj-clear', '×', () => {
      if (busy) return;
      bet = 0;
      showControls();
    }),
  );
  clear.setAttribute('aria-label', 'Reprendre la mise');
  bets.append(button('button bj-deal', 'Miser', dealHand));

  const moves = panel.appendChild(el('div', 'bj-controls'));
  moves.append(
    button('button bj-hit', 'Carte', () => draw('hit')),
    button('ghost bj-stand', 'Rester', standHand),
    button('ghost bj-double', 'Doubler', () => draw('double', 'doubled')),
  );

  // What the table waits for, when there is nothing to press.
  panel.appendChild(el('p', 'bj-controls bj-wait')).setAttribute('role', 'status');
  hud.before(panel);
}

/** Sits down at the table, or gets up: a hand left in play stands. */
function toggleTable() {
  if (!inside) return;
  const sit = hud.querySelector('.den-sit');
  if (shopOpen()) foldShop(false);
  closeProps();
  if (panel?.open) {
    panel.close();
    getUp();
    sit.setAttribute('aria-expanded', 'false');
    sit.focus();
    return;
  }
  const built = !panel;
  if (built) buildTable();
  fresh = true;
  missed = 0;
  showControls();
  panel.show();
  sit.setAttribute('aria-expanded', 'true');
  // Seated first, then the looks: the server gives a seat to who sat down only.
  if (built) {
    during(join).finally(watch);
  } else {
    say('back');
    watch();
  }
}

/** At the table: the server says where the round stands, and what the chips are now. */
async function join() {
  clearTimeout(retrying);
  if (!table?.seated) await sitDown();
  take(await ask());
  say(first ? 'welcome' : 'back');
  first = false;
  // Whoever comes back with nothing is lent to at the door.
  await lend();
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
function chipsFromShop(chips) {
  if (table) table.chips = chips;
  if (!busy) showChips(chips);
}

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
  if (!panel?.open) return;
  panel.close();
  getUp();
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
