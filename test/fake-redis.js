// A Redis for the tests, with no dependency: a node:net server that speaks
// enough RESP2 for the store (AUTH, SELECT, PING, GET, SET, DEL, RPUSH, LTRIM,
// LRANGE), with switches to make it misbehave: drop the connections, stop and
// start again on the same port, answer slowly or not at all, cut its replies
// in odd pieces, refuse writes. What it holds survives a stop, as a Redis
// that writes to disk does.

import { once } from 'node:events';
import { createServer } from 'node:net';

const reply = {
  ok: () => '+OK\r\n',
  error: (text) => `-${text}\r\n`,
  integer: (n) => `:${n}\r\n`,
  bulk: (text) => (text === null ? '$-1\r\n' : `$${Buffer.byteLength(text)}\r\n${text}\r\n`),
  array: (items) => `*${items.length}\r\n${items.map(reply.bulk).join('')}`,
};

/** Reads the commands a client sent (arrays of bulk strings) from `buffer`: { commands, rest }. */
function readCommands(buffer) {
  const commands = [];
  let at = 0;
  for (;;) {
    const start = at;
    const line = (from) => {
      const end = buffer.indexOf('\r\n', from);
      return end < 0 ? null : { text: buffer.toString('latin1', from, end), next: end + 2 };
    };
    const head = line(at);
    if (!head || head.text[0] !== '*') return { commands, rest: buffer.subarray(start) };
    const args = [];
    let next = head.next;
    for (let i = 0; i < Number(head.text.slice(1)); i += 1) {
      const size = line(next);
      if (!size) return { commands, rest: buffer.subarray(start) };
      const length = Number(size.text.slice(1));
      if (buffer.length < size.next + length + 2) return { commands, rest: buffer.subarray(start) };
      args.push(buffer.toString('utf8', size.next, size.next + length));
      next = size.next + length + 2;
    }
    commands.push(args);
    at = next;
  }
}

/** Where `start` and `stop` fall in a list of `length`, as LRANGE and LTRIM read them. */
function span(length, start, stop) {
  const from = Math.max(0, start < 0 ? length + start : start);
  const to = Math.min(length - 1, stop < 0 ? length + stop : stop);
  return [from, to];
}

/**
 * Starts the fake on a free port. `password` (and `user`) make it ask for
 * AUTH. Returns its controls: `port`, `data` (db -> Map of keys), `seen`
 * (every command run, as [name, key]), `set({ delayMs, pieces, hang,
 * refuseWrites })`, `drop()`, `stop()`, `start()`, `close()`.
 */
export async function fakeRedis({ password = null, user = 'default' } = {}) {
  const dbs = new Map();
  const seen = [];
  const sockets = new Set();
  const knobs = { delayMs: 0, pieces: null, hang: false, refuseWrites: null };

  const db = (n) => {
    if (!dbs.has(n)) dbs.set(n, new Map());
    return dbs.get(n);
  };

  function run(session, [name, ...args]) {
    const command = name.toUpperCase();
    if (command === 'AUTH') {
      const [who, secret] = args.length === 2 ? args : ['default', args[0]];
      if (!password) return reply.error('ERR AUTH <password> called without any password configured for the default user.');
      if (who !== user || secret !== password) return reply.error('WRONGPASS invalid username-password pair or user is disabled.');
      session.authed = true;
      return reply.ok();
    }
    if (password && !session.authed) return reply.error('NOAUTH Authentication required.');
    seen.push([command, args[0]]);
    const keys = db(session.db);
    const list = (key) => {
      const value = keys.get(key);
      return Array.isArray(value) ? value : value === undefined ? null : false;
    };
    if (knobs.refuseWrites && ['SET', 'DEL', 'RPUSH', 'LTRIM'].includes(command)) return reply.error(knobs.refuseWrites);
    switch (command) {
      case 'PING':
        return '+PONG\r\n';
      case 'SELECT':
        session.db = Number(args[0]);
        return reply.ok();
      case 'GET': {
        const value = keys.get(args[0]);
        if (Array.isArray(value)) return reply.error('WRONGTYPE Operation against a key holding the wrong kind of value');
        return reply.bulk(value ?? null);
      }
      case 'SET':
        keys.set(args[0], args[1]);
        return reply.ok();
      case 'DEL':
        return reply.integer(args.filter((key) => keys.delete(key)).length);
      case 'RPUSH': {
        const items = list(args[0]);
        if (items === false) return reply.error('WRONGTYPE Operation against a key holding the wrong kind of value');
        const next = [...(items ?? []), ...args.slice(1)];
        keys.set(args[0], next);
        return reply.integer(next.length);
      }
      case 'LTRIM': {
        const items = list(args[0]) || [];
        const [from, to] = span(items.length, Number(args[1]), Number(args[2]));
        if (from > to) keys.delete(args[0]);
        else keys.set(args[0], items.slice(from, to + 1));
        return reply.ok();
      }
      case 'LRANGE': {
        const items = list(args[0]) || [];
        const [from, to] = span(items.length, Number(args[1]), Number(args[2]));
        return reply.array(from > to ? [] : items.slice(from, to + 1));
      }
      default:
        return reply.error(`ERR unknown command '${name}'`);
    }
  }

  /** Writes `text` to the client, in odd pieces when asked to, each a moment after the one before. */
  async function answer(socket, text) {
    if (knobs.delayMs) await new Promise((done) => setTimeout(done, knobs.delayMs));
    const bytes = Buffer.from(text);
    if (!knobs.pieces) {
      if (!socket.destroyed) socket.write(bytes);
      return;
    }
    let at = 0;
    for (let i = 0; at < bytes.length; i += 1) {
      const size = knobs.pieces[i % knobs.pieces.length];
      if (socket.destroyed) return;
      socket.write(bytes.subarray(at, at + size));
      at += size;
      await new Promise((done) => setTimeout(done, 1));
    }
  }

  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => {});
    const session = { authed: false, db: 0 };
    let pending = Buffer.alloc(0);
    // One reply after the other, in order, whatever the delays.
    let line = Promise.resolve();
    socket.on('data', (chunk) => {
      const { commands, rest } = readCommands(Buffer.concat([pending, chunk]));
      pending = rest;
      if (knobs.hang || !commands.length) return;
      const text = commands.map((command) => run(session, command)).join('');
      line = line.then(() => answer(socket, text));
    });
  });

  async function listen(port = 0) {
    server.listen(port, '127.0.0.1');
    await once(server, 'listening');
    return server.address().port;
  }

  const port = await listen();
  return {
    port,
    settings: { host: '127.0.0.1', port, user: '', password: password ?? '', db: 0, tls: false },
    data: db(0),
    db,
    seen,
    /** How many times `command` ran on `key`. */
    count: (command, key) => seen.filter(([name, on]) => name === command && (key === undefined || on === key)).length,
    set(changes) {
      Object.assign(knobs, changes);
    },
    /** Cuts every connection, as a Redis that restarts does. */
    drop() {
      for (const socket of sockets) socket.destroy();
    },
    /** Stops answering: connections are cut and refused. */
    async stop() {
      for (const socket of sockets) socket.destroy();
      server.close();
      await once(server, 'close');
    },
    /** Answers again, on the same port, with what it held. */
    async start() {
      await listen(port);
    },
    async close() {
      for (const socket of sockets) socket.destroy();
      if (server.listening) {
        server.close();
        await once(server, 'close');
      }
    },
  };
}
