// The Redis client (lib/redis.js), its settings (lib/config.js) and the door
// the store opens for what comes next (lib/store.js), against a fake Redis
// that lives in the test (test/fake-redis.js): no Redis to install.

import assert from 'node:assert/strict';
import { after, test } from 'node:test';

import { redisSettings } from '../lib/config.js';
import { encode, readReply, RedisClient, RedisError } from '../lib/redis.js';
import { getJson, pushCapped, range, ready, setJson, startStore, status, stopStore } from '../lib/store.js';
import { fakeRedis } from './fake-redis.js';

after(stopStore);

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

/** Waits until `check()` is true, a few seconds at most. */
async function until(check, ms = 5000) {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('Waited too long');
    await wait(10);
  }
}

/** A client of `redis`, with what it says about its connection in `said`. */
function clientOf(redis, settings = {}, options = {}) {
  const said = [];
  const client = new RedisClient(
    { ...redis.settings, ...settings },
    { commandTimeoutMs: 300, connectTimeoutMs: 300, onUp: () => said.push('up'), onDown: (reason) => said.push(`down: ${reason}`), ...options },
  );
  client.start();
  return { client, said };
}

// --- Reading replies --------------------------------------------------------------

test('every kind of reply is read, and one cut anywhere waits for the rest', () => {
  const wire =
    '+OK\r\n' +
    '-ERR wrong\r\n' +
    ':42\r\n' +
    // Four bytes: the é takes two.
    '$4\r\nhé!\r\n' +
    '$-1\r\n' +
    '*-1\r\n' +
    '*3\r\n$1\r\na\r\n:7\r\n*1\r\n$0\r\n\r\n' +
    '$12\r\nline\r\nbreak!\r\n';
  const bytes = Buffer.from(wire);
  const all = [];
  for (let at = 0; at < bytes.length; ) {
    const reply = readReply(bytes, at);
    assert.notEqual(reply.end, undefined);
    all.push(reply.value);
    at = reply.end;
  }
  assert.deepEqual(all.slice(0, 1), ['OK']);
  assert.ok(all[1] instanceof RedisError);
  assert.equal(all[1].code, 'reply');
  assert.equal(all[1].message, 'ERR wrong');
  assert.deepEqual(all.slice(2), [42, 'hé!', null, null, ['a', 7, ['']], 'line\r\nbreak!']);

  // Cut at every byte: the part before never passes for a whole reply.
  const array = Buffer.from('*2\r\n$3\r\nabc\r\n$4\r\nwxyz\r\n');
  for (let cut = 0; cut < array.length; cut += 1) {
    const part = readReply(array.subarray(0, cut));
    assert.equal(part.end, undefined, `cut at ${cut}`);
    assert.ok(part.need > cut);
  }
  // A long bulk string says how much it needs, so it is read once.
  assert.equal(readReply(Buffer.from('$100000\r\nabc')).need, 100_000 + 11);
  assert.throws(() => readReply(Buffer.from('?what\r\n')), { code: 'protocol' });
});

test('a command goes as an array of bulk strings, counted in bytes', () => {
  assert.equal(encode(['SET', 'clé', 'é']), '*3\r\n$3\r\nSET\r\n$4\r\nclé\r\n$2\r\né\r\n');
  assert.equal(encode(['LTRIM', 'k', -5, -1]), '*4\r\n$5\r\nLTRIM\r\n$1\r\nk\r\n$2\r\n-5\r\n$2\r\n-1\r\n');
});

// --- Settings -----------------------------------------------------------------------

