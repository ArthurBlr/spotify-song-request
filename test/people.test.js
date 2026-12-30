// Personal links, the two modes of the room, and the admin's view of who does
// what (lib/people.js, api/people.js, and their part in api/queue.js,
// api/secret.js and api/search.js). The handlers are called as the server
// calls them, with a fake Lavalink and, for what is kept, the fake Redis of
// test/fake-redis.js: no player, no network.

import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { afterEach, beforeEach, test } from 'node:test';

import { GET as viewPeople, POST as changePeople } from '../api/people.js';
import { GET as queue, POST as post } from '../api/queue.js';
import { GET as search } from '../api/search.js';
import { GET as cook, POST as answerCook } from '../api/secret.js';
import { resetAudio } from '../lib/audio.js';
import { resetEvents } from '../lib/events.js';
import { resetLineup } from '../lib/lineup.js';
import {
  ACTIVITY_KEY,
  activityOf,
  addPerson,
  CODE_ALPHABET,
  dayOf,
  dumpPeople,
  hashCode,
  HISTORY_MAX,
  LINKS_MAX,
  newCode,
  record,
  resetPeople,
  restorePeople,
  setMode,
  syncActivity,
} from '../lib/people.js';
import { resetPlaylists } from '../lib/playlists.js';
import { resetRoom } from '../lib/room.js';
import { resetBoard } from '../lib/board.js';
import { fillBoard } from './pads.js';
import { resetSecret } from '../lib/secret.js';
import { SNAPSHOTS } from '../lib/snapshots.js';
import { flushStore, startStore, status, stopStore } from '../lib/store.js';
import { fakeRedis } from './fake-redis.js';

const ORIGIN = 'https://songs.example';
const LAVALINK = 'http://lavalink.test:2333';
const CODE = 'sésame 42';
const ADMIN_CODE = 'la clé du chef';
const VIP_CODE = 'carré or';
const hashOf = (text) => createHash('sha256').update(text).digest('hex');
// The cook's question in the tests: never his real one.
const QUIZ = [{ question: 'Quel instrument ?', hashes: [hashOf('ocarina')] }];
const LENGTH_MS = 201_000;

const uri = (n) => `youtube:${String(n).padStart(11, '0')}`;
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

async function until(check, ms = 5000) {
  const end = performance.now() + ms;
  while (!(await check())) {
    if (performance.now() > end) throw new Error('Waited too long');
    await wait(10);
  }
}

// --- A fake Lavalink ---------------------------------------------------------------

function found(n) {
  const identifier = String(n).padStart(11, '0');
  return {
    encoded: 'QAAA',
    info: {
      identifier,
      title: `Titre ${n}`,
      author: 'Alpha',
      length: LENGTH_MS,
      isStream: false,
      isSeekable: true,
      uri: `https://www.youtube.com/watch?v=${identifier}`,
      sourceName: 'youtube',
      artworkUrl: null,
    },
  };
}

function box(name, ...parts) {
  const payload = Buffer.concat(parts);
  const header = Buffer.alloc(8);
  header.writeUInt32BE(8 + payload.length);
  header.write(name, 4, 'latin1');
  return Buffer.concat([header, payload]);
}

function mp4() {
  const mvhd = Buffer.alloc(20);
  mvhd.writeUInt32BE(1000, 12);
  mvhd.writeUInt32BE(LENGTH_MS, 16);
  return Buffer.concat([box('ftyp', Buffer.from('isom')), box('moov', box('mvhd', mvhd)), box('mdat', Buffer.from('la la la'))]);
}

const reply = (body) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });

function lavalinkAnswer(url) {
  if (url.pathname === '/v4/loadtracks') {
    const identifier = url.searchParams.get('identifier');
    if (identifier.startsWith('ytmsearch:')) return reply({ loadType: 'search', data: [found(3)] });
    const link = new URL(identifier);
    return reply({ loadType: 'track', data: found(Number(link.searchParams.get('v'))) });
  }
  if (url.pathname.startsWith('/youtube/stream/')) return new Response(mp4(), { headers: { 'content-type': 'video/mp4' } });
  return new Response('', { status: 404 });
}

// --- Browsers ------------------------------------------------------------------------

let run = 0;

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

/** One visitor's browser: it keeps its cookies, and sends its avatar with each poll as the page does. */
function browser(name = '', headers = {}) {
  const jar = new Map();
  // Choices open to all: nothing to keep of what was worn before they were to be won (lib/wardrobe.js keepWorn).
  const look = encodeURIComponent(JSON.stringify({ name, style: 1, color: 2, body: 1, extra: 0 }));
  const open = async (handler, path, options = {}) => {
    const cookie = [...jar].map(([key, value]) => `${key}=${value}`).join('; ');
    const res = await handler(
      call(path, { ...options, headers: { ...(name && { 'x-avatar': look }), ...headers, ...options.headers, ...(cookie && { cookie }) } }),
    );
    for (const line of res.headers.getSetCookie()) {
      const pair = line.split(';')[0];
      jar.set(pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1));
    }
    return res;
  };
  open.jar = jar;
  return open;
}

const poll = async (open, headers = {}) => (await open(queue, '/api/queue', { headers })).json();
const doing = (open, body) => open(post, '/api/queue', { method: 'POST', body });
/** A browser that opens a personal link: the page shows its code once, in x-key. */
const opening = (open, code) => poll(open, { 'x-key': encodeURIComponent(code) });

/** A browser that has shown the admin code once. */
async function admin(name = 'Arthur') {
  const open = browser(name);
  const state = await poll(open, { 'x-admin': encodeURIComponent(ADMIN_CODE) });
  assert.equal(state.admin, true);
  return open;
}

/** What the admin's view says. */
async function view(open, query = '') {
  const res = await open(viewPeople, `/api/people${query}`);
  assert.equal(res.status, 200);
  return res.json();
}

