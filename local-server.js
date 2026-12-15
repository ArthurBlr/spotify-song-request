// @ts-check
// The server of the page: it serves public/ and maps /api/<name> to the
// handlers in api/, which take a Web-standard Request and answer a Response.
//
// It runs in a container, next to Lavalink and its cipher server: `npm start`
// starts the three on your computer (see compose.yaml), and a host that runs
// Docker images does the same from the Dockerfiles. The settings are
// environment variables, also read from .env when there is one; at a host,
// PUBLIC_URL holds the address of the page. Nothing is written to disk: when
// a Redis is set (REDIS_URL), the room is kept there across restarts.

import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { brotliCompress, brotliCompressSync, constants, gzip, gzipSync } from 'node:zlib';

import * as board from './api/board.js';
import * as cover from './api/cover.js';
import * as egg from './api/egg.js';
import * as events from './api/events.js';
import * as game from './api/game.js';
import * as health from './api/health.js';
import * as lyrics from './api/lyrics.js';
import * as people from './api/people.js';
import * as queue from './api/queue.js';
import * as search from './api/search.js';
import * as secret from './api/secret.js';
import * as secretShop from './api/secret-shop.js';
import * as secretRoulette from './api/secret-roulette.js';
import * as secretTable from './api/secret-table.js';
import * as stream from './api/stream.js';
import { getConfig, missingSettings } from './lib/config.js';
import { restoreCopy, startCopies } from './lib/copies.js';
import { chooseEncoding, RAW } from './lib/http.js';
import { playerVersion } from './lib/lavalink.js';
import { syncActivity } from './lib/people.js';
import { onNote } from './lib/room.js';
import { SNAPSHOTS } from './lib/snapshots.js';
import { flushStore, startStore } from './lib/store.js';

const envFile = process.env.ENV_FILE || fileURLToPath(new URL('.env', import.meta.url));
try {
  process.loadEnvFile(envFile);
} catch {
  // No .env: the settings are in the environment, or missing.
}

const PORT = Number(process.env.PORT) || 3000;
// All network interfaces, so colleagues on the same network can open the page.
// HOST=127.0.0.1 keeps it private to this computer.
const HOST = process.env.HOST || '0.0.0.0';
const LOCAL_ORIGIN = `http://localhost:${PORT}`;
// At a host, the address visitors use: https://song-request-a1b2c3d.arkya.app
// The host's proxy takes their requests in HTTPS and passes them on to this server.
const SITE = publicSite(process.env.PUBLIC_URL);

function publicSite(value) {
  if (!value?.trim()) return null;
  if (!URL.canParse(value.trim())) {
    console.error(`PUBLIC_URL doit être une adresse complète, comme https://ma-page.arkya.app (reçu : ${value}).`);
    process.exit(1);
  }
  return new URL(value.trim());
}

const publicDir = fileURLToPath(new URL('public', import.meta.url));
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

// --- Files of the page -------------------------------------------------------

// In production (the Dockerfile sets NODE_ENV), the files of public/ are read
// once at start and kept in memory, each with a copy in Brotli and one in gzip:
// a first visit then weighs about five times less. On your computer without
// Docker, each request reads the disk, so a change shows at once.
const KEEP_FILES = process.env.NODE_ENV === 'production';
const TEXT = new Set(['.html', '.css', '.js', '.svg', '.webmanifest']);
// Below this, a compressed copy saves next to nothing. PNGs are compressed already.
const MIN_COMPRESSED = 1024;
const kept = new Map(); // '/app.js' -> a file, as fileOf() makes it

/**
 * @param {string} path
 * @param {Buffer} raw
 * @returns {{ raw: Buffer, type: string, tag: string, compressible: boolean, br: Buffer | null, gzip: Buffer | null }}
 */
function fileOf(path, raw) {
  return {
    raw,
    type: TYPES[extname(path)] ?? 'application/octet-stream',
    tag: createHash('sha256').update(raw).digest('base64url').slice(0, 22),
    compressible: TEXT.has(extname(path)) && raw.length >= MIN_COMPRESSED,
    // The compressed copies, once they are ready, and only when they are smaller.
    br: null,
    gzip: null,
  };
}

