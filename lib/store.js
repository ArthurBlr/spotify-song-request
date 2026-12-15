// @ts-check
// What the server keeps across restarts, in Redis, when one is set (REDIS_URL,
// or REDIS_HOST and the others: see lib/config.js). Without one, nothing
// changes: everything lives in memory, as it always has.
//
// Snapshots. Each module whose state is worth keeping (lib/snapshots.js lists
// them) gives a pair dump()/restore(data), and calls `changed(name)` when its
// state changes. The store writes one key per module, `sr:<name>`, a moment
// after a change and at most about once a second, and once more when the
// server stops (`flushStore`). A module can also ask to be written every
// `refreshMs` (the queue does, for how far into the track the music is): a
// snapshot that has not changed since its last write is not sent again. On start, the server reads them back before it
// answers anyone (`startStore`). Nothing is written before that read has
// either worked or found no key: a snapshot that could not be read is never
// replaced by an empty room.
//
// Redis is never in the way: no request waits for it. While it is down or
// slow, the room carries on in memory, and the store catches up once it is
// back. The log gets one line each time that changes, never more.
//
// The same connection serves what comes next, through a small door:
// `getJson`, `setJson`, `pushCapped`, `range`, `ready` and `status`, below.

import { createHash } from 'node:crypto';

import { redisSettings } from './config.js';
import { RedisClient, RedisError } from './redis.js';

// Every key the store writes starts with this. The snapshots take
// sr:<module>, the names in lib/snapshots.js: use other names through the door.
export const PREFIX = 'sr:';
// A snapshot is written this long after a change, so that a burst of changes makes one write…
const GATHER_MS = 250;
// …and at most once in this long, per key.
const GAP_MS = 1000;
// On start, how long the server waits for Redis before it opens with an empty room.
const RESTORE_MS = 3000;
// On stop, how long the last writes may take: the host stops the server a little after SIGTERM.
const FLUSH_MS = 2000;
// After Redis refused a write, the next try comes this much later.
const RETRY_MS = 5000;

/** The log as the server writes it: trouble goes to the error output. */
function logLine(line, trouble) {
  if (trouble) console.error(line);
  else console.log(line);
}

class Store {
  constructor(settings, modules, options) {
    this.modules = new Map(Object.entries(modules));
    this.where = `${settings.host}:${settings.port}`;
    this.gatherMs = options.gatherMs ?? GATHER_MS;
    this.gapMs = options.gapMs ?? GAP_MS;
    this.log = options.log ?? logLine;
    // Until the snapshots were read, or found missing, nothing is written.
    this.restored = false;
    this.starting = true; // the first seconds, before the server answers anyone
    this.applying = false; // a snapshot is being put back: what it changes is not a change
    this.touched = new Set(); // modules changed since the start: their state in memory wins over a late read
    this.dirty = new Set(); // modules changed since their last write
    this.timers = new Map(); // module -> the write to come
    this.lastWrite = new Map(); // module -> when it was last written (performance.now())
    this.written = new Map(); // module -> the digest of what Redis holds for it, as far as the store knows
    this.refusal = null; // what Redis said when it refused the last write, while it does
    this.retry = null;
    this.reason = null; // why Redis is not there, while it is not
    this.told = null; // the state the log last said
    this.since = Date.now();
    this.writes = 0;
    this.client = new RedisClient(settings, {
      connectTimeoutMs: options.connectTimeoutMs,
      commandTimeoutMs: options.commandTimeoutMs,
      onUp: () => this.up(),
      onDown: (reason) => this.down(reason),
    });
    this.refreshers = [...this.modules]
      .filter(([, module]) => module.refreshMs)
      .map(([name, module]) => {
        const timer = setInterval(() => this.restored && this.mark(name), module.refreshMs);
        timer.unref();
        return timer;
      });
  }

  /** 'active' when what changes is written, 'waiting' while it cannot be. */
  state() {
    return this.restored && this.client.ready && !this.refusal ? 'active' : 'waiting';
  }

