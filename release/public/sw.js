const PREFIX = 'qb-hud-shell:' + self.registration.scope + ':';
const CACHE = PREFIX + 'c74e1bb632b4';
const resolve = (p) => new URL(p, self.registration.scope).href;
const ASSETS = ["./assets/index-seed-c07a248965d2.js", "./assets/index-seed-1fffab2db750.css"];
const CORE = ['./index.html', './manifest.webmanifest', './favicon.svg', './icon-192.png', './icon-512.png', './apple-touch-icon.png', ...ASSETS];
const STATIC = new Set(CORE.slice(1).map(resolve));
const navigations = new Set(['./', './index.html'].map(resolve));
self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    try { await cache.addAll(CORE.map((p) => new Request(resolve(p), {cache: 'reload'}))); }
    catch (error) { await caches.delete(CACHE); throw error; }
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(PREFIX) && key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const target = new URL(req.url);
  if (req.mode === 'navigate' && navigations.has(target.origin + target.pathname)) {
    event.respondWith((async () => {
      try {
        const response = await fetch(req);
        if (response.status < 500) return response;
        return (await (await caches.open(CACHE)).match(resolve('./index.html'))) || response;
      } catch {
        return (await (await caches.open(CACHE)).match(resolve('./index.html'))) ||
          new Response('qBittorrent is unavailable', {status: 503});
      }
    })());
  } else if (STATIC.has(req.url)) {
    event.respondWith((async () => (await (await caches.open(CACHE)).match(req)) || fetch(req))());
  }
});
