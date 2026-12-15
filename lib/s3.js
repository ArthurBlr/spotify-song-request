// @ts-check
// A storage that speaks the S3 protocol, for the copies of the room kept
// elsewhere (lib/copies.js): put a file, get it back, list them, delete one.
// Nothing more of the protocol is here, and no library: a request is signed
// with the keys of the bucket, as AWS Signature Version 4 says.
//
// The bucket is named in the path (https://endpoint/bucket/file), which every
// S3-compatible storage takes; a name in the host is AWS's own habit.

import { createHash, createHmac } from 'node:crypto';

const TIMEOUT_MS = 60_000;

export class StorageError extends Error {
  constructor(message, /** @type {number | null} */ status = null) {
    super(message);
    this.name = 'StorageError';
    this.status = status;
  }
}

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const hmac = (key, text) => createHmac('sha256', key).update(text).digest();
// As RFC 3986 says, which the signature wants: encodeURIComponent leaves five more characters alone.
const encoded = (text) => encodeURIComponent(text).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/**
 * The `authorization` header that signs a request: `url` is a URL, `headers`
 * the ones sent (lowercase names, `host` included), all of them signed, and
 * `payloadHash` the SHA-256 of the body, in hex. `at` is a Date.
 */
export function authorization({ method, url, headers, payloadHash, keyId, secret, region, at }) {
  const stamp = at.toISOString().replace(/[-:]|\.\d{3}/g, ''); // 20130524T000000Z
  const day = stamp.slice(0, 8);
  const names = Object.keys(headers).sort();
  const query = [...url.searchParams]
    .map(([name, value]) => [encoded(name), encoded(value)])
    .sort(([a, x], [b, y]) => (a < b ? -1 : a > b ? 1 : x < y ? -1 : x > y ? 1 : 0))
    .map(([name, value]) => `${name}=${value}`)
    .join('&');
  const request = [
    method,
    // The path as it is sent: each part encoded once.
    url.pathname.split('/').map((part) => encoded(decodeURIComponent(part))).join('/'),
    query,
    ...names.map((name) => `${name}:${String(headers[name]).trim().replace(/\s+/g, ' ')}`),
    '',
    names.join(';'),
    payloadHash,
  ].join('\n');
  const scope = `${day}/${region}/s3/aws4_request`;
  const key = ['s3', 'aws4_request'].reduce(hmac, hmac(hmac(`AWS4${secret}`, day), region));
  const signature = hmac(key, ['AWS4-HMAC-SHA256', stamp, scope, sha256(request)].join('\n')).toString('hex');
  return `AWS4-HMAC-SHA256 Credential=${keyId}/${scope},SignedHeaders=${names.join(';')},Signature=${signature}`;
}

const unescaped = (text) =>
  text.replace(/&(amp|lt|gt|quot|apos);/g, (_, name) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[name]);

/**
 * The bucket `settings` names ({ endpoint, bucket, keyId, secret, region }):
 * { put, get, list, remove }. Every call throws a StorageError when the
 * storage does not answer, or refuses; its message never holds the keys.
 * `fetch` and `now` are for the tests.
 */
export function bucket(settings, { fetch = globalThis.fetch, now = () => new Date(), timeoutMs = TIMEOUT_MS } = {}) {
  const { endpoint, keyId, secret, region } = settings;

  async function call(method, file = '', /** @type {{ query?: Record<string, string>, body?: any, type?: string | null }} */ { query = {}, body = null, type = null } = {}) {
    const url = new URL(`${endpoint}/${settings.bucket}${file ? `/${file.split('/').map(encoded).join('/')}` : ''}`);
    for (const [name, value] of Object.entries(query)) url.searchParams.set(name, value);
    const at = now();
    const payloadHash = sha256(body ?? '');
    /** @type {Record<string, string>} */
    const headers = {
      host: url.host,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': at.toISOString().replace(/[-:]|\.\d{3}/g, ''),
      ...(type && { 'content-type': type }),
    };
    headers.authorization = authorization({ method, url, headers, payloadHash, keyId, secret, region, at });
    // fetch sets the host by itself, and refuses to be told.
    delete headers.host;
    let res;
    try {
      res = await fetch(url, { method, headers, body, signal: AbortSignal.timeout(timeoutMs) });
    } catch (err) {
      throw new StorageError(`le stockage ne répond pas (${err.cause?.code ?? err.cause?.errors?.[0]?.code ?? err.name})`);
    }
    return res;
  }

  /** What went wrong, as the storage says it: its code, never what was sent. */
  async function refusal(res) {
    const text = await res.text().catch(() => '');
    const code = text.match(/<Code>([^<]{1,80})<\/Code>/)?.[1];
    return new StorageError(`le stockage refuse (HTTP ${res.status}${code ? `, ${code}` : ''})`, res.status);
  }

  return {
    /** Stores `bytes` as `file`, in place of what was there. */
    async put(file, bytes, type = 'application/octet-stream') {
      const res = await call('PUT', file, { body: bytes, type });
      if (!res.ok) throw await refusal(res);
      await res.body?.cancel();
    },

    /** The bytes of `file`, or null when there is none. */
    async get(file) {
      const res = await call('GET', file);
      if (res.status === 404) {
        await res.body?.cancel();
        return null;
      }
      if (!res.ok) throw await refusal(res);
      return Buffer.from(await res.arrayBuffer());
    },

    /** The files whose name starts with `prefix`: [{ file, size }], by name, a thousand at most. */
    async list(prefix = '') {
      const res = await call('GET', '', { query: { 'list-type': '2', prefix } });
      if (!res.ok) throw await refusal(res);
      const text = await res.text();
      return [...text.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)]
        .map(([, one]) => ({ file: unescaped(one.match(/<Key>([\s\S]*?)<\/Key>/)?.[1] ?? ''), size: Number(one.match(/<Size>(\d+)<\/Size>/)?.[1] ?? 0) }))
        .filter((one) => one.file)
        .sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
    },

    /** Deletes `file`; one that is not there is no error. */
    async remove(file) {
      const res = await call('DELETE', file);
      if (!res.ok && res.status !== 404) throw await refusal(res);
      await res.body?.cancel();
    },
  };
}
