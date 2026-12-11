// The table of the back room, dealt by the server: one table for everyone who
// is down there, with one shoe and one dealer. The rules are those of
// public/blackjack.js, imported as they are; here is who plays, the round they
// play together, the chips, and what each page may see of it.
// api/secret-table.js lets a browser play, once the back room is open to it.
//
// A ROUND goes through three phases:
// - 'bet': the players put their bets down. The first bet opens the round; the
//   cards are dealt as soon as everyone seated has bet, BET_MS after that
//   first bet at the latest. A player alone is dealt at once.
// - 'play': each player who bet has two cards, the dealer one and one face
//   down. Everyone plays their own hand against the same dealer, all at the
//   same time: a card, stand, or double. The round ends when every hand
//   stands, PLAY_MS after the deal at the latest: whoever has not played by
//   then stands, and so does a player whose page left the table.
// - 'done': the dealer turned his card and drew once for all, and each hand
//   was paid. The cards stay on the table until the next first bet.
// Nothing here runs on a timer: the round moves on when someone looks at the
// table or plays, and the pages at the table look every second.
//
// A browser holds a SEAT while its page has the table open (takeSeat,
// leaveSeat): the seats say who is waited for before the deal, and who is
// shown around the table (seatsBeside), each with the hand they play. A page
// that only watches says so, and its bet is not waited for. The table has
// PLACES places, numbered around it from 0: a seat takes the lowest one free
// and keeps it, and a hand lies at the place of who plays it until the next
// round, or until someone else needs the place of a player who is gone. With
// every place taken, one more browser may look, and plays once a place is free.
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
// The purses are a snapshot of the store (dumpPurse, restorePurse), key
// sr:purse, written once someone has sat down. A bet on a round that is not
// over is written as called off, back in its purse: after a restart, the table
// starts a new round, and nobody has lost or won anything on the old one. Until
// the snapshot is back, the table waits: it opens neither empty nor twice.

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
// The others seated have this long to bet after the first bet of a round.
export const BET_MS = 6_000;
// The players have this long to play their hands, all together.
export const PLAY_MS = 30_000;
// The places around the table: as many hands in one round at most.
export const PLACES = 7;
// A seat is held this long after its page last looked: the page looks every second.
export const SEAT_MS = 8_000;
const WHY_MAX = 60;
// When owners were last seen is written this often at most, when nothing else changes.
const SAVE_SEEN_MS = 5 * 60_000;

/** What the dealer says when a move cannot be played: the page shows it as his line. */
const REFUSALS = {
  bad_move: 'Je ne connais pas ce jeu-là.',
  not_seated: 'Assieds-toi d’abord.',
  in_play: 'Une main à la fois. Finis celle-là.',
  dealt: 'Les jeux sont faits. Tu entres à la prochaine.',
  staked: 'Ta mise est posée. Les cartes arrivent.',
  full: 'La table est pleine. Tu entres à la prochaine.',
  bad_bet: `Mise entre ${bj.MIN_BET} et ${bj.MAX_BET}, par ${bj.MIN_BET}, et pas plus que tes jetons.`,
  no_hand: 'Il n’y a pas de main en jeu. Mise d’abord.',
  served: 'Tu es servi. On attend les autres.',
  no_double: 'Doubler, c’est sur les deux premières cartes, avec de quoi couvrir.',
  not_broke: 'Tu as encore de quoi jouer. La maison ne prête qu’aux fauchés.',
  loan_wait: 'La maison t’a déjà avancé de quoi jouer. Patience.',
};

let random = Math.random;

const purses = new Map(); // owner -> purse, the least recently seen first
const seats = new Map(); // visitor id -> { owner, at, watching, place }, the longest seated first
let used = false; // whether anyone ever sat down or was credited here: until then, no snapshot is written
let settled = false; // whether the snapshot is back, or there is none to wait for
let askedSave = 0;

/**
 * The round on the table. `n` counts them; `hands` are those of the players
 * who bet, by owner, in the order they did: { bet, doubled, cards, standing,
 * outcome, won, place, visitorId }, `visitorId` being the browser that bet, if
 * one did. `dealAt` is when the cards are dealt at the latest, once a first bet is
 * down; `endAt` when the hands still played stand by themselves.
 */
