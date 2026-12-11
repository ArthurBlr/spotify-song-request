// The back room under the noodle counter: a cellar two levels down, where a
// dealer keeps a blackjack table. It is one more place of the scenery, in none
// of its lists: built here and drawn by secret.css, both fetched by the browser
// that the cook let down (secret.js), and by no other. The room upstairs goes
// on meanwhile; « Remonter » brings the page back to wherever it is by then.
//
// The table is dealt by the server, which keeps the chips (api/secret-table.js):
// this page shows what it answers, and decides nothing but the bet it puts
// forward. blackjack.js gives the totals it writes; here are the cards, the
// dealer and his lines. Everyone plays their own game against him: under the
// cloth, the table shows the others who have it open, with their hand. Beside
// the table, the counter (secret-shop.js), where the chips buy things to wear.

import { portrait } from './avatars.js';
import * as bj from './blackjack.js';
import { stepAside } from './scenery.js';
import { closeShop, dropShop, openShop, shopOpen } from './secret-shop.js';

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
  <div class="den-rat"></div>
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
  dealt: 'Les jeux sont faits. Carte, ou tu restes ?',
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
  // The chips on the button are the server's, from the first look.
  sitDown().then(() => showChips(), () => {});
  sayBelow();
}

/** Back up to wherever the room is by now. */
function leave() {
  if (!inside) return;
  inside = false;
  getUp();
  panel?.close();
  panel?.remove();
  panel = null;
  dropShop();
  hud.remove();
  hud = null;
  clearInterval(lending);
  clearTimeout(retrying);
  clearTimeout(saying);
  tell(false);
  // A hand left in the middle waits on the server: it is there again on the way back.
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

const part = (name) => panel.querySelector(`.bj-${name}`);

function card({ rank, suit }) {
  const index = bj.SUITS.indexOf(suit);
  const node = el('span', index === 1 || index === 2 ? 'bj-card red' : 'bj-card');
  node.setAttribute('role', 'img');
  node.setAttribute('aria-label', `${RANK_NAMES[rank] ?? rank} de ${SUIT_NAMES[index]}`);
  const shape = `<svg aria-hidden="true"><use href="#bj-suit-${index}"/></svg>`;
  node.innerHTML = `<b aria-hidden="true"></b>${shape}${shape}`;
  node.firstChild.textContent = rank;
  return node;
}

/** The dealer's second card, face down until the player is done. */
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

/** The count of chips, on the table and on its button: the server's, or what a hand under way leaves. */
function showChips(chips = table?.chips) {
  if (chips === undefined) return;
  if (panel) part('chips').lastChild.textContent = count(chips);
  hud?.querySelector('.den-sit b').replaceChildren(count(chips));
}

/** The bet, beside the dealer: what is put forward, then what the hand brought. */
function showPot() {
  if (!table) return;
  const pot = part('pot');
  const playing = table.phase === 'play' || busy;
  pot.firstChild.textContent = playing && table.doubled ? 'Mise doublée' : 'Mise';
  pot.children[0].textContent = playing ? count(table.bet) : bet ? count(bet) : '—';
  let brought = '';
  if (!playing && table.phase === 'done') {
    const net = table.won - table.bet;
    brought = net > 0 ? `+${count(net)}` : net < 0 ? `−${count(-net)}` : 'rendue';
    pot.children[1].classList.toggle('lost', net < 0);
  }
  pot.children[1].textContent = brought;
}

/** Which buttons are there, and which can be pressed. */
function showControls(focus = false) {
  const [bets, moves] = panel.querySelectorAll('.bj-controls');
  const playing = table?.phase === 'play';
  bets.hidden = !table || playing || busy;
  moves.hidden = !table || !playing || busy;
  if (!table) return;
  const most = playing ? 0 : table.most;
  for (const chip of bets.querySelectorAll('.bj-chip')) chip.disabled = bet + Number(chip.dataset.chip) > most;
  part('clear').disabled = !bet;
  part('deal').disabled = !bj.canBet(table, bet);
  part('double').disabled = !table.canDouble;
  // The keyboard follows the hand: from the bet to the card, and back.
  if (focus && !busy) (playing ? part('hit') : part('deal').disabled ? bets.querySelector('.bj-chip:not(:disabled)') : part('deal'))?.focus();
  showPot();
}

function stake(chip) {
  if (busy || !table || table.phase === 'play') return;
  const most = table.most;
  if (bet + chip > most) return;
  bet += chip;
  if (bet === bj.MAX_BET) say('capped');
  showControls();
  if (part('deal').disabled === false && document.activeElement?.disabled) part('deal').focus();
}

/** The dealer turns his card, draws what the rules make him draw, and the hand is paid. */
async function settle() {
  const bank = part('bank');
  const hole = bank.querySelector('.back');
  if (hole) {
    const turned = card(table.dealer[1]);
    turned.classList.add('turned');
    hole.replaceWith(turned);
    showTotal('bank-total', table.dealer.slice(0, 2));
    await beat(520);
  }
  for (let i = bank.children.length; i < table.dealer.length; i += 1) {
    bank.append(card(table.dealer[i]));
    showTotal('bank-total', table.dealer.slice(0, i + 1));
    await beat(520);
  }
  showTotal('bank-total', table.dealer, true);
  showTotal('mine-total', table.player, true);
  const { outcome } = table;
  const result = part('result');
  result.dataset.outcome = outcome;
  result.textContent = RESULTS[outcome];
  if (outcome === 'win' && bj.isBust(table.dealer)) say('dealerBust');
  else if (outcome === 'lose' && bj.isBlackjack(table.dealer)) say('dealerBlackjack');
  else say(outcome);
  showChips();
  // The same bet is put forward again, if the chips are there.
  lastBet = table.doubled ? table.bet / 2 : table.bet;
  bet = bj.canBet(table, lastBet) ? lastBet : 0;
  if (table.broke) {
    await beat(1400);
    await lend();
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

/** Sends `move` to the table, or looks at it without one: the table as the server has it after. */
async function ask(move) {
  try {
    const { table: told } = await api('/api/secret-table', move && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(move) });
    return told;
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    const line = err.code === 'network' ? LINES.offline : err.data?.message ?? LINES.lost;
    throw new Refused(line, err.data?.table ?? null);
  }
}

/** Sits down: the chips this browser kept come along the first time, and are forgotten once the server has them. */
async function sitDown() {
  const chips = kept.get();
  table = await ask({ move: 'sit', ...(chips !== null && { chips }) });
  if (table.seated) kept.forget();
  return table;
}

/** Lays the table as the server has it, at once: after a reload in the middle of a hand, or when the page was behind. */
function lay() {
  const done = table.phase === 'done';
  part('mine').replaceChildren(...table.player.map(card));
  part('bank').replaceChildren(...table.dealer.map(card), ...(table.hole ? [faceDown()] : []));
  showTotal('mine-total', table.player, done);
  showTotal('bank-total', table.dealer, done);
  const result = part('result');
  result.dataset.outcome = done ? table.outcome : '';
  result.textContent = done ? RESULTS[table.outcome] : '';
  if (bet && !bj.canBet(table, bet)) bet = 0;
  showChips();
}

/** Whether `told` is the table on screen: the same hand at the same point, the same chips. */
const same = (told) => JSON.stringify(told) === JSON.stringify(table);

/** The house lends to a player who is broke; when it lent not long ago, the dealer says how long until it does again. */
async function lend() {
  clearInterval(lending);
  if (!table?.broke) return;
  if (!table.loanIn) {
    table = await ask({ move: 'borrow' });
    say('broke');
    showChips();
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
      table = await ask();
      await lend();
    });
  };
  tick();
  lending = setInterval(tick, 1000);
}

