import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer as createWebServer } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../local-server.js', import.meta.url));
const SITE = 'https://song-request-a1b2c3d.arkya.app';

async function freePort() {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  probe.close();
  await once(probe, 'close');
  return port;
}

/** Starts the page as a host does: settings in the environment, no .env, no terminal. */
async function start(settings = {}) {
  const port = await freePort();
  const page = spawn(process.execPath, [script], {
    env: {
      PATH: process.env.PATH,
      PORT: String(port),
      ENV_FILE: join(tmpdir(), 'song-request-no-such.env'),
      LAVALINK_URL: 'http://127.0.0.1:9',
      LAVALINK_PASSWORD: 'lava-pass',
      ...settings,
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  page.stdout.setEncoding('utf8');
  const [said] = await once(page.stdout, 'data');
  return { page, said, origin: `http://127.0.0.1:${port}` };
}

async function stop(page) {
  if (page.exitCode !== null || page.signalCode !== null) return;
  page.kill('SIGKILL');
  await once(page, 'exit');
}

/** Reads what the page prints until it has said `expected`. */
async function hears(page, expected, said = '') {
  let all = said;
  while (!expected.test(all)) {
    const [chunk] = await once(page.stdout, 'data');
    all += chunk;
  }
  return all;
}

test('at a host, the page says its public address and counts each visitor apart', async (t) => {
  const { page, said, origin } = await start({ PUBLIC_URL: SITE, ACCESS_CODE: 'sésame' });
  t.after(() => stop(page));
  assert.match(said, new RegExp(`Song request est prêt : ${SITE}`));
  // The access code is not printed where the host keeps its logs.
  assert.doesNotMatch(said, /sésame/);

  const poll = (visitor) =>
    fetch(`${origin}/api/queue`, { headers: { 'x-access-code': encodeURIComponent('sésame'), 'x-forwarded-for': visitor } });
  const first = await poll('203.0.113.7');
  assert.equal(first.status, 200);
  // Behind the host's proxy the cookies are for HTTPS only.
  assert.match(first.headers.get('set-cookie'), /; Secure/);
  assert.equal((await first.json()).present, 1);

  // What the proxy wrote last is the visitor; what stands before was sent by them.
  for (let i = 0; i < 31; i += 1) await poll(`198.51.100.${i}, 203.0.113.9`);
  const capped = await poll('198.51.100.99, 203.0.113.9');
  assert.equal(capped.headers.get('set-cookie'), null);
  assert.equal((await poll('203.0.113.8')).headers.get('set-cookie') !== null, true);
});

test('the page installs as an app: its manifest, icons and service worker are served', async (t) => {
  const { page, origin } = await start({ PUBLIC_URL: SITE });
  t.after(() => stop(page));
  const html = await (await fetch(`${origin}/`)).text();
  assert.match(html, /<link rel="manifest" href="\/manifest.webmanifest">/);

  const manifest = await fetch(`${origin}/manifest.webmanifest`);
  assert.equal(manifest.status, 200);
  assert.equal(manifest.headers.get('content-type'), 'application/manifest+json');
  const { start_url: startUrl, display, icons } = await manifest.json();
  assert.equal(startUrl, '/');
  assert.equal(display, 'standalone');
  for (const { src } of icons) assert.equal((await fetch(`${origin}${src}`)).status, 200, src);

  const worker = await fetch(`${origin}/sw.js`);
  assert.equal(worker.status, 200);
  assert.match(worker.headers.get('content-type'), /^text\/javascript/);
  // Checked again at each visit, so a new version reaches the installed app.
  assert.equal(worker.headers.get('cache-control'), 'no-cache');
});

test('on your computer, the page says where to open it, and that Lavalink is there', async (t) => {
  const lavalink = createWebServer((req, res) => {
    if (req.url !== '/version' || req.headers.authorization !== 'lava-pass') res.writeHead(401).end();
    else res.end('4.2.2');
  }).listen(0, '127.0.0.1');
  await once(lavalink, 'listening');
  t.after(() => lavalink.close());

  const { page, said, origin } = await start({
    HOST: '127.0.0.1',
    ACCESS_CODE: 'sésame',
    LAVALINK_URL: `http://127.0.0.1:${lavalink.address().port}`,
  });
  t.after(() => stop(page));
  const all = await hears(page, /Lavalink 4\.2\.2/, said);
  assert.match(all, new RegExp(`${origin.replace('127.0.0.1', 'localhost')}/\\?code=s%C3%A9same`));

  assert.equal((await fetch(`${origin}/`)).headers.get('content-type'), 'text/html; charset=utf-8');
  assert.equal((await fetch(`${origin}/api/queue`)).status, 401);
  assert.equal((await fetch(`${origin}/api/login`)).status, 404);
  assert.equal((await fetch(`${origin}/api/stream`, { method: 'POST' })).status, 405);
  assert.equal((await fetch(`${origin}/..%2Fpackage.json`)).status, 404);
});

test('the stream of the room goes out line by line, and is forgotten when the browser goes', async (t) => {
  const { page, origin } = await start({ HOST: '127.0.0.1', ACCESS_CODE: 'sésame' });
  t.after(() => stop(page));
  const headers = { 'x-access-code': encodeURIComponent('sésame') };
  assert.equal((await fetch(`${origin}/api/events`)).status, 401);
  const first = await fetch(`${origin}/api/queue`, { headers });
  const cookie = first.headers.get('set-cookie').split(';')[0];

  // Three for this browser, each one saying its first line at once.
  const open = async () => {
    const stop = new AbortController();
    const res = await fetch(`${origin}/api/events`, { headers: { ...headers, cookie }, signal: stop.signal });
    return { res, stop, reader: res.body.getReader() };
  };
  const streams = [await open(), await open(), await open()];
  for (const { res, reader } of streams) {
    assert.equal(res.status, 200);
    assert.match(new TextDecoder().decode((await reader.read()).value), /^retry: /);
  }
  assert.equal((await open()).res.status, 429);

  // Someone else reacts: the news arrives while the stream stays open.
  await fetch(`${origin}/api/queue`, { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: '{"react":"🔥"}' });
  assert.equal(new TextDecoder().decode((await streams[0].reader.read()).value), 'data: change\n\n');

  // The browser closes them: the server lets them go, and the places are free again.
  for (const { stop } of streams) stop.abort();
  await new Promise((done) => setTimeout(done, 200));
  const again = [await open(), await open(), await open()];
  assert.deepEqual(again.map(({ res }) => res.status), [200, 200, 200]);
  for (const { stop } of again) stop.abort();
});

test('without its settings the page starts and says what is missing', async (t) => {
  const { page, said, origin } = await start({ LAVALINK_URL: '', LAVALINK_PASSWORD: '' });
  t.after(() => stop(page));
  assert.match(said, /Il manque LAVALINK_URL et LAVALINK_PASSWORD/);
  const response = await fetch(`${origin}/api/queue`);
  assert.equal(response.status, 503);
  assert.deepEqual((await response.json()).missing, ['LAVALINK_URL', 'LAVALINK_PASSWORD']);
});

test('the page stops as soon as the host asks', async (t) => {
  const { page } = await start({ PUBLIC_URL: SITE });
  t.after(() => stop(page));

  page.kill('SIGTERM');
  const [code] = await once(page, 'exit');
  assert.equal(code, 0);
});

test('a PUBLIC_URL that is not an address stops the start with a message', async () => {
  const page = spawn(process.execPath, [script], {
    env: { PATH: process.env.PATH, PUBLIC_URL: 'song-request.arkya.app' },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  page.stderr.setEncoding('utf8');
  let said = '';
  page.stderr.on('data', (chunk) => (said += chunk));
  const [code] = await once(page, 'exit');
  assert.equal(code, 1);
  assert.match(said, /PUBLIC_URL/);
});
