// The service worker of the installed page. It does one thing: when the
// network is gone, it shows the page as it was last loaded, instead of the
// browser's error, so that the app opens and says it cannot reach the server.
//
// Everything is fetched from the network first, so a new version of the page
// shows as soon as it is online, as before. Nothing under /api/ ever goes
// through here: the queue, the search and the sound are live or nothing.

const CACHE = 'song-request-v1';

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) if (name !== CACHE) await caches.delete(name);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  event.respondWith(fromNetwork(request, event));
});

async function fromNetwork(request, event) {
  try {
    const response = await fetch(request);
    if (response.ok && response.type === 'basic') {
      const copy = response.clone();
      // The page itself is kept under "/" whatever its query (?code=…, ?place=…).
      const key = request.mode === 'navigate' ? '/' : request;
      event.waitUntil(caches.open(CACHE).then((cache) => cache.put(key, copy)));
    }
    return response;
  } catch (err) {
    const cached = await caches.match(request.mode === 'navigate' ? '/' : request, { ignoreSearch: request.mode === 'navigate' });
    if (cached) return cached;
    throw err;
  }
}