test('Redis is set by one address, or by its parts, and not at all by default', () => {
  assert.equal(redisSettings({}), null);
  assert.equal(redisSettings({ REDIS_URL: ' ', REDIS_PASSWORD: 'p' }), null);
  // The address a managed Redis gives: a password and no user.
  assert.deepEqual(redisSettings({ REDIS_URL: 'redis://:s%C3%A9same%40%3A@cache.internal:6380' }), {
    host: 'cache.internal', port: 6380, user: '', password: 'sésame@:', db: 0, tls: false,
  });
  assert.deepEqual(redisSettings({ REDIS_URL: 'rediss://app:pw@[::1]/3' }), {
    host: '::1', port: 6379, user: 'app', password: 'pw', db: 3, tls: true,
  });
  // A host's reference gives host:port alone; the password stays in a variable of its own.
  assert.deepEqual(redisSettings({ REDIS_URL: 'cache.internal:6379', REDIS_PASSWORD: 'secret' }), {
    host: 'cache.internal', port: 6379, user: '', password: 'secret', db: 0, tls: false,
  });
  assert.deepEqual(
    redisSettings({ REDIS_HOST: 'cache.internal', REDIS_PORT: '6390', REDIS_USER: 'app', REDIS_PASSWORD: ' pw ', REDIS_DB: '2' }),
    { host: 'cache.internal', port: 6390, user: 'app', password: 'pw', db: 2, tls: false },
  );
  // A part given apart replaces that part of the address.
  assert.equal(redisSettings({ REDIS_URL: 'redis://:old@h:1', REDIS_PASSWORD: 'new' }).password, 'new');

  for (const env of [
    { REDIS_URL: 'http://:hunter2@h:6379' },
    { REDIS_URL: 'redis://:hunter2@h:99999' },
    { REDIS_URL: 'redis://:hunter2@h:6379/zero' },
    { REDIS_URL: 'redis://:hunter2%@h:6379' },
    { REDIS_HOST: 'h', REDIS_PORT: 'six', REDIS_PASSWORD: 'hunter2' },
  ]) {
    assert.throws(() => redisSettings(env), (err) => !err.message.includes('hunter2'), JSON.stringify(env));
  }
});

// --- The client -------------------------------------------------------------------

test('the client logs in, sends commands without waiting, and reads replies cut in odd pieces', async (t) => {
  const redis = await fakeRedis({ password: 'pw' });
  t.after(() => redis.close());
  const { client, said } = clientOf(redis);
  t.after(() => client.close());
  await until(() => client.ready);
  assert.deepEqual(said, ['up']);

  redis.set({ pieces: [1, 2, 3, 5, 7, 64] });
  const long = 'é'.repeat(300);
  const replies = await client.send(['SET', 'a', long], ['GET', 'a'], ['GET', 'none'], ['RPUSH', 'l', 'x', 'y'], ['LRANGE', 'l', 0, -1], ['NOPE']);
  assert.deepEqual(replies.slice(0, 5), ['OK', long, null, 2, ['x', 'y']]);
  // A reply of a few megabytes comes in many pieces of the network's own size.
  redis.set({ pieces: null });
  const huge = 'x'.repeat(3_000_000);
  assert.deepEqual(await client.send(['SET', 'h', huge], ['GET', 'h'], ['PING']), ['OK', huge, 'PONG']);
  assert.ok(replies[5] instanceof RedisError);
  await assert.rejects(client.call('NOPE'), { code: 'reply' });
  assert.equal(await client.call('PING'), 'PONG');
});

test('the client gives a user with the password, and picks its database', async (t) => {
  const redis = await fakeRedis({ password: 'pw', user: 'app' });
  t.after(() => redis.close());
  const { client } = clientOf(redis, { user: 'app', db: 4 });
  t.after(() => client.close());
  await until(() => client.ready);
  await client.call('SET', 'k', 'v');
  assert.equal(redis.db(4).get('k'), 'v');
  assert.equal(redis.data.get('k'), undefined);
});

test('a wrong password says why, never the password, and is tried again later', async (t) => {
  const redis = await fakeRedis({ password: 'right' });
  t.after(() => redis.close());
  const { client, said } = clientOf(redis, { password: 'wrong-hunter2' });
  t.after(() => client.close());
  await until(() => said.length > 0);
  assert.equal(client.ready, false);
  assert.match(said[0], /^down: WRONGPASS/);
  assert.doesNotMatch(said.join(), /hunter2/);
  await assert.rejects(client.call('PING'), { code: 'unavailable' });
  // It keeps trying, and says nothing more while that does not change.
  await wait(700);
  assert.equal(said.length, 1);
});