  /** Writes `line` to the log when the state is not the one it last said. */
  tell(line) {
    const state = this.state();
    if (state === this.told) return;
    this.told = state;
    this.since = Date.now();
    this.log(`Sauvegarde ${state === 'active' ? 'active' : 'en attente'} : ${line}`, state !== 'active');
  }

  /** Connects, and reads the snapshots back. Resolves once they are, or after `restoreMs` without Redis. */
  begin(restoreMs) {
    this.client.start();
    return new Promise((resolve) => {
      const late = setTimeout(() => {
        this.starting = false;
        this.tell(`Redis ne répond pas (${this.reason ?? 'pas de réponse à temps'}) : la salle démarre vide, et reprendra la sauvegarde dès qu’il répondra.`);
        resolve(false);
      }, restoreMs);
      this.onRestored = () => {
        clearTimeout(late);
        this.starting = false;
        resolve(true);
      };
    });
  }

  up() {
    this.reason = null;
    if (!this.restored) {
      void this.restore();
      return;
    }
    this.tell('Redis répond de nouveau.');
    // It may have come back without its data: everything is written again.
    this.written.clear();
    for (const name of this.modules.keys()) this.dirty.add(name);
    void this.write([...this.modules.keys()]);
  }

  down(reason) {
    this.reason = reason;
    // While the server starts, the deadline says it, once.
    if (!this.starting) this.tell(`Redis ne répond plus (${reason}) : la salle continue en mémoire.`);
  }

  /**
   * Reads every snapshot and puts it back. A module that changed since the
   * start, while Redis could not be read, keeps what it has: the room has
   * moved on, and its next write replaces the snapshot.
   */
  async restore() {
    const names = [...this.modules.keys()];
    const begun = performance.now();
    let replies;
    try {
      replies = await this.client.send(...names.map((name) => ['GET', PREFIX + name]));
    } catch {
      // Lost again: the next connection tries again.
      return;
    }
    if (this.restored || this.closed) return;
    const back = [];
    const kept = [];
    names.forEach((name, index) => {
      if (replies[index] === null) return;
      if (this.touched.has(name)) kept.push(name);
      else if (this.apply(name, replies[index])) back.push(name);
    });
    this.restored = true;
    const ms = Math.round(performance.now() - begun);
    const keys = (list) => list.map((name) => PREFIX + name).join(', ');
    this.tell(
      back.length
        ? `la salle reprend où elle en était (${keys(back)}, relues en ${ms} ms chez ${this.where}).`
        : `rien à reprendre chez ${this.where}, la salle part de zéro.`,
    );
    if (kept.length) this.log(`Sauvegarde : ${keys(kept)} gardée(s) telle(s) qu’en mémoire, la salle ayant changé avant que Redis réponde.`, false);
    this.onRestored?.();
    void this.write([...this.dirty]);
  }

  /** Puts the snapshot of module `name` back from `text`. Says in the log why it did not. */
  apply(name, text) {
    /** @type {any} */
    let data = null;
    try {
      data = typeof text === 'string' ? JSON.parse(text) : null;
    } catch {
      // Not JSON: said below.
    }
    let done = false;
    this.applying = true;
    try {
      done = data !== null && this.modules.get(name).restore(data) === true;
    } catch {
      done = false;
    } finally {
      this.applying = false;
    }
    if (!done) {
      const what = data?.v === undefined ? 'illisible' : `version ${JSON.stringify(data.v)} inconnue ou contenu inattendu`;
      this.log(`Sauvegarde : ${PREFIX}${name} ignorée (${what}) ; elle sera remplacée au prochain changement.`, true);
    }
    return done;
  }

  changed(name) {
    if (this.applying || !this.modules.has(name)) return;
    this.touched.add(name);
    this.mark(name);
  }

