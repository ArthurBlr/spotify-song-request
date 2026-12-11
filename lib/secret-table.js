// The table of the back room, dealt by the server: each player's shoe, the
// hand in play, and the chips, which live here and nowhere else. The rules are
// those of public/blackjack.js, imported as they are; here is who plays, what
// they may do next, and what their page may see of it. api/secret-table.js
// lets a browser play, once the back room is open to it.
//
// Chips belong to an OWNER, as the avatar items of lib/wardrobe.js do: the
// person for a browser that came in with a personal link, the visitor
// otherwise ('p:<person id>' or 'v:<visitor id>'). The chips a browser had as a
// plain visitor go to its person when it comes in with the link: all of them
// when the person had no purse yet, else the person keeps the larger of the
// two purses, never their sum. Only OWNERS_MAX owners are kept: past that, the
// one not seen for the longest goes.
//
// The first time an owner sits down, their page may bring the chips its
// browser kept before the table moved here: up to TAKEOVER_MAX of them are
// taken, once, and never again for that owner. A page that brings nothing
// starts with the stake of the table. Nothing else the page sends is taken,
// but the size of a bet, which the rules check.
//
// The house lends LOAN chips to a player who is broke, once every
// LOAN_EVERY_MS at most.
//
// The purse, for the other features of the page:
// - chipsOf(owner): the chips `owner` holds, 0 for an owner with no purse;
// - credit(owner, amount, why): adds `amount`, a whole number above 0; false,
//   and nothing changes, for any other amount or while the purses are not back
//   from the store;
// - debit(owner, amount, why): takes `amount` away; false, and nothing
//   changes, when the owner is short, for a bad amount, or while the purses
//   are not back;
// - settlePurse(visitorId, personId): the owner of a browser, its visitor's
//   chips moved to its person first. Call it with what finderOf (lib/wardrobe.js)
//   gives, before chipsOf, credit or debit.
// `why` is a few words, kept with the last MOVES_KEPT moves of each purse
// (movesOf). An owner's page shows the new count at its next look at the table.
// holdsPurse(owner) says whether there is a purse to show at all.
//
// Everyone plays their own game against the dealer, and the table shows them
// side by side: a browser holds a seat while its page has the table open
// (takeSeat, leaveSeat), and seatsBeside gives the hands of the others, the
// dealer's cards left out. Seats are kept in memory only.
//
// The purses are a snapshot of the store (dumpPurse, restorePurse), key
// sr:purse, written once someone has sat down. A hand still in play is written
// as called off, its bet back in the purse: after a restart, the table starts
// a new hand, and nobody has lost or won anything on the old one. Until the
// snapshot is back, the table waits: it opens neither empty nor twice.

import * as bj from '../public/blackjack.js';
import { changed, status } from './store.js';
import { ownerOf } from './wardrobe.js';

// The most chips a browser brings from before, once.
export const TAKEOVER_MAX = 5000;
// One loan of the house in this long, per owner.
export const LOAN_EVERY_MS = 10 * 60_000;
// Owners kept at most: past that, the one not seen for the longest goes.
export const OWNERS_MAX = 2000;
// The moves of credit and debit kept per purse.
export const MOVES_KEPT = 10;
const WHY_MAX = 60;
// When owners were last seen is written this often at most, when nothing else changes.
const SAVE_SEEN_MS = 5 * 60_000;

/** What the dealer says when a move cannot be played: the page shows it as his line. */
const REFUSALS = {
  bad_move: 'Je ne connais pas ce jeu-là.',
  not_seated: 'Assieds-toi d’abord.',
  in_play: 'Une main à la fois. Finis celle-là.',
  bad_bet: `Mise entre ${bj.MIN_BET} et ${bj.MAX_BET}, par ${bj.MIN_BET}, et pas plus que tes jetons.`,
  no_hand: 'Il n’y a pas de main en jeu. Mise d’abord.',
  no_double: 'Doubler, c’est sur les deux premières cartes, avec de quoi couvrir.',
  not_broke: 'Tu as encore de quoi jouer. La maison ne prête qu’aux fauchés.',
  loan_wait: 'La maison t’a déjà avancé de quoi jouer. Patience.',
};

let random = Math.random;
// The shoes shuffle with whatever `random` is at the time: the tests set it.
const shuffleWith = () => random();

const purses = new Map(); // owner -> purse, the least recently seen first
let used = false; // whether anyone ever sat down or was credited here: until then, no snapshot is written
let settled = false; // whether the snapshot is back, or there is none to wait for
let askedSave = 0;

/** Whether the snapshot is back, or there is no Redis to wait for: until then, the table waits. */
export function tableOpen() {
  if (!settled) {
    const { state } = status();
    if (state === 'off' || state === 'active') settled = true;
  }
  return settled;
}

