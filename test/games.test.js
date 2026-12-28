// The table of the games of the room (lib/games.js) and its route (api/game.js),
// with what /api/queue says of it. The table is driven with its own clock
// first, then through the handlers as the server calls them: no network.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { beforeEach, test } from 'node:test';

import { GET as table, POST as act } from '../api/game.js';
import { GET as queue, tick } from '../api/queue.js';
import { resetAudio } from '../lib/audio.js';
import { resetEvents } from '../lib/events.js';
import { clear, GAMES, gameList, join, leave, mayOpen, open, play, resetGames, seen, settle, stampOf, tableOf, watch } from '../lib/games.js';
import { GameError } from '../lib/games/base.js';
import * as duel from '../lib/games/duel.js';
import * as naval from '../lib/games/naval.js';
import { resetLineup } from '../lib/lineup.js';
import { activityOf, addPerson, resetPeople, setMode } from '../lib/people.js';
import { journalOf, keyOf, markPresent, resetRoom, sendToJail, wear } from '../lib/room.js';
import { deed } from '../ui/people/words.js';

const ORIGIN = 'https://songs.example';
const CODE = 'sésame 42';
const ADMIN_CODE = 'la clé du chef';
const hashOf = (text) => createHash('sha256').update(text).digest('hex');

/** Someone in the room, with a name. */
function here(id, name) {
  markPresent(id);
  wear(id, { name, style: 0, color: 0, body: 0, extra: 0 });
}

/** Whether `run` throws a GameError with `code`. */
function refused(run, code) {
  assert.throws(run, (err) => err instanceof GameError && err.code === code);
}

/** Plays `moves`, [col, row] each, the players taking turns, from `now` on, a second apart. */
function playAll(players, moves, now = 0) {
  for (const [i, [col, row]] of moves.entries()) play(players[i % 2], { col, row }, now + i * 1000);
}

// Ana wins along the top row; Bob plays the row under it.
const ANA_WINS = [[0, 0], [0, 1], [1, 0], [1, 1], [2, 0], [2, 1], [3, 0]];

let run = 0;
beforeEach(() => {
  run += 1;
  process.env.LAVALINK_URL = 'http://lavalink.test:2333';
  process.env.LAVALINK_PASSWORD = 'lava-pass';
  process.env.ACCESS_CODE = CODE;
  process.env.ADMIN_CODE_HASHES = hashOf(ADMIN_CODE);
  for (const name of ['REDIS_URL', 'REDIS_HOST', 'REDIS_PORT', 'REDIS_USER', 'REDIS_PASSWORD', 'REDIS_DB']) delete process.env[name];
  resetRoom();
  resetLineup();
  resetAudio();
  resetEvents();
  resetPeople();
  resetGames();
  globalThis.fetch = async (input) => {
    throw new Error(`Unexpected call to ${input}`);
  };
});

// --- The table ---------------------------------------------------------------------------

test('a duel waits for an opponent, starts once they sit down, and its opener plays first', () => {
  here('ana', 'Ana');
  here('bob', 'Bob');
  assert.equal(tableOf('ana', 0), null);
  assert.equal(stampOf('ana', 0), null);

  open('ana', 'duel', 0);
  const waiting = tableOf('bob', 0);
  assert.equal(waiting.phase, 'waiting');
  assert.equal(waiting.game, 'duel');
  assert.equal(waiting.title, 'Duel');
  assert.equal(waiting.you, null);
  assert.equal(waiting.turn, null);
  assert.equal(waiting.board, null);
  assert.deepEqual(
    waiting.players.map(({ seat, name, you }) => [seat, name, you]),
    [[0, 'Ana', false]],
  );
  assert.equal(tableOf('ana', 0).you, 0);

  join('bob', 1000);
  const playing = tableOf('ana', 1000);
  assert.equal(playing.phase, 'playing');
  assert.equal(playing.turn, 0);
  assert.equal(playing.left, 45_000);
  assert.equal(playing.moveMs, 45_000);
  assert.equal(playing.board.cells.length, 36);
  assert.deepEqual(playing.players.map(({ name }) => name), ['Ana', 'Bob']);
  assert.equal(tableOf('bob', 1000).you, 1);
  assert.equal(tableOf('bob', 21_000).left, 25_000);
});