const newRound = (n = 0, shoe = []) => ({ n, phase: 'bet', shoe, shuffled: false, dealer: [], hands: new Map(), dealAt: null, endAt: null });
let round = newRound();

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
 * A purse: the chips of one owner. `ready` once its owner sat down (their
 * browser's chips were taken over, or the stake given); `loanAt` when the
 * house last lent; `last` how their last hand ended, { n, bet, outcome, won },
 * for a page that was not looking when it did.
 */
function newPurse(now, chips = 0) {
  return { chips, seen: now, ready: false, loanAt: null, moves: [], last: null };
}

/** Whether `value` is an owner as ownerOf makes them, and as the snapshot takes them. */
const isOwner = (value) => typeof value === 'string' && /^[pv]:[\w-]{1,64}$/.test(value);

/** The hand `owner` has in a round that is not over, if any: its bet is still on the table. */
const liveHand = (owner) => (round.phase === 'done' ? null : (round.hands.get(owner) ?? null));

/** What the purse of `owner` is worth with the round called off: its bet back. */
const worth = (owner, purse) => purse.chips + (liveHand(owner)?.bet ?? 0);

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
  const before = ownerOf(visitorId);
  const alone = purses.get(before);
  if (!alone) return owner;
  const theirs = purses.get(owner);
  const hand = liveHand(before);
  if (!theirs) {
    purses.set(owner, alone);
    // The hand the visitor plays is their person's from now on, at the same place.
    if (hand) round.hands = new Map([...round.hands].map(([who, one]) => [who === before ? owner : who, one]));
  } else {
    // A bet on either side counts; the visitor's own hand is called off, the person's goes on.
    theirs.chips += Math.max(0, worth(before, alone) - worth(owner, theirs));
    theirs.ready ||= alone.ready;
    theirs.loanAt = Math.max(theirs.loanAt ?? -Infinity, alone.loanAt ?? -Infinity);
    if (!Number.isFinite(theirs.loanAt)) theirs.loanAt = null;
    if (hand) round.hands.delete(before);
  }
  purses.delete(before);
  for (const held of seats.values()) if (held.owner === before) held.owner = owner;
  touch(owner, now);
  save();
  return owner;
}

// --- Who sits at the table -----------------------------------------------------------------

/** Takes away the seats whose page has not looked for SEAT_MS. */
function clearSeats(now) {
  for (const [id, held] of seats) if (now - held.at >= SEAT_MS) seats.delete(id);
}

/**
 * The lowest place nobody holds, null when every one is taken: a place is held
 * by a seat, and by a hand of the round unless `handsGo`, for a round about to
 * be cleared.
 */
function freePlace(handsGo = false) {
  const taken = new Set();
  for (const held of seats.values()) taken.add(held.place);
  if (!handsGo) for (const hand of round.hands.values()) taken.add(hand.place);
  for (let place = 0; place < PLACES; place += 1) if (!taken.has(place)) return place;
  return null;
}

/**
 * A place for a browser that sits down: the lowest free one, else that of a
 * hand left on the table by someone who is gone, once its round is over. Null
 * when the table is full.
 */
function placeToTake() {
  const free = freePlace();
  if (free !== null || round.phase !== 'done') return free;
  const seated = new Set([...seats.values()].map((held) => held.owner));
  for (const [owner, hand] of round.hands) {
    if (seated.has(owner)) continue;
    round.hands.delete(owner);
    return hand.place;
  }
  return null;
}

/** The place of `owner` at the table: that of their hand, else of a browser of theirs that is seated; null without one. */
function placeOf(owner, handsGo = false) {
  const hand = handsGo ? null : round.hands.get(owner);
  if (hand) return hand.place;
  for (const held of seats.values()) if (held.owner === owner && held.place !== null) return held.place;
  return null;
}

/**
 * Browser `visitorId` has the table open now, for `owner`: it holds a seat for
 * SEAT_MS, at a place it keeps. `watching` is for a page that lets the rounds
 * go by: the others' cards do not wait for its bet. False, and no seat, for an
 * owner who has not sat down.
 */
export function takeSeat(visitorId, owner, now = Date.now(), { watching = false } = {}) {
  if (!visitorId || !purses.get(owner)?.ready) return false;
  clearSeats(now);
  const held = seats.get(visitorId);
  // Whoever is seated keeps their place; with none yet, the table had been full.
  const place = held?.place ?? placeOf(owner) ?? placeToTake();
  if (held) Object.assign(held, { owner, at: now, watching, place });
  else seats.set(visitorId, { owner, at: now, watching, place });
  return true;
}

/** Browser `visitorId` got up from the table: a hand it was playing stands. */
export function leaveSeat(visitorId, now = Date.now()) {
  seats.delete(visitorId);
  advance(now);
}

/** Whether someone seated at a place, and not only watching, has not bet yet on the round that opens. */
function someoneWaited() {
  for (const { owner, watching, place } of seats.values()) {
    if (!watching && place !== null && purses.get(owner)?.ready && !round.hands.has(owner)) return true;
  }
  return false;
}

