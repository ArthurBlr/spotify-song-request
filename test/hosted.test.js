import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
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
      SPOTIFY_CLIENT_ID: 'client-id',
      SPOTIFY_CLIENT_SECRET: 'client-secret',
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

test('at a host, linking the Spotify account goes through the public address', async (t) => {
  const { page, said, origin } = await start({ PUBLIC_URL: SITE });
  t.after(() => stop(page));
  assert.match(said, new RegExp(`${SITE}/api/login`));

  // Asked under another name, and with forwarded headers of the visitor's own:
  // neither decides where Spotify sends the owner back.
  const response = await fetch(`${origin.replace('127.0.0.1', 'localhost')}/api/login`, {
    redirect: 'manual',
    headers: { 'x-forwarded-host': 'elsewhere.example', 'x-forwarded-proto': 'http' },
  });
  assert.equal(response.status, 302);
  const consent = new URL(response.headers.get('location'));
  assert.equal(consent.host, 'accounts.spotify.com');
  assert.equal(consent.searchParams.get('redirect_uri'), `${SITE}/api/callback`);
  assert.match(response.headers.get('set-cookie'), /; Secure/);
});

test('on your computer, the Spotify login is redirected to the loopback address', async (t) => {
  const { page, origin } = await start({ HOST: '127.0.0.1' });
  t.after(() => stop(page));

  const response = await fetch(`${origin.replace('127.0.0.1', 'localhost')}/api/login`, { redirect: 'manual' });
  assert.equal(response.status, 302);
  assert.equal(response.headers.get('location'), `${origin}/api/login`);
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