/** Asks the store to write the purses. */
function save() {
  used = true;
  changed('purse');
}

/**
 * A purse: the chips and the table of one owner, a table of blackjack.js with
 * what the house adds to it. `ready` once its owner sat down (their browser's
 * chips were taken over, or the stake given); `loanAt` when the house last lent.
 * The shoe is shuffled at the first hand.
 */
function newPurse(now, chips = 0) {
  return {
    random: shuffleWith,
    shoe: [],
    chips,
    bet: 0,
    player: [],
    dealer: [],
    phase: 'bet',
    outcome: null,
    won: 0,
    doubled: false,
    shuffled: false,
    seen: now,
    ready: false,
    loanAt: null,
    moves: [],
  };
}

/** Whether `value` is an owner as ownerOf makes them, and as the snapshot takes them. */
const isOwner = (value) => typeof value === 'string' && /^[pv]:[\w-]{1,64}$/.test(value);

/** What a purse is worth with a hand in play called off: its bet back. */
const worth = (purse) => purse.chips + (purse.phase === 'play' ? purse.bet : 0);

/** The purse of `owner`, made when they have none: the one seen the longest ago goes when there are too many. */
function purseOf(owner, now) {
  let purse = purses.get(owner);
  if (!purse) {
    purse = newPurse(now);
    purses.set(owner, purse);
    while (purses.size > OWNERS_MAX) purses.delete(purses.keys().next().value);
  }
  return purse;
}

/** Owner `owner` was seen now: they go to the end of the line of those dropped first. */
function touch(owner, now) {
  const purse = purses.get(owner);
  if (!purse) return;
  purses.delete(owner);
  purse.seen = now;
  purses.set(owner, purse);
  if (now - askedSave >= SAVE_SEEN_MS) {
    askedSave = now;
    save();
  }
}

/**
 * The owner of the chips of a browser, visitor `visitorId`, that came in with
 * the link of person `personId` or without one; null without a visitor. The
 * chips it had as a plain visitor move to its person: all of them when the
 * person has no purse, else the person keeps the larger of the two.
 */
export function settlePurse(visitorId, personId = null, now = Date.now()) {
  const owner = ownerOf(visitorId, personId);
  if (!owner || !personId || !tableOpen()) return owner;
  const alone = purses.get(ownerOf(visitorId));
  if (!alone) return owner;
  purses.delete(ownerOf(visitorId));
  const theirs = purses.get(owner);
  if (!theirs) {
    purses.set(owner, alone);
  } else {
    // A hand in play on either side counts with its bet, and goes on.
    theirs.chips += Math.max(0, worth(alone) - worth(theirs));
    theirs.ready ||= alone.ready;
    theirs.loanAt = Math.max(theirs.loanAt ?? -Infinity, alone.loanAt ?? -Infinity);
    if (!Number.isFinite(theirs.loanAt)) theirs.loanAt = null;
  }
  touch(owner, now);
  save();
  return owner;
}

// --- What the page sees -------------------------------------------------------------------

const cardsOf = (cards) => cards.map(({ rank, suit }) => ({ rank, suit }));

/** The seconds before the house lends to this purse again: 0 when it would now. */
function loanIn(purse, now) {
  if (purse.loanAt === null) return 0;
  return Math.max(0, Math.ceil((purse.loanAt + LOAN_EVERY_MS - now) / 1000));
}

/**
 * The table as its player may see it. While the hand is in play, the dealer's
 * second card is not in it: `dealer` has his first card only, and `hole` says
 * that one more lies face down. Once the hand is over, `outcome` says how it
 * ended and `won` what came back, the bet included.
 */
function viewOf(purse, now) {
  const playing = purse.phase === 'play';
  const dealer = cardsOf(playing ? purse.dealer.slice(0, 1) : purse.dealer);
  const done = purse.phase === 'done';
  return {
    seated: purse.ready,
    chips: purse.chips,
    phase: purse.phase,
    bet: purse.bet,
    doubled: purse.doubled,
    shuffled: purse.shuffled,
    player: cardsOf(purse.player),
    dealer,
    hole: playing,
    totals: { player: bj.handValue(purse.player), dealer: bj.handValue(dealer) },
    outcome: done ? purse.outcome : null,
    won: done ? purse.won : 0,
    canDouble: bj.canDouble(purse),
    most: playing ? 0 : Math.min(purse.chips, bj.MAX_BET),
    broke: bj.isBroke(purse),
    loan: bj.LOAN,
    loanIn: loanIn(purse, now),
  };
}

/** The table of `owner` as their page may see it; an owner with no purse sees an empty one. */
export function look(owner, now = Date.now()) {
  const purse = purses.get(owner);
  if (purse) touch(owner, now);
  return viewOf(purse ?? newPurse(now), now);
}

// --- Who sits at the table -----------------------------------------------------------------