test('a command that gets no answer in time fails, and the connection is made again', async (t) => {
  const redis = await fakeRedis();
  t.after(() => redis.close());
  const { client, said } = clientOf(redis);
  t.after(() => client.close());
  await until(() => client.ready);

  redis.set({ hang: true });
  const begun = Date.now();
  await assert.rejects(client.send(['SET', 'k', '1'], ['GET', 'k']), { code: 'timeout' });
  assert.ok(Date.now() - begun < 1000);
  assert.equal(client.ready, false);
  // Meanwhile nothing waits: a command fails at once.
  const quick = Date.now();
  await assert.rejects(client.call('PING'), { code: 'unavailable' });
  assert.ok(Date.now() - quick < 50);

  redis.set({ hang: false });
  await until(() => client.ready);
  assert.equal(await client.call('PING'), 'PONG');
  assert.deepEqual(said, ['up', 'down: pas de réponse à temps', 'up']);
});

test('a slow Redis that still answers within the deadline is waited for', async (t) => {
  const redis = await fakeRedis();
  t.after(() => redis.close());
  const { client } = clientOf(redis);
  t.after(() => client.close());
  await until(() => client.ready);
  redis.set({ delayMs: 100 });
  assert.deepEqual(await Promise.all([client.call('SET', 'a', '1'), client.call('GET', 'a')]), ['OK', '1']);
});

test('a lost connection fails what waits, and comes back on its own', async (t) => {
  const redis = await fakeRedis();
  t.after(() => redis.close());
  const { client, said } = clientOf(redis);
  t.after(() => client.close());
  await until(() => client.ready);

  redis.set({ delayMs: 200 });
  const waiting = client.call('GET', 'k');
  await wait(50);
  await redis.stop();
  await assert.rejects(waiting, { code: 'closed' });
  await until(() => said.length === 2);
  assert.match(said[1], /^down: (ECONNRESET|connexion fermée)$/);
  await wait(400);
  // Refused while it is stopped: said once.
  assert.equal(said.length, 2);

  redis.set({ delayMs: 0 });
  await redis.start();
  await until(() => client.ready, 8000);
  assert.equal(await client.call('PING'), 'PONG');
  assert.deepEqual(said.slice(2), ['up']);
});

// --- The door for what comes next ------------------------------------------------------

test('without Redis, the door says it is closed at once', async () => {
  assert.equal(await startStore({}, { settings: null }), false);
  assert.deepEqual(status(), { state: 'off', since: null, reason: null, writes: 0 });
  assert.equal(ready(), false);
  await assert.rejects(getJson('sr:x'), { code: 'unavailable' });
  await assert.rejects(setJson('sr:x', 1), { code: 'unavailable' });
  await assert.rejects(pushCapped('sr:x', 1, 5), { code: 'unavailable' });
  await assert.rejects(range('sr:x'), { code: 'unavailable' });
});

test('the door keeps JSON values and capped lists for what comes next', async (t) => {
  const redis = await fakeRedis({ password: 'pw' });
  t.after(() => redis.close());
  const lines = [];
  assert.equal(await startStore({}, { settings: redis.settings, log: (line) => lines.push(line) }), true);
  t.after(stopStore);
  assert.equal(ready(), true);
  assert.equal(status().state, 'active');

  assert.equal(await getJson('sr:codes'), null);
  await setJson('sr:codes', { alice: { hash: 'abc', at: 1 } });
  assert.deepEqual(await getJson('sr:codes'), { alice: { hash: 'abc', at: 1 } });
  for (let i = 1; i <= 7; i += 1) assert.equal(await pushCapped('sr:history', { i }, 5), Math.min(i, 5));
  assert.deepEqual(await range('sr:history'), [3, 4, 5, 6, 7].map((i) => ({ i })));
  assert.deepEqual(await range('sr:history', -2, -1), [{ i: 6 }, { i: 7 }]);
  assert.deepEqual(await range('sr:nothing'), []);
  await assert.rejects(pushCapped('sr:history', 1, 0), RangeError);

  // A key of the wrong kind is Redis's refusal, not a crash.
  await assert.rejects(getJson('sr:history'), { code: 'reply' });
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^Sauvegarde active : rien à reprendre/);
  assert.doesNotMatch(lines.join(), /pw/);
});