// --- The round -----------------------------------------------------------------------------

function drawCard() {
  if (!round.shoe.length) round.shoe = bj.newShoe(random);
  return round.shoe.pop();
}

/** The dealer turns his card and draws once for all, and every hand is paid. */
function finish() {
  const hands = [...round.hands];
  // He draws only when a hand is left to beat: neither over, nor a blackjack paid as it is.
  if (hands.some(([, hand]) => !bj.isBust(hand.cards) && !bj.isBlackjack(hand.cards))) {
    while (bj.dealerDraws(round.dealer)) round.dealer.push(drawCard());
  }
  for (const [owner, hand] of hands) {
    hand.standing = true;
    hand.outcome = bj.outcomeOf(hand.cards, round.dealer);
    hand.won = bj.payout(hand.outcome, hand.bet);
    const purse = purses.get(owner);
    if (!purse) continue;
    purse.chips += hand.won;
    purse.last = { n: round.n, bet: hand.bet, outcome: hand.outcome, won: hand.won };
  }
  round.phase = 'done';
  round.dealAt = null;
  round.endAt = null;
  save();
}

/** Two cards each, the dealer's second one face down for the pages. A blackjack of his ends the round at once. */
function deal(now) {
  round.shuffled = round.shoe.length < bj.LOW_SHOE;
  if (round.shuffled) round.shoe = bj.newShoe(random);
  const hands = [...round.hands.values()];
  for (let i = 0; i < 2; i += 1) {
    for (const hand of hands) hand.cards.push(drawCard());
    round.dealer.push(drawCard());
  }
  round.phase = 'play';
  round.dealAt = null;
  round.endAt = now + PLAY_MS;
  for (const hand of hands) hand.standing = bj.isBlackjack(hand.cards);
  if (bj.isBlackjack(round.dealer) || hands.every((hand) => hand.standing)) finish();
}

/** Moves the round on to where it is at `now`: the deal once the bets are in, the end once every hand stands. */
function advance(now) {
  clearSeats(now);
  if (round.phase === 'bet' && round.dealAt !== null && (now >= round.dealAt || !someoneWaited())) deal(now);
  if (round.phase !== 'play') return;
  for (const hand of round.hands.values()) {
    // Out of time, or their page left the table.
    if (!hand.standing && (now >= round.endAt || (hand.visitorId && !seats.has(hand.visitorId)))) hand.standing = true;
  }
  if ([...round.hands.values()].every((hand) => hand.standing)) finish();
}

// --- What the page sees -------------------------------------------------------------------

const cardsOf = (cards) => cards.map(({ rank, suit }) => ({ rank, suit }));
const secondsTo = (at, now) => (at === null ? 0 : Math.max(0, Math.ceil((at - now) / 1000)));

/** The seconds before the house lends to this purse again: 0 when it would now. */
function loanIn(purse, now) {
  if (purse.loanAt === null) return 0;
  return Math.max(0, Math.ceil((purse.loanAt + LOAN_EVERY_MS - now) / 1000));
}

/** Broke: not enough chips left for the smallest bet, and no bet on the table. */
const isBroke = (owner, purse) => purse.chips < bj.MIN_BET && !liveHand(owner);

/** Doubling is for the first two cards of a hand still played, with the chips to match the bet. */
const mayDouble = (purse, hand) => round.phase === 'play' && Boolean(hand) && !hand.standing && hand.cards.length === 2 && purse.chips >= hand.bet;

/**
 * The table as the page of `owner` may see it. `phase` is the player's own:
 * 'bet' while they have no cards (`staked` once their bet is down), then that
 * of the round they are in. While it is played, the dealer's second card is
 * not in it: `dealer` has his first card only, and `hole` says that one more
 * lies face down. `standing` says the player is done while others still play.
 * `outcome` says how their hand ended, a bust as soon as it happens, and `won`
 * what came back, the bet included. `place` is where they sit, null for who
 * has no place. `round` is the table's: { n, phase, hands, dealsIn, endsIn },
 * the last two in seconds. `last` is how the player's last
 * hand ended, { n, bet, outcome, won }, whatever the table has moved on to.
 */