test('a third person cannot sit, nor can the opener twice, and a second game waits for the first', () => {
  here('ana', 'Ana');
  here('bob', 'Bob');
  here('cleo', 'Cléo');
  refused(() => join('ana', 0), 'no_table');
  open('ana', 'duel', 0);
  refused(() => join('ana', 0), 'seated');
  refused(() => open('cleo', 'duel', 0), 'table_busy');
  refused(() => open('cleo', 'chess', 0), 'unknown_game');
  join('bob', 0);
  refused(() => join('cleo', 0), 'table_full');
  refused(() => play('cleo', { col: 0, row: 0 }, 0), 'not_seated');
  refused(() => leave('cleo', 0), 'not_seated');
  assert.equal(mayOpen('cleo', 0), false);
});

test('the players take turns, and a move out of turn or on a taken square is refused', () => {
  here('ana', 'Ana');
  here('bob', 'Bob');
  open('ana', 'duel', 0);
  refused(() => play('ana', { col: 0, row: 0 }, 0), 'waiting');
  join('bob', 0);
  refused(() => play('bob', { col: 0, row: 0 }, 0), 'not_your_turn');
  play('ana', { col: 0, row: 0 }, 1000);
  assert.equal(tableOf('ana', 1000).turn, 1);
  refused(() => play('ana', { col: 1, row: 0 }, 1000), 'not_your_turn');
  refused(() => play('bob', { col: 0, row: 0 }, 1000), 'taken');
  refused(() => play('bob', { col: 9, row: 0 }, 1000), 'bad_move');
  play('bob', { col: 1, row: 0 }, 2000);
  const state = tableOf('cleo', 2000);
  assert.equal(state.turn, 0);
  assert.equal(state.board.cells[0], 0);
  assert.equal(state.board.cells[1], 1);
  assert.equal(state.board.last, 1);
});

test('four aligned win: the line is lit for everyone, and the table says who won', () => {
  here('ana', 'Ana');
  here('bob', 'Bob');
  open('ana', 'duel', 0);
  join('bob', 0);
  playAll(['ana', 'bob'], ANA_WINS);
  const over = tableOf('cleo', 7000);
  assert.equal(over.phase, 'over');
  assert.equal(over.turn, null);
  assert.equal(over.left, null);
  assert.deepEqual(over.result, { winner: 0, loser: null, how: 'line', line: [0, 1, 2, 3] });
  assert.deepEqual(over.board.line, [0, 1, 2, 3]);
  refused(() => play('bob', { col: 5, row: 5 }, 7000), 'game_over');
  assert.match(journalOf('cleo')[0].text, /^a gagné une partie de « Duel », contre Bob$/);
});

test('a player whose time is up loses, the move and the game; each move gives the next one its full time', () => {
  here('ana', 'Ana');
  here('bob', 'Bob');
  open('ana', 'duel', 0);
  join('bob', 0);
  play('ana', { col: 0, row: 0 }, 44_000);
  // Bob has 45 seconds from Ana's move, not from the start.
  settle(88_999);
  assert.equal(tableOf('bob', 88_999).phase, 'playing');
  assert.equal(tableOf('bob', 88_999).left, 1);
  settle(89_000);
  const over = tableOf('ana', 89_000);
  assert.equal(over.phase, 'over');
  assert.deepEqual(over.result, { winner: 0, loser: 1, how: 'time', line: [] });
  // Said in the journal of the room, the latest first.
  assert.deepEqual(
    journalOf('ana').slice(0, 2).map((line) => [line.who?.name, line.text]),
    [
      ['Ana', 'a gagné une partie de « Duel », contre Bob'],
      ['Bob', 'a perdu une partie de « Duel » au temps, contre Ana'],
    ],
  );
});

test('a challenger takes the challenge back; a player who gives up loses; the table is free once both left', () => {
  here('ana', 'Ana');
  here('bob', 'Bob');
  open('ana', 'duel', 0);
  assert.equal(leave('ana', 1000), 'withdrawn');
  assert.equal(tableOf('ana', 1000), null);

  open('ana', 'duel', 2000);
  join('bob', 2000);
  play('ana', { col: 0, row: 0 }, 3000);
  assert.equal(leave('bob', 4000), 'gave-up');
  const over = tableOf('ana', 4000);
  assert.deepEqual(over.result, { winner: 0, loser: 1, how: 'gave-up', line: [] });
  assert.deepEqual(over.players.map((player) => player.gone), [false, true]);
  assert.equal(journalOf('ana')[1].text, 'a abandonné une partie de « Duel », contre Ana');
  assert.equal(leave('ana', 5000), 'left');
  assert.equal(tableOf('ana', 5000), null);
});

