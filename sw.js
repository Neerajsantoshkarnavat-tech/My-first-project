// Network first, so updates arrive on the next open; cached copy when offline.
const CACHE = 'jotbox-v19';
const BIG = 'jotbox-readers-1'; // the photo and speech readers: large, never change, so they outlive updates
const FILES = ['./', 'styles.css', 'app.js', 'store.js', 'lib.js', 'voice.js', 'recorder.js', 'sound.js', 'scan.js', 'dates.js', 'drive.js', 'settings.js', 'calendar.js', 'config.js', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)));
});
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const name of await caches.keys()) if (/^jotbox-v\d+$/.test(name) && name !== CACHE) await caches.delete(name); // copies of older versions
  await self.clients.claim();
})()));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const reader = /\/(ocr|speech)\/(?!worker\.js$)/.test(new URL(e.request.url).pathname);
    const cache = await caches.open(reader ? BIG : CACHE);
    if (reader) {
      const kept = await cache.match(e.request.url);
      if (kept) return kept;
    }
    try {
      const res = await fetch(e.request.url, { cache: 'no-cache' });
      if (res.ok && reader) { e.waitUntil(cache.put(e.request.url, res.clone()).catch(() => {})); return res; } // hand it on while it is being kept
      if (res.ok) await cache.put(e.request, res.clone());
      return res;
    } catch {
      return (await cache.match(e.request, { ignoreSearch: true })) || Response.error();
    }
  })());
});
