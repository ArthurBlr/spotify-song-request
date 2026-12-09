// What goes out on the wire, from the real server started as the Dockerfile
// does (NODE_ENV=production), with a fake Lavalink: the files of the page,
// compressed and revalidated; the JSON of the API, compressed; the stream of
// events, untouched; the sound of a track, whole or in part.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { readdirSync, readFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';

const root = fileURLToPath(new URL('..', import.meta.url));
const publicDir = join(root, 'public');
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** Every file of public/, as the disk has it. */
const files = readdirSync(publicDir, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => {
    const path = join(entry.parentPath, entry.name);
    return { path: `/${relative(publicDir, path).split(sep).join('/')}`, bytes: readFileSync(path) };
  });
/** Text of 1 KB or more is compressed; pictures and small files are not. */
const compressible = ({ path, bytes }) => /\.(html|css|js|svg|webmanifest)$/.test(path) && bytes.length >= 1024;

function box(name, ...parts) {
  const payload = Buffer.concat(parts);
  const header = Buffer.alloc(8);
  header.writeUInt32BE(8 + payload.length);
  header.write(name, 4, 'latin1');
  return Buffer.concat([header, payload]);
}

const mvhd = Buffer.alloc(20);
mvhd.writeUInt32BE(1000, 12);
mvhd.writeUInt32BE(201_000, 16);
// Two megabytes: enough for a listener to go away in the middle.
const SOUND = Buffer.concat([box('ftyp', Buffer.from('M4A isom')), box('moov', box('mvhd', mvhd)), box('mdat', randomBytes(2_000_000))]);
const TRACK = 'youtube:00000000007';

/** Lavalink, as far as the page asks it: a track by its link, and its sound. */
const lavalink = createServer((req, res) => {
  const url = new URL(req.url, 'http://lavalink');
  if (url.pathname === '/version') return res.end('4.2.2');
  if (url.pathname === '/v4/loadtracks') {
    const id = new URL(url.searchParams.get('identifier')).searchParams.get('v');
    const info = { identifier: id, title: `Titre ${id}`, author: 'Alpha', length: 201_000, isStream: false, isSeekable: true, uri: `https://www.youtube.com/watch?v=${id}`, sourceName: 'youtube', artworkUrl: null };
    res.setHeader('content-type', 'application/json');
    return res.end(JSON.stringify({ loadType: 'track', data: { encoded: 'QAAA', info } }));
  }
  if (url.pathname.startsWith('/youtube/stream/')) return res.writeHead(200, { 'content-type': 'audio/mp4' }).end(SOUND);
  res.writeHead(404).end();
});

async function freePort() {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  probe.close();
  await once(probe, 'close');
  return port;
}