test('a challenger whose page stopped asking has left: the table frees itself', () => {
  here('ana', 'Ana');
  open('ana', 'duel', 0);
  // Their page asks, from the background too: still there.
  seen('ana', 60_000);
  settle(149_999);
  assert.equal(tableOf('bob', 149_999).phase, 'waiting');
  settle(150_000);
  assert.equal(tableOf('bob', 150_000), null);
});

test('after a game, its players may start the next one first; then anyone may, and the table frees itself', () => {
  here('ana', 'Ana');
  here('bob', 'Bob');
  here('cleo', 'Cléo');
  open('ana', 'duel', 0);
  join('bob', 0);
  playAll(['ana', 'bob'], ANA_WINS);
  const ended = 6000;
  assert.equal(tableOf('cleo', ended + 5000).rematch, 15_000);
  assert.equal(mayOpen('bob', ended), true);
  assert.equal(mayOpen('cleo', ended + 19_999), false);
  refused(() => open('cleo', 'duel', ended + 19_999), 'table_busy');
  assert.equal(mayOpen('cleo', ended + 20_000), true);

  // « Rejouer »: Bob opens the next one, and plays first.
  open('bob', 'duel', ended + 5000);
  const next = tableOf('ana', ended + 5000);
  assert.equal(next.phase, 'waiting');
  assert.deepEqual(next.players.map((player) => player.name), ['Bob']);

  // A game nobody leaves stays on the table three minutes and twenty seconds after its end.
  resetGames();
  open('ana', 'duel', 0);
  join('bob', 0);
  playAll(['ana', 'bob'], ANA_WINS);
  settle(ended + 199_999);
  assert.equal(tableOf('cleo', ended + 199_999).phase, 'over');
  assert.equal(tableOf('cleo', ended + 200_000), null);
});

test('the admin clears the table, whatever is on it', () => {
  here('ana', 'Ana');
  here('bob', 'Bob');
  refused(() => clear(0), 'table_empty');
  open('ana', 'duel', 0);
  join('bob', 0);
  clear(1000);
  assert.equal(tableOf('ana', 1000), null);
});

test('the stamp says what changed, and where this browser sits', () => {
  here('ana', 'Ana');
  here('bob', 'Bob');
  open('ana', 'duel', 0);
  const first = stampOf('cleo', 0);
  assert.deepEqual(first, { v: first.v, game: 'duel', phase: 'waiting', turn: null });
  assert.deepEqual(stampOf('ana', 0), { ...first, seat: 0 });
  join('bob', 0);
  play('ana', { col: 0, row: 0 }, 0);
  const later = stampOf('bob', 0);
  assert.deepEqual(later, { v: later.v, game: 'duel', phase: 'playing', turn: 1, seat: 1 });
  assert.ok(later.v > first.v);
  // Asking changes nothing.
  assert.equal(stampOf('bob', 0).v, later.v);
});

test('those whose window asked lately watch, the players apart', () => {
  here('ana', 'Ana');
  here('bob', 'Bob');
  here('cleo', 'Cléo');
  open('ana', 'duel', 0);
  watch('ana', 0);
  watch('cleo', 0);
  watch('bob', 1000);
  assert.deepEqual(tableOf('ana', 1000).watchers.map((one) => one.name), ['Cléo', 'Bob']);
  join('bob', 2000);
  assert.deepEqual(tableOf('ana', 2000).watchers.map((one) => one.name), ['Cléo']);
  assert.deepEqual(tableOf('ana', 40_000).watchers, []);
});