  /** Module `name` is to be written: soon, and not sooner than a second after its last write. */
  mark(name) {
    this.dirty.add(name);
    if (!this.restored || !this.client.ready || this.refusal || this.timers.has(name)) return;
    const wait = Math.max(this.gatherMs, (this.lastWrite.get(name) ?? -Infinity) + this.gapMs - performance.now());
    const timer = setTimeout(() => {
      this.timers.delete(name);
      void this.write([name]);
    }, wait);
    timer.unref();
    this.timers.set(name, timer);
  }

  /** Writes the snapshots of `names` that changed since their last write. Resolves to whether they all went. */
  async write(names) {
    const due = names.filter((name) => this.dirty.has(name));
    if (!due.length) return true;
    if (!this.restored || !this.client.ready || this.closed) return false;
    const now = Date.now();
    const sent = [];
    const digests = [];
    const commands = [];
    for (const name of due) {
      this.dirty.delete(name);
      clearTimeout(this.timers.get(name));
      this.timers.delete(name);
      this.lastWrite.set(name, performance.now());
      let text;
      try {
        const data = this.modules.get(name).dump(now);
        // A module with nothing to keep yet writes nothing.
        if (data === null) continue;
        text = JSON.stringify(data);
      } catch (err) {
        this.log(`Sauvegarde : ${PREFIX}${name} n’a pas pu être préparée (${err.message}).`, true);
        continue;
      }
      const digest = createHash('sha1').update(text).digest('base64');
      if (this.written.get(name) === digest) continue;
      commands.push(['SET', PREFIX + name, text]);
      sent.push(name);
      digests.push(digest);
    }
    if (!commands.length) return true;
    let replies;
    try {
      replies = await this.client.send(...commands);
    } catch {
      // The connection went: the client says so, and its return catches up.
      for (const name of sent) this.dirty.add(name);
      return false;
    }
    const refused = replies.find((reply) => reply instanceof RedisError);
    if (refused) {
      for (const name of sent) this.dirty.add(name);
      this.refusal = refused.message;
      this.tell(`Redis refuse d’écrire (${refused.message}) : la salle continue en mémoire, nouvel essai dans ${RETRY_MS / 1000} s.`);
      clearTimeout(this.retry);
      this.retry = setTimeout(() => this.write([...this.dirty]), RETRY_MS);
      this.retry.unref();
      return false;
    }
    this.writes += commands.length;
    sent.forEach((name, index) => {
      this.written.set(name, digests[index]);
    });
    if (this.refusal) {
      this.refusal = null;
      this.tell('Redis écrit de nouveau.');
    }
    return true;
  }

  /** Writes every snapshot now, the server being about to stop: whether they all went in time. */
  async flush(timeoutMs) {
    if (!this.restored || !this.client.ready) return false;
    // All of them: the position in the track that plays moves on without any change.
    for (const name of this.modules.keys()) this.dirty.add(name);
    let timer;
    const late = new Promise((resolve) => {
      timer = setTimeout(resolve, timeoutMs, false);
    });
    const done = await Promise.race([this.write([...this.modules.keys()]), late]);
    clearTimeout(timer);
    return done;
  }

  close() {
    this.closed = true;
    for (const timer of this.timers.values()) clearTimeout(timer);
    for (const timer of this.refreshers) clearInterval(timer);
    clearTimeout(this.retry);
    this.client.close();
  }
}

/** @type {Store | null} */
let store = null; // the store at work: null when no Redis is set

/**
 * Starts keeping `modules`, { name: { dump, restore } }, in the Redis that
 * the environment sets, and reads their snapshots back. Resolves once they
 * are back, or once `restoreMs` passed without Redis: the server then starts
 * with an empty room, and the store keeps trying in the background. Resolves
 * at once, and says nothing, when no Redis is set.
 *
 * `dump(now)` gives plain JSON-able data with a version `v` inside, or null
 * while the module has nothing to keep (then nothing is written for it);
 * `restore(data, now)` puts it back and returns true, or false and changes
 * nothing when it does not know that version or that shape. `refreshMs`,
 * when a module has it, writes it that often too, if its snapshot changed.
 *
 * The options are for the tests: `settings` instead of the environment, and
 * shorter times.
 */
