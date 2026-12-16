// The table of the back room, close up: what Table.svelte draws, and how the
// page plays at it. One table for everyone down here (api/secret-table.js):
// one dealer, one round at a time, each player their own hand. The page holds
// a seat while the table is open and looks at it every LOOK_MS: what the
// server answers is laid on the cloth, the new cards one after the other, and
// the others' hands at their places. The server deals and keeps the chips:
// this page shows what it answers, and decides nothing but the bet it puts
// forward. The rules (lib/secret/blackjack.js) give the totals it writes.
//
// This file comes with main.svelte.js, on the way down: the room sits down
// with it at once, for the count of chips on its chip over the floor. The
// component comes when the table is first opened.

import { flushSync } from 'svelte';

import * as bj from '../../../lib/secret/blackjack.js';

const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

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

const LOOK_MS = 1000;
// Between two cards of a deal, and between two the dealer draws.
const DEAL_MS = 280;
const DRAW_MS = 520;
// A page that let this many rounds go by only watches: the others stop waiting for its bet.
const WATCHES_AFTER = 2;
// The places around the table (lib/secret-table.js). This page's own is drawn at the
// bottom, with its cards large; the others follow round the table from there.
export const PLACES = 7;
export const CHIPS = bj.CHIPS;

/** "1 000": a count of chips as the page writes its numbers. */
const count = (chips) => chips.toLocaleString('fr-FR');
const cardKey = ({ rank, suit }) => `${rank}${suit}`;

// What a hand in progress meets when its player has gone back up meanwhile.
const LEFT = new Error('left the table');

let page = null; // { api, chips(n), flick() }: the room's ways (secret-room.js)
let inside = false; // whether the page is down there
let panel = null; // the dialog of the table, once Table.svelte drew it

let table = null; // the table as the server last told it
let bet = 0; // the chips put forward for the next hand
let lastBet = 0;
let busy = false; // an answer or cards are on their way: the buttons wait
let first = true; // the first time this page sits at the table
let lending = 0; // the countdown to the next loan of the house
let retrying = 0;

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
let ids = 0; // each card laid is a node of its own

/** What the table shows as it is first drawn: nothing yet. */
const bare = () => ({
  chips: '',
  line: '',
  pot: { label: 'Mise', down: '', brought: '', lost: false },
  hands: { bank: { cards: [], back: null }, mine: { cards: [], back: null } },
  totals: { bank: { text: '', over: false, best: false }, mine: { text: '', over: false, best: false } },
  result: { outcome: undefined, text: '' },
  looking: false,
  spots: [...Array(PLACES).keys()].map((at) => ({ at, told: false, hidden: false, seat: null })),
  controls: { wait: '', waitShown: true, betsShown: true, movesShown: true, chips: {}, clear: false, deal: false, hit: false, stand: false, double: false },
});

/** What Table.svelte draws. */
export const view = $state(bare());

// --- The way in, and the way back up --------------------------------------------------------

/** The page is down there: `ways` are the room's, { api, chips(n), flick() }. */
export function arrive(ways) {
  page = ways;
  inside = true;
}

/** The page goes back up: its seat is let go, and a hand left in the middle stands. */
export function depart() {
  inside = false;
  getUp();
  clearInterval(lending);
  clearTimeout(retrying);
  bet = 0;
}

/** Table.svelte drew the table, `node` its dialog: it is as new. */
export function attach(node) {
  panel = node;
  Object.assign(view, bare());
}

/** The table left the page. */
export function detach(node) {
  if (panel === node) panel = null;
}

/** Whether the table is open. */
export const tableOpen = () => Boolean(panel?.open);

const part = (name) => panel.querySelector(`.bj-${name}`);

/**
 * A beat between two cards; none for those who asked their system for less
 * motion. It ends the hand in progress if the table is gone when it is over.
 */
async function beat(ms) {
  const here = panel;
  if (!still) await new Promise((done) => setTimeout(done, ms));
  if (panel !== here) throw LEFT;
}

// --- The cloth --------------------------------------------------------------------------------

/** A card as Table.svelte draws it: a node of its own, `delay` before it lands, `turned` once face down. */
function laid({ rank, suit }, more = {}) {
  ids += 1;
  const index = bj.SUITS.indexOf(suit);
  return { id: ids, rank, key: cardKey({ rank, suit }), red: index === 1 || index === 2, suit: index, label: `${RANK_NAMES[rank] ?? rank} de ${SUIT_NAMES[index]}`, delay: null, turned: false, ...more };
}

function say(line) {
  view.line = LINES[line] ?? line;
}

/** A hand as its owner reads it: "7/17" while an ace can still count for one. */
function reading(cards) {
  const { total, soft } = bj.handValue(cards);
  return soft && total < 21 ? `${total - 10}/${total}` : String(total);
}

