// Service worker: lets TeXTogether be installed as an app and open without a connection.
// Always asks the network first, so you get the newest version whenever you are online;
// the saved copy is only used when the network fails. Only this site's own files are handled.
const CACHE = 'textogether-v1';
const KEEP = 60; // saved files at most

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

async function trim(cache) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - KEEP; i++) await cache.delete(keys[i]);
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  // next/ is the preview of the new design. Leave it alone, or it would replace the saved copy of this site.
  if (url.pathname.startsWith(new URL('next/', self.registration.scope).pathname)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(req);
      if (res.ok && res.type === 'basic') {
        // pages are saved under one key, so the app opens offline from any address
        await cache.put(req.mode === 'navigate' ? new URL('./', self.registration.scope).href : req, res.clone());
        trim(cache);
      }
      return res;
    } catch (err) {
      const hit = req.mode === 'navigate'
        ? await cache.match(new URL('./', self.registration.scope).href)
        : await cache.match(req);
      if (hit) return hit;
      throw err;
    }
  })());
});