function viewOf(owner, purse, now) {
  const hand = round.hands.get(owner) ?? null;
  const playing = round.phase === 'play';
  const done = round.phase === 'done';
  const dealer = cardsOf(playing ? round.dealer.slice(0, 1) : round.dealer);
  const player = cardsOf(hand?.cards ?? []);
  // A bet is taken between two rounds, and while one opens from whoever has none down.
  const mayBet = done || (!playing && !hand);
  return {
    seated: purse.ready,
    chips: purse.chips,
    place: placeOf(owner),
    phase: hand ? round.phase : 'bet',
    staked: Boolean(hand) && round.phase === 'bet',
    bet: hand?.bet ?? 0,
    doubled: hand?.doubled ?? false,
    shuffled: round.shuffled,
    player,
    dealer,
    hole: playing,
    standing: playing && Boolean(hand?.standing),
    totals: { player: bj.handValue(player), dealer: bj.handValue(dealer) },
    outcome: hand?.outcome ?? null,
    won: done && hand ? hand.won : 0,
    canDouble: mayDouble(purse, hand),
    most: mayBet ? Math.min(purse.chips, bj.MAX_BET) : 0,
    broke: isBroke(owner, purse),
    loan: bj.LOAN,
    loanIn: loanIn(purse, now),
    last: purse.last ? { ...purse.last } : null,
    round: {
      n: round.n,
      phase: round.phase,
      hands: round.hands.size,
      dealsIn: round.phase === 'bet' ? secondsTo(round.dealAt, now) : 0,
      endsIn: playing ? secondsTo(round.endAt, now) : 0,
    },
  };
}

/** The table as the page of `owner` may see it; an owner with no purse sees it with no chips. */
export function look(owner, now = Date.now()) {
  advance(now);
  const purse = purses.get(owner);
  if (purse) touch(owner, now);
  return viewOf(owner, purse ?? newPurse(now), now);
}

/**
 * The others around the table, as browser `visitorId` playing for `owner` may
 * see them, by place: those with a hand in the round, and the others seated
 * at a place. Each is { place, visitorId, chips, phase, bet, doubled, cards,
 * standing, outcome, won }, `phase` being their own as viewOf gives it. One
 * per owner, none for `owner` themselves. `may` says which visitors may be
 * shown while they have no hand.
 */
export function seatsBeside(visitorId, owner, { may = () => true, now = Date.now() } = {}) {
  advance(now);
  const done = round.phase === 'done';
  const shown = new Set([owner]);
  const beside = [];
  const add = (place, id, who, hand) => {
    if (shown.has(who)) return;
    shown.add(who);
    beside.push({
      place,
      visitorId: id,
      chips: purses.get(who)?.chips ?? 0,
      phase: hand ? round.phase : 'bet',
      bet: hand?.bet ?? 0,
      doubled: hand?.doubled ?? false,
      cards: cardsOf(hand?.cards ?? []),
      standing: round.phase === 'play' && Boolean(hand?.standing),
      outcome: hand?.outcome ?? null,
      won: done && hand ? hand.won : 0,
    });
  };
  for (const [who, hand] of round.hands) add(hand.place, hand.visitorId, who, hand);
  for (const [id, held] of seats) {
    if (id !== visitorId && held.place !== null && purses.get(held.owner)?.ready && may(id)) add(held.place, id, held.owner, null);
  }
  return beside.sort((a, b) => a.place - b.place);
}

// --- Playing -------------------------------------------------------------------------------

/** What the chips a browser brings are worth here: a whole number from 0, TAKEOVER_MAX at most; the stake otherwise. */
export function broughtChips(chips) {
  return Number.isSafeInteger(chips) && chips >= 0 ? Math.min(chips, TAKEOVER_MAX) : bj.STAKE;
}

/** Why `move` cannot be played by `owner` now, or null when it can. */
function refusal(owner, purse, move, bet, now) {
  if (move === 'sit') return null;
  if (!purse?.ready) return 'not_seated';
  const hand = round.hands.get(owner);
  const playing = round.phase === 'play';
  switch (move) {
    case 'deal':
      if (playing) return hand ? 'in_play' : 'dealt';
      if (round.phase === 'bet' && hand) return 'staked';
      if (!bj.canBet({ phase: 'bet', chips: purse.chips }, bet)) return 'bad_bet';
      // A place of their own, or one that is free: the hands of a round that is over go with the first bet.
      return (placeOf(owner, round.phase === 'done') ?? freePlace(round.phase === 'done')) === null ? 'full' : null;
    case 'hit':
    case 'stand':
      if (!playing || !hand) return 'no_hand';
      return hand.standing ? 'served' : null;
    case 'double':
      if (!playing || !hand) return 'no_hand';
      if (hand.standing) return 'served';
      return mayDouble(purse, hand) ? null : 'no_double';
    case 'borrow':
      if (liveHand(owner)) return 'in_play';
      if (!isBroke(owner, purse)) return 'not_broke';
      return loanIn(purse, now) ? 'loan_wait' : null;
    default:
      return 'bad_move';
  }
}