export function startStore(modules, options = {}) {
  stopStore();
  const log = options.log ?? logLine;
  let settings;
  try {
    settings = options.settings === undefined ? redisSettings() : options.settings;
  } catch (err) {
    log(`Sauvegarde désactivée : ${err.message}`, true);
    return Promise.resolve(false);
  }
  if (!settings) return Promise.resolve(false);
  store = new Store(settings, modules, { ...options, log });
  return store.begin(options.restoreMs ?? RESTORE_MS);
}

/** Lets go of Redis. Tests end with it. */
export function stopStore() {
  store?.close();
  store = null;
}

/** Module `name` has changed: its snapshot is written soon. Does nothing without a store. */
export function changed(name) {
  store?.changed(name);
}

/**
 * Writes every snapshot at once, before the server stops: resolves to
 * whether they were written, within `timeoutMs` at most. Writes nothing
 * while Redis is down, or before the snapshots were read back.
 */
export function flushStore(timeoutMs = FLUSH_MS) {
  return store ? store.flush(timeoutMs) : Promise.resolve(false);
}

// --- The door for what comes next ------------------------------------------------
// The same connection, for any key, with values stored as JSON. Use keys that
// start with PREFIX and are not those of the snapshots, such as `sr:codes`.
// Each call fails at once, with a RedisError whose `code` is 'unavailable',
// when no Redis is set or it cannot be reached; and within two seconds, with
// 'timeout', when it is slow. Nothing is queued meanwhile: keep in memory
// what must not wait, and write it again once `ready()` is true.

function connected() {
  if (!store?.client.ready) throw new RedisError('Redis is not reachable', 'unavailable');
  return store.client;
}

/** The value stored at `key`, parsed: null when there is none. */
export async function getJson(key) {
  const text = await connected().call('GET', key);
  return text === null ? null : JSON.parse(text);
}

/** Stores `value` at `key`, as JSON, in place of what was there. */
export async function setJson(key, value) {
  await connected().call('SET', key, JSON.stringify(value));
}

/**
 * Adds `value` at the end of the list at `key`, and keeps the last `max`
 * values only: a history that does not grow for ever. Resolves to how many
 * the list holds.
 */
export async function pushCapped(key, value, max) {
  if (!Number.isInteger(max) || max < 1) throw new RangeError('max must be a whole number, 1 or more');
  const replies = await connected().send(['RPUSH', key, JSON.stringify(value)], ['LTRIM', key, -max, -1]);
  const refused = replies.find((reply) => reply instanceof RedisError);
  if (refused) throw refused;
  return Math.min(replies[0], max);
}

/**
 * The values of the list at `key` from `start` to `stop`, both included,
 * parsed. Negative positions count from the end: range(key, -10, -1) gives
 * the last ten, oldest first. [] when there is no list.
 */
export async function range(key, start = 0, stop = -1) {
  const texts = await connected().call('LRANGE', key, start, stop);
  return texts.map((text) => JSON.parse(text));
}

/** Whether Redis is reachable and the snapshots are back: what changes is written. */
export function ready() {
  return store?.state() === 'active';
}

/**
 * Where the store stands: { state, since, reason, writes }. `state` is 'off'
 * when no Redis is set, 'waiting' while it cannot be written to (not
 * reachable, refusing, or not read back yet), 'active' otherwise; `since` is
 * when that last changed, `reason` why Redis is not there, and `writes` how
 * many snapshots were written since the start.
 */
export function status() {
  if (!store) return { state: 'off', since: null, reason: null, writes: 0 };
  return { state: store.state(), since: store.since, reason: store.refusal ?? store.reason, writes: store.writes };
}