if (KEEP_FILES) {
  for (const entry of readdirSync(publicDir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    kept.set(`/${relative(publicDir, path).split(sep).join('/')}`, fileOf(path, readFileSync(path)));
  }
}

/**
 * Compresses the kept files in the background, one at a time on a thread of
 * Node's pool, so that the start is not delayed and the server keeps answering:
 * gzip first, quick, then Brotli at its best, which takes a few seconds for
 * all of them. Until its copy is ready, a file goes out as it is.
 */
async function compressFiles() {
  const [gzipped, brotli] = [promisify(gzip), promisify(brotliCompress)];
  const files = [...kept.values()].filter((file) => file.compressible);
  const smaller = (copy, file) => (copy.length < file.raw.length ? copy : null);
  // A window of 256 KB and blocks of 64 KB: the copies are 2 % larger, but Brotli
  // needs about 40 MB of memory instead of 60, which the process may keep afterwards.
  const params = { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_LGWIN]: 18, [constants.BROTLI_PARAM_LGBLOCK]: 16 };
  try {
    for (const file of files) file.gzip = smaller(await gzipped(file.raw, { level: 9 }), file);
    for (const file of files) {
      file.br = smaller(await brotli(file.raw, { params: { ...params, [constants.BROTLI_PARAM_SIZE_HINT]: file.raw.length } }), file);
    }
  } catch (err) {
    console.error('Compression des fichiers de la page impossible, ils partent tels quels :', err);
  }
}

/** The file of public/ at `pathname`, or null. */
async function fileAt(pathname) {
  if (KEEP_FILES) return kept.get(pathname) ?? null;
  const path = resolve(publicDir, `.${pathname}`);
  if (!path.startsWith(publicDir + sep)) return null;
  try {
    return fileOf(path, await readFile(path));
  } catch {
    return null;
  }
}