/** An action of the admin's on the people: the answer, read. */
async function manage(open, body) {
  const res = await open(changePeople, '/api/people', { method: 'POST', body });
  return { status: res.status, ...(await res.json()) };
}

/** The code of a personal link, from the link. */
const codeOf = (link) => new URL(link).searchParams.get('k');

/** A person added by the admin: { id, code, link }. */
async function person(boss, name) {
  const added = await manage(boss, { add: name });
  assert.equal(added.status, 200, JSON.stringify(added));
  return { id: added.person.id, code: codeOf(added.link), link: added.link };
}

async function arrived() {
  for (let i = 0; i < 25; i += 1) await new Promise((resolve) => setImmediate(resolve));
}

beforeEach(() => {
  run += 1;
  process.env.LAVALINK_URL = LAVALINK;
  process.env.LAVALINK_PASSWORD = 'lava-pass';
  process.env.ACCESS_CODE = CODE;
  process.env.COOLDOWN_SECONDS = '0';
  process.env.ADMIN_CODE_HASHES = hashOf(ADMIN_CODE);
  delete process.env.SECRET;
  for (const name of ['REDIS_URL', 'REDIS_HOST', 'REDIS_PORT', 'REDIS_USER', 'REDIS_PASSWORD', 'REDIS_DB']) delete process.env[name];
  resetRoom();
  resetBoard();
  resetLineup();
  resetPlaylists();
  resetAudio();
  resetEvents();
  resetSecret(QUIZ);
  resetPeople();
  globalThis.fetch = async (input) => lavalinkAnswer(new URL(String(input)));
});

afterEach(() => {
  stopStore();
});

// --- Codes -------------------------------------------------------------------------------------

test('a code is random, easy to read and to paste, and only its hash is kept', () => {
  const codes = new Set(Array.from({ length: 200 }, newCode));
  assert.equal(codes.size, 200);
  for (const code of codes) assert.match(code, /^[23456789abcdefghjkmnpqrstuvwxyz]{4}(-[23456789abcdefghjkmnpqrstuvwxyz]{4}){4}$/);
  // 20 characters out of 31: more than 80 bits.
  assert.ok(20 * Math.log2(CODE_ALPHABET.length) > 80);
  assert.doesNotMatch(CODE_ALPHABET, /[0o1il]/);
  // Read aloud or typed again: the case, the dashes and the spaces do not matter.
  const [code] = codes;
  assert.equal(hashCode(code.toUpperCase().replaceAll('-', ' ')), hashCode(code));

  const { outcome, person, code: given } = addPerson('  Jordan  ');
  assert.equal(outcome, 'added');
  assert.equal(person.name, 'Jordan');
  assert.deepEqual(person.links.map(({ hash }) => hash), [hashCode(given)]);
  const kept = JSON.stringify(dumpPeople());
  assert.doesNotMatch(kept, new RegExp(given));
  assert.doesNotMatch(kept, new RegExp(given.replaceAll('-', '')));
  assert.equal(addPerson('jordan').outcome, 'taken');
  assert.equal(addPerson('   ').outcome, 'name');
});

test('the admin adds someone: the link is shown once, with the address of the page and the access code', async () => {
  const boss = await admin();
  const added = await manage(boss, { add: 'Jordan' });
  assert.equal(added.status, 200);
  const link = new URL(added.link);
  assert.equal(link.origin, ORIGIN);
  assert.equal(link.pathname, '/');
  assert.equal(link.searchParams.get('code'), CODE);
  assert.match(link.searchParams.get('k'), /^\w{4}(-\w{4}){4}$/);
  // The view never shows it again.
  const seen = await view(boss);
  assert.deepEqual(seen.people.map(({ name, browsers, lastSeen, revoked }) => ({ name, browsers, lastSeen, revoked })), [
    { name: 'Jordan', browsers: 0, lastSeen: null, revoked: null },
  ]);
  assert.doesNotMatch(JSON.stringify(seen), new RegExp(link.searchParams.get('k')));
  assert.equal(seen.mode, 'open');
  assert.equal(seen.backup, 'off');
  assert.equal(seen.secretFixed, false);
});

// --- Coming in with a link ----------------------------------------------------------------------

test('a link binds each browser that opens it to its person, with a cookie of its own', async () => {
  const boss = await admin();
  const jordan = await person(boss, 'Jordan');

  const computer = browser('JojoLeBG');
  const first = await computer(queue, '/api/queue', { headers: { 'x-key': encodeURIComponent(jordan.code) } });
  assert.match(
    first.headers.getSetCookie().find((line) => line.startsWith('sr_person=')),
    /^sr_person=[\w-]+\.[\w-]+; Path=\/; Max-Age=15552000; HttpOnly; SameSite=Lax; Secure$/,
  );
  assert.deepEqual((await first.json()).me, { name: 'Jordan' });
  // From then on the cookie stands for the link.
  const later = await computer(queue, '/api/queue');
  assert.equal(later.headers.getSetCookie().some((line) => line.startsWith('sr_person=')), false);
  assert.deepEqual((await later.json()).me, { name: 'Jordan' });

  // A phone too, typed by hand, in capitals.
  const phone = browser('Jojo');
  assert.deepEqual((await opening(phone, jordan.code.toUpperCase())).me, { name: 'Jordan' });
  const seen = await view(boss);
  assert.equal(seen.people[0].browsers, 2);
  assert.equal(seen.people[0].online, true);
  assert.equal(seen.present.linked, 2);

  // The cookie is for that browser only: copied elsewhere, it is worth nothing.
  const other = browser('Mallory');
  await poll(other);
  other.jar.set('sr_person', computer.jar.get('sr_person'));
  const copied = await poll(other);
  assert.equal(copied.me, undefined);
  assert.equal(copied.linkLost, 'gone');
});