// A seat is held this long after its page last looked: the page looks every few seconds.
export const SEAT_MS = 10_000;
// The neighbours a page is shown at most.
export const SEATS_SHOWN = 6;
const seats = new Map(); // visitor id -> { owner, at }, the longest seated first

/** Takes away the seats whose page has not looked for SEAT_MS. */
function clearSeats(now) {
  for (const [id, held] of seats) if (now - held.at >= SEAT_MS) seats.delete(id);
}

/**
 * Browser `visitorId` has the table of `owner` open now: it holds a seat for
 * SEAT_MS. False, and no seat, for an owner who has not sat down.
 */
export function takeSeat(visitorId, owner, now = Date.now()) {
  if (!visitorId || !purses.get(owner)?.ready) return false;
  clearSeats(now);
  const held = seats.get(visitorId);
  // Whoever is seated keeps their place in the row.
  if (held) Object.assign(held, { owner, at: now });
  else seats.set(visitorId, { owner, at: now });
  return true;
}

/** Browser `visitorId` got up from the table. */
export function leaveSeat(visitorId) {
  seats.delete(visitorId);
}

/**
 * The others at the table, as browser `visitorId` playing for `owner` may see
 * them, the longest seated first: [{ visitorId, chips, phase, bet, doubled,
 * cards, outcome, won }], their own cards and never the dealer's. One seat per
 * owner, none for `owner` themselves, SEATS_SHOWN at most. `may` says which
 * visitors may be shown at all.
 */
export function seatsBeside(visitorId, owner, { may = () => true, now = Date.now() } = {}) {
  clearSeats(now);
  const shown = new Set([owner]);
  const beside = [];
  for (const [id, held] of seats) {
    if (beside.length === SEATS_SHOWN) break;
    const purse = purses.get(held.owner);
    if (id === visitorId || shown.has(held.owner) || !purse?.ready || !may(id)) continue;
    shown.add(held.owner);
    const dealt = purse.phase !== 'bet';
    const done = purse.phase === 'done';
    beside.push({
      visitorId: id,
      chips: purse.chips,
      phase: purse.phase,
      bet: dealt ? purse.bet : 0,
      doubled: dealt && purse.doubled,
      cards: dealt ? cardsOf(purse.player) : [],
      outcome: done ? purse.outcome : null,
      won: done ? purse.won : 0,
    });
  }
  return beside;
}

// --- Playing -------------------------------------------------------------------------------

/** What the chips a browser brings are worth here: a whole number from 0, TAKEOVER_MAX at most; the stake otherwise. */
export function broughtChips(chips) {
  return Number.isSafeInteger(chips) && chips >= 0 ? Math.min(chips, TAKEOVER_MAX) : bj.STAKE;
}

/** Why `move` cannot be played on `purse` now, or null when it can. */
function refusal(purse, move, bet, now) {
  if (move === 'sit') return null;
  if (!purse?.ready) return 'not_seated';
  switch (move) {
    case 'deal':
      if (purse.phase === 'play') return 'in_play';
      return bj.canBet(purse, bet) ? null : 'bad_bet';
    case 'hit':
    case 'stand':
      return purse.phase === 'play' ? null : 'no_hand';
    case 'double':
      if (purse.phase !== 'play') return 'no_hand';
      return bj.canDouble(purse) ? null : 'no_double';
    case 'borrow':
      if (purse.phase === 'play') return 'in_play';
      if (!bj.isBroke(purse)) return 'not_broke';
      return loanIn(purse, now) ? 'loan_wait' : null;
    default:
      return 'bad_move';
  }
}

/**
 * Plays `move` at the table of `owner`: 'sit', 'deal' with `bet`, 'hit',
 * 'stand', 'double' or 'borrow'. 'sit' takes over the `chips` the browser
 * brings the first time only. Returns { table }, the table after the move as
 * its player may see it, or { error, message, table } when the move cannot be
 * played now: then nothing has changed.
 */
export function play(owner, move, { bet, chips } = {}, now = Date.now()) {
  if (!tableOpen()) return { error: 'counting', message: 'Le croupier recompte la caisse. Reviens dans un instant.', table: null };
  if (!isOwner(owner)) return { error: 'bad_move', message: REFUSALS.bad_move, table: null };
  const known = purses.get(owner);
  const why = refusal(known, move, bet, now);
  if (why) {
    if (known) touch(owner, now);
    return { error: why, message: REFUSALS[why], table: viewOf(known ?? newPurse(now), now) };
  }
  const purse = purseOf(owner, now);
  const seated = purse.ready;
  if (move === 'sit' && !seated) {
    purse.ready = true;
    purse.chips += broughtChips(chips);
  } else if (move === 'deal') {
    bj.deal(purse, bet);
  } else if (move === 'hit') {
    bj.hit(purse);
  } else if (move === 'stand') {
    bj.stand(purse);
  } else if (move === 'double') {
    bj.double(purse);
  } else if (move === 'borrow') {
    bj.borrow(purse);
    purse.loanAt = now;
  }
  touch(owner, now);
  // Sitting down again changes nothing.
  if (move !== 'sit' || !seated) save();
  return { table: viewOf(purse, now) };
}

