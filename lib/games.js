// @ts-check
// The games of the room: the list of them, and the table where one game at a
// time is played, for the whole room. The rules of each game are a module of
// lib/games/ (lib/games/base.js says what one exports); adding a game is
// adding its module to GAMES below, and its component to ui/games/boards.js.
//
// The table: someone opens a game and sits down; it waits for the others
// ('waiting') as long as the game needs more players, plays ('playing') once
// every seat is taken, then shows its result ('over'). Whoever must move has
// the game's time for it, then the move and the game are lost. The table
// frees itself a while after the end, and as soon as a challenger who waits
// leaves the room. Those who are not seated watch.
//
// Like who is here, the table lives in the memory of the server and is not
// kept across a restart: a game lasts minutes, and its clock would not hold
// through one. Every change stirs the pages (lib/events.js): they ask
// /api/queue again, whose `game` says that the table moved on.

import * as duel from './games/duel.js';
import * as naval from './games/naval.js';
import { GameError } from './games/base.js';
import { stir } from './events.js';
import { personIdOf, record } from './people.js';
import { note, personOf } from './room.js';

/** @typedef {import('./games/base.js').Game} Game */

/** The games there are, in the order the page lists them. @type {Game[]} */
export const GAMES = [duel, naval];

// A challenger whose page stopped asking for this long has left: a page asks every
// 15 seconds on screen, every minute when it is in the background.
const GONE_MS = 90_000;
// Once a game is over, its players may start the next one before anyone else, for this long.
const REMATCH_MS = 20_000;
// After that the result stays on the table for this long, then the table is free.
const CLEAR_MS = 3 * 60_000;
// Someone whose game window asked for the table this lately is watching it: the window asks every 15 seconds.
const WATCH_MS = 40_000;
const WATCHERS_SHOWN = 12;

/**
 * @typedef {object} Seat
 * @property {string} id the visitor id of who sits there
 * @property {any} avatar their avatar when they sat down, for when they have left the room
 * @property {number} seen when their page last asked
 * @property {boolean} gone whether they left the table once the game was over
 */

/**
 * @typedef {object} Result
 * @property {number | null} winner the seat that won, null for a draw or a game ended by the admin
 * @property {'line' | 'draw' | 'time' | 'gave-up'} how
 * @property {number[]} line what the page lights up
 * @property {number | null} loser the seat that lost on time or gave up
 */

/**
 * @typedef {object} Table
 * @property {Game} game
 * @property {Seat[]} seats
 * @property {'waiting' | 'playing' | 'over'} phase
 * @property {any} state the state of the game, null while it waits
 * @property {number} deadline when the player whose move it is loses
 * @property {number} ended when the game ended
 * @property {Result | null} result
 */

/** @type {Map<string, Game>} */
let games = new Map(GAMES.map((game) => [game.name, game]));
/** @type {Table | null} */
let table = null;
// Goes up at every change of the table: a page that has another number asks again.
let version = 0;
const watching = new Map(); // visitor id -> when their window last asked

/** The table moved on: every page asks again at once. */
function changed(now) {
  version += 1;
  stir(now);
}

const seatOf = (id) => (table && id ? table.seats.findIndex((seat) => seat.id === id) : -1);
const nameAt = (seat) => personOf(seat.id, null, seat.avatar).name || 'un anonyme';

/** The names of the players other than the one at seat `index`: '' for a game played alone. */
function others(index) {
  return (table?.seats ?? [])
    .filter((_, i) => i !== index)
    .map(nameAt)
    .join(' et ');
}

/**
 * Writes down in the activity of the person at seat `index` what happened to
 * them at the table: `kind` and `detail` as ui/people/words.js deed() words them.
 */
function trace(index, kind, detail = {}) {
  if (!table) return;
  const seat = table.seats[index];
  record(kind, { person: personIdOf(seat.id), name: nameAt(seat), detail: { title: table.game.title, against: others(index), ...detail } });
}

/** The same, and in the journal of the room: `text` follows their name there. */
function tell(index, text, kind, detail = {}) {
  if (!table) return;
  note(table.seats[index].id, text);
  trace(index, kind, detail);
}

/** The game starts: every seat is taken. */
function begin(now) {
  if (!table) return;
  table.phase = 'playing';
  table.state = table.game.start(table.seats.length);
  table.deadline = now + table.game.moveMs;
}

