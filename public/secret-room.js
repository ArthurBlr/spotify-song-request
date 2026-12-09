// The back room under the noodle counter: a cellar two levels down, where a
// dealer keeps a blackjack table. It is one more place of the scenery, in none
// of its lists: built here and drawn by secret.css, both fetched by the browser
// that the cook let down (secret.js), and by no other. The room upstairs goes
// on meanwhile; « Remonter » brings the page back to wherever it is by then.
//
// The table plays for chips that are worth nothing and live in this browser.
// Its rules are in blackjack.js; here are the cards, the dealer and his lines.

import * as bj from './blackjack.js';
import { stepAside } from './scenery.js';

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
};

// The chips of this browser, kept from one visit to the next.
const CHIPS = 'sr_chips';
const purse = {
  get() {
    try {
      const kept = localStorage.getItem(CHIPS);
      const chips = kept === null ? NaN : Number(kept);
      return Number.isInteger(chips) && chips >= 0 && chips <= 1e9 ? chips : bj.STAKE;
    } catch {
      return bj.STAKE;
    }
  },
  set(chips) {
    try {
      localStorage.setItem(CHIPS, String(chips));
    } catch {
      // Then the next visit starts from the first stake again.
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

let table = null; // the game, from the first time the player sits down
let bet = 0; // the chips put forward for the next hand
let lastBet = 0;
let busy = false; // cards are on their way: the buttons wait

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
 * behind the tube of light when `sweep`, at once otherwise. `left` is called
 * when it goes back up.
 */
export async function enter({ sweep = true, left } = {}) {
  if (inside) return;
  inside = true;
  onLeft = left;
  try {
    await styled();
  } catch (err) {
    inside = false;
    throw err;
  }
  clearTimeout(clearing);
  if (!set) build();
  stepAside(set, sweep);

  // Two chips over the floor: the table, and the stairs.
  hud = el('div', 'den-hud');
  const sit = hud.appendChild(button('chip den-sit', '♠ La table · ', toggleTable));
  sit.setAttribute('aria-expanded', 'false');
  sit.setAttribute('aria-label', 'La table de blackjack');
  sit.append(el('b', '', count(purse.get())));
  hud.append(button('chip den-up', '↑ Remonter', leave));
  (document.getElementById('crowd') ?? document.body.lastElementChild).before(hud);
}

/** Back up to wherever the room is by now. */
function leave() {
  if (!inside) return;
  inside = false;
  panel?.close();
  panel?.remove();
  panel = null;
  hud.remove();
  hud = null;
  // A hand left in the middle is lost with its bet: the next one starts from a fresh shoe.
  if (table?.phase === 'play') table = null;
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

/** The count of chips, on the table and on its button. */
function showChips(chips = table.chips) {
  part('chips').lastChild.textContent = count(chips);
  hud.querySelector('.den-sit b').textContent = count(chips);
}

/** The bet, beside the dealer: what is put forward, then what the hand brought. */
function showPot() {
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
  const playing = table.phase === 'play';
  const [bets, moves] = panel.querySelectorAll('.bj-controls');
  bets.hidden = playing || busy;
  moves.hidden = !playing || busy;
  const most = Math.min(table.chips, bj.MAX_BET);
  for (const chip of bets.querySelectorAll('.bj-chip')) chip.disabled = bet + Number(chip.dataset.chip) > most;
  part('clear').disabled = !bet;
  part('deal').disabled = !bj.canBet(table, bet);
  part('double').disabled = !bj.canDouble(table);
  // The keyboard follows the hand: from the bet to the card, and back.
  if (focus && !busy) (playing ? part('hit') : part('deal').disabled ? bets.querySelector('.bj-chip:not(:disabled)') : part('deal'))?.focus();
  showPot();
}

function stake(chip) {
  if (busy || table.phase === 'play') return;
  const most = Math.min(table.chips, bj.MAX_BET);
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
  if (bj.isBroke(table)) {
    await beat(1400);
    bj.borrow(table);
    purse.set(table.chips);
    say('broke');
    showChips();
    bet = 0;
  }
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
    if (err !== LEFT) throw err;
  } finally {
    busy = false;
    if (panel) showControls(keyboard);
  }
}

const dealHand = () =>
  during(async () => {
    const had = table.chips;
    if (!bj.deal(table, bet)) return;
    // The purse knows at once how the hand ends; the table shows it when the cards have said so.
    purse.set(table.chips);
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
    if (!move(table)) return;
    purse.set(table.chips);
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
    if (!bj.stand(table)) return;
    purse.set(table.chips);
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
    button('button bj-hit', 'Carte', () => draw(bj.hit)),
    button('ghost bj-stand', 'Rester', standHand),
    button('ghost bj-double', 'Doubler', () => draw(bj.double, 'doubled')),
  );
  hud.before(panel);
}

/** Sits down at the table, or gets up: the game stays as it was left. */
function toggleTable() {
  if (!inside) return;
  const sit = hud.querySelector('.den-sit');
  if (panel?.open) {
    panel.close();
    sit.setAttribute('aria-expanded', 'false');
    sit.focus();
    return;
  }
  const first = !table;
  table ??= bj.newTable({ chips: purse.get() });
  if (!panel) {
    buildTable();
    say(first ? 'welcome' : 'back');
    // Whoever comes back with nothing is lent to at the door.
    if (bj.isBroke(table)) {
      bj.borrow(table);
      purse.set(table.chips);
      say('broke');
    }
    showChips();
    showControls();
  }
  panel.show();
  sit.setAttribute('aria-expanded', 'true');
}
