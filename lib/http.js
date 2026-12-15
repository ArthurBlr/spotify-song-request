// @ts-check
// Small helpers shared by the API handlers (Web-standard Request/Response).

const NO_STORE = { 'cache-control': 'no-store' };

/**
 * Set on a Response whose bytes a handler keeps in memory (the sound of a
 * track, a cover): local-server.js writes them as they are instead of reading
 * the body, which would copy them for each request. See `heldBytes`.
 */
export const RAW = Symbol('raw bytes');

/**
 * A Response of bytes kept in memory, without a copy. Read the standard way,
 * as the tests do, it gives them like any Response; the server writes
 * `response[RAW]` instead, a view of the same memory. The bytes must not
 * change afterwards: a track or a cover that changes is a new buffer.
 */
export function heldBytes(bytes, init) {
  // A plain stream hands its chunk over by reference; a Uint8Array body would be copied.
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
  const response = new Response(body, init);
  response[RAW] = bytes;
  return response;
}

/**
 * The content coding to answer with, among `offered` in the server's order of
 * preference ('br', 'gzip'), for the Accept-Encoding a browser sent: null to
 * send the bytes as they are. A coding with q=0 is refused, a higher q wins,
 * and `*` stands for any coding not named.
 */
export function chooseEncoding(header, offered) {
  const weights = new Map();
  for (const part of String(header ?? '').toLowerCase().split(',')) {
    const [name, ...params] = part.split(';').map((piece) => piece.trim());
    if (!name) continue;
    const q = params.find((param) => /^q\s*=/.test(param));
    weights.set(name, q === undefined ? 1 : Number(q.replace(/^q\s*=\s*/, '')) || 0);
  }
  let best = null;
  let bestWeight = 0;
  for (const coding of offered) {
    const weight = weights.get(coding) ?? weights.get('*') ?? 0;
    if (weight > bestWeight) [best, bestWeight] = [coding, weight];
  }
  // A browser may say it prefers the bytes as they are.
  return (weights.get('identity') ?? 0) > bestWeight ? null : best;
}

export function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...NO_STORE, ...headers },
  });
}

/** Error payload understood by the front end: a stable code plus a French message. */
export function fail(status, error, message, extra = {}) {
  return json({ error, message, ...extra }, status);
}

export function escapeHtml(value) {
  return String(value).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
}

/** Minimal HTML page for the two setup screens (login errors, callback). */
export function page(title, bodyHtml, status = 200) {
  const html = `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="theme-color" content="#0a0617">
<title>${escapeHtml(title)}</title>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'%3E%3Ctext y='.9em' font-size='90'%3E%F0%9F%8E%B5%3C/text%3E%3C/svg%3E">
<link rel="stylesheet" href="/style.css">
</head>
<body>
<main class="app">
<header class="top"><h1>${escapeHtml(title)}</h1></header>
<section class="card prose">
${bodyHtml}
</section>
</main>
</body>
</html>`;
  return new Response(html, {
    status,
    headers: { 'content-type': 'text/html; charset=utf-8', 'referrer-policy': 'no-referrer', ...NO_STORE },
  });
}

export function requestUrl(request) {
  return new URL(request.url, 'http://localhost');
}

function first(value) {
  return (value ?? '').split(',')[0].trim();
}

/**
 * Origin the visitor actually used (https://my-page.arkya.app). Behind a proxy
 * the forwarded headers are authoritative; locally they are absent.
 */
export function publicOrigin(request) {
  const url = requestUrl(request);
  const headers = request.headers;
  const host = first(headers.get('x-forwarded-host')) || headers.get('host') || url.host;
  const proto = first(headers.get('x-forwarded-proto')) || url.protocol.slice(0, -1);
  return `${proto === 'https' ? 'https' : 'http'}://${host}`;
}

export function clientIp(request) {
  return first(request.headers.get('x-forwarded-for')) || request.headers.get('x-real-ip') || 'local';
}

export function readCookies(request) {
  const cookies = {};
  for (const part of (request.headers.get('cookie') ?? '').split(';')) {
    const eq = part.indexOf('=');
    if (eq > 0) cookies[part.slice(0, eq).trim()] = part.slice(eq + 1).trim();
  }
  return cookies;
}

export function setCookie(request, name, value, maxAge) {
  const secure = publicOrigin(request).startsWith('https://') ? '; Secure' : '';
  return `${name}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${secure}`;
}