test('a wrong code says so, and twenty of them from one address stop the tries for ten minutes', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 8, 10) });
  const boss = await admin();
  const jordan = await person(boss, 'Jordan');
  const mallory = browser('Mallory');
  for (let i = 0; i < 20; i += 1) {
    const state = await opening(mallory, `faux-${i}`);
    assert.equal(state.linkRefused, 'wrong');
    assert.equal(state.me, undefined);
  }
  // Even the right one is not looked at now, from this address.
  const blocked = await opening(browser('Jordan'), jordan.code);
  assert.equal(blocked.linkRefused, 'wait');
  assert.equal(blocked.me, undefined);
  // A poll without a code is not held up, and says nothing about links.
  assert.equal('linkRefused' in (await poll(mallory)), false);

  t.mock.timers.tick(10 * 60_000);
  assert.deepEqual((await opening(browser('Jordan'), jordan.code)).me, { name: 'Jordan' });
});

test('access taken away ends at the next request of every browser of that person, and comes back', async () => {
  const boss = await admin();
  const jordan = await person(boss, 'Jordan');
  const [computer, phone] = [browser('Jojo'), browser('Jojo')];
  await opening(computer, jordan.code);
  await opening(phone, jordan.code);
  assert.equal((await manage(boss, { mode: 'invite' })).changed, true);
  assert.equal((await doing(computer, { react: '🔥' })).status, 200);

  const revoked = await manage(boss, { revoke: jordan.id });
  assert.equal(revoked.status, 200);
  assert.ok(revoked.person.revoked > 0);
  for (const open of [computer, phone]) {
    const res = await doing(open, { react: '🔥' });
    assert.equal(res.status, 403);
    assert.equal((await res.json()).error, 'guest');
    const state = await poll(open);
    assert.equal(state.me, undefined);
    assert.equal(state.guest, true);
    assert.equal(state.linkLost, 'revoked');
  }
  // The link itself no longer opens anything, and that is not counted as a wrong try.
  for (let i = 0; i < 6; i += 1) assert.equal((await opening(browser(), jordan.code)).linkRefused, 'revoked');
  assert.equal((await view(boss)).people[0].revoked > 0, true);

  assert.equal((await manage(boss, { restore: jordan.id })).person.revoked, null);
  assert.deepEqual((await poll(computer)).me, { name: 'Jordan' });
  assert.equal((await doing(phone, { react: '🔥' })).status, 200);
});

test('one more link leaves the others working, and the browsers in, up to five links', async () => {
  const boss = await admin();
  const jordan = await person(boss, 'Jordan');
  const computer = browser('Jojo');
  await opening(computer, jordan.code);
  await manage(boss, { mode: 'invite' });

  // A second device, or a lost message: one more link, shown once.
  const more = await manage(boss, { link: jordan.id });
  assert.equal(more.status, 200);
  assert.deepEqual([more.person.name, more.person.links], ['Jordan', 2]);
  const second = codeOf(more.link);
  assert.notEqual(second, jordan.code);
  assert.equal(new URL(more.link).searchParams.get('code'), CODE);
  // The browser already in stays in, and the first link still opens.
  const still = await poll(computer);
  assert.deepEqual([still.me, still.linkLost, still.guest], [{ name: 'Jordan' }, undefined, undefined]);
  const phone = browser('Jojo');
  assert.deepEqual((await opening(phone, second)).me, { name: 'Jordan' });
  assert.deepEqual((await opening(browser('Jojo'), jordan.code)).me, { name: 'Jordan' });

  // Whichever link a browser came in with, what it does is Jordan's.
  assert.equal((await doing(phone, { add: uri(7) })).status, 200);
  assert.equal((await doing(computer, { chat: 'Salut' })).status, 200);
  let seen = await view(boss);
  assert.equal(seen.linksMax, LINKS_MAX);
  assert.deepEqual(
    seen.people.map(({ name, links, browsers }) => ({ name, links, browsers })),
    [{ name: 'Jordan', links: 2, browsers: 3 }],
  );
  assert.deepEqual([seen.people[0].today.asked, seen.people[0].today.messages], [1, 1]);
  assert.equal(seen.activity.find((entry) => entry.kind === 'add').person, jordan.id);
  // No code is ever shown again.
  assert.doesNotMatch(JSON.stringify(seen), new RegExp(`${jordan.code}|${second}`));

  // Ten at most: the eleventh is refused, and changes nothing.
  const codes = [jordan.code, second];
  for (let n = 3; n <= LINKS_MAX; n += 1) {
    const added = await manage(boss, { link: jordan.id });
    assert.equal(added.person.links, n);
    codes.push(codeOf(added.link));
  }
  const eleventh = await manage(boss, { link: jordan.id });
  assert.deepEqual(eleventh, {
    status: 409,
    error: 'links_full',
    message: '10 liens au plus par personne : pour en donner un autre, remplace ses liens.',
  });
  assert.equal((await view(boss)).people[0].links, LINKS_MAX);
  for (const code of codes) assert.deepEqual((await opening(browser('Jojo'), code)).me, { name: 'Jordan' });
  assert.equal((await poll(computer)).me.name, 'Jordan');

  // Nobody else gives links: the route is not there for them, nor for Jordan.
  for (const open of [computer, browser('Sam')]) {
    const res = await open(changePeople, '/api/people', { method: 'POST', body: { link: jordan.id } });
    assert.equal(res.status, 404);
  }
  assert.equal((await manage(boss, { link: 'nobody' })).status, 404);
  assert.equal((await manage(boss, { link: 42 })).status, 400);
  seen = await view(boss);
  assert.equal(seen.people[0].links, LINKS_MAX);
});

