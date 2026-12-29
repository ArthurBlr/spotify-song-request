// The sounds the admin adds to the soundboard (lib/board.js, api/board.js, and
// their part in api/queue.js and lib/room.js). The handlers are called as the
// server calls them: no player, no network.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { beforeEach, test } from 'node:test';

import { GET as boardGet, POST as boardPost } from '../api/board.js';
import { GET as queue, POST as post } from '../api/queue.js';
import { audioType, BOARD_MAX, cleanEmoji, cleanLabel, dumpBoard, resetBoard, restoreBoard, SOUND_MAX_BYTES } from '../lib/board.js';
import { RAW } from '../lib/http.js';
import { resetRoom } from '../lib/room.js';
import { SNAPSHOTS } from '../lib/snapshots.js';

const ORIGIN = 'https://songs.example';
const ADMIN_CODE = 'la clé du chef';
const hashOf = (code) => createHash('sha256').update(code).digest('hex');
let run = 0;

/** The smallest WAV the board takes, `n` making each one different. */
function wav(n = 0, size = 64) {
  const bytes = Buffer.alloc(size);
  bytes.write('RIFF', 0, 'latin1');
  bytes.writeUInt32LE(size - 8, 4);
  bytes.write('WAVEfmt ', 8, 'latin1');
  bytes.writeUInt32LE(n, size - 4);
  return bytes;
}

