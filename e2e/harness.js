// @ts-check
// What the browser tests (e2e/*.e2e.js) stand on: the page, started for real with
// local-server.js, a fake Lavalink and a fake LRCLIB in this process, and
// Chromium driven by Playwright. No network, no Docker, no Redis: the server
// is only ever asked for itself, and the browsers only ever ask the server.
//
// Each test starts a room of its own with `startRoom`, and opens as many
// visitors in it as it needs, each with its own browser context, so its own
// cookies and its own localStorage: another person, as far as the page knows.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { createServer as createWebServer } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after } from 'node:test';
import { fileURLToPath } from 'node:url';

import { chromium } from 'playwright-core';

export const ADMIN_CODE = 'code-admin-des-tests';
const LAVALINK_PASSWORD = 'stub';
// Each action waits this long for what it acts on, each check for what it expects.
const WAIT_MS = 10_000;

// --- What the fake Lavalink knows ------------------------------------------------------

/** How long every track lasts: long enough for none to end during a test. */
export const LENGTH_MS = 201_000;

/** The tracks a search finds, by their YouTube id (11 characters). */
export const TRACKS = [
  { id: 'nuitBlanche', title: 'Nuit Blanche', author: 'Les Ondes' },
  { id: 'cielDeNeon1', title: 'Ciel de néon', author: 'Les Ondes' },
  { id: 'marcheLente', title: 'Marche lente', author: 'Duo Polaire' },
  { id: 'sansParole1', title: 'Sans parole', author: 'Duo Polaire' },
];

/** The YouTube playlists there are. */
export const PLAYLIST = {
  id: 'PLe2eSoireeTest',
  name: 'Soirée test',
  tracks: [1, 2, 3, 4].map((n) => ({ id: `soiree0000${n}`, title: `Soirée ${n}`, author: 'Mix Test' })),
};
export const OTHER_PLAYLIST = {
  id: 'PLe2eMatineeTest',
  name: 'Matinée test',
  tracks: [1, 2].map((n) => ({ id: `matinee000${n}`, title: `Matinée ${n}`, author: 'Mix Test' })),
};
const linkOf = ({ id }) => `https://www.youtube.com/playlist?list=${id}`;
export const PLAYLIST_LINK = linkOf(PLAYLIST);
export const OTHER_PLAYLIST_LINK = linkOf(OTHER_PLAYLIST);

/** The lyrics LRCLIB has: every track but « Sans parole », the same lines for each. */
export const LYRICS = ['Première ligne de la chanson', 'Deuxième ligne, plus loin', 'Et la dernière'];

// Looked up with whatever an address holds, nothing included.
/** @type {Map<string | null | undefined, any>} */
const known = new Map([...TRACKS, ...PLAYLIST.tracks, ...OTHER_PLAYLIST.tracks].map((track) => [track.id, track]));