test('replacing the links ends all of them, and the browsers that came in with any', async () => {
  const boss = await admin();
  const jordan = await person(boss, 'Jordan');
  const computer = browser('Jojo');
  await opening(computer, jordan.code);
  const second = codeOf((await manage(boss, { link: jordan.id })).link);
  const phone = browser('Jojo');
  await opening(phone, second);

  const renewed = await manage(boss, { renew: jordan.id });
  assert.equal(renewed.status, 200);
  assert.equal(renewed.person.links, 1);
  const fresh = codeOf(renewed.link);
  assert.notEqual(fresh, jordan.code);
  assert.equal((await opening(browser(), jordan.code)).linkRefused, 'wrong');
  assert.equal((await opening(browser(), second)).linkRefused, 'wrong');
  for (const open of [computer, phone]) {
    const lost = await poll(open);
    assert.equal(lost.me, undefined);
    assert.equal(lost.linkLost, 'gone');
  }
  assert.deepEqual(
    (await view(boss)).people.map(({ links, browsers }) => [links, browsers]),
    [[1, 0]],
  );
  // The new one works, on the same browser.
  assert.deepEqual((await opening(computer, fresh)).me, { name: 'Jordan' });
  assert.equal((await view(boss)).people[0].browsers, 1);

  // Renamed: the page proposes the new name. Deleted: the link is gone with them.
  assert.equal((await manage(boss, { rename: jordan.id, name: 'Jordan B.' })).person.name, 'Jordan B.');
  assert.deepEqual((await poll(computer)).me, { name: 'Jordan B.' });
  assert.equal((await manage(boss, { remove: jordan.id })).ok, true);
  assert.equal((await poll(computer)).linkLost, 'gone');
  assert.deepEqual((await view(boss)).people, []);
  assert.equal((await manage(boss, { remove: jordan.id })).status, 404);
});

// --- The two modes ------------------------------------------------------------------------------

// What /api/queue says to a browser without a link, the mode open: exactly what it always did.
const FIELDS = ['playing', 'progress', 'requester', 'next', 'playlists', 'loading', 'stuck', 'cooldown', 'present',
  'people', 'can', 'soundWait', 'skip', 'pause', 'journal', 'chat', 'jailed', 'vip', 'turn', 'now'];
const PERSON = ['key', 'you', 'avatar', 'vip', 'acts', 'jailed', 'jail'];

test('the mode open answers someone without a link as it always did, whoever has a link around them', async () => {
  const boss = await admin();
  const jordan = await person(boss, 'Jordan');
  const linked = browser('Jojo');
  await opening(linked, jordan.code);
  await doing(linked, { chat: 'Salut' });
  // Back and forth: open again is open as before.
  await manage(boss, { mode: 'invite' });
  await manage(boss, { mode: 'open' });

  const anonymous = browser('Anne');
  const state = await poll(anonymous);
  assert.deepEqual(Object.keys(state), FIELDS);
  // The admin is drawn with their mark, as before; everyone else as they always were.
  assert.ok(state.people.filter((one) => !one.admin).every((one) => JSON.stringify(Object.keys(one)) === JSON.stringify(PERSON)));
  assert.ok(state.journal.every((line) => !('real' in line.who ?? {})));
  assert.ok(state.chat.messages.every((message) => !('real' in message.who)));
  assert.equal(state.present, 3);
  // And does everything.
  const { ding } = fillBoard();
  for (const body of [{ add: uri(7) }, { react: '🔥' }, { chat: 'Coucou' }, { sound: ding }, { travel: 'temple' }]) {
    assert.equal((await doing(anonymous, body)).status, 200, JSON.stringify(body));
  }
  resetBoard();
  assert.equal((await anonymous(cook, '/api/secret')).status, 200);
  assert.equal((await anonymous(search, '/api/search?q=abc')).status, 200);
  // The one with a link is told who they are; nothing else changes for them (the trip is anyone's, since the map was used).
  const mine = await poll(linked);
  assert.deepEqual(Object.keys(mine), [...FIELDS.slice(0, -2), 'me', 'turn', 'trip', 'now']);
});

// Every action of the page, as the page sends it.
const ACTIONS = [
  { add: uri(7) }, { remove: uri(7) }, { skip: uri(7) }, { pause: true }, { pause: false },
  { playlist: 'https://www.youtube.com/playlist?list=PL0123456789abcdef' }, { launch: 'x' }, { launch: null }, { mix: 'x' }, { unmix: 'x' }, { drop: 'x' },
  { jail: 'k' }, { sound: 'airhorn' }, { travel: 'temple' }, { chat: 'Salut' }, { erase: 1 },
  { react: '🔥' }, { move: 'spin' }, { say: 'Encore !' }, { gift: '👏', to: 'k' },
  { pass: uri(7) }, { bump: uri(7) }, { clear: true }, { arrest: 'k' }, { release: 'k' }, {}, null,
];

test('« sur invitation », a guest sees and hears everything, and every action is refused by the server', async () => {
  const boss = await admin();
  const jordan = await person(boss, 'Jordan');
  const linked = browser('Jojo');
  await opening(linked, jordan.code);
  assert.equal((await doing(linked, { add: uri(5) })).status, 200);
  await arrived();
  const guest = browser('Gus');
  assert.equal((await poll(guest)).present, 3);

  assert.deepEqual(await manage(boss, { mode: 'invite' }), { status: 200, mode: 'invite', changed: true });
  // Out of the room at once, before their page even asks again.
  const meanwhile = await poll(linked);
  assert.equal(meanwhile.present, 2);
  assert.equal(meanwhile.people.some((one) => one.avatar?.name === 'Gus'), false);
  const state = await poll(guest);
  assert.equal(state.guest, true);
  assert.equal(state.guests, 1);
  // Not drawn, not counted: the others see two people and one guest.
  assert.equal(state.present, 2);
  assert.equal(state.people.some((one) => one.you), false);
  assert.equal((await poll(linked)).guests, 1);
  // The music is there all the same, with its sound.
  assert.equal(state.playing.uri, uri(5));
  assert.match(state.playing.stream, /^\/api\/stream\?/);

  for (const body of ACTIONS) {
    const res = await guest(post, '/api/queue', { method: 'POST', body });
    assert.deepEqual(
      [res.status, await res.json()],
      [403, { error: 'guest', message: 'Tu regardes en invité : demande ton lien personnel à l’admin pour participer.' }],
      JSON.stringify(body),
    );
  }
  for (const [handler, path, options] of [
    [cook, '/api/secret', {}],
    [answerCook, '/api/secret', { method: 'POST', body: { answer: 'ocarina' } }],
    [search, '/api/search?q=abc', {}],
  ]) {
    const res = await guest(handler, path, options);
    assert.equal(res.status, 403, path);
    assert.equal((await res.json()).error, 'guest');
  }
  // Nothing moved.
  const after = await poll(linked);
  assert.deepEqual(after.next, []);
  assert.deepEqual(after.chat.messages, []);
  assert.ok(after.journal.every((line) => line.who?.name !== 'Gus'));
});

