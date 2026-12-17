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
// A game may also be offered to one person, from a click on their character
// (`dare`): the table then waits for them alone, for DARE_MS. It is free again
// when they let it lapse, when either of the two leaves the room or goes to
// jail, or when the challenger takes it back; both are told in a word, with
// the next poll (`lapsed`, in what stampOf gives them).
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
import { isHere, jailedFor, keyOf, note, personOf, presentBeside, together } from './room.js';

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
// A game offered to one person waits this long for them, then the table is free.
export const DARE_MS = 60_000;
// And whoever offered one waits this long, from the offer, before offering
// another to the same person, unless that one was taken: nobody is pestered.
export const DARE_REST_MS = 90_000;
// What ended a challenge that was not taken is told to the two for this long:
// longer than a page on screen waits between two polls.
const LAPSED_MS = 30_000;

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
 * @property {string | null} for the visitor id of the one person the game waits for, null when anyone may sit
 * @property {any} forAvatar their avatar then, for when they have left the room
 * @property {number} dared when it was offered to them
 */

/** @type {Map<string, Game>} */
let games = new Map(GAMES.map((game) => [game.name, game]));
/** @type {Table | null} */
let table = null;
// Goes up at every change of the table: a page that has another number asks again.
let version = 0;
const watching = new Map(); // visitor id -> when their window last asked
const dared = new Map(); // '<visitor id> <visitor id>' -> when the first last offered the second a game
const lapsed = new Map(); // visitor id -> { at, words }: what ended the challenge they were in, not taken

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

/** The name of visitor `id` at the start of a sentence: their avatar's while they are here, `avatar`'s once they left. */
const nameOf = (id, avatar = null) => personOf(id, null, avatar).name || 'Quelqu’un';

/** The words that follow « défier » for `game`: « en duel ». */
const dareWords = (/** @type {Game} */ game) => game.dare ?? `à « ${game.title} »`;

/**
 * The challenge to one person on the table is off, not taken: `why` is 'time',
 * 'gone' (`who` left the room), 'jailed' (`who` went to jail) or 'withdrawn'.
 * The table is free, and the two are told, but not whoever withdrew it.
 */
