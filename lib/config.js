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
  };
}

/** Names of the required variables that are still empty. */
export function missingSettings(cfg) {
  const missing = [];
  if (!cfg.lavalinkUrl) missing.push('LAVALINK_URL');
  if (!cfg.lavalinkPassword) missing.push('LAVALINK_PASSWORD');
  return missing;
}