test('« sur invitation », a person with a link and the admin do everything, the admin without a link', async () => {
  const boss = await admin();
  const jordan = await person(boss, 'Jordan');
  const linked = browser('Jojo');
  await opening(linked, jordan.code);
  await manage(boss, { mode: 'invite' });
  // Bob, without a link, is a guest: not among the people of the room.
  const bob = browser('Bob');
  assert.equal((await poll(bob)).people.length, 2);

  const { ding } = fillBoard();
  for (const open of [linked, boss]) {
    const state = await poll(open);
    assert.equal(state.guest, undefined);
    assert.equal((await doing(open, { add: uri(open === boss ? 8 : 7) })).status, 200);
    await arrived();
    assert.equal((await doing(open, { react: '🔥' })).status, 200);
    assert.equal((await doing(open, { chat: 'Salut' })).status, 200);
    assert.equal((await doing(open, { sound: ding })).status, 200);
    assert.equal((await open(cook, '/api/secret')).status, 200);
    assert.equal((await open(search, '/api/search?q=abc')).status, 200);
  }
  assert.equal((await doing(boss, { travel: 'temple' })).status, 200);
  assert.equal((await doing(linked, { pause: true })).status, 200);
  const state = await poll(linked);
  assert.equal(state.present, 2);
  assert.equal(state.skip.needed, 2);
  // The vote to skip counts those who may vote: not the guest.
  assert.equal((await doing(linked, { skip: state.playing.uri })).status, 200);
  assert.equal((await (await doing(boss, { pass: state.playing.uri })).json()).skipped, true);
});

test('the switch to « sur invitation » is the admin’s, and leaves the room open until the admin decides', async () => {
  const jordan = addPerson('Jordan');
  assert.equal(jordan.outcome, 'added');
  const someone = browser('Sam');
  // Nobody but the admin switches it: for anyone else the route is not there.
  for (const open of [someone, browser()]) {
    for (const res of [await open(viewPeople, '/api/people'), await open(changePeople, '/api/people', { method: 'POST', body: { mode: 'invite' } })]) {
      assert.equal(res.status, 404);
      assert.equal(await res.text(), 'Not found');
      assert.equal(res.headers.get('content-type'), null);
      assert.deepEqual(res.headers.getSetCookie(), []);
    }
  }
  // Nor with the code holder's, nor with a link.
  const linked = browser('Jojo');
  await opening(linked, jordan.code);
  assert.equal((await linked(viewPeople, '/api/people')).status, 404);
  assert.equal((await doing(someone, { add: uri(7) })).status, 200);

  const boss = await admin();
  assert.equal((await manage(boss, { mode: 'nope' })).status, 400);
  assert.deepEqual(await manage(boss, { mode: 'open' }), { status: 200, mode: 'open', changed: false });
  const seen = await view(boss);
  // What the confirmation says: who has a link, and who is here without one.
  assert.deepEqual(seen.present, { total: 3, linked: 1, unlinked: 1, vips: 0, guests: 0 });
});

test('« sur invitation », a VIP code counts as an invitation: its holder does everything, unnamed, and is no guest', async (t) => {
  process.env.VIP_CODE_HASHES = hashOf(VIP_CODE);
  t.after(() => delete process.env.VIP_CODE_HASHES);
  const boss = await admin();
  const jordan = await person(boss, 'Jordan');
  const linked = browser('Jojo');
  await opening(linked, jordan.code);
  // The code is shown once, as the page does with &vip=…; the cookie stands for it from then on.
  const vip = browser('Vic');
  assert.equal((await poll(vip, { 'x-vip': encodeURIComponent(VIP_CODE) })).vip, true);
  const gus = browser('Gus');
  await poll(gus);

  await manage(boss, { mode: 'invite' });
  // Gus steps out at once; Vic stays in the room, before their page even asks again.
  const meanwhile = await poll(linked);
  assert.equal(meanwhile.present, 3);
  assert.deepEqual(meanwhile.people.map((one) => one.avatar?.name).sort(), ['Arthur', 'Jojo', 'Vic']);

  const state = await poll(vip);
  assert.equal(state.guest, undefined);
  assert.equal(state.vip, true);
  assert.equal(state.me, undefined);
  assert.equal(state.people.find((one) => one.you).vip, true);
  for (const body of [{ add: uri(7) }, { react: '🔥' }, { chat: 'Salut' }, { sound: fillBoard().ding }, { travel: 'temple' }]) {
    assert.equal((await doing(vip, body)).status, 200, JSON.stringify(body));
  }
  assert.equal((await vip(cook, '/api/secret')).status, 200);
  assert.equal((await vip(search, '/api/search?q=abc')).status, 200);
  // Gus, with neither, is the only guest.
  assert.equal((await poll(gus)).guest, true);
  assert.equal((await doing(gus, { react: '🔥' })).status, 403);
  assert.equal((await poll(vip)).guests, 1);

  // The admin sees one VIP without a link among those here; what Vic does is under their pseudo, nobody's name.
  const seen = await view(boss);
  assert.deepEqual(seen.present, { total: 3, linked: 1, unlinked: 1, vips: 1, guests: 1 });
  const asked = seen.activity.find((entry) => entry.kind === 'add');
  assert.deepEqual([asked.person, asked.name, asked.guest], [null, 'Vic', undefined]);
  assert.equal(seen.people[0].today.asked, 0);
  assert.ok(seen.activity.filter((entry) => entry.name === 'Vic').every((entry) => entry.person === null && !entry.guest));
});