test('a game for one person starts as soon as it is opened: the table does not need two', () => {
  // Draw the 7: one move, and it is won.
  const solo = {
    name: 'solo',
    title: 'Solo',
    about: 'Seul.',
    launch: 'Jouer seul',
    seats: 1,
    moveMs: 10_000,
    start: () => ({ drawn: null }),
    turn: (state) => (state.drawn === null ? 0 : null),
    move: (_state, _seat, move) => ({ drawn: move }),
    view: (state) => state,
    outcome: (state) => (state.drawn === null ? null : { winner: state.drawn === 7 ? 0 : null, line: [] }),
  };
  resetGames([solo, ...GAMES]);
  assert.deepEqual(
    gameList().map((game) => game.name),
    ['solo', 'duel', 'naval'],
  );
  here('ana', 'Ana');
  open('ana', 'solo', 0);
  assert.equal(tableOf('ana', 0).phase, 'playing');
  assert.equal(tableOf('ana', 0).turn, 0);
  play('ana', 7, 1000);
  assert.deepEqual(tableOf('ana', 1000).result, { winner: 0, line: [], how: 'line', loser: null });
  assert.equal(journalOf('ana')[0].text, 'a gagné une partie de « Solo »');
});

// Ana's fleet along the rows, Bob's down the columns: see test/naval.test.js.
const ANA_FLEET = [[0, 0, 4], [0, 2, 3], [0, 4, 3], [0, 6, 2], [6, 7, 2]].map(([col, row, length]) => ({ col, row, length, across: true }));
const BOB_FLEET = [[1, 0, 4], [3, 0, 3], [5, 0, 3], [7, 0, 2], [6, 6, 2]].map(([col, row, length]) => ({ col, row, length, across: false }));

test('a game that hides things: each seat and the public get their own view of it, and all is shown once it ends at the table', () => {
  here('ana', 'Ana');
  here('bob', 'Bob');
  open('ana', 'naval', 0);
  join('bob', 0);
  // Ana places first, within the minute of the move; then Bob; then Ana shoots.
  assert.equal(tableOf('ana', 0).left, 60_000);
  refused(() => play('bob', { fleet: BOB_FLEET }, 0), 'not_your_turn');
  play('ana', { fleet: ANA_FLEET }, 1000);
  assert.equal(tableOf('bob', 1000).turn, 1);
  play('bob', { fleet: BOB_FLEET }, 2000);
  play('ana', { col: 1, row: 0 }, 3000);
  // A hit: Ana again, with a whole minute.
  const after = tableOf('cleo', 3000);
  assert.equal(after.turn, 0);
  assert.equal(after.left, 60_000);
  assert.equal(tableOf('ana', 3000).board.waters[0].ships.length, 5);
  assert.equal(tableOf('ana', 3000).board.waters[1].ships, null);
  assert.equal(tableOf('bob', 3000).board.waters[0].ships, null);
  assert.deepEqual(after.board.waters.map((waters) => waters.ships), [null, null]);
  assert.equal(after.board.waters[1].shots[1], 'hit');

  // Bob gives up: the game is over at the table, and every ship is shown, to the public too.
  leave('bob', 4000);
  const over = tableOf('cleo', 4000);
  assert.deepEqual(over.result, { winner: 0, loser: 1, how: 'gave-up', line: [] });
  assert.deepEqual(over.board.waters.map((waters) => waters.ships.length), [5, 5]);
});

test('a player who lets the time run out while placing their fleet loses', () => {
  here('ana', 'Ana');
  here('bob', 'Bob');
  open('ana', 'naval', 0);
  join('bob', 0);
  play('ana', { fleet: ANA_FLEET }, 10_000);
  settle(70_000);
  assert.deepEqual(tableOf('ana', 70_000).result, { winner: 0, loser: 1, how: 'time', line: [] });
  assert.equal(journalOf('ana')[0].text, 'a gagné une partie de « Bataille navale », contre Bob');
});