/** Runs one step of a hand: nothing else is taken while its cards are on their way. */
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
    if (err.table && !same(err.table)) {
      table = err.table;
      lay();
    }
    say(err.message);
    // Never told the table at all: he tries again in a moment.
    if (!table) retrying = setTimeout(() => during(join), 3000);
  } finally {
    busy = false;
    if (panel) showControls(keyboard);
  }
}

const dealHand = () =>
  during(async () => {
    if (!bj.canBet(table, bet)) return;
    const had = table.chips;
    table = await ask({ move: 'deal', bet });
    // The server knows at once how the hand ends; the table shows it when the cards have said so.
    showChips(had - table.bet);
    showPot();
    part('result').textContent = '';
    const [mine, bank] = [part('mine'), part('bank')];
    mine.replaceChildren();
    bank.replaceChildren();
    showTotal('mine-total', []);
    showTotal('bank-total', []);
    say(table.shuffled ? 'shuffled' : 'bets');
    // The dealer in the room flicks his cards too (secret.css).
    set?.classList.add('dealing');
    setTimeout(() => set?.classList.remove('dealing'), 1400);
    if (table.shuffled) await beat(700);
    for (let i = 0; i < 2; i += 1) {
      mine.append(card(table.player[i]));
      showTotal('mine-total', table.player.slice(0, i + 1));
      await beat(280);
      bank.append(i ? faceDown() : card(table.dealer[0]));
      showTotal('bank-total', table.dealer.slice(0, 1));
      await beat(280);
    }
    if (table.phase === 'done') await settle();
    else say('dealt');
  });

/** A card for the player, asked for or bought by doubling. */
const draw = (move, line) =>
  during(async () => {
    const [had, staked] = [table.chips, table.bet];
    table = await ask({ move });
    if (line) say(line);
    showChips(had - (table.bet - staked));
    showPot();
    part('mine').append(card(table.player.at(-1)));
    showTotal('mine-total', table.player);
    if (table.phase !== 'done') return;
    await beat(520);
    if (!line && !bj.isBust(table.player)) say('twentyOne');
    if (!bj.isBust(table.player)) await beat(380);
    await settle();
  });