/** Whether an If-None-Match header names `etag`, compared as HTTP says (weakly). */
function unchanged(header, etag) {
  if (!header) return false;
  if (header.trim() === '*') return true;
  return header.split(',').some((tag) => tag.trim().replace(/^W\//, '') === etag);
}

function lanAddress() {
  for (const addresses of Object.values(networkInterfaces())) {
    for (const address of addresses ?? []) {
      if (address.family === 'IPv4' && !address.internal) return address.address;
    }
  }
  return null;
}

function printStatus() {
  const cfg = getConfig();
  const missing = missingSettings(cfg);
  if (missing.length) {
    console.log(`Il manque ${missing.join(' et ')} dans les variables d'environnement.`);
    if (!SITE) console.log('Le plus simple sur ton ordinateur : « npm start », qui lance aussi le lecteur de musique.');
    return;
  }
  if (SITE) {
    console.log(`Song request est prêt : ${SITE.origin}`);
    return;
  }
  const code = cfg.accessCode ? `/?code=${encodeURIComponent(cfg.accessCode)}` : '/';
  console.log('\nSong request est prêt.');
  console.log(`  Sur cet ordinateur : ${LOCAL_ORIGIN}${code}`);
  // In a container, the addresses seen from here are not the computer's.
  const lan = HOST === '0.0.0.0' && !process.env.IN_CONTAINER ? lanAddress() : null;
  if (lan) console.log(`  Pour tes collègues : http://${lan}:${PORT}${code}   (même réseau que toi)`);
  else if (HOST === '0.0.0.0') {
    console.log("  Pour tes collègues : la même adresse, avec le nom ou l'adresse IP de cet ordinateur à la place de localhost.");
  }
  console.log('Ctrl+C pour arrêter.');
}

/** Says once whether Lavalink answers: it can take a moment to start. */
async function greetPlayer() {
  if (missingSettings(getConfig()).length) return;
  let failure;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    try {
      console.log(`Le lecteur de musique répond (Lavalink ${await playerVersion()}).`);
      return;
    } catch (err) {
      failure = err;
      if (err.code !== 'player_unreachable') break;
      await new Promise((done) => setTimeout(done, 3000).unref());
    }
  }
  console.error(
    failure.code === 'player_refused'
      ? 'Le lecteur de musique refuse le mot de passe : vérifie LAVALINK_PASSWORD, ici et chez Lavalink.'
      : `Le lecteur de musique ne répond pas à ${getConfig().lavalinkUrl} (${failure.message}) : pas de musique tant qu'il manque.`,
  );
}

// --- Routes ------------------------------------------------------------------

// Looked up with whatever the path holds, nothing included.
/** @type {Map<string | undefined, Record<string, any>>} */
const routes = new Map(Object.entries({ board, cover, egg, events, game, health, lyrics, people, queue, search, secret, 'secret-roulette': secretRoulette, 'secret-shop': secretShop, 'secret-table': secretTable, stream }));

/**
 * Address the per-IP limits count for. At a host every connection comes from
 * its proxy, which writes the visitor's address at the end of x-forwarded-for;
 * what stands before it was sent by the visitor and proves nothing.
 */
function visitorAddress(req) {
  const forwarded = SITE ? String(req.headers['x-forwarded-for'] ?? '') : '';
  return /** @type {string} */ (forwarded.split(',').at(-1)).trim() || req.socket.remoteAddress || 'unknown';
}

// What a request may carry: a few KB, but a sound the admin adds to the board (api/board.js).
const BODY_LIMITS = { board: 450_000 };

async function readBody(req, limit = 10_000) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Object.assign(new Error('Body too large'), { status: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

// JSON over 1 KB goes out compressed when the browser accepts it: /api/queue,
// asked by each page every 15 seconds and at each event, gets about seven times
// lighter. Fast settings, for a server that may have one CPU: Brotli at quality
// 3 takes 25 to 40 µs for 9 to 26 KB and is smaller than gzip at level 3; higher
// levels cost up to three times more for a few percent. At 11, as for the
// files, it would take 10 to 20 ms.
const JSON_MIN_COMPRESSED = 1024;
const JSON_BROTLI = { params: { [constants.BROTLI_PARAM_QUALITY]: 3 } };
const JSON_GZIP = { level: 3 };

async function send(req, res, response) {
  res.statusCode = response.status;
  response.headers.forEach((value, name) => {
    if (name !== 'set-cookie') res.setHeader(name, value);
  });
  const cookies = response.headers.getSetCookie();
  if (cookies.length) res.setHeader('set-cookie', cookies);
  const type = response.headers.get('content-type') ?? '';
  if (type.startsWith('text/event-stream')) {
    await writeEvents(res, response.body);
    return;
  }
  // The sound of a track or a cover: written from where it is kept, not copied.
  if (response[RAW]) {
    res.end(response[RAW]);
    return;
  }
  let body = Buffer.from(await response.arrayBuffer());
  if (type.startsWith('application/json') && body.length > JSON_MIN_COMPRESSED && !res.hasHeader('content-encoding')) {
    const vary = res.getHeader('vary');
    res.setHeader('vary', vary ? `${vary}, accept-encoding` : 'accept-encoding');
    const coding = chooseEncoding(req.headers['accept-encoding'], ['br', 'gzip']);
    if (coding) {
      body = coding === 'br' ? brotliCompressSync(body, JSON_BROTLI) : gzipSync(body, JSON_GZIP);
      res.setHeader('content-encoding', coding);
      res.setHeader('content-length', body.length);
    }
  }
  res.end(body);
}

/**
 * Writes a stream of events as it comes, each line at once, until the
 * browser goes: the stream is then cancelled, which lets the handler forget it.
 */
async function writeEvents(res, body) {
  res.flushHeaders();
  const reader = body.getReader();
  res.on('close', () => reader.cancel().catch(() => {}));
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    res.write(value);
  }
  res.end();
}

async function handleApi(req, res, url, name) {
  const handler = /** @type {Record<string, any>} */ (routes.get(name))[/** @type {string} */ (req.method)];
  if (typeof handler !== 'function') {
    res.writeHead(405).end();
    return;
  }

  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    // The handlers trust forwarded headers, and a visitor can send any: only
    // the ones set below reach them.
    if (value === undefined || key.startsWith('x-forwarded-') || key === 'x-real-ip') continue;
    headers.set(key, Array.isArray(value) ? value.join(', ') : value);
  }
  headers.set('x-forwarded-for', visitorAddress(req));
  if (SITE) {
    headers.set('x-forwarded-host', SITE.host);
    headers.set('x-forwarded-proto', SITE.protocol.slice(0, -1));
  }

  const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
  await send(
    req,
    res,
    await handler(new Request(url, { method: req.method, headers, body: hasBody ? await readBody(req, BODY_LIMITS[name]) : undefined })),
  );
}

async function handleStatic(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405).end();
    return;
  }
  /** @type {ReturnType<typeof fileOf> | null} */
  let file = null;
  try {
    file = await fileAt(url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname));
  } catch {
    // A malformed %-escape names no file.
  }
  if (!file) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Not found');
    return;
  }
  const coding = /** @type {string | null} */ (file.compressible ? chooseEncoding(req.headers['accept-encoding'], ['br', 'gzip'].filter((c) => file[c])) : null);
  const body = coding ? file[coding] : file.raw;
  const headers = {
    // Checked again at each visit, so a new version shows at once: a 304 when nothing changed.
    'cache-control': 'no-cache',
    // One tag per encoding, as HTTP wants of different bytes: a browser keeps the one it got.
    etag: `"${file.tag}${coding ? `-${coding}` : ''}"`,
    ...(file.compressible && { vary: 'accept-encoding' }),
  };
  if (unchanged(req.headers['if-none-match'], headers.etag)) {
    res.writeHead(304, headers).end();
    return;
  }
  res.writeHead(200, {
    'content-type': file.type,
    ...headers,
    ...(coding && { 'content-encoding': coding }),
    'content-length': body.length,
  });
  res.end(req.method === 'HEAD' ? undefined : body);
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(/** @type {string} */ (req.url), `http://${req.headers.host ?? `localhost:${PORT}`}`);
    const name = url.pathname.match(/^\/api\/([a-z]+(?:-[a-z]+)*)$/)?.[1];
    if (routes.has(name)) await handleApi(req, res, url, name);
    else if (url.pathname.startsWith('/api/')) res.writeHead(404).end('Not found');
    else await handleStatic(req, res, url);
  } catch (err) {
    if (!err.status) console.error(err);
    if (!res.headersSent) res.statusCode = err.status ?? 500;
    res.end();
  }
});