// --- Names ---------------------------------------------------------------------------------------

test('the first name shows next to the pseudo for the admin only: people, journal and chat', async () => {
  const boss = await admin();
  const jordan = await person(boss, 'Jordan');
  const linked = browser('JojoLeBG');
  await opening(linked, jordan.code);
  const bob = browser('Bob');
  await poll(bob);
  assert.equal((await doing(linked, { add: uri(7) })).status, 200);
  assert.equal((await doing(linked, { chat: 'Salut' })).status, 200);
  assert.equal((await doing(bob, { chat: 'Yo' })).status, 200);

  const seen = await poll(boss);
  const jojo = seen.people.find((one) => one.avatar?.name === 'JojoLeBG');
  assert.equal(jojo.real, 'Jordan');
  assert.equal(seen.people.find((one) => one.avatar?.name === 'Bob').real, undefined);
  assert.equal(seen.journal.find((line) => line.who?.name === 'JojoLeBG').who.real, 'Jordan');
  assert.deepEqual(seen.chat.messages.map(({ who }) => [who.name, who.real]), [['JojoLeBG', 'Jordan'], ['Bob', undefined]]);

  for (const open of [bob, linked]) {
    const text = JSON.stringify(await poll(open));
    assert.doesNotMatch(text, /"real"/);
    // Jordan reads his own first name, as the page proposes it; Bob never does.
    if (open === bob) assert.doesNotMatch(text, /Jordan/);
  }
});

// --- What is recorded ----------------------------------------------------------------------------

test('the history says who came in, asked, skipped, paused, travelled, brought a playlist, went to jail or down', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 8, 10) });
  const boss = await admin();
  const jordan = await person(boss, 'Jordan');
  const linked = browser('JojoLeBG');
  await opening(linked, jordan.code);
  const anne = browser('Anne');
  await poll(anne);
  // Each poll is not an arrival: only the first one of a visit.
  for (let i = 0; i < 3; i += 1) {
    t.mock.timers.tick(10_000);
    await poll(linked);
  }

  assert.equal((await doing(linked, { add: uri(7) })).status, 200);
  await arrived();
  await poll(linked);
  assert.equal((await doing(linked, { add: uri(8) })).status, 200);
  assert.equal((await doing(anne, { remove: uri(8) })).status, 200);
  assert.equal((await doing(linked, { skip: uri(7) })).status, 200);
  assert.equal((await doing(linked, { pause: true })).status, 200);
  assert.equal((await doing(linked, { pause: false })).status, 200);
  assert.equal((await doing(linked, { travel: 'temple' })).status, 200);
  assert.equal((await doing(linked, { chat: 'Un secret bien gardé' })).status, 200);
  assert.equal((await doing(linked, { react: '🔥' })).status, 200);
  assert.equal((await doing(linked, { move: 'spin' })).status, 200);
  const { ding } = fillBoard();
  assert.equal((await doing(linked, { sound: ding })).status, 200);
  const anneKey = (await poll(anne)).people.find((one) => one.you).key;
  assert.equal((await doing(linked, { jail: anneKey })).status, 200);
  assert.equal((await doing(boss, { arrest: anneKey })).status, 200);
  assert.equal((await (await linked(answerCook, '/api/secret', { method: 'POST', body: { answer: 'ocarina' } })).json()).right, true);
  // Going down again soon after is the same trip.
  assert.ok((await (await linked(cook, '/api/secret')).json()).open > 0);

  const seen = await view(boss);
  const lines = seen.activity.map(({ person, kind, detail, name, admin: byAdmin }) => [person === jordan.id ? 'Jordan' : person, byAdmin ? 'admin' : name, kind, detail]);
  // The admin came in before anyone had a link: nothing was written down then.
  assert.deepEqual(lines.reverse(), [
    ['Jordan', 'JojoLeBG', 'in', undefined],
    [null, 'Anne', 'in', undefined],
    ['Jordan', 'JojoLeBG', 'add', { title: 'Titre 7', artist: 'Alpha' }],
    ['Jordan', 'JojoLeBG', 'add', { title: 'Titre 8', artist: 'Alpha' }],
    [null, 'Anne', 'remove', { title: 'Titre 8', artist: 'Alpha' }],
    ['Jordan', 'JojoLeBG', 'skip', { title: 'Titre 7', artist: 'Alpha' }],
    ['Jordan', 'JojoLeBG', 'pause', undefined],
    ['Jordan', 'JojoLeBG', 'play', undefined],
    ['Jordan', 'JojoLeBG', 'travel', { place: 'temple', where: 'au temple' }],
    ['Jordan', 'JojoLeBG', 'jail', { target: 'Anne' }],
    [null, 'admin', 'jail', { target: 'Anne' }],
    [null, 'Anne', 'jailed', { by: 'admin' }],
    ['Jordan', 'JojoLeBG', 'backroom', undefined],
  ].map(([who, name, kind, detail]) => [who, name, kind, detail]));
  // The chat, the reactions and the sounds are counted, never kept.
  assert.doesNotMatch(JSON.stringify(seen), new RegExp(`Un secret bien gardé|🔥|${ding}`));
  const [mine] = seen.people;
  assert.deepEqual({ ...mine.today, online: undefined }, { asked: 2, skips: 1, messages: 1, sounds: 1, reactions: 2, online: undefined });
  assert.deepEqual(mine.week.asked, 2);
  // Three polls ten seconds apart: thirty seconds on the page, half a minute.
  assert.equal(mine.today.online, 1);
  assert.deepEqual(mine.tracks.map(({ title }) => title), ['Titre 8', 'Titre 7']);

  // Filtered by person, and for those without a link.
  const only = await view(boss, `?person=${jordan.id}`);
  assert.ok(only.activity.length > 0 && only.activity.every((entry) => entry.person === jordan.id));
  const anon = await view(boss, '?person=anon');
  assert.ok(anon.activity.length > 0 && anon.activity.every((entry) => entry.person === null));

  // A visit after a long time away is a new arrival.
  t.mock.timers.tick(20 * 60_000);
  await poll(linked);
  assert.equal((await view(boss, `?person=${jordan.id}`)).activity[0].kind, 'in');
});

