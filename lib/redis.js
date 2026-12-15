// @ts-check
// A small Redis client for the store (lib/store.js), with no dependency. It
// speaks RESP2 over one connection, from node:net, or from node:tls when the
// address asks for it (rediss://). Commands go out without waiting for the
// replies of those before them (pipelining), and the replies come back in the
// same order. Each command has a deadline: one that passes closes the
// connection, so a late reply never answers the wrong command.
//
// A lost connection opens again on its own, a little later at each failure.
// Meanwhile commands fail at once: nobody waits for Redis.

import { connect as connectTcp, isIP } from 'node:net';

// How long to wait before connecting again, after each failure in a row.
const BACKOFF_MS = [250, 500, 1000, 2000, 5000];

/**
 * What went wrong with Redis. `code` is 'unavailable' when there is no
 * connection, 'timeout' when a command or a connection took too long,
 * 'closed' when the connection went while a command waited, 'reply' when
 * Redis answered with an error, and 'protocol' when its answer made no sense.
 */
export class RedisError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'RedisError';
    this.code = code;
  }
}

/** A command as Redis reads it: an array of bulk strings. */
export function encode(args) {
  let out = `*${args.length}\r\n`;
  for (const arg of args) {
    const text = String(arg);
    out += `$${Buffer.byteLength(text)}\r\n${text}\r\n`;
  }
  return out;
}

/**
 * Reads the reply that starts at `start` in `buffer`: { value, end }, `end`
 * being where the next one starts; or { need } when the buffer does not hold
 * all of it yet, `need` being the length it must at least reach. An error
 * reply is a RedisError value, not thrown. Strings are read as UTF-8, a nil
 * reply is null. Throws on what is not RESP2.
 */
export function readReply(buffer, start = 0) {
  const lineEnd = buffer.indexOf('\r\n', start);
  if (lineEnd < 0) return { need: buffer.length + 1 };
  const line = buffer.toString('utf8', start + 1, lineEnd);
  const next = lineEnd + 2;
  switch (buffer[start]) {
    case 0x2b: // +
      return { value: line, end: next };
    case 0x2d: // -
      return { value: new RedisError(line, 'reply'), end: next };
    case 0x3a: // :
      return { value: Number(line), end: next };
    case 0x24: {
      // $
      const length = Number(line);
      if (!Number.isInteger(length)) throw new RedisError('Bad bulk length', 'protocol');
      if (length < 0) return { value: null, end: next };
      if (buffer.length < next + length + 2) return { need: next + length + 2 };
      return { value: buffer.toString('utf8', next, next + length), end: next + length + 2 };
    }
    case 0x2a: {
      // *
      const count = Number(line);
      if (!Number.isInteger(count)) throw new RedisError('Bad array length', 'protocol');
      if (count < 0) return { value: null, end: next };
      const items = [];
      let at = next;
      for (let i = 0; i < count; i += 1) {
        const item = readReply(buffer, at);
        if (item.end === undefined) return item;
        items.push(item.value);
        at = item.end;
      }
      return { value: items, end: at };
    }
    default:
      throw new RedisError('Not a RESP2 reply', 'protocol');
  }
}

/** Why a connection failed, for the log: never the address, and so never a password. */
function why(err) {
  if (!err) return 'connexion fermée';
  if (err.code === 'reply') return err.message;
  if (err.code === 'timeout') return 'pas de réponse à temps';
  if (typeof err.code === 'string' && /^E[A-Z]+$/.test(err.code)) return err.code;
  return 'connexion fermée';
}

/**
 * One connection to Redis, `settings` being { host, port, user, password,
 * db, tls } as lib/config.js reads them. `onUp()` is called once it is
 * connected and logged in, `onDown(reason)` once it is lost or cannot be
 * made: each only when that changes. Call `start()` to connect.
 */
export class RedisClient {
  #settings;
  #connectTimeoutMs;
  #commandTimeoutMs;
  #onUp;
  #onDown;
  /** @type {import('node:net').Socket | null} */
  #socket = null;
  #ready = false;
  #closed = true;
  /** @type {(Error & { code?: string }) | null} */
  #lastError = null;
  /** @type {{ resolve: (value: any) => void, reject: (reason: any) => void, timer: NodeJS.Timeout }[]} */
  #waiting = []; // the commands sent, in order: { resolve, reject, timer }
  /** @type {Buffer[]} */
  #chunks = []; // what came and is not a whole reply yet
  #size = 0;
  #need = 0;
  #failures = 0;
  /** @type {NodeJS.Timeout | null} */
  #retry = null;
  /** @type {boolean | null} */
  #up = null; // what onUp or onDown last said

  /**
   * @param {{ host: string, port: number, tls?: boolean, [more: string]: any }} settings
   * @param {{ connectTimeoutMs?: number, commandTimeoutMs?: number, onUp?: () => void, onDown?: (reason: string) => void }} [options]
   */
  constructor(settings, { connectTimeoutMs = 2000, commandTimeoutMs = 2000, onUp = () => {}, onDown = () => {} } = {}) {
    this.#settings = settings;
    this.#connectTimeoutMs = connectTimeoutMs;
    this.#commandTimeoutMs = commandTimeoutMs;
    this.#onUp = onUp;
    this.#onDown = onDown;
  }

  /** Whether commands can go: connected, and logged in. */
  get ready() {
    return this.#ready;
  }