function drop(why, who, now) {
  if (!table?.for) return;
  const by = table.seats[0].id;
  const to = table.for;
  const [byName, toName] = [nameOf(by, table.seats[0].avatar), nameOf(to, table.forAvatar)];
  const words = {
    time: [`Temps écoulé : ${toName} n’a pas relevé ton défi.`, `Temps écoulé : ${byName} ne te défie plus.`],
    gone: [`${toName} a quitté la page : ton défi tombe.`, `${byName} a quitté la page : son défi tombe.`],
    jailed: who === by ? ['En prison : ton défi tombe.', `${byName} part en prison : son défi tombe.`] : [`${toName} part en prison : ton défi tombe.`, 'En prison : le défi tombe.'],
    withdrawn: ['', `${byName} a retiré son défi.`],
  }[why];
  for (const [index, id] of [by, to].entries()) {
    // Nobody is told of their own going, nor of what they did themselves.
    if (words[index] && !(why === 'gone' && id === who)) lapsed.set(id, { at: now, words: words[index] });
  }
  table = null;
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
 * with them, a game offered to one person lapses (see `dare`), and a game long
 * over leaves the table free. Everything that reads the table calls it first.
 */
export function settle(now = Date.now()) {
  if (!table) return;
  // The challenger, and the one person the game waits for, if any.
  const by = table.seats[0].id;
  const kept = table.phase === 'waiting' ? table.for : null;
  if (kept && now - table.dared >= DARE_MS) {
    drop('time', null, now);
    changed(now);
  } else if (kept && !together(by, kept, now)) {
    drop('gone', isHere(by, now) ? kept : by, now);
    changed(now);
  } else if (kept && (jailedFor(by, now) || jailedFor(kept, now))) {
    drop('jailed', jailedFor(by, now) ? by : kept, now);
    changed(now);
  } else if (table.phase === 'waiting' && table.seats.every((seat) => now - seat.seen >= GONE_MS)) {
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
  seat(id, game, null, now);
  if (game.seats === 1) begin(now);
  tell(0, `a ouvert une partie de « ${game.title} »`, 'game-open');
  changed(now);
}

/** Visitor `id` sits down at a new table of `game`, kept for visitor `other` when there is one. */
function seat(id, game, other, now) {
  watching.delete(id);
  table = {
    game,
    seats: [{ id, avatar: personOf(id, id).avatar, seen: now, gone: false }],
    phase: 'waiting',
    state: null,
    deadline: 0,
    ended: 0,
    result: null,
    for: other,
    forAvatar: other ? personOf(other, null).avatar : null,
    dared: other ? now : 0,
  };
}

/**
 * Visitor `id` offers a game of `name` to the person whose key is `key`, from
 * a click on their character: they sit down, and the table waits for that
 * person alone, for DARE_MS. The same limits as opening a game, and someone
 * present in the same room, neither in jail nor themselves, who was not
 * offered one by them in the last DARE_REST_MS. Returns the other's id.
 */
export function dare(id, key, name, now = Date.now()) {
  const game = games.get(name);
  if (!game) throw new GameError('unknown_game', 'Ce jeu n’existe pas.');
  if (game.seats < 2) throw new GameError('solo_game', 'Ce jeu se joue seul : on n’y défie personne.');
  const other = typeof key === 'string' && key ? presentBeside(id, key, now) : undefined;
  if (!other) throw new GameError('unknown_person', 'Cette personne n’est plus sur la page.');
  if (other === id) throw new GameError('self_dare', 'Pas de défi à toi-même.');
  if (jailedFor(other, now) || jailedFor(id, now)) throw new GameError('jailed_person', 'En prison, pas de défi.');
  if (!mayOpen(id, now)) {
    throw new GameError('table_busy', table?.phase === 'over' ? 'Laisse les joueurs proposer une revanche : réessaie dans quelques secondes.' : 'Une partie est déjà sur la table : attends qu’elle finisse pour défier quelqu’un.');
  }
  for (const [pair, at] of dared) if (now - at >= DARE_REST_MS) dared.delete(pair);
  const since = dared.get(`${id} ${other}`);
  if (since !== undefined) {
    throw new GameError('dare_rest', `Laisse souffler ${nameOf(other)} : prochain défi possible dans ${Math.ceil((since + DARE_REST_MS - now) / 1000)} s.`);
  }
  dared.set(`${id} ${other}`, now);
  lapsed.delete(id);
  lapsed.delete(other);
  seat(id, game, other, now);
  tell(0, `a défié ${nameOf(other)} ${dareWords(game)}`, 'game-open', { to: nameOf(other) });
  changed(now);
  return other;
}

/** Visitor `id` takes a seat at the game that waits: it starts once every seat is taken. */
export function join(id, now = Date.now()) {
  settle(now);
  if (!table || table.phase === 'over') throw new GameError('no_table', 'Plus de défi en attente.');
  if (seatOf(id) >= 0) throw new GameError('seated', 'Tu es déjà à la table.');
  if (table.phase !== 'waiting') throw new GameError('table_full', 'Trop tard : quelqu’un a relevé le défi avant toi.');
  if (table.for && table.for !== id) throw new GameError('dared_other', `Ce défi est pour ${nameOf(table.for)} : toi, tu regardes.`);
  if (table.for) {
    // Taken: the two may challenge each other again whenever they like.
    dared.delete(`${table.seats[0].id} ${id}`);
    table.for = null;
    table.forAvatar = null;
  }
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
    if (table.for) drop('withdrawn', id, now);
    else table.seats.splice(at, 1);
    if (!table?.seats.length) table = null;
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
  return [...games.values()].map((game) => {
    const { name, title, about, launch, seats, moveMs } = game;
    return { name, title, about, launch, seats, moveMs, dare: seats > 1 ? dareWords(game) : null };
  });
}

/** The games one may offer someone from their character, as /api/queue lists them: { name, dare }. */
export function dareList() {
  return [...games.values()].filter((game) => game.seats > 1).map((game) => ({ name: game.name, dare: dareWords(game) }));
}

/**
 * The table as visitor `selfId` may see it, null when it is free:
 * { v, game, title, phase, players, you, turn, left, moveMs, board, result,
 * rematch, dared, watchers }. `players` are { seat, key, name, you, avatar, gone };
 * `you` is the seat of `selfId`, null when they watch; `turn` the seat whose
 * move it is and `left` the milliseconds it has left, both null unless it
 * plays; `board` is what the game shows (its `view`); `result` is { winner,
 * how, line, loser } once it is over, and `rematch` the milliseconds its
 * players still have to start the next one before anyone else. `dared` is
 * the one person a game offered from a character waits for, { key, name,
 * you, avatar, left, ms }, `left` the milliseconds they have left to take
 * it, out of `ms`; null when anyone may sit.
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
    dared: table.for ? { ...personOf(table.for, selfId), left: Math.max(0, table.dared + DARE_MS - now), ms: DARE_MS } : null,
    watchers: watchers(selfId, now),
  };
}

/**
 * What /api/queue says of the table, for visitor `selfId`: { v, game, phase,
 * turn, seat?, dare?, free?, lapsed? }, `seat` there only when they sit at
 * it; null when the table is free. A page whose game window shows another `v`
 * asks /api/game again; the others light the button of the games when a
 * challenge waits or when it is their move. `dare` is there while the game
 * waits for one person: { by, to, at, left, you? }, the keys of who offered
 * it and of whom it is for, when, the seconds left to take it, and `you`,
 * true, for that person. `free` is there, true, once a game is over and
 * `selfId` may open the next one. `lapsed` is there for a while for the two
 * of a challenge that ended without being taken, { at, words }: `words` says
 * why to them. It may come alone, the table free.
 */
export function stampOf(selfId, now = Date.now()) {
  settle(now);
  for (const [id, told] of lapsed) if (now - told.at >= LAPSED_MS) lapsed.delete(id);
  const told = lapsed.get(selfId);
  if (!table) return told ? { lapsed: told } : null;
  const at = seatOf(selfId);
  return {
    v: version,
    game: table.game.name,
    phase: table.phase,
    turn: table.phase === 'playing' ? table.game.turn(table.state) : null,
    ...(at >= 0 && { seat: at }),
    ...(table.for && {
      dare: {
        by: keyOf(table.seats[0].id),
        to: keyOf(table.for),
        at: table.dared,
        left: Math.ceil((table.dared + DARE_MS - now) / 1000),
        ...(table.for === selfId && { you: true }),
      },
    }),
    ...(table.phase === 'over' && mayOpen(selfId, now) && { free: true }),
    ...(told && { lapsed: told }),
  };
}

/** A free table and no one watching. Tests start from here, with other games when they give some. */
export function resetGames(list = GAMES) {
  games = new Map(list.map((game) => [game.name, game]));
  table = null;
  version = 0;
  watching.clear();
  dared.clear();
  lapsed.clear();
}