function call(path, { method = 'GET', headers = {}, body } = {}) {
  return new Request(ORIGIN + path, {
    method,
    headers: {
      host: 'songs.example',
      'x-forwarded-proto': 'https',
      'x-forwarded-host': 'songs.example',
      'x-forwarded-for': `10.1.0.${run}`,
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

/** One visitor's browser: it keeps the cookies the server hands out and sends them back. */
function browser() {
  const jar = new Map();
  return async (handler, path, options = {}) => {
    const cookie = [...jar].map(([name, value]) => `${name}=${value}`).join('; ');
    const res = await handler(call(path, { ...options, headers: { ...options.headers, ...(cookie && { cookie }) } }));
    for (const line of res.headers.getSetCookie()) {
      const pair = line.split(';')[0];
      jar.set(pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1));
    }
    return res;
  };
}

const poll = async (open) => (await open(queue, '/api/queue')).json();
const doing = (body) => ({ method: 'POST', body });
const adding = (label, bytes, extra = {}) => doing({ add: { label, emoji: '🐐', data: bytes.toString('base64'), durationMs: 1200, ...extra } });

/** A browser that showed the admin code once: its cookie stands for it from then on. */
async function admin() {
  const open = browser();
  const state = await (await open(queue, '/api/queue', { headers: { 'x-admin': encodeURIComponent(ADMIN_CODE) } })).json();
  assert.equal(state.admin, true);
  return open;
}

beforeEach(() => {
  run += 1;
  process.env.LAVALINK_URL = 'http://lavalink.test:2333/';
  process.env.LAVALINK_PASSWORD = 'lava-pass';
  delete process.env.ACCESS_CODE;
  delete process.env.VIP_CODE_HASHES;
  process.env.ADMIN_CODE_HASHES = hashOf(ADMIN_CODE);
  resetRoom();
  resetBoard();
});

test('a file is told by its first bytes, never by its name', () => {
  assert.equal(audioType(wav()), 'audio/wav');
  assert.equal(audioType(Buffer.concat([Buffer.from('ID3'), Buffer.alloc(20)])), 'audio/mpeg');
  assert.equal(audioType(Buffer.concat([Buffer.from('OggS'), Buffer.alloc(20)])), 'audio/ogg');
  assert.equal(audioType(Buffer.concat([Buffer.alloc(4), Buffer.from('ftypM4A '), Buffer.alloc(8)])), 'audio/mp4');
  assert.equal(audioType(Buffer.from('<svg onload="alert(1)"></svg>')), null);
  assert.equal(audioType(Buffer.from('RIFF')), null);
});

test('a name is one short line, and what floats up is one emoji', () => {
  assert.equal(cleanLabel('  Le   cri\n du‮ chef  '), 'Le cri du chef');
  assert.equal(cleanLabel('x'.repeat(40)).length, 24);
  assert.equal(cleanEmoji('🐐 chèvre'), '🐐');
  assert.equal(cleanEmoji('👨‍🍳'), '👨‍🍳');
  assert.equal(cleanEmoji('abc'), '🔊');
  assert.equal(cleanEmoji(''), '🔊');
});

test('only the admin sees or changes the board: anyone else gets a bare 404', async () => {
  const bob = browser();
  await poll(bob);
  assert.equal((await bob(boardGet, '/api/board')).status, 404);
  const refused = await bob(boardPost, '/api/board', adding('Chèvre', wav(1)));
  assert.equal(refused.status, 404);
  assert.equal(await refused.text(), 'Not found');
  assert.equal(dumpBoard(), null);
});

test('the admin adds a sound: everyone gets it on the board, its file, and plays it', async () => {
  const chef = await admin();
  const res = await chef(boardPost, '/api/board', adding('Chèvre', wav(1)));
  assert.equal(res.status, 200);
  const { sound, sounds, max } = await res.json();
  assert.match(sound.id, /^b-[0-9a-f]{12}$/);
  assert.deepEqual(sounds.map(({ label, emoji, size, durationMs }) => ({ label, emoji, size, durationMs })), [{ label: 'Chèvre', emoji: '🐐', size: 64, durationMs: 1200 }]);
  assert.equal(max, BOARD_MAX);

  const bob = browser();
  const state = await poll(bob);
  assert.deepEqual(state.board, [{ id: sound.id, label: 'Chèvre', emoji: '🐐' }]);
  // It is the only one: the page has none of its own on the board.
  assert.deepEqual(state.can.sound, [sound.id]);

  const file = await bob(boardGet, `/api/board?id=${sound.id}`);
  assert.equal(file.status, 200);
  assert.equal(file.headers.get('content-type'), 'audio/wav');
  assert.equal(file.headers.get('x-content-type-options'), 'nosniff');
  assert.match(file.headers.get('cache-control'), /immutable/);
  assert.deepEqual(Buffer.from(file[RAW]), wav(1));
  assert.equal((await bob(boardGet, '/api/board?id=b-000000000000')).status, 404);

  const played = await bob(post, '/api/queue', doing({ sound: sound.id }));
  assert.equal(played.status, 200);
  const heard = await poll(browser());
  const deed = heard.people.flatMap((person) => person.acts ?? []).find((done) => done.kind === 'sound');
  assert.equal(deed?.value, sound.id);
  // The journal says what the admin did.
  assert.ok(heard.journal.some((line) => line.text.includes('ajoute le son « Chèvre »')));
});

test('a file that is not a sound, too heavy, too long, or already there is refused', async () => {
  const chef = await admin();
  const refused = async (body, words) => {
    const res = await chef(boardPost, '/api/board', body);
    assert.equal(res.status, 400);
    assert.match((await res.json()).message, words);
  };
  await refused(adding('Page', Buffer.from('<html><script>alert(1)</script></html>')), /n’est pas un son/);
  await refused(adding('Lourd', wav(2, SOUND_MAX_BYTES + 1)), /trop lourd/);
  await refused(adding('Long', wav(3), { durationMs: 20_000 }), /trop long/);
  await refused(adding('Muet', wav(4), { durationMs: 0 }), /n’a pas pu écouter/);
  await refused(adding('   ', wav(5)), /nom/);
  await refused(doing({ add: { label: 'Faux', data: 'pas du base64 !' } }), /pas pu être lu/);
  assert.equal((await chef(boardPost, '/api/board', adding('Chèvre', wav(6)))).status, 200);
  await refused(adding('Encore', wav(6)), /déjà dans la boîte, sous le nom « Chèvre »/);
});

test('the admin renames, moves and removes a sound; a removed one is no longer played', async () => {
  const chef = await admin();
  const ids = [];
  for (const [n, label] of [[1, 'Un'], [2, 'Deux'], [3, 'Trois']]) {
    ids.push((await (await chef(boardPost, '/api/board', adding(label, wav(n)))).json()).sound.id);
  }
  const renamed = await (await chef(boardPost, '/api/board', doing({ rename: { id: ids[1], label: 'Deux bis', emoji: '🦆' } }))).json();
  assert.deepEqual(renamed.sound, { id: ids[1], label: 'Deux bis', emoji: '🦆' });
  const moved = await (await chef(boardPost, '/api/board', doing({ move: { id: ids[2], to: 0 } }))).json();
  assert.deepEqual(moved.sounds.map((one) => one.label), ['Trois', 'Un', 'Deux bis']);
  const gone = await (await chef(boardPost, '/api/board', doing({ remove: ids[0] }))).json();
  assert.deepEqual(gone.sounds.map((one) => one.label), ['Trois', 'Deux bis']);

  const bob = browser();
  assert.deepEqual((await poll(bob)).board.map((one) => one.label), ['Trois', 'Deux bis']);
  assert.equal((await bob(post, '/api/queue', doing({ sound: ids[0] }))).status, 400);
  assert.equal((await chef(boardPost, '/api/board', doing({ remove: ids[0] }))).status, 400);
});

test('the board is full at its maximum', async () => {
  const chef = await admin();
  for (let n = 0; n < BOARD_MAX; n += 1) assert.equal((await chef(boardPost, '/api/board', adding(`Son ${n}`, wav(100 + n)))).status, 200);
  const full = await chef(boardPost, '/api/board', adding('Un de trop', wav(999)));
  assert.equal(full.status, 400);
  assert.match((await full.json()).message, /pleine/);
});

test('the board is kept across restarts, and one added before it came back stays', async () => {
  const chef = await admin();
  await chef(boardPost, '/api/board', adding('Gardé', wav(1)));
  assert.ok(SNAPSHOTS.board);
  const kept = JSON.parse(JSON.stringify(dumpBoard()));
  resetBoard();
  await chef(boardPost, '/api/board', adding('Neuf', wav(2)));
  assert.equal(restoreBoard(kept), true);
  const state = await poll(browser());
  assert.deepEqual(state.board.map((one) => one.label), ['Gardé', 'Neuf']);
  // Something else than a snapshot of this version changes nothing.
  assert.equal(restoreBoard({ v: 2, sounds: [] }), false);
  assert.equal(restoreBoard({ v: 1, sounds: [{ id: 'b-1', label: 'x' }] }), false);
  // A file that is not a sound is left out of what comes back.
  assert.equal(restoreBoard({ v: 1, sounds: [{ id: 'b-aaaaaaaaaaaa', label: 'Faux', emoji: '🔊', data: Buffer.from('<html>').toString('base64'), durationMs: 1, at: 1 }] }), true);
  assert.ok(!(await poll(browser())).board.some((one) => one.label === 'Faux'));
});