function showTotal(name, cards, final = false) {
  const { total } = bj.handValue(cards);
  view.totals[name] = { text: cards.length ? (final ? String(total) : reading(cards)) : '', over: total > 21, best: total === 21 };
}

/**
 * Brings the hand `name`, 'bank' or 'mine', to `cards`: the cards already there
 * stay, the new ones land one after the other, `step` apart from `start` on,
 * and the total follows them. `hole` lays one more face down; without it, a
 * card that lay face down is turned first. `final` writes the total as it
 * counts in the end. Returns the wait until the last one is down.
 */
function layHand(name, cards, { hole = false, final = false, start = 0, step = DRAW_MS } = {}) {
  const hand = view.hands[name];
  const here = panel;
  const faces = hand.cards;
  const follows = faces.length <= cards.length && faces.every((one, i) => one.key === cardKey(cards[i])) && !(hand.back && hole && faces.length !== cards.length);
  if (!follows) {
    hand.cards = [];
    hand.back = null;
  }
  for (const timer of totals[name].splice(0)) clearTimeout(timer);
  const pace = (ms) => (still ? 0 : ms);
  let shown = hand.cards.length;
  let at = pace(start);
  const totalAt = (held, when) => {
    const write = () => panel === here && showTotal(name, cards.slice(0, held), final && held === cards.length);
    if (when) totals[name].push(setTimeout(write, when));
    else write();
  };
  totalAt(shown, 0);
  if (hand.back && !hole) {
    hand.back = null;
    // The card that lay face down is turned where it lay, the last one.
    if (cards.length > shown) {
      hand.cards.push(laid(cards[shown], { turned: true }));
      shown += 1;
      totalAt(shown, 0);
      at = pace(DRAW_MS);
    }
  }
  for (; shown < cards.length; shown += 1) {
    hand.cards.push(laid(cards[shown], { delay: at }));
    totalAt(shown + 1, at);
    at += pace(step);
  }
  if (hole && !hand.back) {
    ids += 1;
    hand.back = { id: ids, delay: at };
    at += pace(step);
  }
  return at;
}

/** The count of chips, on the table and on its chip over the floor: the server's. */
export function showChips(chips = table?.chips) {
  if (chips === undefined) return;
  if (panel) view.chips = count(chips);
  page?.chips(chips);
}

/** Whether the end of the round on the table has been shown here: its results may be written. */
const settledHere = () => table.round.phase === 'done' && shownEnd === table.round.n && !revealing;

/** The bet, beside the dealer: what is put forward, what is down, then what the hand brought. */
function showPot() {
  const pot = view.pot;
  const down = table.phase === 'play' || table.staked || (table.phase === 'done' && !settledHere());
  pot.label = down && table.doubled ? 'Mise doublée' : 'Mise';
  pot.down = down ? count(table.bet) : bet ? count(bet) : '—';
  let brought = '';
  if (table.phase === 'done' && settledHere()) {
    const net = table.won - table.bet;
    brought = net > 0 ? `+${count(net)}` : net < 0 ? `−${count(-net)}` : 'rendue';
    pot.lost = net < 0;
  }
  pot.brought = brought;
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
  const controls = view.controls;
  const waited = table ? waitingFor() : 'Le croupier arrive.';
  const playing = table?.phase === 'play' && !waited;
  controls.waitShown = Boolean(waited);
  controls.wait = waited ?? '';
  controls.betsShown = !waited && !playing;
  controls.movesShown = playing;
  if (!table) return;
  controls.chips = Object.fromEntries(bj.CHIPS.map((chip) => [chip, busy || bet + chip > table.most]));
  controls.clear = busy || !bet;
  controls.deal = busy || !table.most || !bj.canBet(table, bet);
  controls.hit = busy;
  controls.stand = busy;
  controls.double = busy || !table.canDouble;
  // The keyboard follows the hand: from the bet to the card, and back.
  if (focus && !busy && !waited && panel) {
    flushSync();
    (playing ? part('hit') : part('deal').disabled ? panel.querySelector('.bj-chip:not(:disabled)') : part('deal'))?.focus();
  }
  showPot();
}

/** A chip of `chip` more on the bet put forward. */
export function stake(chip) {
  if (busy || !table || bet + chip > table.most) return;
  bet += chip;
  missed = 0;
  if (bet === bj.MAX_BET) say('capped');
  showControls();
  flushSync();
  if (part('deal').disabled === false && document.activeElement?.disabled) part('deal').focus();
}