/** The game is over, with `result`: said in the journal and the activity. */
function end(/** @type {Result} */ result, now) {
  if (!table) return;
  table.phase = 'over';
  table.ended = now;
  table.result = result;
  const { winner, loser, how } = result;
  const title = `« ${table.game.title} »`;
  const versus = (index) => (others(index) ? `, contre ${others(index)}` : '');
  if (how === 'draw') {
    // One line in the journal for the table, one in the activity of each player.
    note(table.seats[0].id, others(0) ? `et ${others(0)} ont fait match nul à ${title}` : `a fait match nul à ${title}`);
    for (const index of table.seats.keys()) trace(index, 'game-draw');
    return;
  }
  if (loser !== null) {
    const words = how === 'time' ? `a perdu une partie de ${title} au temps` : `a abandonné une partie de ${title}`;
    tell(loser, words + versus(loser), 'game-forfeit', { how });
  }
  if (winner !== null) tell(winner, `a gagné une partie de ${title}${versus(winner)}`, 'game-won', { how });
}

/**
 * What time has done to the table by `now`: the player whose move it is loses
 * once their time is up, a challenger who left the room takes their challenge
 * with them, and a game long over leaves the table free. Everything that reads
 * the table calls it first.
 */
export function settle(now = Date.now()) {
  if (!table) return;
  if (table.phase === 'waiting' && table.seats.every((seat) => now - seat.seen >= GONE_MS)) {
    table = null;
    changed(now);
  } else if (table.phase === 'playing' && now >= table.deadline) {
    const loser = table.game.turn(table.state);
    // With two players, the other one wins; with more, nobody in particular.
    const winner = loser !== null && table.seats.length === 2 ? 1 - loser : null;
    end({ winner, loser, how: 'time', line: [] }, now);
    changed(now);
  } else if (table.phase === 'over' && now - table.ended >= REMATCH_MS + CLEAR_MS) {
    table = null;
    changed(now);
  }
}

/** The page of visitor `id` asked for the room: while they sit at the table, they are still there. */
export function seen(id, now = Date.now()) {
  const at = seatOf(id);
  if (table && at >= 0) table.seats[at].seen = now;
}

/** Whether visitor `id` may open a game now: the table is free, or its game is over and they played it, or a while has passed. */
export function mayOpen(id, now = Date.now()) {
  settle(now);
  if (!table) return true;
  if (table.phase !== 'over') return false;
  return seatOf(id) >= 0 || now - table.ended >= REMATCH_MS;
}

/** Visitor `id` opens a game of `name` and sits down: it starts at once when it is played alone. */
export function open(id, name, now = Date.now()) {
  const game = games.get(name);
  if (!game) throw new GameError('unknown_game', 'Ce jeu n’existe pas.');
  if (!mayOpen(id, now)) {
    throw new GameError('table_busy', table?.phase === 'over' ? 'Laisse les joueurs proposer une revanche : réessaie dans quelques secondes.' : 'Une partie est déjà sur la table : regarde-la, ou attends qu’elle finisse.');
  }
  watching.delete(id);
  table = {
    game,
    seats: [{ id, avatar: personOf(id, id).avatar, seen: now, gone: false }],
    phase: 'waiting',
    state: null,
    deadline: 0,
    ended: 0,
    result: null,
  };
  if (game.seats === 1) begin(now);
  tell(0, `a ouvert une partie de « ${game.title} »`, 'game-open');
  changed(now);
}

/** Visitor `id` takes a seat at the game that waits: it starts once every seat is taken. */
export function join(id, now = Date.now()) {
  settle(now);
  if (!table || table.phase === 'over') throw new GameError('no_table', 'Plus de défi en attente.');
  if (seatOf(id) >= 0) throw new GameError('seated', 'Tu es déjà à la table.');
  if (table.phase !== 'waiting') throw new GameError('table_full', 'Trop tard : quelqu’un a relevé le défi avant toi.');
  watching.delete(id);
  table.seats.push({ id, avatar: personOf(id, id).avatar, seen: now, gone: false });
  if (table.seats.length >= table.game.seats) begin(now);
  changed(now);
}

/** Visitor `id`, seated, plays `move`: the rules of the game say whether it may. */
export function play(id, move, now = Date.now()) {
  settle(now);
  const at = seatOf(id);
  if (!table || at < 0) throw new GameError('not_seated', 'Tu ne joues pas à cette partie.');
  if (table.phase === 'waiting') throw new GameError('waiting', 'La partie n’a pas commencé : il manque un adversaire.');
  if (table.phase === 'over') throw new GameError('game_over', 'La partie est finie.');
  table.state = table.game.move(table.state, at, move);
  table.seats[at].seen = now;
  const outcome = table.game.outcome(table.state);
  if (outcome) end({ ...outcome, how: outcome.winner === null ? 'draw' : 'line', loser: null }, now);
  else table.deadline = now + table.game.moveMs;
  changed(now);
}