test('what happens at the table is written in the activity of the people, and worded for the admin', () => {
  // The activity is kept once the admin gave someone a link.
  addPerson('Zoé');
  here('ana', 'Ana');
  here('bob', 'Bob');
  here('cleo', 'Cléo');
  here('dan', 'Dan');
  open('ana', 'duel', 0);
  join('bob', 0);
  playAll(['ana', 'bob'], ANA_WINS);
  open('cleo', 'duel', 30_000);
  join('dan', 30_000);
  leave('dan', 31_000);
  const pattern = ['AABBAA', 'BBAABB', 'AABBAA', 'BBAABB', 'AABBAA', 'BBAABB'];
  const of = (letter) => pattern.flatMap((row, r) => [...row].flatMap((cell, c) => (cell === letter ? [[c, r]] : [])));
  open('ana', 'duel', 60_000);
  join('bob', 60_000);
  playAll(['ana', 'bob'], of('A').flatMap((move, i) => [move, of('B')[i]]), 60_000);

  const said = activityOf()
    .filter((entry) => entry.kind.startsWith('game-'))
    .reverse()
    .map((entry) => `${entry.name} ${deed(entry)}`);
  assert.deepEqual(said, [
    'Ana ouvre une partie de « Duel »',
    'Ana gagne une partie de « Duel » contre Bob',
    'Cléo ouvre une partie de « Duel »',
    'Dan abandonne une partie de « Duel » contre Cléo',
    'Cléo gagne une partie de « Duel » contre Dan, par abandon',
    'Ana ouvre une partie de « Duel »',
    'Ana fait match nul à « Duel » avec Bob',
    'Bob fait match nul à « Duel » avec Ana',
  ]);
  assert.equal(deed({ kind: 'game-forfeit', detail: { title: 'Duel', against: 'Ana', how: 'time' } }), 'perd au temps une partie de « Duel » contre Ana');
  assert.equal(deed({ kind: 'game-won', detail: { title: 'Duel', against: 'Bob', how: 'time' } }), 'gagne une partie de « Duel » contre Bob, au temps');
  assert.equal(journalOf('ana')[0].text, 'et Bob ont fait match nul à « Duel »');
});

// --- The route ---------------------------------------------------------------------------

function call(path, { method = 'GET', headers = {}, body, raw } = {}) {
  return new Request(ORIGIN + path, {
    method,
    headers: {
      host: 'songs.example',
      'x-forwarded-proto': 'https',
      'x-forwarded-host': 'songs.example',
      'x-forwarded-for': `10.9.0.${run}`,
      'x-access-code': encodeURIComponent(CODE),
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...headers,
    },
    body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
  });
}

/** One visitor's browser, named `name`: it keeps its cookies, and sends its avatar with each poll as the page does. */
function browser(name) {
  const jar = new Map();
  const look = encodeURIComponent(JSON.stringify({ name, style: 1, color: 2, body: 1, extra: 0 }));
  return async (handler, path, options = {}) => {
    const cookie = [...jar].map(([key, value]) => `${key}=${value}`).join('; ');
    const res = await handler(call(path, { ...options, headers: { 'x-avatar': look, ...options.headers, ...(cookie && { cookie }) } }));
    for (const line of res.headers.getSetCookie()) {
      const pair = line.split(';')[0];
      jar.set(pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1));
    }
    return res;
  };
}

const poll = async (open, headers = {}) => (await open(queue, '/api/queue', { headers })).json();
const look = async (open) => (await open(table, '/api/game')).json();
async function doing(open, body) {
  const res = await open(act, '/api/game', { method: 'POST', body });
  return { status: res.status, ...(await res.json()) };
}

/** Two people in the room, Ana and Bob, and a duel between them, Ana to play. */
async function duelOn() {
  const ana = browser('Ana');
  const bob = browser('Bob');
  await poll(ana);
  await poll(bob);
  assert.equal((await doing(ana, { open: 'duel' })).status, 200);
  assert.equal((await doing(bob, { join: true })).status, 200);
  return { ana, bob };
}

test('GET says which games there are, what is on the table, and what this browser may do', async () => {
  const ana = browser('Ana');
  await poll(ana);
  const free = await look(ana);
  assert.deepEqual(free.games, [
    { name: 'duel', title: 'Duel', about: duel.about, launch: 'Lancer un duel', seats: 2, moveMs: 45_000, dare: 'en duel' },
    { name: 'naval', title: 'Bataille navale', about: naval.about, launch: 'Lancer une bataille', seats: 2, moveMs: 60_000, dare: 'à la bataille navale' },
  ]);
  assert.equal(free.table, null);
  assert.deepEqual(free.may, { sit: true, open: true, clear: false });
  assert.equal(typeof free.now, 'number');
  // Nothing about games in /api/queue while the table is free.
  assert.equal('game' in (await poll(ana)), false);

  const opened = await doing(ana, { open: 'duel' });
  assert.equal(opened.ok, true);
  assert.equal(opened.table.phase, 'waiting');
  assert.equal(opened.table.you, 0);
  assert.equal(opened.table.players[0].name, 'Ana');
  assert.equal(opened.table.players[0].you, true);
  assert.equal((await poll(ana)).game.seat, 0);
  const bob = browser('Bob');
  const seen = await poll(bob);
  assert.deepEqual(seen.game, { v: seen.game.v, game: 'duel', phase: 'waiting', turn: null });
  assert.deepEqual((await look(bob)).may, { sit: true, open: false, clear: false });
});