test('the counts go by day, and the week adds the last seven', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 1, 10) });
  const boss = await admin();
  const jordan = await person(boss, 'Jordan');
  const linked = browser('Jojo');
  await opening(linked, jordan.code);
  assert.equal((await doing(linked, { chat: 'lundi' })).status, 200);
  t.mock.timers.tick(3 * 24 * 3600_000);
  await poll(linked);
  assert.equal((await doing(linked, { chat: 'jeudi' })).status, 200);
  assert.equal((await doing(linked, { chat: 'jeudi encore' })).status, 200);
  let [mine] = (await view(boss)).people;
  assert.equal(mine.today.messages, 2);
  assert.equal(mine.week.messages, 3);
  t.mock.timers.tick(7 * 24 * 3600_000);
  await poll(boss);
  [mine] = (await view(boss)).people;
  assert.equal(mine.today.messages, 0);
  assert.equal(mine.week.messages, 0);
  assert.equal(dayOf(Date.UTC(2026, 11, 8, 23, 30)), '2026-12-09');
});

test('the history keeps its last 5 000 lines, and nothing older than 30 days when read', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 8, 10) });
  const start = Date.now();
  // The history starts with the first person who is given a link.
  assert.equal(addPerson('Témoin').outcome, 'added');
  record('add', { detail: { title: 'Le plus vieux' }, now: start - 40 * 24 * 3600_000 });
  for (let i = 0; i < HISTORY_MAX - 1; i += 1) record('in', { now: start - 31 * 24 * 3600_000 });
  assert.equal(activityOf({ limit: Infinity }).length, 0);
  record('in', { now: start - 1000 });
  record('add', { detail: { title: 'Récent' }, now: start });
  const kept = activityOf({ limit: Infinity });
  assert.deepEqual(kept.map((entry) => entry.detail?.title ?? entry.kind), ['Récent', 'in']);
  // The oldest went to make room.
  const all = activityOf({ limit: Infinity, now: start - 39 * 24 * 3600_000 });
  assert.equal(all.length, HISTORY_MAX);
  assert.equal(all.some((entry) => entry.detail?.title === 'Le plus vieux'), false);
});

// --- Kept across restarts ------------------------------------------------------------------------

test('the people, the mode, the links and the history come back after a restart, through Redis', async (t) => {
  const redis = await fakeRedis({ password: 'pw' });
  t.after(() => redis.close());
  process.env.SECRET = 'the same secret from one start to the next';
  const lines = [];
  assert.equal(await startStore(SNAPSHOTS, { settings: redis.settings, log: (line) => lines.push(line), gatherMs: 10 }), true);

  const boss = await admin();
  const jordan = await person(boss, 'Jordan');
  const linked = browser('Jojo');
  await opening(linked, jordan.code);
  assert.equal((await doing(linked, { chat: 'Salut' })).status, 200);
  assert.equal((await doing(linked, { add: uri(7) })).status, 200);
  await manage(boss, { mode: 'invite' });
  const before = await view(boss);
  await until(() => redis.data.get(ACTIVITY_KEY)?.length === before.activity.length);
  assert.equal(await flushStore(), true);
  const kept = redis.data.get('sr:people');
  assert.ok(kept);
  // The code is in neither.
  assert.doesNotMatch(kept + JSON.stringify(redis.data.get(ACTIVITY_KEY)), new RegExp(jordan.code.replaceAll('-', '-?')));
  assert.doesNotMatch(JSON.stringify(redis.data.get(ACTIVITY_KEY)), /Salut/);

  // A new server: empty, then its snapshots.
  stopStore();
  resetPeople();
  resetRoom();
  resetBoard();
  assert.equal((await poll(browser())).guest, undefined);
  assert.equal(await startStore(SNAPSHOTS, { settings: redis.settings, log: (line) => lines.push(line) }), true);
  assert.match(lines.at(-1), /sr:people/);
  await syncActivity();

  const guest = await poll(browser('Gus'));
  assert.equal(guest.guest, true);
  assert.deepEqual((await poll(linked)).me, { name: 'Jordan' });
  assert.equal((await doing(linked, { react: '🔥' })).status, 200);
  assert.deepEqual((await opening(browser('Jojo'), jordan.code)).me, { name: 'Jordan' });
  const after = await view(boss);
  assert.equal(after.mode, 'invite');
  assert.equal(after.backup, 'active');
  assert.equal(after.secretFixed, true);
  assert.deepEqual(after.people.map(({ id, name, today }) => [id, name, today.messages, today.asked]), [[jordan.id, 'Jordan', 1, 1]]);
  // What was done before the restart is still there, after what came since.
  const kinds = after.activity.map((entry) => entry.kind);
  assert.ok(kinds.includes('add'));
  assert.ok(after.activity.length > before.activity.length);
  assert.deepEqual(after.activity.slice(-before.activity.length), before.activity);
});

