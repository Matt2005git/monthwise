/* Monthwise offline worker. Network first so updates arrive. Only good (2xx) responses are cached.
   On a network failure or an error status (404, 5xx) it serves the last good copy. */
const CACHE = 'monthwise-1.2.2';
const FILES = ['./', 'index.html', 'styles.css', 'core.js', 'sync.js', 'bridge.js', 'app.js',
  'fonts/figtree.woff2', 'fonts/fraunces.woff2', 'manifest.webmanifest',
  'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png', 'favicon.png'];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    for (const f of FILES) {
      try { const r = await fetch(f, { cache: 'no-store' }); if (r.ok) await cache.put(f, r); } catch (err) { }
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE && k.startsWith('monthwise-')) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return; // GitHub API calls pass straight through
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(req, { cache: 'no-cache' });
      if (res.ok) { cache.put(req, res.clone()); return res; }
      const old = await cache.match(req, { ignoreSearch: true }) || (req.mode === 'navigate' ? await cache.match('index.html') : null);
      return old || res;
    } catch (err) {
      const old = await cache.match(req, { ignoreSearch: true }) || (req.mode === 'navigate' ? await cache.match('index.html') : null);
      if (old) return old;
      throw err;
    }
  })());
});