/** A track as Lavalink describes it. */
function lavalinkTrack({ id, title, author }) {
  return {
    encoded: 'QAAA',
    info: {
      identifier: id,
      title,
      author,
      length: LENGTH_MS,
      isStream: false,
      isSeekable: true,
      uri: `https://www.youtube.com/watch?v=${id}`,
      sourceName: 'youtube',
      // No cover: the page would fetch it from outside.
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

/** The smallest MP4 the server takes as a whole track: it says how long it lasts. Nobody listens to it. */
function mp4() {
  const mvhd = Buffer.alloc(20);
  mvhd.writeUInt32BE(1000, 12);
  mvhd.writeUInt32BE(LENGTH_MS, 16);
  return Buffer.concat([box('ftyp', Buffer.from('isom')), box('moov', box('mvhd', mvhd)), box('mdat', Buffer.from('la la la'))]);
}

const squash = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** What Lavalink answers at `url`: { status, type, body }. */
function lavalinkAnswer(url, authorization) {
  if (authorization !== LAVALINK_PASSWORD) return { status: 401, type: 'application/json', body: '{}' };
  const json = (body) => ({ status: 200, type: 'application/json', body: JSON.stringify(body) });
  if (url.pathname === '/version') return { status: 200, type: 'text/plain', body: '4.2.2' };
  if (url.pathname.startsWith('/youtube/stream/')) {
    const id = url.pathname.split('/').pop();
    return known.has(id) ? { status: 200, type: 'video/mp4', body: mp4() } : { status: 404, type: 'application/json', body: '{}' };
  }
  if (url.pathname !== '/v4/loadtracks') return { status: 404, type: 'text/plain', body: '' };

  const identifier = url.searchParams.get('identifier') ?? '';
  const search = /^(?:ytmsearch|ytsearch):(.*)$/s.exec(identifier);
  if (search) {
    const words = squash(search[1]);
    const found = TRACKS.filter((track) => squash(`${track.author} ${track.title}`).includes(words));
    return found.length ? json({ loadType: 'search', data: found.map(lavalinkTrack) }) : json({ loadType: 'empty', data: {} });
  }
  const link = URL.canParse(identifier) ? new URL(identifier) : null;
  if (link?.pathname === '/playlist') {
    const list = [PLAYLIST, OTHER_PLAYLIST].find((one) => one.id === link.searchParams.get('list'));
    if (!list) return json({ loadType: 'empty', data: {} });
    return json({
      loadType: 'playlist',
      data: { info: { name: list.name, selectedTrack: -1 }, pluginInfo: {}, tracks: list.tracks.map(lavalinkTrack) },
    });
  }
  const track = known.get(link?.searchParams.get('v'));
  return track ? json({ loadType: 'track', data: lavalinkTrack(track) }) : json({ loadType: 'empty', data: {} });
}

/** What LRCLIB answers at `url`: the lyrics of the tracks above, synced, as long as they are. */
function lrclibAnswer(url) {
  const title = url.searchParams.get('track_name') ?? '';
  const track = TRACKS.find((one) => one.title === title && one.title !== 'Sans parole');
  const entry = track && {
    id: 1,
    trackName: track.title,
    artistName: track.author,
    duration: LENGTH_MS / 1000,
    instrumental: false,
    syncedLyrics: LYRICS.map((line, i) => `[00:${String(i * 4).padStart(2, '0')}.00] ${line}`).join('\n'),
  };
  if (url.pathname === '/api/get') {
    return entry ? { status: 200, body: JSON.stringify(entry) } : { status: 404, body: '{"code":404}' };
  }
  if (url.pathname === '/api/search') return { status: 200, body: JSON.stringify(entry ? [entry] : []) };
  return { status: 404, body: '{}' };
}

/** A web server on a free port of this machine, answering with `answer(url, req)`. */
async function stub(answer) {
  const server = createWebServer((req, res) => {
    const { status, type = 'application/json', body } = answer(new URL(/** @type {string} */ (req.url), 'http://stub'), req);
    res.writeHead(status, { 'content-type': type });
    res.end(body);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { server, url: `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}` };
}

// --- The page ----------------------------------------------------------------------------

const script = fileURLToPath(new URL('../local-server.js', import.meta.url));
const running = new Set();
// Should the test process end without its hooks (a crash), its servers go with it.
process.on('exit', () => {
  for (const child of running) child.kill('SIGKILL');
});
// A test that fails before it reaches its `finally` leaves its room open, and the file
// would then wait on it for ever: once the tests of a file are done, what is left is stopped.
const rooms = new Set();
after(async () => {
  for (const room of [...rooms]) await room.stop();
});

async function freePort() {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = /** @type {import('node:net').AddressInfo} */ (probe.address());
  probe.close();
  await once(probe, 'close');
  return port;
}

/** Starts local-server.js on `port`: resolves once it says it is ready, with the child; rejects when it stops before. */
function spawnPage(port, env) {
  const child = spawn(process.execPath, [script], {
    env: {
      PATH: process.env.PATH,
      HOST: '127.0.0.1',
      PORT: String(port),
      // No .env of the developer's: only what is set here.
      ENV_FILE: join(tmpdir(), 'song-request-e2e-no-such.env'),
      ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  running.add(child);
  child.once('exit', () => running.delete(child));
  let said = '';
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`local-server.js did not start:\n${said}`));
    }, 10_000);
    const hear = (chunk) => {
      said += chunk;
      if (/Song request est prêt/.test(said)) {
        clearTimeout(timer);
        resolve({ child, said: () => said });
      }
    };
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding('utf8');
      stream.on('data', hear);
    }
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`local-server.js stopped (${code}):\n${said}`));
    });
  });
}

/** Stops a child process by its pid, and waits until it is gone. */
async function stopChild(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const gone = once(child, 'exit');
  child.kill('SIGTERM');
  const timer = setTimeout(() => child.kill('SIGKILL'), 3000);
  await gone;
  clearTimeout(timer);
}

