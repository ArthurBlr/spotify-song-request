// The server of the page: it serves public/ and maps /api/<name> to the
// handlers in api/, which take a Web-standard Request and answer a Response.
//
// It runs in a container, next to Lavalink and its cipher server: `npm start`
// starts the three on your computer (see compose.yaml), and a host that runs
// Docker images does the same from the Dockerfiles. The settings are
// environment variables, also read from .env when there is one; at a host,
// PUBLIC_URL holds the address of the page. Nothing is written to disk: when
// a Redis is set (REDIS_URL), the room is kept there across restarts.

import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as cover from './api/cover.js';
import * as events from './api/events.js';
import * as people from './api/people.js';
import * as queue from './api/queue.js';
import * as search from './api/search.js';
import * as secret from './api/secret.js';
import * as stream from './api/stream.js';
import { getConfig, missingSettings } from './lib/config.js';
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
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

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

const routes = new Map(Object.entries({ cover, events, people, queue, search, secret, stream }));

/**
 * Address the per-IP limits count for. At a host every connection comes from
 * its proxy, which writes the visitor's address at the end of x-forwarded-for;
 * what stands before it was sent by the visitor and proves nothing.
 */
function visitorAddress(req) {
  const forwarded = SITE ? String(req.headers['x-forwarded-for'] ?? '') : '';
  return forwarded.split(',').at(-1).trim() || req.socket.remoteAddress || 'unknown';
}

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

async function send(res, response) {
  res.statusCode = response.status;
  response.headers.forEach((value, name) => {
    if (name !== 'set-cookie') res.setHeader(name, value);
  });
  const cookies = response.headers.getSetCookie();
  if (cookies.length) res.setHeader('set-cookie', cookies);
  if (response.headers.get('content-type')?.startsWith('text/event-stream')) {
    await writeEvents(res, response.body);
    return;
  }
  res.end(Buffer.from(await response.arrayBuffer()));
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
  const handler = routes.get(name)[req.method];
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
    res,
    await handler(new Request(url, { method: req.method, headers, body: hasBody ? await readBody(req) : undefined })),
  );
}

async function handleStatic(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405).end();
    return;
  }
  const pathname = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname);
  const file = resolve(publicDir, `.${pathname}`);
  if (!file.startsWith(publicDir + sep)) {
    res.writeHead(404).end('Not found');
    return;
  }
  try {
    const content = await readFile(file);
    res.writeHead(200, {
      'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
      'cache-control': 'no-cache',
    });
    res.end(req.method === 'HEAD' ? undefined : content);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Not found');
  }
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host ?? `localhost:${PORT}`}`);
    const name = url.pathname.match(/^\/api\/([a-z]+)$/)?.[1];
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
// The admin's history of the room is a list of its own in Redis: read back now,
// then kept in step, also every half minute for what waited while Redis was away.
syncActivity();
setInterval(syncActivity, 30_000).unref();

server.on('error', (err) => {
  if (err.code !== 'EADDRINUSE') throw err;
  console.error(`Le port ${PORT} est déjà pris. Ferme l'autre programme, ou choisis-en un autre avec PORT=3001.`);
  process.exit(1);
});
server.listen(PORT, HOST, () => {
  printStatus();
  greetPlayer();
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
    flushStore().finally(() => process.exit(0));
  });
}

// Who did what, as the journal of the page shows it.
onNote(({ at, key, name, text, admin }) => {
  const time = new Date(at).toLocaleTimeString('fr-FR');
  const who = key ? `${name || `Anonyme ${key.slice(0, 4)}`} ${admin ? '[admin] ' : ''}` : '';
  console.log(`[${time}] ${who}${text}`);
});