test('a duel through the route: joined, played in turn, won, and the stamp follows', async () => {
  const { ana, bob } = await duelOn();
  assert.deepEqual((await poll(bob)).game, { v: (await poll(bob)).game.v, game: 'duel', phase: 'playing', turn: 0, seat: 1 });
  const early = await doing(bob, { move: { col: 0, row: 0 } });
  assert.equal(early.status, 409);
  assert.equal(early.error, 'not_your_turn');
  assert.equal(early.message, 'Ce n’est pas ton tour.');
  assert.equal(early.table.turn, 0);
  const bad = await doing(ana, { move: { col: 7, row: 0 } });
  assert.deepEqual([bad.status, bad.error], [400, 'bad_move']);

  for (const [i, [col, row]] of ANA_WINS.entries()) {
    const answer = await doing(i % 2 ? bob : ana, { move: { col, row } });
    assert.equal(answer.status, 200, JSON.stringify(answer));
  }
  const cleo = browser('Cléo');
  await poll(cleo);
  const over = await look(cleo);
  assert.equal(over.table.phase, 'over');
  assert.equal(over.table.you, null);
  assert.deepEqual(over.table.result, { winner: 0, loser: null, how: 'line', line: [0, 1, 2, 3] });
  assert.equal((await poll(cleo)).game.phase, 'over');
  // Asking for the table counts as watching it.
  assert.deepEqual((await look(ana)).table.watchers.map((one) => one.name), ['Cléo']);
});

test('a battle through the route: a fleet that breaks the rules is a 400, a square shot twice a 409, and the sunk fleet wins', async () => {
  const ana = browser('Ana');
  const bob = browser('Bob');
  await poll(ana);
  await poll(bob);
  await doing(ana, { open: 'naval' });
  await doing(bob, { join: true });
  const overlapping = await doing(ana, { move: { fleet: [{ ...ANA_FLEET[0], row: 2 }, ...ANA_FLEET.slice(1)] } });
  assert.deepEqual([overlapping.status, overlapping.error, overlapping.message], [400, 'bad_fleet', 'Deux navires se chevauchent.']);
  const shotFirst = await doing(ana, { move: { col: 0, row: 0 } });
  assert.deepEqual([shotFirst.status, shotFirst.error], [400, 'bad_move']);
  assert.equal((await doing(ana, { move: { fleet: ANA_FLEET } })).status, 200);
  const placed = await doing(bob, { move: { fleet: BOB_FLEET } });
  assert.equal(placed.status, 200);
  // What the route gives Bob holds his own fleet, not Ana's.
  assert.equal(placed.table.board.waters[0].ships, null);
  assert.equal(placed.table.board.waters[1].ships.length, 5);
  assert.equal((await doing(ana, { move: { col: 0, row: 0 } })).status, 200);
  const squares = ANA_FLEET.flatMap((ship) => naval.squaresOf(ship) ?? []);
  for (const square of squares.slice(0, -1)) {
    const answer = await doing(bob, { move: { col: square % 8, row: Math.floor(square / 8) } });
    assert.equal(answer.status, 200, JSON.stringify(answer));
  }
  const twice = await doing(bob, { move: { col: 0, row: 0 } });
  assert.deepEqual([twice.status, twice.error, twice.message], [409, 'already_shot', 'Tu as déjà tiré sur cette case.']);
  const last = squares.at(-1) ?? 0;
  const won = await doing(bob, { move: { col: last % 8, row: Math.floor(last / 8) } });
  assert.deepEqual(won.table.result, { winner: 1, loser: null, how: 'line', line: [62, 63] });
  const cleo = browser('Cléo');
  await poll(cleo);
  assert.deepEqual((await look(cleo)).table.board.waters.map((waters) => waters.ships.length), [5, 5]);
});

test('the time of a move runs out at the server, without anyone asking', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 15, 10) });
  const { ana } = await duelOn();
  t.mock.timers.tick(44_000);
  assert.equal((await look(ana)).table.left, 1000);
  t.mock.timers.tick(1000);
  // The tick of the server, every second (local-server.js): the journal has it before any page asks.
  tick();
  assert.equal(journalOf('ana')[0].text, 'a gagné une partie de « Duel », contre Ana');
  const over = await look(ana);
  assert.equal(over.table.phase, 'over');
  assert.deepEqual(over.table.result, { winner: 1, loser: 0, how: 'time', line: [] });
});