/**
 * Plays `move` at the table for `owner`: 'sit', 'deal' with `bet`, 'hit',
 * 'stand', 'double' or 'borrow'. 'sit' takes over the `chips` the browser
 * brings the first time only. 'deal' puts the bet down: the cards come once
 * everyone seated has bet, or after BET_MS. `visitorId` is the browser that
 * plays, when one does: its hand stands if it leaves the table. Returns
 * { table }, the table after the move as its player may see it, or { error,
 * message, table } when the move cannot be played now: then nothing has changed.
 */
export function play(owner, move, { bet, chips, visitorId = null } = {}, now = Date.now()) {
  if (!tableOpen()) return { error: 'counting', message: 'Le croupier recompte la caisse. Reviens dans un instant.', table: null };
  if (!isOwner(owner)) return { error: 'bad_move', message: REFUSALS.bad_move, table: null };
  advance(now);
  const known = purses.get(owner);
  const why = refusal(owner, known, move, bet, now);
  if (why) {
    if (known) touch(owner, now);
    return { error: why, message: REFUSALS[why], table: viewOf(owner, known ?? newPurse(now), now) };
  }
  const purse = purseOf(owner, now);
  const seated = purse.ready;
  const hand = round.hands.get(owner);
  if (move === 'sit' && !seated) {
    purse.ready = true;
    purse.chips += broughtChips(chips);
  } else if (move === 'deal') {
    // The first bet clears the table of the round before.
    if (round.phase === 'done') round = newRound(round.n + 1, round.shoe);
    purse.chips -= bet;
    const place = placeOf(owner) ?? freePlace();
    round.hands.set(owner, { bet, doubled: false, cards: [], standing: false, outcome: null, won: 0, place, visitorId });
    round.dealAt ??= now + BET_MS;
  } else if (move === 'hit' || move === 'double') {
    if (move === 'double') {
      purse.chips -= hand.bet;
      hand.bet *= 2;
      hand.doubled = true;
    }
    hand.cards.push(drawCard());
    const { total } = bj.handValue(hand.cards);
    // Over, the hand is lost at once; at twenty-one or doubled, it takes no more.
    if (total > 21) hand.outcome = 'bust';
    hand.standing = total >= 21 || move === 'double';
  } else if (move === 'stand') {
    hand.standing = true;
  } else if (move === 'borrow') {
    purse.chips += bj.LOAN;
    purse.loanAt = now;
  }
  advance(now);
  touch(owner, now);
  // Sitting down again changes nothing.
  if (move !== 'sit' || !seated) save();
  return { table: viewOf(owner, purse, now) };
}

// --- The purse, for the other features ----------------------------------------------------

const isAmount = (amount) => Number.isSafeInteger(amount) && amount > 0;
const cleanWhy = (why) => String(why ?? '').replace(/\s+/g, ' ').trim().slice(0, WHY_MAX);

/** The chips `owner` holds: 0 for an owner with no purse. A bet on the table is not in them. */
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
// seen, their chips with any bet on a round not over given back, whether they
// sat down, when the house last lent to them, and their last moves. Not the
// shoe, nor the round.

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
    owners: [...purses].map(([owner, purse]) => [owner, purse.seen, worth(owner, purse), purse.ready, purse.loanAt, purse.moves.map((one) => [...one])]),
  };
}

/**
 * Puts back what `dumpPurse` gave, in place of the purses in memory: none
 * until then, as the table waits for it. The table is between two rounds.
 * Returns false, and changes nothing, when `data` is not a snapshot of this
 * version.
 */
export function restorePurse(data) {
  const valid = data?.v === 1 && Array.isArray(data.owners) && data.owners.every(isEntry) && new Set(data.owners.map((entry) => entry[0])).size === data.owners.length;
  if (!valid) return false;
  purses.clear();
  seats.clear();
  round = newRound();
  const sorted = [...data.owners].sort((a, b) => a[1] - b[1]);
  for (const [owner, seen, chips, ready, loanAt, moves] of sorted) {
    purses.set(owner, Object.assign(newPurse(seen, chips), { ready, loanAt, moves: moves.map((one) => [...one]) }));
  }
  while (purses.size > OWNERS_MAX) purses.delete(purses.keys().next().value);
  used = true;
  return true;
}

/** Forgets every purse and the round. Tests start from here; `random` shuffles the shoes made from then on. */
export function resetPurse({ random: shuffle = Math.random } = {}) {
  random = shuffle;
  purses.clear();
  seats.clear();
  round = newRound();
  used = false;
  settled = false;
  askedSave = 0;
}