/**
 * A room of its own: the page, a fake Lavalink and a fake LRCLIB. Returns
 * { origin, adminUrl, stop() }. `env` adds to or replaces the page's settings.
 */
export async function startRoom(env = {}) {
  const lavalink = await stub((url, req) => lavalinkAnswer(url, req.headers.authorization));
  const lrclib = await stub(lrclibAnswer);
  const settings = {
    LAVALINK_URL: lavalink.url,
    LAVALINK_PASSWORD,
    LRCLIB_URL: lrclib.url,
    SECRET: 'a secret for the browser tests, long enough for any check',
    COOLDOWN_SECONDS: '0',
    ADMIN_CODE_HASHES: createHash('sha256').update(ADMIN_CODE).digest('hex'),
    ...env,
  };
  let page;
  // Another program may take the port between the probe and the start: a few tries.
  for (let tries = 1; !page; tries += 1) {
    const port = await freePort();
    try {
      page = { ...(await spawnPage(port, settings)), origin: `http://127.0.0.1:${port}` };
    } catch (err) {
      if (tries >= 3 || !/déjà pris|EADDRINUSE/.test(err.message)) {
        lavalink.server.close();
        lrclib.server.close();
        throw err;
      }
    }
  }
  const room = {
    origin: page.origin,
    adminUrl: `${page.origin}/?admin=${encodeURIComponent(ADMIN_CODE)}`,
    said: page.said,
    async stop() {
      if (!rooms.delete(room)) return;
      await stopChild(page.child);
      lavalink.server.closeAllConnections();
      lrclib.server.closeAllConnections();
      await Promise.all([new Promise((done) => lavalink.server.close(done)), new Promise((done) => lrclib.server.close(done))]);
    },
  };
  rooms.add(room);
  return room;
}

// --- The browsers -----------------------------------------------------------------------

/** Chromium, headless and silent. One per test file. */
export function launchBrowser() {
  return chromium.launch({ headless: true, args: ['--mute-audio'] });
}

export const DESKTOP = { width: 1440, height: 900 };

/**
 * A visitor of `room`: a browser context of its own, on the page, with the
 * name `name` given in the window that asks for one. With `admin`, the page
 * is opened with the admin code. Returns { page, context, problems }:
 * `problems` lists what went wrong in the page (an uncaught error, an error
 * in the console, a request that failed or was answered with an error), and
 * any request that tried to leave the machine.
 * @param {import('playwright-core').Browser} browser
 * @param {any} room
 * @param {{ name?: string, admin?: boolean, viewport?: { width: number, height: number } }} [options]
 */