test('a snapshot of the first version, one code per person, comes back: the link opens, and the browsers in stay in', async (t) => {
  const redis = await fakeRedis();
  t.after(() => redis.close());
  process.env.SECRET = 'the secret of the version before';
  const sign = (value) => createHmac('sha256', process.env.SECRET).update(value).digest('base64url');
  // What the version before wrote: Jordan and his one code, a browser that came in with it, his counts.
  const code = newCode();
  const hash = hashCode(code);
  const now = Date.now();
  const visitor = 'aVisitorOfBefore';
  redis.data.set(
    'sr:people',
    JSON.stringify({
      v: 1,
      mode: 'invite',
      people: [{ id: 'jordan1', name: 'Jordan', hash, created: now - 86_400_000, revoked: null, lastSeen: now - 60_000 }],
      bound: [[visitor, { person: 'jordan1', at: now - 60_000, code: hash.slice(0, 12) }]],
      tallies: [['jordan1', [[dayOf(now), { asked: 2, skips: 0, messages: 3, sounds: 0, reactions: 1, online: 0 }]]]],
    }),
  );
  assert.equal(await startStore(SNAPSHOTS, { settings: redis.settings, log: () => {}, gatherMs: 10 }), true);

  // That browser holds the cookies the version before gave it: it is still Jordan, and acts.
  const before = browser('Jojo');
  before.jar.set('sr_id', `${visitor}.${sign(`visitor:${visitor}`)}`);
  before.jar.set('sr_person', `jordan1.${sign(`sr_person:${visitor}:jordan1:${hash}`)}`);
  const state = await poll(before);
  assert.deepEqual([state.me, state.guest, state.linkLost], [{ name: 'Jordan' }, undefined, undefined]);
  assert.equal((await doing(before, { react: '🔥' })).status, 200);
  // His one link still opens, and anyone else is a guest.
  assert.deepEqual((await opening(browser('Jo'), code)).me, { name: 'Jordan' });
  assert.equal((await poll(browser('Gus'))).guest, true);

  const boss = await admin();
  let seen = await view(boss);
  assert.equal(seen.mode, 'invite');
  assert.deepEqual(
    seen.people.map(({ id, name, links, browsers, today }) => [id, name, links, browsers, today.asked, today.messages]),
    [['jordan1', 'Jordan', 1, 2, 2, 3]],
  );
  // One more link from now on leaves him in as well.
  assert.equal((await manage(boss, { link: 'jordan1' })).person.links, 2);
  assert.deepEqual((await poll(before)).me, { name: 'Jordan' });
  seen = await view(boss);
  assert.equal(seen.people[0].links, 2);

  // Written back in the new shape: the old hash is his seal and his first link, and no code is in it.
  assert.equal(await flushStore(), true);
  const kept = JSON.parse(redis.data.get('sr:people'));
  assert.equal(kept.v, 2);
  assert.equal(kept.people[0].seal, hash);
  assert.deepEqual(kept.people[0].links.map((link) => link.hash)[0], hash);
  assert.equal(kept.people[0].links.length, 2);
  assert.equal('hash' in kept.people[0], false);
  assert.doesNotMatch(redis.data.get('sr:people'), new RegExp(code.replaceAll('-', '-?')));
  // And it reads back as it was written.
  resetPeople();
  assert.equal(restorePeople(kept), true);
  assert.deepEqual(dumpPeople().people, kept.people);
});

test('a snapshot that is neither version, or that mixes them, is left aside', () => {
  const hex = 'a'.repeat(64);
  const person = { id: 'p', name: 'P', created: 1, revoked: null, lastSeen: null };
  const room = { mode: 'open', bound: [], tallies: [] };
  assert.equal(restorePeople({ v: 3, ...room, people: [] }), false);
  assert.equal(restorePeople({ v: 2, ...room, people: [{ ...person, hash: hex }] }), false);
  assert.equal(restorePeople({ v: 1, ...room, people: [{ ...person, seal: hex, links: [{ hash: hex, created: 1 }] }] }), false);
  assert.equal(restorePeople({ v: 2, ...room, people: [{ ...person, seal: hex, links: [{ hash: 'nope', created: 1 }] }] }), false);
  assert.equal(dumpPeople(), null);
  assert.equal(restorePeople({ v: 2, ...room, people: [{ ...person, seal: hex, links: [{ hash: hex, created: 1 }] }] }), true);
  assert.equal(dumpPeople().people[0].links.length, 1);
});

test('a room that never used links writes nothing more to Redis than before', async (t) => {
  const redis = await fakeRedis();
  t.after(() => redis.close());
  assert.equal(await startStore(SNAPSHOTS, { settings: redis.settings, log: () => {} }), true);
  await poll(browser('Anne'));
  assert.equal(await flushStore(), true);
  assert.equal(redis.data.has('sr:people'), false);
  assert.equal(dumpPeople(), null);
  for (const key of ['sr:lineup', 'sr:playlists', 'sr:room', 'sr:secret']) assert.ok(redis.data.has(key), key);
});

test('until the people are back from Redis, the room stays open, links wait, and nothing is counted against anyone', async (t) => {
  const redis = await fakeRedis();
  t.after(() => redis.close());
  // What the last server left: Jordan, and the mode « sur invitation ».
  const { code } = addPerson('Jordan');
  setMode('invite');
  redis.data.set('sr:people', JSON.stringify(dumpPeople()));
  resetPeople();
  await redis.stop();

  assert.equal(await startStore(SNAPSHOTS, { settings: redis.settings, log: () => {}, restoreMs: 200, gatherMs: 10 }), false);
  assert.equal(status().state, 'waiting');
  const anne = browser('Anne');
  const open = await poll(anne);
  assert.equal(open.guest, undefined);
  assert.equal((await doing(anne, { react: '🔥' })).status, 200);
  // The link waits: as many tries as it takes, none counted.
  for (let i = 0; i < 7; i += 1) assert.equal((await opening(browser('Jo'), code)).linkRefused, 'later');
  const boss = await admin();
  assert.equal((await manage(boss, { add: 'Zoé' })).status, 503);
  assert.equal((await manage(boss, { mode: 'open' })).status, 503);
  assert.equal(redis.data.has('sr:people'), true);

  await redis.start();
  await until(() => status().state === 'active', 8000);
  assert.equal((await poll(anne)).guest, true);
  assert.deepEqual((await opening(browser('Jo'), code)).me, { name: 'Jordan' });
  assert.equal(restorePeople({ v: 3 }), false);
});
