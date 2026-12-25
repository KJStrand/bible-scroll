/* Scroll service worker: offline app shell + cache-as-you-read for daily texts. */
const VERSION = 'v1';
const SHELL = `scroll-shell-${VERSION}`;
const DAYS = 'scroll-days-v1'; // texts don't change between app versions; keep across updates
const SHELL_FILES = [
  './', 'index.html', 'styles.css', 'app.js', 'manifest.webmanifest', 'data/plan.json',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith('scroll-shell-') && name !== SHELL) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;

  // Daily texts: cache first, then network (and remember it).
  if (url.pathname.includes('/data/days/')) {
    e.respondWith((async () => {
      const cache = await caches.open(DAYS);
      const hit = await cache.match(e.request);
      if (hit) return hit;
      const res = await fetch(e.request);
      if (res.ok) cache.put(e.request, res.clone());
      return res;
    })());
    return;
  }

  // App shell: serve from cache instantly, refresh in the background.
  e.respondWith((async () => {
    const cache = await caches.open(SHELL);
    const req = e.request.mode === 'navigate' ? 'index.html' : e.request;
    const hit = await cache.match(req, { ignoreSearch: true });
    const refresh = fetch(e.request).then((res) => {
      if (res.ok) cache.put(req, res.clone());
      return res;
    }).catch(() => hit);
    return hit || refresh;
  })());
});