export async function visit(browser, room, { name, admin = false, viewport = DESKTOP } = {}) {
  const context = await browser.newContext({
    viewport,
    locale: 'fr-FR',
    // The service worker keeps the page for offline use: nothing to test here, and it would answer in the server's place.
    serviceWorkers: 'block',
  });
  context.setDefaultTimeout(WAIT_MS);
  const problems = [];
  // Only the page's own server is reached: anything else is stopped, and noted.
  await context.route(
    (url) => url.origin !== room.origin,
    (route) => {
      problems.push(`outside request: ${route.request().url()}`);
      return route.abort('blockedbyclient');
    },
  );
  const page = await context.newPage();
  page.on('pageerror', (err) => problems.push(`page error: ${err.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(`console error: ${message.text()}`);
  });
  page.on('requestfailed', (request) => {
    // The page closes its own requests: a search overtaken by the next one, the stream of events when the page goes.
    if (request.failure()?.errorText === 'net::ERR_ABORTED') return;
    problems.push(`request failed: ${request.url()} (${request.failure()?.errorText})`);
  });
  page.on('response', (response) => {
    if (response.status() >= 400) problems.push(`HTTP ${response.status()}: ${response.url()}`);
  });

  await page.goto(admin ? room.adminUrl : room.origin);
  if (name) await giveName(page, name);
  // The page is ready once this browser's own character walks on the floor.
  await page.locator('#crowd .walker.you').waitFor({ state: 'attached' });
  return { page, context, problems };
}

/** Answers the window that asks a first visitor for a name, without turning the music on. */
export async function giveName(page, name) {
  const dialog = page.getByRole('dialog', { name: 'Bienvenue dans la salle' });
  await dialog.waitFor();
  await dialog.getByLabel('Ton pseudo').fill(name);
  await dialog.getByLabel('Écouter la radio dans ce navigateur').uncheck();
  await dialog.getByRole('button', { name: 'C’est parti' }).click();
  await dialog.waitFor({ state: 'hidden' });
}

/** The character of the person named `name`, on the floor of `page`. */
export function walker(page, name) {
  return page.locator('#crowd .walker').filter({ has: page.locator('.tag', { hasText: new RegExp(`^${name}$`) }) });
}

/** The card of what plays. */
export const nowPlaying = (page) => page.getByRole('region', { name: 'En cours de lecture' });

/** The list of the requests that wait. */
export const queueList = (page) => page.getByRole('list', { name: 'Titres demandés' });

/** Brings the queue on screen: on a wide screen it shares the left card with the search. */
export async function showQueue(page) {
  await page.getByRole('button', { name: /^File d’attente/ }).filter({ visible: true }).first().click();
  await queueList(page).waitFor();
}

/** Brings the search on screen, where the queue was. */
export async function showSearch(page) {
  await page.getByRole('button', { name: /^Ajouter$/ }).filter({ visible: true }).first().click();
  await page.getByRole('searchbox').waitFor();
}

/** Opens the soundboard: a panel under its button on a wide screen. */
export async function openSoundboard(page) {
  await page.getByRole('button', { name: /^Sons/ }).filter({ visible: true }).first().click();
  await page.getByRole('group', { name: 'Boîte à sons' }).waitFor();
}

/** Searches for `query` and asks for the track named `title` among the results. */
export async function request(page, query, title) {
  const field = page.getByRole('searchbox');
  await field.fill(query);
  await field.press('Enter');
  const add = page.getByRole('button', { name: `Ajouter ${title} à la file d’attente` });
  await add.click();
  await page.getByRole('button', { name: `${title} ajouté à la file d’attente` }).waitFor();
}

/** Waits until `check()`, run in the page, is true. */
export function until(page, check, arg) {
  return page.waitForFunction(check, arg, { timeout: WAIT_MS });
}

/** Puts sounds on the soundboard of `room`, named `labels`, as the admin would before anyone comes. */
export async function addSounds(room, labels) {
  const headers = { origin: room.origin, 'content-type': 'application/json', 'x-admin': encodeURIComponent(ADMIN_CODE) };
  const seen = await fetch(`${room.origin}/api/queue`, { headers });
  await seen.body?.cancel();
  const cookie = seen.headers.getSetCookie().map((line) => line.split(';')[0]).join('; ');
  for (const [i, label] of labels.entries()) {
    // Another pitch for each: two sounds with the same bytes are the same one.
    const add = { label, emoji: '🔔', data: wav(300, 300 + 40 * i).toString('base64'), durationMs: 300 };
    const res = await fetch(`${room.origin}/api/board`, { method: 'POST', headers: { ...headers, cookie }, body: JSON.stringify({ add }) });
    assert.equal(res.status, 200, await res.text());
  }
}

/**
 * Runs `run(...visitors)` in a room of its own: `people` are the visitors to
 * open, in that order, as `visit` takes them, and `sounds` the names of those
 * on the soundboard when they come. Once it is done, none of their pages may
 * have met a problem. The visitors are closed, then the room, whatever happened.
 * @param {import('playwright-core').Browser} browser
 * @param {any[]} people
 * @param {(...visitors: any[]) => Promise<any>} run
 * @param {{ sounds?: string[] }} [options]
 */
export async function inRoom(browser, people, run, { sounds = [] } = {}) {
  const room = await startRoom();
  const visitors = [];
  try {
    if (sounds.length) await addSounds(room, sounds);
    for (const person of people) visitors.push(await visit(browser, room, person));
    await run(...visitors);
    for (const [i, visitor] of visitors.entries()) assert.deepEqual(visitor.problems, [], `the page of ${people[i].name}`);
  } finally {
    await Promise.allSettled(visitors.map((visitor) => visitor.context.close()));
    await room.stop();
  }
}

/** A short WAV file: half a second of a 440 Hz tone, mono, 8 kHz, 16 bits. */
export function wav(ms = 500, frequency = 440) {
  const rate = 8000;
  const samples = Math.round((rate * ms) / 1000);
  const data = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i += 1) data.writeInt16LE(Math.round(Math.sin((2 * Math.PI * frequency * i) / rate) * 12_000), i * 2);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'latin1');
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVE', 8, 'latin1');
  header.write('fmt ', 12, 'latin1');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // one channel
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36, 'latin1');
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}