/**
 * Visitor `id` leaves the table. A challenger who waits takes the challenge
 * back; a player gives the game up, and the other wins; once the game is
 * over, the table is free when every player has left it. Returns which:
 * 'withdrawn', 'gave-up' or 'left'.
 */
export function leave(id, now = Date.now()) {
  settle(now);
  const at = seatOf(id);
  if (!table || at < 0) throw new GameError('not_seated', 'Tu n’es pas à la table.');
  let what = 'left';
  if (table.phase === 'waiting') {
    table.seats.splice(at, 1);
    if (!table.seats.length) table = null;
    what = 'withdrawn';
  } else if (table.phase === 'playing') {
    end({ winner: table.seats.length === 2 ? 1 - at : null, loser: at, how: 'gave-up', line: [] }, now);
    table.seats[at].gone = true;
    what = 'gave-up';
  } else {
    table.seats[at].gone = true;
    if (table.seats.every((seat) => seat.gone)) table = null;
  }
  changed(now);
  return what;
}

/** The admin takes whatever is on the table away, finished or not: nobody wins. */
export function clear(now = Date.now()) {
  settle(now);
  if (!table) throw new GameError('table_empty', 'La table est déjà libre.');
  table = null;
  changed(now);
}

/** Visitor `id`'s game window asked for the table: they watch, unless they play. */
export function watch(id, now = Date.now()) {
  if (!id || seatOf(id) >= 0) return;
  watching.delete(id);
  watching.set(id, now);
}

/** Those who watch, oldest first, as visitor `selfId` gets them: { key, name, you, avatar }. */
function watchers(selfId, now) {
  for (const [id, at] of watching) if (now - at >= WATCH_MS || seatOf(id) >= 0) watching.delete(id);
  return [...watching.keys()].slice(-WATCHERS_SHOWN).map((id) => personOf(id, selfId));
}

/** The games there are, as the page lists them. */
export function gameList() {
  return [...games.values()].map(({ name, title, about, launch, seats, moveMs }) => ({ name, title, about, launch, seats, moveMs }));
}

/**
 * The table as visitor `selfId` may see it, null when it is free:
 * { v, game, title, phase, players, you, turn, left, moveMs, board, result,
 * rematch, watchers }. `players` are { seat, key, name, you, avatar, gone };
 * `you` is the seat of `selfId`, null when they watch; `turn` the seat whose
 * move it is and `left` the milliseconds it has left, both null unless it
 * plays; `board` is what the game shows (its `view`); `result` is { winner,
 * how, line, loser } once it is over, and `rematch` the milliseconds its
 * players still have to start the next one before anyone else.
 */
export function tableOf(selfId, now = Date.now()) {
  settle(now);
  if (!table) return null;
  const you = seatOf(selfId);
  const playing = table.phase === 'playing';
  return {
    v: version,
    game: table.game.name,
    title: table.game.title,
    phase: table.phase,
    players: table.seats.map((seat, index) => ({ seat: index, ...personOf(seat.id, selfId, seat.avatar), gone: seat.gone })),
    you: you >= 0 ? you : null,
    turn: playing ? table.game.turn(table.state) : null,
    left: playing ? Math.max(0, table.deadline - now) : null,
    moveMs: table.game.moveMs,
    board: table.state ? table.game.view(table.state, you >= 0 ? you : null, table.phase === 'over') : null,
    result: table.result,
    rematch: table.phase === 'over' ? Math.max(0, table.ended + REMATCH_MS - now) : null,
    watchers: watchers(selfId, now),
  };
}

/**
 * What /api/queue says of the table, for visitor `selfId`: { v, game, phase,
 * turn, seat? }, `seat` there only when they sit at it; null when the table
 * is free. A page whose game window shows another `v` asks /api/game again;
 * the others light the button of the games when a challenge waits or when it
 * is their move.
 */
export function stampOf(selfId, now = Date.now()) {
  settle(now);
  if (!table) return null;
  const at = seatOf(selfId);
  return {
    v: version,
    game: table.game.name,
    phase: table.phase,
    turn: table.phase === 'playing' ? table.game.turn(table.state) : null,
    ...(at >= 0 && { seat: at }),
  };
}

/** A free table and no one watching. Tests start from here, with other games when they give some. */
export function resetGames(list = GAMES) {
  games = new Map(list.map((game) => [game.name, game]));
  table = null;
  version = 0;
  watching.clear();
}
