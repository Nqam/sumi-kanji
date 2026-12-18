const CACHE_NAME = 'sumi-kanji-v29';
const BASE = '/sumi-kanji/';

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const coreUrls = [
        `${BASE}icon.svg`,
        `${BASE}icon-192.png`,
        `${BASE}icon-512.png`,
        `${BASE}icon-maskable-512.png`,
        `${BASE}apple-touch-icon.png`,
        `${BASE}manifest.webmanifest`,
        `${BASE}data/kanji.json`,
      ];
      await Promise.all(coreUrls.map((u) => cache.add(u).catch(() => {})));

      // Fetch fresh index.html and cache it atomically alongside its hashed JS/CSS assets
      try {
        const resp = await fetch(`${BASE}index.html`, { cache: 'no-cache' });
        if (resp.ok) {
          await cache.put(BASE, resp.clone()).catch(() => {});
          await cache.put(`${BASE}index.html`, resp.clone()).catch(() => {});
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
  if (url.pathname.endsWith('/oauth-bridge.html')) return;

  // Cache-first scoped to CACHE_NAME for immutable hashed Vite assets
  if (url.pathname.startsWith(`${BASE}assets/`)) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(request).then((cached) => {
          if (cached) return cached;
          return fetch(request).then((resp) => {
            if (resp.ok) {
              cache.put(request, resp.clone()).catch(() => {});
            }
            return resp;
          });
        })
      )
    );
    return;
  }

  // Stale-While-Revalidate for unhashed data JSON files so dataset updates propagate
  if (url.pathname.startsWith(`${BASE}data/`) && url.pathname.endsWith('.json')) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        const cached = await cache.match(request);
        const networkPromise = fetch(request, { cache: 'no-cache' })
          .then((resp) => {
            if (resp.ok) {
              cache.put(request, resp.clone()).catch(() => {});
            }
            return resp;
          })
          .catch(() => null);
        if (cached) {
          event.waitUntil(networkPromise);
          return cached;
        }
        return (await networkPromise) || new Response('Offline', { status: 503 });
      })()
    );
    return;
  }

  // Stale-While-Revalidate for HTML shell & navigation: instant cached boot + background update
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached =
        (await cache.match(request, { ignoreSearch: true })) ||
        (request.mode === 'navigate'
          ? (await cache.match(`${BASE}index.html`)) || (await cache.match(BASE))
          : undefined);

      const networkPromise = fetch(request, { cache: 'no-cache' })
        .then((resp) => {
          if (resp.ok && url.pathname.startsWith(BASE)) {
            cache.put(request, resp.clone()).catch(() => {});
            if (request.mode === 'navigate') {
              cache.put(`${BASE}index.html`, resp.clone()).catch(() => {});
            }
          }
          return resp;
        })
        .catch(() => null);

      if (cached) {
        event.waitUntil(networkPromise);
        return cached;
      }

      const networkResp = await networkPromise;
      if (networkResp) return networkResp;
      return (await cache.match(`${BASE}index.html`)) || Response.error();
    })()
  );
});
