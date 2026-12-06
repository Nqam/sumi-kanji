const CACHE_NAME = 'sumi-kanji-v19';
const BASE = '/sumi-kanji/';

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const coreUrls = [
        BASE,
        `${BASE}index.html`,
        `${BASE}icon.svg`,
        `${BASE}icon-192.png`,
        `${BASE}icon-512.png`,
        `${BASE}icon-maskable-512.png`,
        `${BASE}apple-touch-icon.png`,
        `${BASE}manifest.webmanifest`,
        `${BASE}data/kanji.json`,
      ];
      await Promise.all(coreUrls.map((u) => cache.add(u).catch(() => {})));

      // Pre-cache built JS/CSS assets referenced by index.html so offline works after 1st visit
      try {
        const resp = await fetch(`${BASE}index.html`, { cache: 'no-cache' });
        if (resp.ok) {
          const html = await resp.text();
          const assetMatches = html.match(/\/sumi-kanji\/assets\/[^"'\s)]+/g) || [];
          const uniqueAssets = Array.from(new Set(assetMatches));
          await Promise.all(uniqueAssets.map((u) => cache.add(u).catch(() => {})));
        }
      } catch {
        // ignore if offline during install
      }
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Cache-first for static kanji/stroke data JSON files & hashed Vite assets
  if (
    (url.pathname.startsWith(`${BASE}data/`) && url.pathname.endsWith('.json')) ||
    url.pathname.startsWith(`${BASE}assets/`)
  ) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((resp) => {
          if (resp.ok) {
            const copy = resp.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return resp;
        });
      })
    );
    return;
  }

  // Network-first for HTML shell, fallback to cache when offline
  event.respondWith(
    fetch(request, { cache: 'no-cache' })
      .then((resp) => {
        if (resp.ok && url.pathname.startsWith(BASE)) {
          const copy = resp.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return resp;
      })
      .catch(() => caches.match(request).then((c) => c || caches.match(`${BASE}index.html`)))
  );
});
