// A game offered to one person from their character: the table of the room
// (lib/games.js dare) waits for them alone, a minute at most, and is free
// again when they let it lapse, leave, or go to jail, when the challenger
// does, or when the challenger takes it back; the two are told why with the
// next poll. The route is POST /api/game { dare, game }, where a guest and
// someone in jail are turned away as for anything else.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

import { GET as table, POST as act } from '../api/game.js';
import { GET as queue } from '../api/queue.js';
import { resetAudio } from '../lib/audio.js';
import { resetEvents } from '../lib/events.js';
import { DARE_MS, DARE_REST_MS, GAMES, dare, dareList, gameList, join, leave, mayOpen, open, play, resetGames, settle, stampOf, tableOf } from '../lib/games.js';
import { GameError } from '../lib/games/base.js';
import { resetLineup } from '../lib/lineup.js';
import { activityOf, addPerson, resetPeople, setMode } from '../lib/people.js';
import { journalOf, keyOf, leave as leaveRoom, markPresent, resetRoom, sendToJail, stayApart, wear } from '../lib/room.js';
import { deed } from '../ui/people/words.js';

const ORIGIN = 'https://songs.example';
const CODE = 'sésame 42';

let run = 0;
beforeEach(() => {
  run += 1;
  process.env.LAVALINK_URL = 'http://lavalink.test:2333';
  process.env.LAVALINK_PASSWORD = 'lava-pass';
  process.env.ACCESS_CODE = CODE;
  delete process.env.ADMIN_CODE_HASHES;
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

/** Someone on the page at `now`, with a name. */
function here(id, name, now = 0) {
  markPresent(id, now);
  wear(id, { name, style: 0, color: 0, body: 0, extra: 0 });
}

/** Ana, Bob and Cléo on the page at `now`. */
function three(now = 0) {
  here('ana', 'Ana', now);
  here('bob', 'Bob', now);
  here('cleo', 'Cléo', now);
}

/** Whether `run` throws a GameError with `code`, and `message` when one is given. */
function refused(run, code, message) {
  assert.throws(run, (err) => err instanceof GameError && err.code === code && (message === undefined || err.message === message));
}

// --- The rules ---------------------------------------------------------------------------

test('a game offered to someone waits for them alone: they take it and play, a third cannot sit', () => {
  three();
  assert.equal(dare('ana', keyOf('bob'), 'duel', 1_000), 'bob');

  // Everyone sees for whom it waits; Bob is told it is his, and has a minute.
  const watched = tableOf('cleo', 11_000);
  assert.equal(watched.phase, 'waiting');
  assert.deepEqual([watched.dared.name, watched.dared.you, watched.dared.left], ['Bob', false, 50_000]);
  assert.equal(tableOf('bob', 11_000).dared.you, true);
  const stamp = stampOf('bob', 11_000);
  assert.deepEqual(stamp, { v: stamp.v, game: 'duel', phase: 'waiting', turn: null, dare: { by: keyOf('ana'), to: keyOf('bob'), at: 1_000, left: 50, you: true } });
  assert.deepEqual(stampOf('cleo', 11_000).dare, { by: keyOf('ana'), to: keyOf('bob'), at: 1_000, left: 50 });
  assert.equal(stampOf('ana', 11_000).seat, 0);

  refused(() => join('cleo', 12_000), 'dared_other', 'Ce défi est pour Bob : toi, tu regardes.');
  join('bob', 13_000);
  const playing = tableOf('cleo', 13_000);
  assert.equal(playing.phase, 'playing');
  assert.equal(playing.dared, null);
  assert.equal(stampOf('cleo', 13_000).dare, undefined);
  // The challenger plays first, as in any game.
  play('ana', { col: 0, row: 0 }, 14_000);
  play('bob', { col: 1, row: 0 }, 15_000);
  assert.equal(tableOf('ana', 15_000).turn, 0);
  assert.equal(journalOf('ana').at(-1).text, 'a défié Bob en duel');
});

test('the journal and the activity say who was challenged, in the words of the game', () => {
  addPerson('Zoé');
  three();
  dare('ana', keyOf('bob'), 'naval', 0);
  assert.equal(journalOf('ana')[0].text, 'a défié Bob à la bataille navale');
  const opened = activityOf().find((entry) => entry.kind === 'game-open');
  assert.equal(`${opened.name} ${deed(opened)}`, 'Ana ouvre une partie de « Bataille navale » et y défie Bob');
});

test('a game opened for anyone is as it always was: no one in particular, anyone sits', () => {
  three();
  open('ana', 'duel', 0);
  assert.equal(tableOf('cleo', 0).dared, null);
  assert.equal(stampOf('cleo', 0).dare, undefined);
  join('cleo', 1_000);
  assert.equal(tableOf('bob', 1_000).phase, 'playing');
});

test('who may be challenged: someone present in the same room, neither oneself nor in jail', () => {
  three();
  refused(() => dare('ana', keyOf('ana'), 'duel', 0), 'self_dare', 'Pas de défi à toi-même.');
  refused(() => dare('ana', 'nobody', 'duel', 0), 'unknown_person', 'Cette personne n’est plus sur la page.');
  refused(() => dare('ana', keyOf('dan'), 'duel', 0), 'unknown_person');
  // Someone who is not on the page cannot challenge either.
  refused(() => dare('dan', keyOf('ana'), 'duel', 0), 'unknown_person');
  stayApart('cleo', 'elsewhere', 0);
  refused(() => dare('ana', keyOf('cleo'), 'duel', 0), 'unknown_person');
  refused(() => dare('ana', keyOf('bob'), 'chess', 0), 'unknown_game', 'Ce jeu n’existe pas.');

  sendToJail('nobody', keyOf('bob'), 0);
  refused(() => dare('ana', keyOf('bob'), 'duel', 0), 'jailed_person', 'En prison, pas de défi.');
  refused(() => dare('bob', keyOf('ana'), 'duel', 0), 'jailed_person');
  assert.equal(tableOf('ana', 0), null);
});

test('a game for one cannot be offered, and the list of games says which can', () => {
  const solo = {
    name: 'solo',
    title: 'Solo',
    about: 'Seul.',
    launch: 'Jouer seul',
    seats: 1,
    moveMs: 10_000,
    start: () => ({}),
    turn: () => 0,
    move: (state) => state,
    view: (state) => state,
    outcome: () => null,
  };
  const trio = { ...solo, name: 'trio', title: 'Trio', seats: 3 };
  resetGames([solo, trio, ...GAMES]);
  three();
  refused(() => dare('ana', keyOf('bob'), 'solo', 0), 'solo_game', 'Ce jeu se joue seul : on n’y défie personne.');
  assert.deepEqual(dareList(), [
    { name: 'trio', dare: 'à « Trio »' },
    { name: 'duel', dare: 'en duel' },
    { name: 'naval', dare: 'à la bataille navale' },
  ]);
  assert.deepEqual(gameList().map((game) => game.dare), [null, 'à « Trio »', 'en duel', 'à la bataille navale']);

  // A game of three: once the one challenged sits, the last seat is anyone's.
  here('dan', 'Dan');
  dare('ana', keyOf('bob'), 'trio', 0);
  refused(() => join('cleo', 0), 'dared_other');
  join('bob', 1_000);
  assert.equal(tableOf('cleo', 1_000).dared, null);
  join('cleo', 2_000);
  assert.equal(tableOf('dan', 2_000).phase, 'playing');
});

test('the same limits as opening a game: not while the table is taken, nor in the rematch time of others', () => {
  three();
  here('dan', 'Dan');
  open('ana', 'duel', 0);
  refused(() => dare('cleo', keyOf('dan'), 'duel', 0), 'table_busy', 'Une partie est déjà sur la table : attends qu’elle finisse pour défier quelqu’un.');
  join('bob', 0);
  refused(() => dare('cleo', keyOf('dan'), 'duel', 0), 'table_busy');
  for (const [i, [col, row]] of [[0, 0], [0, 1], [1, 0], [1, 1], [2, 0], [2, 1], [3, 0]].entries()) play(i % 2 ? 'bob' : 'ana', { col, row }, i * 1000);
  // Over: the players have the first go, and may challenge someone else with it.
  refused(() => dare('cleo', keyOf('dan'), 'duel', 6_000), 'table_busy', 'Laisse les joueurs proposer une revanche : réessaie dans quelques secondes.');
  assert.equal(stampOf('cleo', 6_000).free, undefined);
  assert.equal(stampOf('ana', 6_000).free, true);
  assert.equal(stampOf('cleo', 26_000).free, true);
  dare('cleo', keyOf('dan'), 'duel', 26_000);
  assert.equal(tableOf('ana', 26_000).dared.name, 'Dan');
  // And a challenge holds the table as any game that waits.
  refused(() => open('ana', 'duel', 27_000), 'table_busy');
  refused(() => dare('ana', keyOf('bob'), 'duel', 27_000), 'table_busy');
  assert.equal(mayOpen('bob', 27_000), false);
});

test('a rest between two challenges to the same person, unless the last one was taken', () => {
  three();
  dare('ana', keyOf('bob'), 'duel', 0);
  assert.equal(leave('ana', 5_000), 'withdrawn');
  assert.equal(tableOf('ana', 5_000), null);
  refused(() => dare('ana', keyOf('bob'), 'naval', 5_000), 'dare_rest', 'Laisse souffler Bob : prochain défi possible dans 85 s.');
  // Their pages keep asking.
  three(DARE_REST_MS - 1);
  refused(() => dare('ana', keyOf('bob'), 'duel', DARE_REST_MS - 1), 'dare_rest', 'Laisse souffler Bob : prochain défi possible dans 1 s.');
  // Someone else, or Bob the other way round, at once.
  dare('bob', keyOf('ana'), 'duel', 6_000);
  leave('bob', 7_000);
  dare('ana', keyOf('cleo'), 'duel', 8_000);
  leave('ana', 9_000);
  dare('ana', keyOf('bob'), 'duel', DARE_REST_MS);

  // Taken, then played: the two may challenge each other again at once.
  join('bob', DARE_REST_MS + 1_000);
  leave('bob', DARE_REST_MS + 2_000);
  leave('ana', DARE_REST_MS + 2_000);
  assert.equal(tableOf('ana', DARE_REST_MS + 2_000), null);
  dare('ana', keyOf('bob'), 'duel', DARE_REST_MS + 3_000);
});

test('a challenge nobody takes lapses after a minute: the table is free, and both are told', () => {
  three();
  dare('ana', keyOf('bob'), 'duel', 1_000);
  // The pages keep asking: both are still here.
  markPresent('ana', 30_000);
  markPresent('bob', 30_000);
  settle(1_000 + DARE_MS - 1);
  assert.equal(tableOf('cleo', 1_000 + DARE_MS - 1).phase, 'waiting');
  const lapsed = 1_000 + DARE_MS;
  settle(lapsed);
  assert.equal(tableOf('cleo', lapsed), null);
  assert.deepEqual(stampOf('ana', lapsed), { lapsed: { at: lapsed, words: 'Temps écoulé : Bob n’a pas relevé ton défi.' } });
  assert.deepEqual(stampOf('bob', lapsed), { lapsed: { at: lapsed, words: 'Temps écoulé : Ana ne te défie plus.' } });
  assert.equal(stampOf('cleo', lapsed), null);
  refused(() => join('bob', lapsed), 'no_table');
  // Told for a while, beside whatever comes next on the table, then no more.
  open('cleo', 'duel', lapsed + 1_000);
  assert.equal(stampOf('bob', lapsed + 1_000).lapsed.words, 'Temps écoulé : Ana ne te défie plus.');
  assert.equal(stampOf('cleo', lapsed + 1_000).lapsed, undefined);
  assert.equal(stampOf('bob', lapsed + 30_000).lapsed, undefined);
});

test('the one challenged who leaves the page, or the challenger, frees the table; the other is told', () => {
  three();
  dare('ana', keyOf('bob'), 'duel', 1_000);
  // Bob's page stops asking: 40 seconds later he is no longer on the page.
  markPresent('ana', 30_000);
  settle(39_999);
  assert.equal(tableOf('cleo', 39_999).phase, 'waiting');
  settle(40_000);
  assert.equal(tableOf('cleo', 40_000), null);
  assert.equal(stampOf('ana', 40_000).lapsed.words, 'Bob a quitté la page : ton défi tombe.');

  resetGames();
  three(50_000);
  dare('ana', keyOf('bob'), 'duel', 50_000);
  leaveRoom('ana');
  settle(51_000);
  assert.equal(tableOf('cleo', 51_000), null);
  assert.equal(stampOf('bob', 51_000).lapsed.words, 'Ana a quitté la page : son défi tombe.');
  assert.equal(stampOf('ana', 51_000), null);

  // Taken somewhere apart, the same: they no longer see each other.
  resetGames();
  three(60_000);
  dare('ana', keyOf('bob'), 'duel', 60_000);
  stayApart('bob', 'elsewhere', 61_000);
  assert.equal(tableOf('cleo', 61_000), null);
});

test('either of the two going to jail frees the table, and the challenger takes their challenge back', () => {
  three();
  dare('ana', keyOf('bob'), 'duel', 1_000);
  sendToJail('nobody', keyOf('bob'), 2_000);
  assert.equal(tableOf('cleo', 2_000), null);
  assert.equal(stampOf('ana', 2_000).lapsed.words, 'Bob part en prison : ton défi tombe.');
  assert.equal(stampOf('bob', 2_000).lapsed.words, 'En prison : le défi tombe.');

  dare('cleo', keyOf('ana'), 'duel', 3_000);
  sendToJail('nobody', keyOf('cleo'), 4_000);
  settle(4_000);
  assert.equal(stampOf('cleo', 4_000).lapsed.words, 'En prison : ton défi tombe.');
  assert.equal(stampOf('ana', 4_000).lapsed.words, 'Cléo part en prison : son défi tombe.');

  // Withdrawn: the one challenged is told, the challenger did it.
  resetGames();
  here('dan', 'Dan', 5_000);
  dare('ana', keyOf('dan'), 'duel', 5_000);
  leave('ana', 6_000);
  assert.equal(stampOf('dan', 6_000).lapsed.words, 'Ana a retiré son défi.');
  assert.equal(stampOf('ana', 6_000), null);
});

// --- The route ---------------------------------------------------------------------------

function call(path, { method = 'GET', headers = {}, body } = {}) {
  return new Request(ORIGIN + path, {
    method,
    headers: {
      host: 'songs.example',
      'x-forwarded-proto': 'https',
      'x-forwarded-host': 'songs.example',
      'x-forwarded-for': `10.7.0.${run}`,
      'x-access-code': encodeURIComponent(CODE),
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

/** One visitor's browser, named `name`: it keeps its cookies, and sends its avatar with each poll as the page does. */
function browser(name) {
  const jar = new Map();
  const look = encodeURIComponent(JSON.stringify({ name, style: 1, color: 2, body: 1, extra: 0 }));
  const open = async (handler, path, options = {}) => {
    const cookie = [...jar].map(([key, value]) => `${key}=${value}`).join('; ');
    const res = await handler(call(path, { ...options, headers: { 'x-avatar': look, ...options.headers, ...(cookie && { cookie }) } }));
    for (const line of res.headers.getSetCookie()) {
      const pair = line.split(';')[0];
      jar.set(pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1));
    }
    return res;
  };
  return { open, id: () => /** @type {string} */ (jar.get('sr_id')).split('.')[0] };
}

const poll = async (who) => (await who.open(queue, '/api/queue')).json();
const look = async (who) => (await who.open(table, '/api/game')).json();
async function doing(who, body) {
  const res = await who.open(act, '/api/game', { method: 'POST', body });
  return { status: res.status, ...(await res.json()) };
}
const refusal = async (who, body) => {
  const { status, error, message } = await doing(who, body);
  return [status, error, message];
};

/** Ana, Bob and Cléo on the page: { ana, bob, cleo, keys }. */
async function threeOnThePage() {
  const ana = browser('Ana');
  const bob = browser('Bob');
  const cleo = browser('Cléo');
  for (const who of [ana, bob, cleo]) await poll(who);
  const keys = { ana: keyOf(ana.id()), bob: keyOf(bob.id()), cleo: keyOf(cleo.id()) };
  return { ana, bob, cleo, keys };
}

test('POST { dare, game } opens the game for one person; the poll lists the games to offer and tells them', async () => {
  const { ana, bob, cleo, keys } = await threeOnThePage();
  assert.deepEqual((await poll(ana)).can.dare, [
    { name: 'duel', dare: 'en duel' },
    { name: 'naval', dare: 'à la bataille navale' },
  ]);
  const dared = await doing(ana, { dare: keys.bob, game: 'duel' });
  assert.equal(dared.status, 200);
  assert.deepEqual([dared.table.phase, dared.table.you, dared.table.dared.name], ['waiting', 0, 'Bob']);
  assert.ok(dared.table.dared.left > 59_000);

  const told = (await poll(bob)).game;
  assert.deepEqual([told.dare.by, told.dare.to, told.dare.you], [keys.ana, keys.bob, true]);
  assert.equal((await poll(cleo)).game.dare.you, undefined);
  assert.equal((await look(cleo)).table.dared.name, 'Bob');

  assert.deepEqual(await refusal(cleo, { join: true }), [409, 'dared_other', 'Ce défi est pour Bob : toi, tu regardes.']);
  const taken = await doing(bob, { join: true });
  assert.deepEqual([taken.status, taken.table.phase, taken.table.you], [200, 'playing', 1]);
  assert.equal((await poll(cleo)).game.dare, undefined);
});

test('the route says why a challenge is refused', async () => {
  const { ana, bob, keys } = await threeOnThePage();
  assert.deepEqual(await refusal(ana, { dare: 42, game: 'duel' }), [400, 'bad_request', 'Requête invalide.']);
  assert.deepEqual(await refusal(ana, { dare: keys.bob }), [400, 'bad_request', 'Requête invalide.']);
  assert.deepEqual(await refusal(ana, { dare: keys.ana, game: 'duel' }), [400, 'self_dare', 'Pas de défi à toi-même.']);
  assert.deepEqual(await refusal(ana, { dare: 'nobody', game: 'duel' }), [404, 'unknown_person', 'Cette personne n’est plus sur la page.']);
  assert.deepEqual(await refusal(ana, { dare: keys.bob, game: 'chess' }), [404, 'unknown_game', 'Ce jeu n’existe pas.']);
  assert.equal((await doing(ana, { dare: keys.bob, game: 'duel' })).status, 200);
  const busy = await refusal(bob, { dare: keys.ana, game: 'duel' });
  assert.deepEqual(busy, [409, 'table_busy', 'Une partie est déjà sur la table : attends qu’elle finisse pour défier quelqu’un.']);
  assert.equal((await doing(ana, { leave: true })).table, null);
  const rest = await doing(ana, { dare: keys.bob, game: 'duel' });
  assert.deepEqual([rest.status, rest.error], [429, 'dare_rest']);
  assert.match(rest.message, /^Laisse souffler Bob : prochain défi possible dans (89|90) s\.$/);
  // What the table is like comes with a refusal, as with any other.
  assert.deepEqual(rest.may, { sit: true, open: true, clear: false });
});

test('a guest and someone in jail neither challenge nor are challenged', async () => {
  const { ana, bob, cleo, keys } = await threeOnThePage();
  sendToJail('nobody', keys.bob);
  const jailed = await doing(bob, { dare: keys.ana, game: 'duel' });
  assert.deepEqual([jailed.status, jailed.error], [403, 'jailed']);
  assert.deepEqual(await refusal(ana, { dare: keys.bob, game: 'duel' }), [409, 'jailed_person', 'En prison, pas de défi.']);

  // « sur invitation », Gus only watches: refused before anything else, and not on the page for anyone to challenge.
  assert.equal(setMode('invite').outcome, 'done');
  const gus = browser('Gus');
  assert.equal((await poll(gus)).guest, true);
  const guest = await doing(gus, { dare: keys.ana, game: 'duel' });
  assert.deepEqual([guest.status, guest.error], [403, 'guest']);
  assert.throws(() => dare(cleo.id(), keyOf(gus.id()), 'duel'), (err) => err instanceof GameError && err.code === 'unknown_person');
});

test('too many challenges in a row are refused, whatever they are', async () => {
  const { ana } = await threeOnThePage();
  for (let i = 0; i < 10; i += 1) assert.equal((await doing(ana, { dare: 'nobody', game: 'duel' })).status, 404);
  assert.deepEqual(await refusal(ana, { dare: 'nobody', game: 'duel' }), [429, 'rate_limited', 'Doucement sur les défis : réessaie dans une minute.']);
});