/** Takes the bet put forward back. */
export function unstake() {
  if (busy) return;
  bet = 0;
  showControls();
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

/** What the place `at` shows of the neighbour `seat`, null for a free one: the cards already down stay, the new ones land. */
function spotOf(at, seat) {
  if (!seat) return null;
  const before = view.spots[at].seat;
  let cards = before?.key === seat.key ? before.cards : [];
  if (cards.length > seat.cards.length || cards.some((one, i) => one.key !== cardKey(seat.cards[i]))) cards = [];
  cards = [...cards, ...seat.cards.slice(cards.length).map((card) => laid(card))];
  const { total } = bj.handValue(seat.cards);
  const state = seatState(seat);
  return {
    who: seat,
    key: seat.key,
    name: seat.name || 'Anonyme',
    outcome: seat.outcome ?? '',
    cards,
    total: { text: seat.phase === 'done' ? String(total) : reading(seat.cards), over: total > 21, best: total === 21 },
    state,
    said: seat.outcome ? `${RESULTS[seat.outcome]}, ${state}` : null,
    chips: count(seat.chips),
  };
}

/** Shows the others around the table, each at their place as seen from this one. */
function showSeats() {
  const mine = table.place;
  // Without a place of its own (the table is full), this page looks from the side: the seven are all others.
  view.looking = mine === null;
  const around = new Map(others.map((seat) => [mine === null ? seat.place : (seat.place - mine + PLACES) % PLACES, seat]));
  view.spots = view.spots.map(({ at }) => {
    const hidden = at === 0 && mine !== null;
    return { at, told: true, hidden, seat: spotOf(at, hidden ? null : around.get(at)) };
  });
}

// --- What the server says --------------------------------------------------------------

/** A trouble with the server, as the dealer tells it: `table`, when it came with one, is the truth. */
class Refused extends Error {
  constructor(line, told) {
    super(line);
    this.table = told;
  }
}

/** Sends `move` to the table, or looks at it without one: { table, seats } as the server has them after. */
async function ask(move) {
  if (move) sent += 1;
  // A page that only watches says so: the others' cards do not wait for its bet.
  const look = `/api/secret-table?seats=1${missed >= WATCHES_AFTER ? '&watch=1' : ''}`;
  try {
    return await (move ? page.api('/api/secret-table', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(move) }) : page.api(look));
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    const line = err.code === 'network' ? LINES.offline : (err.data?.message ?? LINES.lost);
    throw new Refused(line, err.data?.table ?? null);
  }
}

/** Sits down: the chips this browser kept come along the first time, and are forgotten once the server has them. */
export async function sitDown() {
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
    void during(async () => {
      await beat(1400);
      await lend();
    });
  }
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
      page.flick();
      lead = still ? 0 : 4 * DEAL_MS + 300;
    }
    revealing = setTimeout(() => {
      if (panel !== here) return;
      layHand('mine', table.player);
      const took = layHand('bank', table.dealer);
      revealing = setTimeout(
        () => {
          if (panel !== here) return;
          revealing = 0;
          shownEnd = round.n;
          conclude();
          const next = queued;
          queued = null;
          if (next) take(next);
          else render();
        },
        took + (still ? 0 : 350),
      );
    }, lead);
  } else if (round.phase === 'play' && laidRound !== round.n) {
    // The cards are dealt: one each, then the second, the dealer's face down.
    laidRound = round.n;
    layHand('mine', table.player, { step: 2 * DEAL_MS });
    layHand('bank', table.dealer, { hole: table.hole, start: DEAL_MS, step: 2 * DEAL_MS });
    page.flick();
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
  const outcome = table.outcome && (table.outcome === 'bust' || settledHere()) ? table.outcome : '';
  if (view.result.outcome !== outcome) view.result = { outcome, text: outcome ? RESULTS[outcome] : '' };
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
  page.api('/api/secret-table', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ move: 'up' }) }).catch(() => {});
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
    void during(async () => {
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
export const dealHand = () =>
  during(async () => {
    if (!table.most || !bj.canBet(table, bet)) return;
    missed = 0;
    take(await ask({ move: 'deal', bet }));
    if (table.staked) say('staked');
  });

/** A card for the player, asked for or bought by doubling. */
export const draw = (move, line) =>
  during(async () => {
    take(await ask({ move }));
    if (table.outcome === 'bust') say('bust');
    else if (line) say(line);
    else if (table.standing || table.phase === 'done') say('twentyOne');
  });

export const standHand = () =>
  during(async () => {
    take(await ask({ move: 'stand' }));
    say(table.standing ? 'waits' : 'stands');
  });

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

/**
 * Opens the table, drawn just now when `built`: seated first, then the looks,
 * as the server gives a seat to who sat down only.
 */
export function open(built) {
  fresh = true;
  missed = 0;
  showControls();
  panel.show();
  if (built) {
    void during(join).finally(() => {
      void watch();
    });
  } else {
    say('back');
    void watch();
  }
}

/** Closes the table: its seat is let go, and a hand left in play stands. */
export function fold() {
  panel?.close();
  getUp();
}

/** The chips the counter or the wheel have from the server: the table and its chip show them too. */
export function chipsFrom(chips) {
  if (table) table.chips = chips;
  if (!busy) showChips(chips);
}

/** The chips the server last gave, null before it gave any: what the chip of the table shows. */
export const heldChips = () => table?.chips ?? null;