test('giving up and taking a challenge back go through the route', async () => {
  const { ana, bob } = await duelOn();
  const gaveUp = await doing(ana, { leave: true });
  assert.equal(gaveUp.status, 200);
  assert.deepEqual(gaveUp.table.result, { winner: 1, loser: 0, how: 'gave-up', line: [] });
  assert.equal((await doing(bob, { leave: true })).table, null);
  assert.equal((await doing(bob, { open: 'duel' })).table.phase, 'waiting');
  assert.equal((await doing(bob, { leave: true })).table, null);
  const nothing = await doing(bob, { leave: true });
  assert.deepEqual([nothing.status, nothing.error], [409, 'not_seated']);
});

test('a guest of the mode « sur invitation » and someone in jail watch, and cannot sit', async () => {
  const ana = browser('Ana');
  await poll(ana);
  await doing(ana, { open: 'duel' });

  const jo = browser('Jo');
  await poll(jo);
  sendToJail('nobody', keyOf((await jarId(jo)) ?? ''));
  const jailed = await doing(jo, { join: true });
  assert.deepEqual([jailed.status, jailed.error], [403, 'jailed']);
  assert.match(jailed.message, /^Tu es en prison : encore 10 min sans rien toucher\.$/);
  assert.deepEqual((await look(jo)).may, { sit: false, open: false, clear: false, why: 'jailed' });

  assert.equal(setMode('invite').outcome, 'done');
  const gus = browser('Gus');
  assert.equal((await poll(gus)).guest, true);
  for (const body of [{ join: true }, { open: 'duel' }, { move: { col: 0, row: 0 } }, { leave: true }]) {
    const answer = await doing(gus, body);
    assert.deepEqual([answer.status, answer.error], [403, 'guest'], JSON.stringify(body));
  }
  const watched = await look(gus);
  assert.equal(watched.table.phase, 'waiting');
  assert.deepEqual(watched.may, { sit: false, open: false, clear: false, why: 'guest' });
  // A guest sees no dot for a challenge they cannot take: nothing is said to them of their seat.
  assert.equal((await poll(gus)).game.seat, undefined);
});

/** The visitor id behind a browser: what its cookie holds before the signature. */
async function jarId(open) {
  let id = null;
  await open(async (request) => {
    const cookie = request.headers.get('cookie') ?? '';
    id = /sr_id=([^.;]+)/.exec(cookie)?.[1] ?? null;
    return new Response('{}');
  }, '/api/game');
  return id;
}

test('only the admin clears the table', async () => {
  const { ana } = await duelOn();
  const no = await doing(ana, { clear: true });
  assert.deepEqual([no.status, no.error], [403, 'admin_only']);
  const boss = browser('Chef');
  assert.equal((await poll(boss, { 'x-admin': encodeURIComponent(ADMIN_CODE) })).admin, true);
  assert.equal((await look(boss)).may.clear, true);
  const cleared = await doing(boss, { clear: true });
  assert.deepEqual([cleared.status, cleared.table], [200, null]);
  const again = await doing(boss, { clear: true });
  assert.deepEqual([again.status, again.error], [409, 'table_empty']);
});

test('the route wants the access code, JSON, and something it knows', async () => {
  const ana = browser('Ana');
  await poll(ana);
  assert.equal((await table(call('/api/game', { headers: { 'x-access-code': 'nope' } }))).status, 401);
  assert.equal((await act(call('/api/game', { method: 'POST', headers: { 'x-access-code': 'nope' }, body: { open: 'duel' } }))).status, 401);
  const plain = await ana(act, '/api/game', { method: 'POST', raw: 'open=duel', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  assert.equal(plain.status, 415);
  for (const body of [{}, { join: 1 }, { open: 3 }, { leave: 'yes' }]) {
    const answer = await doing(ana, body);
    assert.deepEqual([answer.status, answer.error], [400, 'bad_request'], JSON.stringify(body));
  }
  const unknown = await doing(ana, { open: 'chess' });
  assert.deepEqual([unknown.status, unknown.error], [404, 'unknown_game']);
});