// --- The purse, for the other features ----------------------------------------------------

const isAmount = (amount) => Number.isSafeInteger(amount) && amount > 0;
const cleanWhy = (why) => String(why ?? '').replace(/\s+/g, ' ').trim().slice(0, WHY_MAX);

/** The chips `owner` holds: 0 for an owner with no purse. A bet in play is not in them. */
export function chipsOf(owner) {
  return purses.get(owner)?.chips ?? 0;
}

/** Whether `owner` has a purse at all: they sat down at the table once, or were given chips. */
export function holdsPurse(owner) {
  return purses.has(owner);
}

/** The last moves of credit and debit of `owner`, oldest first: [{ at, amount, why }], `amount` below 0 for a debit. */
export function movesOf(owner) {
  return (purses.get(owner)?.moves ?? []).map(([at, amount, why]) => ({ at, amount, why }));
}

function move(owner, amount, why, now) {
  const purse = purseOf(owner, now);
  purse.chips += amount;
  purse.moves.push([now, amount, cleanWhy(why)]);
  if (purse.moves.length > MOVES_KEPT) purse.moves.splice(0, purse.moves.length - MOVES_KEPT);
  touch(owner, now);
  save();
  return true;
}

/** Adds `amount` chips to the purse of `owner`, for `why`. False, and nothing changes, for a bad amount or while the purses are not back. */
export function credit(owner, amount, why, now = Date.now()) {
  if (!isOwner(owner) || !isAmount(amount) || !tableOpen()) return false;
  return move(owner, amount, why, now);
}

/** Takes `amount` chips from the purse of `owner`, for `why`. False, and nothing changes, when they are short, for a bad amount, or while the purses are not back. */
export function debit(owner, amount, why, now = Date.now()) {
  if (!isAmount(amount) || !tableOpen() || chipsOf(owner) < amount) return false;
  return move(owner, -amount, why, now);
}

// --- Snapshot ------------------------------------------------------------------------------
// What the store keeps (lib/store.js): each owner with when they were last
// seen, their chips with any bet in play given back, whether they sat down,
// when the house last lent to them, and their last moves. Not the shoes, nor
// the hands.

const isMove = (entry) =>
  Array.isArray(entry) && entry.length === 3 && Number.isFinite(entry[0]) && Number.isSafeInteger(entry[1]) && typeof entry[2] === 'string' && entry[2].length <= WHY_MAX;
const isEntry = (entry) =>
  Array.isArray(entry) &&
  entry.length === 6 &&
  isOwner(entry[0]) &&
  Number.isFinite(entry[1]) &&
  Number.isSafeInteger(entry[2]) &&
  entry[2] >= 0 &&
  typeof entry[3] === 'boolean' &&
  (entry[4] === null || Number.isFinite(entry[4])) &&
  Array.isArray(entry[5]) &&
  entry[5].length <= MOVES_KEPT &&
  entry[5].every(isMove);

/** The purses as plain data; null while nobody ever sat down or was credited here. */
export function dumpPurse() {
  if (!used && !purses.size) return null;
  return {
    v: 1,
    owners: [...purses].map(([owner, purse]) => [owner, purse.seen, worth(purse), purse.ready, purse.loanAt, purse.moves.map((one) => [...one])]),
  };
}

/**
 * Puts back what `dumpPurse` gave, in place of the purses in memory: none
 * until then, as the table waits for it. Every table is between two hands.
 * Returns false, and changes nothing, when `data` is not a snapshot of this
 * version.
 */
export function restorePurse(data) {
  const valid = data?.v === 1 && Array.isArray(data.owners) && data.owners.every(isEntry) && new Set(data.owners.map((entry) => entry[0])).size === data.owners.length;
  if (!valid) return false;
  purses.clear();
  const sorted = [...data.owners].sort((a, b) => a[1] - b[1]);
  for (const [owner, seen, chips, ready, loanAt, moves] of sorted) {
    purses.set(owner, Object.assign(newPurse(seen, chips), { ready, loanAt, moves: moves.map((one) => [...one]) }));
  }
  while (purses.size > OWNERS_MAX) purses.delete(purses.keys().next().value);
  used = true;
  return true;
}

/** Forgets every purse. Tests start from here; `random` shuffles the shoes made from then on. */
export function resetPurse({ random: shuffle = Math.random } = {}) {
  random = shuffle;
  purses.clear();
  seats.clear();
  used = false;
  settled = false;
  askedSave = 0;
}