const standHand = () =>
  during(async () => {
    table = await ask({ move: 'stand' });
    say('stands');
    await beat(520);
    await settle();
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

  // The others at the table, when there are some.
  const seats = panel.appendChild(el('ul', 'bj-seats'));
  seats.setAttribute('aria-label', 'Les autres joueurs à la table');
  seats.hidden = true;
  seatsShown = '';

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
  bets.append(button('button bj-deal', 'Distribuer', dealHand));

  const moves = panel.appendChild(el('div', 'bj-controls'));
  moves.append(
    button('button bj-hit', 'Carte', () => draw('hit')),
    button('ghost bj-stand', 'Rester', standHand),
    button('ghost bj-double', 'Doubler', () => draw('double', 'doubled')),
  );
  hud.before(panel);
}

/** Sits down at the table, or gets up: the game stays as it was left. */
function toggleTable() {
  if (!inside) return;
  const sit = hud.querySelector('.den-sit');
  if (shopOpen()) foldShop(false);
  if (panel?.open) {
    panel.close();
    getUp();
    sit.setAttribute('aria-expanded', 'false');
    sit.focus();
    return;
  }
  const built = !panel;
  if (built) {
    buildTable();
    // What the page knows already, while the server says where the game stands.
    if (table) lay();
    showControls();
  }
  panel.show();
  sit.setAttribute('aria-expanded', 'true');
  // Seated first, then the others: the server gives a seat to who sat down only.
  if (built) during(join).finally(watchSeats);
  else watchSeats();
}

/** At the table: the server says where the game stands, a hand in play included, and what the chips are now. */
async function join() {
  clearTimeout(retrying);
  table = table?.seated ? await ask() : await sitDown();
  lay();
  if (table.phase === 'play') say('back');
  else say(first ? 'welcome' : 'back');
  first = false;
  // Whoever comes back with nothing is lent to at the door.
  await lend();
}

// --- The others at the table --------------------------------------------------------------
// While the table is open, the page holds a seat (api/secret-table.js): it asks
// every SEATS_MS who else holds one, and shows them under the cloth, each with
// the hand of their own game. Getting up frees the seat at once.

const SEATS_MS = 3_000;
let watching = 0;
let seated = false; // whether the server was told this page is at the table
let seatsShown = ''; // the seats on screen, as the server sent them

/** What a neighbour's hand comes to: the bet while it is played, then what it brought. */
function seatState({ phase, bet: staked, doubled, won }) {
  if (phase === 'play') return `${doubled ? 'doublé' : 'mise'} ${count(staked)}`;
  if (phase !== 'done') return 'mise…';
  const net = won - staked;
  return net > 0 ? `+${count(net)}` : net < 0 ? `−${count(-net)}` : 'rendue';
}

function seatNode(seat) {
  const done = seat.phase === 'done';
  const name = seat.name || 'Anonyme';
  const node = el('li', 'bj-seat');
  if (done) node.dataset.outcome = seat.outcome;
  node.append(portrait(seat), el('span', 'bj-seat-name', name));
  const cards = node.appendChild(el('span', 'bj-seat-cards'));
  cards.setAttribute('role', 'group');
  cards.setAttribute('aria-label', `La main de ${name}`);
  cards.append(...seat.cards.map(card));
  if (seat.cards.length) {
    const { total } = bj.handValue(seat.cards);
    const sum = node.appendChild(el('span', 'bj-seat-total', done ? String(total) : reading(seat.cards)));
    sum.classList.toggle('over', total > 21);
    sum.classList.toggle('best', total === 21);
  }
  const state = node.appendChild(el('span', 'bj-seat-state', seatState(seat)));
  if (done) state.setAttribute('aria-label', `${RESULTS[seat.outcome]}, ${state.textContent}`);
  node.appendChild(el('b', 'bj-seat-chips', count(seat.chips))).setAttribute('aria-label', `${count(seat.chips)} jetons`);
  return node;
}

/** Shows the others at the table: nothing moves when nothing changed. */
function showSeats(seats) {
  if (!panel) return;
  const told = JSON.stringify(seats);
  if (told === seatsShown) return;
  seatsShown = told;
  const row = part('seats');
  row.hidden = !seats.length;
  row.replaceChildren(...seats.map(seatNode));
}

/** Holds the seat and looks at the others, now and every SEATS_MS while the table is open. */
async function watchSeats() {
  clearTimeout(watching);
  if (!inside || !panel?.open) return;
  const here = panel;
  seated = true;
  const told = await api('/api/secret-table?seats=1').catch(() => null);
  if (panel !== here || !here.open) return;
  if (Array.isArray(told?.seats)) showSeats(told.seats);
  watching = setTimeout(watchSeats, SEATS_MS);
}

/** Gets up from the table: the seat is free for the others to see at once. */
function getUp() {
  clearTimeout(watching);
  if (!seated) return;
  seated = false;
  api('/api/secret-table', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ move: 'up' }) }).catch(() => {});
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
  if (panel?.open) {
    panel.close();
    getUp();
    hud.querySelector('.den-sit').setAttribute('aria-expanded', 'false');
  }
  hud.querySelector('.den-shop-chip').setAttribute('aria-expanded', 'true');
  openShop({ api, before: hud, chips: chipsFromShop, fold: () => foldShop() }).catch(() => {});
}
