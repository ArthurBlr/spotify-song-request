// @ts-check
// Settings come from environment variables and are read on every call,
// so a changed value is picked up without any module-level state.

import { randomBytes } from 'node:crypto';

// Signs the cookies when SECRET is not set: it lasts as long as this server
// does, and a restart then gives every browser a new start.
const OWN_SECRET = randomBytes(32).toString('hex');

function seconds(value, fallback) {
  const n = Number.parseInt(value ?? '', 10);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

// Some avatar choices are reserved to whoever holds a code. Only the SHA-256
// of each code is kept, in hex: the code itself is written nowhere. This one
// is the author's; VIP_CODE_HASHES adds others, separated by commas.
const VIP_CODE_HASHES = ['c22177dec84ce17dececd69f14c3f7474134ea03d521a6484c9c87b554085c79'];

function hashes(value) {
  return (value ?? '')
    .split(',')
    .map((hash) => hash.trim().toLowerCase())
    .filter((hash) => /^[0-9a-f]{64}$/.test(hash));
}

export function getConfig() {
  const env = process.env;
  return {
    // Where Lavalink is, without a slash at the end, and what it wants to hear.
    lavalinkUrl: (env.LAVALINK_URL ?? '').trim().replace(/\/+$/, ''),
    lavalinkPassword: (env.LAVALINK_PASSWORD ?? '').trim(),
    secret: (env.SECRET ?? '').trim() || OWN_SECRET,
    accessCode: (env.ACCESS_CODE ?? '').trim(),
    cooldownSeconds: seconds(env.COOLDOWN_SECONDS, 3),
    vipHashes: [...VIP_CODE_HASHES, ...hashes(env.VIP_CODE_HASHES)],
    // Whoever holds one of these codes runs the page: no code is built in, the
    // owner sets their own in ADMIN_CODE_HASHES, the same way as the others.
    adminHashes: hashes(env.ADMIN_CODE_HASHES),
    // The synced lyrics under what plays (lib/lyrics.js): LYRICS=off goes without, and
    // LRCLIB_URL says where LRCLIB is, without a slash at the end.
    lyrics: !/^(?:off|0|false|no)$/i.test((env.LYRICS ?? '').trim()),
    lyricsUrl: (env.LRCLIB_URL ?? '').trim().replace(/\/+$/, '') || 'https://lrclib.net',
  };
}

/**
 * Where the Redis that keeps the room across restarts is (lib/store.js):
 * { host, port, user, password, db, tls }, or null when none is set, and
 * everything then stays in memory.
 *
 * REDIS_URL is an address, redis://[user:password@]host:port[/db], rediss://
 * for TLS, or a bare host:port. REDIS_HOST, REDIS_PORT, REDIS_USER,
 * REDIS_PASSWORD and REDIS_DB give the same parts one by one, without an
 * address, or replace that part of it: a host may give the host and the port
 * of its database apart, and keep the password in a variable of its own.
 * Throws an Error when a value cannot be used; its message never holds the
 * password.
 */
export function redisSettings(env = process.env) {
  const value = (name) => (env[name] ?? '').trim();
  const url = value('REDIS_URL');
  if (!url && !value('REDIS_HOST')) return null;

  const parts = { host: '', port: '', user: '', password: '', db: '', tls: false };
  if (url) {
    const full = /^[a-z][a-z0-9+.-]*:\/\//i.test(url) ? url : `redis://${url}`;
    const address = URL.canParse(full) ? new URL(full) : null;
    if (!address || !['redis:', 'rediss:'].includes(address.protocol) || !address.hostname) {
      throw new Error('REDIS_URL doit être une adresse comme redis://:mot-de-passe@hôte:6379 (la valeur n’est pas recopiée ici).');
    }
    try {
      parts.user = decodeURIComponent(address.username);
      parts.password = decodeURIComponent(address.password);
    } catch {
      throw new Error('REDIS_URL : l’utilisateur ou le mot de passe est mal encodé (les caractères spéciaux s’écrivent %XX).');
    }
    // An IPv6 host comes between brackets in an address, and without them to connect.
    parts.host = address.hostname.replace(/^\[(.*)\]$/, '$1');
    parts.port = address.port;
    parts.db = address.pathname.replace(/^\//, '');
    parts.tls = address.protocol === 'rediss:';
  }
  for (const [part, name] of [['host', 'REDIS_HOST'], ['port', 'REDIS_PORT'], ['user', 'REDIS_USER'], ['password', 'REDIS_PASSWORD'], ['db', 'REDIS_DB']]) {
    if (value(name)) parts[part] = value(name);
  }

  const port = parts.port === '' ? 6379 : Number(parts.port);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new Error('REDIS_PORT doit être un numéro de port, comme 6379.');
  const db = parts.db === '' ? 0 : Number(parts.db);
  if (!Number.isInteger(db) || db < 0) throw new Error('REDIS_DB doit être un numéro de base, comme 0.');
  return { host: parts.host, port, user: parts.user, password: parts.password, db, tls: parts.tls };
}

/**
 * Where the copies of the room are kept, away from Redis (lib/copies.js):
 * { endpoint, bucket, keyId, secret, region, keep, restore }, or null when
 * BACKUP_BUCKET is empty, and no copy is made.
 *
 * BACKUP_ENDPOINT is the address of an S3-compatible storage, as
 * https://s3.example.org; BACKUP_BUCKET the bucket there; BACKUP_KEY_ID and
 * BACKUP_SECRET its keys; BACKUP_REGION its region, `auto` when it has none.
 * BACKUP_KEEP is how many copies are kept, one a day. BACKUP_RESTORE names
 * the copy to put back when the server starts.
 * Throws an Error when a value is missing or cannot be used; its message
 * never holds the keys.
 */
export function backupSettings(env = process.env) {
  const value = (name) => (env[name] ?? '').trim();
  if (!value('BACKUP_BUCKET')) return null;

  const endpoint = value('BACKUP_ENDPOINT').replace(/\/+$/, '');
  const address = URL.canParse(endpoint) ? new URL(endpoint) : null;
  if (!address || !['https:', 'http:'].includes(address.protocol) || address.pathname !== '/' || address.search) {
    throw new Error('BACKUP_ENDPOINT doit être l’adresse du stockage, comme https://s3.example.org.');
  }
  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(value('BACKUP_BUCKET'))) {
    throw new Error('BACKUP_BUCKET doit être le nom du bucket : des minuscules, des chiffres, des tirets.');
  }
  const missing = ['BACKUP_KEY_ID', 'BACKUP_SECRET'].filter((name) => !value(name));
  if (missing.length) throw new Error(`${missing.join(' et ')} : il faut les clés du bucket.`);
  const keep = value('BACKUP_KEEP') === '' ? 30 : Number(value('BACKUP_KEEP'));
  if (!Number.isInteger(keep) || keep < 1 || keep > 365) throw new Error('BACKUP_KEEP doit être un nombre de copies, de 1 à 365.');
  return {
    endpoint,
    bucket: value('BACKUP_BUCKET'),
    keyId: value('BACKUP_KEY_ID'),
    secret: value('BACKUP_SECRET'),
    region: value('BACKUP_REGION') || 'auto',
    keep,
    restore: value('BACKUP_RESTORE') || null,
  };
}

/** Names of the required variables that are still empty. */
export function missingSettings(cfg) {
  const missing = [];
  if (!cfg.lavalinkUrl) missing.push('LAVALINK_URL');
  if (!cfg.lavalinkPassword) missing.push('LAVALINK_PASSWORD');
  return missing;
}