  /** Connects, and keeps connecting again after each loss, until `close()`. */
  start() {
    if (!this.#closed) return;
    this.#closed = false;
    void this.#connect();
  }

  /** Closes the connection for good: the commands that wait fail. */
  close() {
    this.#closed = true;
    clearTimeout(this.#retry);
    this.#socket?.destroy();
  }

  /**
   * Sends commands, each an array like ['SET', key, value], at once: a
   * promise of their replies, in order. A reply Redis gives as an error is a
   * RedisError in that array. Rejects with a RedisError when there is no
   * connection ('unavailable', at once), or when it went before all the
   * replies came ('closed', 'timeout').
   */
  send(...commands) {
    if (!this.#ready) return Promise.reject(new RedisError('Redis is not connected', 'unavailable'));
    return this.#write(commands);
  }

  /** Sends one command: a promise of its reply, rejected on an error reply too. */
  async call(...args) {
    const [reply] = await this.send(args);
    if (reply instanceof RedisError) throw reply;
    return reply;
  }

  async #connect() {
    if (this.#closed) return;
    const { host, port, tls } = this.#settings;
    let socket;
    try {
      // TLS only when the address asks for it: a managed Redis in a private network usually does not.
      socket = tls
        ? (await import('node:tls')).connect({ host, port, servername: isIP(host) ? undefined : host })
        : connectTcp({ host, port });
    } catch (err) {
      this.#lastError = err;
      this.#lost(null);
      return;
    }
    if (this.#closed) {
      socket.destroy();
      return;
    }
    this.#socket = socket;
    this.#lastError = null;
    socket.setNoDelay(true);
    socket.setKeepAlive(true, 15_000);
    // The server answers anyone: Redis alone does not keep it running.
    socket.unref();
    socket.setTimeout(this.#connectTimeoutMs, () => socket.destroy(new RedisError('No answer', 'timeout')));
    socket.on(tls ? 'secureConnect' : 'connect', () => this.#logIn(socket));
    socket.on('data', (chunk) => {
      if (socket === this.#socket) this.#read(chunk);
    });
    socket.on('error', (err) => {
      if (socket === this.#socket) this.#lastError = err;
    });
    socket.on('close', () => this.#lost(socket));
  }

  /** Logs in and picks the database, then says the connection is up. */
  #logIn(socket) {
    const { user, password, db } = this.#settings;
    const commands = [];
    if (password) commands.push(user ? ['AUTH', user, password] : ['AUTH', password]);
    if (db) commands.push(['SELECT', db]);
    commands.push(['PING']);
    this.#write(commands).then(
      (replies) => {
        const refused = replies.find((reply) => reply instanceof RedisError);
        if (refused) {
          socket.destroy(refused);
          return;
        }
        socket.setTimeout(0);
        this.#ready = true;
        this.#failures = 0;
        this.#say(true);
      },
      // The connection went: its 'close' says why.
      () => {},
    );
  }

  #write(commands) {
    // Only called once connected.
    const socket = /** @type {import('node:net').Socket} */ (this.#socket);
    const replies = commands.map(
      () =>
        new Promise((resolve, reject) => {
          const timer = setTimeout(() => socket.destroy(new RedisError('No reply in time', 'timeout')), this.#commandTimeoutMs);
          this.#waiting.push({ resolve, reject, timer });
        }),
    );
    socket.write(commands.map(encode).join(''));
    return Promise.all(replies);
  }

  #read(chunk) {
    this.#chunks.push(chunk);
    this.#size += chunk.length;
    // A long reply comes in many pieces: it is read once it is all here.
    if (this.#size < this.#need) return;
    const buffer = this.#chunks.length === 1 ? this.#chunks[0] : Buffer.concat(this.#chunks, this.#size);
    let at = 0;
    for (;;) {
      let reply;
      try {
        reply = readReply(buffer, at);
      } catch (err) {
        /** @type {import('node:net').Socket} */ (this.#socket).destroy(err);
        return;
      }
      if (reply.end === undefined) {
        this.#need = reply.need - at;
        break;
      }
      at = reply.end;
      const waiting = this.#waiting.shift();
      if (!waiting) {
        /** @type {import('node:net').Socket} */ (this.#socket).destroy(new RedisError('A reply nobody asked for', 'protocol'));
        return;
      }
      clearTimeout(waiting.timer);
      waiting.resolve(reply.value);
    }
    const rest = buffer.subarray(at);
    this.#chunks = rest.length ? [rest] : [];
    this.#size = rest.length;
  }

  /** The connection went, or could not be made: what waited fails, and it is tried again a little later. */
  #lost(socket) {
    if (socket !== this.#socket) return;
    this.#socket = null;
    this.#ready = false;
    const err = this.#lastError;
    const failure = new RedisError(`Redis connection lost: ${why(err)}`, err?.code === 'timeout' ? 'timeout' : 'closed');
    for (const waiting of this.#waiting.splice(0)) {
      clearTimeout(waiting.timer);
      waiting.reject(failure);
    }
    this.#chunks = [];
    this.#size = 0;
    this.#need = 0;
    if (this.#closed) return;
    this.#say(false, why(err));
    const wait = BACKOFF_MS[Math.min(this.#failures, BACKOFF_MS.length - 1)];
    this.#failures += 1;
    this.#retry = setTimeout(() => this.#connect(), wait);
    this.#retry.unref();
  }

  #say(up, reason) {
    if (this.#up === up) return;
    this.#up = up;
    if (up) this.#onUp();
    else this.#onDown(reason);
  }
}