/** Starts the page; resolves once it has said it is ready. */
async function start(settings) {
  const port = await freePort();
  const page = spawn(process.execPath, [join(root, 'local-server.js')], {
    env: {
      PATH: process.env.PATH,
      HOST: '127.0.0.1',
      PORT: String(port),
      ENV_FILE: join(tmpdir(), 'song-request-no-such.env'),
      LAVALINK_URL: `http://127.0.0.1:${lavalink.address().port}`,
      LAVALINK_PASSWORD: 'lava-pass',
      SECRET: 'serve-test',
      ...settings,
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  page.stdout.setEncoding('utf8');
  await once(page.stdout, 'data');
  return { page, port };
}

async function stop(page) {
  if (page.exitCode !== null || page.signalCode !== null) return;
  page.kill('SIGKILL');
  await once(page, 'exit');
}

/**
 * A request as a browser sends it, read as it comes off the wire: the body is
 * not decompressed, and the path is sent as written (no "..", no escape undone).
 */
function ask(port, path, headers = {}, method = 'GET', body = undefined) {
  return new Promise((done, fail) => {
    const req = request({ host: '127.0.0.1', port, path, method, headers }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => done({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', fail);
    req.end(body);
  });
}

/** The body of an answer, decompressed as its Content-Encoding says. */
function decoded({ headers, body }) {
  if (headers['content-encoding'] === 'br') return brotliDecompressSync(body);
  if (headers['content-encoding'] === 'gzip') return gunzipSync(body);
  assert.equal(headers['content-encoding'], undefined);
  return body;
}

const BROWSER = { 'accept-encoding': 'gzip, deflate, br, zstd' };
let port;
let page;
let cookie;
let stream;
// The answers below come from one browser, which has the page open.
const api = (path, headers = {}, method = 'GET', body = undefined) =>
  ask(port, path, { ...headers, cookie, ...(body && { 'content-type': 'application/json' }) }, method, body && JSON.stringify(body));

before(async () => {
  lavalink.listen(0, '127.0.0.1');
  await once(lavalink, 'listening');
  ({ page, port } = await start({ NODE_ENV: 'production' }));
  cookie = (await ask(port, '/api/queue')).headers['set-cookie'][0].split(';')[0];
  assert.equal((await api('/api/queue', {}, 'POST', { add: TRACK })).status, 200);
  for (let i = 0; i < 200 && !stream; i += 1) {
    stream = JSON.parse((await api('/api/queue')).body).playing?.stream;
    if (!stream) await sleep(50);
  }
  assert.ok(stream, 'the track never started');
});

after(async () => {
  await stop(page);
  lavalink.close();
});

/** Waits for the Brotli copy of every file: they are made in the background after the start. */
async function compressedCopies() {
  for (const file of files.filter(compressible)) {
    const deadline = Date.now() + 60_000;
    while ((await ask(port, file.path, { 'accept-encoding': 'br' }, 'HEAD')).headers['content-encoding'] !== 'br') {
      assert.ok(Date.now() < deadline, `${file.path} never came in Brotli`);
      await sleep(50);
    }
  }
}

test('every file of the page comes back identical, in Brotli, in gzip or as it is', { timeout: 120_000 }, async () => {
  await compressedCopies();
  for (const file of files) {
    const tags = new Set();
    for (const [accept, coding] of [[BROWSER['accept-encoding'], 'br'], ['deflate, gzip', 'gzip'], ['', undefined]]) {
      const res = await ask(port, file.path, { 'accept-encoding': accept });
      const what = `${file.path} (${accept || 'nothing'})`;
      assert.equal(res.status, 200, what);
      assert.equal(res.headers['content-encoding'], compressible(file) ? coding : undefined, what);
      assert.equal(Number(res.headers['content-length']), res.body.length, what);
      assert.deepEqual(decoded(res), file.bytes, what);
      if (res.headers['content-encoding']) assert.ok(res.body.length < file.bytes.length, what);
      assert.equal(res.headers['cache-control'], 'no-cache', what);
      assert.equal(res.headers.vary, compressible(file) ? 'accept-encoding' : undefined, what);
      assert.match(res.headers.etag, /^"[\w-]{22}(-br|-gzip)?"$/, what);
      tags.add(res.headers.etag);
    }
    // Different bytes, different tags.
    assert.equal(tags.size, compressible(file) ? 3 : 1, file.path);
  }

  const home = await ask(port, '/', BROWSER);
  assert.equal(home.headers['content-type'], 'text/html; charset=utf-8');
  assert.deepEqual(decoded(home), readFileSync(join(publicDir, 'index.html')));
  assert.equal((await ask(port, '/manifest.webmanifest')).headers['content-type'], 'application/manifest+json');
  assert.equal((await ask(port, '/icons/icon-192.png', BROWSER)).headers['content-type'], 'image/png');
  assert.match((await ask(port, '/sw.js', BROWSER)).headers['content-type'], /^text\/javascript/);
  // The heaviest file of the page: about a sixth of it goes over the wire.
  const scenery = await ask(port, '/scenery.css', BROWSER);
  assert.ok(scenery.body.length < readFileSync(join(publicDir, 'scenery.css')).length / 3);
});

test('a browser that has a file gets a 304 without a body, and HEAD says what GET sends', { timeout: 120_000 }, async () => {
  await compressedCopies();
  const first = await ask(port, '/app.js', BROWSER);
  const { etag } = first.headers;
  assert.match(etag, /-br"$/);
  for (const known of [etag, `W/${etag}`, `"older", ${etag}`, '*']) {
    for (const method of ['GET', 'HEAD']) {
      const again = await ask(port, '/app.js', { ...BROWSER, 'if-none-match': known }, method);
      assert.equal(again.status, 304, known);
      assert.equal(again.body.length, 0);
      assert.equal(again.headers.etag, etag);
      assert.equal(again.headers.vary, 'accept-encoding');
      assert.equal(again.headers['cache-control'], 'no-cache');
    }
  }
  // Another version of the file, or the same in another encoding: all of it again.
  assert.equal((await ask(port, '/app.js', { ...BROWSER, 'if-none-match': '"older"' })).status, 200);
  const gzipped = await ask(port, '/app.js', { 'accept-encoding': 'gzip', 'if-none-match': etag });
  assert.equal(gzipped.status, 200);
  assert.equal(gzipped.headers['content-encoding'], 'gzip');
  assert.deepEqual(decoded(gzipped), decoded(first));

  const head = await ask(port, '/app.js', BROWSER, 'HEAD');
  assert.equal(head.status, 200);
  assert.equal(head.body.length, 0);
  for (const name of ['content-type', 'content-encoding', 'content-length', 'etag', 'vary', 'cache-control']) {
    assert.equal(head.headers[name], first.headers[name], name);
  }
  // A picture is revalidated the same way.
  const icon = await ask(port, '/icons/icon-192.png', BROWSER);
  assert.equal((await ask(port, '/icons/icon-192.png', { ...BROWSER, 'if-none-match': icon.headers.etag })).status, 304);
  // As before, these files are not served in parts: a range gets the whole file.
  const ranged = await ask(port, '/app.js', { ...BROWSER, range: 'bytes=0-9' });
  assert.equal(ranged.status, 200);
  assert.deepEqual(ranged.body, first.body);
  assert.equal((await ask(port, '/app.js', {}, 'POST')).status, 405);
});

test('nothing outside public/ is served', async () => {
  const outside = [
    '/..%2Fpackage.json',
    '/%2e%2e/package.json',
    '/%2E%2E%2Flocal-server.js',
    '/icons/..%2F..%2Fpackage.json',
    '/../package.json',
    '/package.json',
    '/%E0%A4%A',
    '/index.html%00',
    '/icons',
    '/icons/',
    '/nope.js',
  ];
  for (const path of outside) assert.equal((await ask(port, path, BROWSER)).status, 404, path);
});

test('the JSON of the API goes out compressed when it is worth it', async () => {
  const cases = [
    [BROWSER['accept-encoding'], 'br'],
    ['gzip, deflate', 'gzip'],
    ['br;q=0, gzip', 'gzip'],
    ['', undefined],
    ['gzip;q=0, br;q=0', undefined],
  ];
  for (const [accept, coding] of cases) {
    const res = await api('/api/queue', { 'accept-encoding': accept });
    assert.equal(res.status, 200);
    assert.equal(res.headers['content-encoding'], coding, accept);
    assert.equal(res.headers.vary, 'accept-encoding');
    assert.equal(res.headers['cache-control'], 'no-store');
    assert.equal(res.headers['content-type'], 'application/json; charset=utf-8');
    if (coding) assert.equal(Number(res.headers['content-length']), res.body.length);
    const json = decoded(res);
    assert.ok(json.length > 1024);
    if (coding) assert.ok(res.body.length < json.length, accept);
    assert.equal(JSON.parse(json).playing.uri, TRACK);
  }
  // A small answer goes as it is.
  const small = await api('/api/stream', BROWSER);
  assert.equal(small.status, 403);
  assert.equal(small.headers['content-encoding'], undefined);
  assert.equal(small.headers.vary, undefined);
  assert.equal(JSON.parse(small.body).error, 'forbidden');
});

test('the stream of events is never compressed, and goes out line by line', async () => {
  const req = request({ host: '127.0.0.1', port, path: '/api/events', headers: { ...BROWSER, cookie } });
  req.end();
  const [res] = await once(req, 'response');
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['content-type'], 'text/event-stream; charset=utf-8');
  assert.equal(res.headers['content-encoding'], undefined);
  res.setEncoding('utf8');
  const [opening] = await once(res, 'data');
  assert.match(opening, /^retry: \d+\n: open\n\n$/);
  // Something happens: its line arrives at once, while the stream stays open.
  assert.equal((await api('/api/queue', {}, 'POST', { react: '🔥' })).status, 200);
  const [news] = await once(res, 'data');
  assert.equal(news, 'data: change\n\n');
  req.destroy();
});

test('the sound goes out whole or in part, never compressed, even to a listener who lingers', async () => {
  const whole = await ask(port, stream, BROWSER);
  assert.equal(whole.status, 200);
  assert.equal(whole.headers['content-type'], 'audio/mp4');
  assert.equal(whole.headers['content-encoding'], undefined);
  assert.equal(whole.headers['accept-ranges'], 'bytes');
  assert.equal(whole.headers['content-length'], String(SOUND.length));
  assert.ok(whole.body.equals(SOUND));

  const size = SOUND.length;
  for (const [range, first, last] of [['bytes=10-19', 10, 19], ['bytes=1000-', 1000, size - 1], ['bytes=-5', size - 5, size - 1], ['bytes=40-99999999', 40, size - 1]]) {
    const part = await ask(port, stream, { ...BROWSER, range });
    assert.equal(part.status, 206, range);
    assert.equal(part.headers['content-range'], `bytes ${first}-${last}/${size}`, range);
    assert.equal(part.headers['content-length'], String(last - first + 1), range);
    assert.ok(part.body.equals(SOUND.subarray(first, last + 1)), range);
  }
  const outside = await ask(port, stream, { range: `bytes=${size}-` });
  assert.equal(outside.status, 416);
  assert.equal(outside.headers['content-range'], `bytes */${size}`);
  // As before, only GET.
  assert.equal((await ask(port, stream, {}, 'HEAD')).status, 405);

  // A listener goes away in the middle: the next ones are served as usual.
  for (let i = 0; i < 5; i += 1) {
    const req = request({ host: '127.0.0.1', port, path: stream });
    req.end();
    const [res] = await once(req, 'response');
    await once(res, 'data');
    req.destroy();
  }
  assert.ok((await ask(port, stream)).body.equals(SOUND));

  // A listener stops reading; meanwhile the track is skipped and its sound let go.
  const req = request({ host: '127.0.0.1', port, path: stream });
  req.end();
  const [res] = await once(req, 'response');
  const chunks = [(await once(res, 'data'))[0]];
  res.pause();
  assert.equal((await api('/api/queue', {}, 'POST', { skip: TRACK })).status, 200);
  assert.equal(JSON.parse((await api('/api/queue')).body).playing, null);
  assert.equal((await ask(port, stream)).status, 404);
  res.on('data', (chunk) => chunks.push(chunk));
  res.resume();
  await once(res, 'end');
  assert.ok(Buffer.concat(chunks).equals(SOUND));
});

test('on your computer, the files are read at each request and go as they are, with the same tags', async (t) => {
  const local = await start({});
  t.after(() => stop(local.page));
  const res = await ask(local.port, '/scenery.css', BROWSER);
  assert.equal(res.status, 200);
  assert.equal(res.headers['content-encoding'], undefined);
  assert.deepEqual(res.body, readFileSync(join(publicDir, 'scenery.css')));
  assert.equal(res.headers.vary, 'accept-encoding');
  assert.match(res.headers.etag, /^"[\w-]{22}"$/);
  // The tag is the one production gives the file as it is.
  assert.equal(res.headers.etag, (await ask(port, '/scenery.css')).headers.etag);
  const again = await ask(local.port, '/scenery.css', { ...BROWSER, 'if-none-match': res.headers.etag });
  assert.equal(again.status, 304);
  assert.equal(again.body.length, 0);
  assert.equal((await ask(local.port, '/..%2Fpackage.json')).status, 404);
  // The JSON of an empty room is under 1 KB: it goes as it is.
  const quiet = await ask(local.port, '/api/queue', BROWSER);
  assert.equal(quiet.status, 200);
  assert.ok(quiet.body.length < 1024);
  assert.equal(quiet.headers['content-encoding'], undefined);
  assert.equal(JSON.parse(quiet.body).playing, null);
});