// --- Start -------------------------------------------------------------------

// What the room had when the server last stopped comes back before anyone is
// answered, when a Redis is set; a few seconds at most, and nothing to wait
// for without one (lib/store.js).
await startStore(SNAPSHOTS);
// A copy of the room kept elsewhere comes back in its place when BACKUP_RESTORE
// names one, once (lib/copies.js); and a new copy goes there every day.
await restoreCopy(SNAPSHOTS);
void startCopies(SNAPSHOTS);
// The admin's history of the room is a list of its own in Redis: read back now,
// then kept in step, also every half minute for what waited while Redis was away.
void syncActivity();
setInterval(syncActivity, 30_000).unref();

server.on('error', (/** @type {NodeJS.ErrnoException} */ err) => {
  if (err.code !== 'EADDRINUSE') throw err;
  console.error(`Le port ${PORT} est déjà pris. Ferme l'autre programme, ou choisis-en un autre avec PORT=3001.`);
  process.exit(1);
});
server.listen(PORT, HOST, () => {
  printStatus();
  void greetPlayer();
  void compressFiles();
});

// The music goes on while nobody has the page on screen: a track that ends
// makes room for the next one.
setInterval(queue.tick, 1000).unref();

// A host stops the page with SIGTERM, and Node ignores it when it is the only
// process of a container. With a Redis, the room is written once more first,
// within two seconds; a second signal does not wait.
let stopping = false;
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    if (stopping) process.exit(0);
    stopping = true;
    void flushStore().finally(() => process.exit(0));
  });
}

// Who did what, as the journal of the page shows it.
onNote(({ at, key, name, text, admin }) => {
  const time = new Date(at).toLocaleTimeString('fr-FR');
  const who = key ? `${name || `Anonyme ${key.slice(0, 4)}`} ${admin ? '[admin] ' : ''}` : '';
  console.log(`[${time}] ${who}${text}`);
});
