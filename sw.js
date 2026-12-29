// Network first, so updates arrive on the next open; cached copy when offline.
const CACHE = 'jotbox-v11';
const FILES = ['./', 'styles.css', 'app.js', 'store.js', 'lib.js', 'voice.js', 'scan.js', 'dates.js', 'drive.js', 'settings.js', 'calendar.js', 'config.js', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)));
});
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const reader = new URL(e.request.url).pathname.includes('/ocr/'); // large and never changes
    if (reader) {
      const kept = await cache.match(e.request.url);
      if (kept) return kept;
    }
    try {
      const res = await fetch(e.request.url, { cache: 'no-cache' });
      if (res.ok) await cache.put(e.request, res.clone());
      return res;
    } catch {
      return (await cache.match(e.request, { ignoreSearch: true })) || Response.error();
    }
  })());
});
