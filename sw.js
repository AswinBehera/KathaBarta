const CACHE_NAME = 'kathabarta-v2.6';
const FONT_CACHE_NAME = 'kathabarta-fonts-v2.6';

const APP_SHELL_FILES = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './manifest.json',
  './sw.js',
  './kathabarta-glass-mark.svg'
];

const GOOGLE_FONTS_CSS =
  'https://fonts.googleapis.com/css2?family=Noto+Sans+Oriya:wght@400;600;700&family=Noto+Sans:wght@400;500;600;700&display=swap';

const SHEETJS_URL =
  'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js';

async function precacheExternal(cache, url) {
  try {
    const response = await fetch(url, { mode: 'cors', credentials: 'omit' });
    if (response && (response.ok || response.type === 'opaque')) {
      await cache.put(url, response.clone());
      return response;
    }
  } catch (_err) {
    try {
      const opaqueRes = await fetch(url, { mode: 'no-cors' });
      if (opaqueRes) {
        await cache.put(url, opaqueRes.clone());
        return opaqueRes;
      }
    } catch (_nestedErr) {
      // Offline during install; runtime cache will populate when online
    }
  }
  return null;
}

async function precacheGoogleFonts() {
  const fontCache = await caches.open(FONT_CACHE_NAME);
  const cssResponse = await precacheExternal(fontCache, GOOGLE_FONTS_CSS);
  if (!cssResponse || cssResponse.type === 'opaque') {
    return;
  }
  try {
    const cssText = await cssResponse.text();
    const fontUrls = [];
    const regex = /url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)/g;
    let match;
    while ((match = regex.exec(cssText)) !== null) {
      if (fontUrls.indexOf(match[1]) === -1) {
        fontUrls.push(match[1]);
      }
    }
    await Promise.allSettled(
      fontUrls.map((fontUrl) => precacheExternal(fontCache, fontUrl))
    );
  } catch (_err) {
    // Ignore CSS parse failure; runtime cache-first handler covers fonts.gstatic.com
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const appCache = await caches.open(CACHE_NAME);
      await appCache.addAll(APP_SHELL_FILES);
      await Promise.allSettled([
        precacheExternal(appCache, SHEETJS_URL),
        precacheGoogleFonts()
      ]);
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME && key !== FONT_CACHE_NAME)
          .map((key) => caches.delete(key))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') {
    return;
  }

  const url = new URL(request.url);

  // Runtime cache-first handler for Google Fonts CSS and fonts.gstatic.com (.woff2)
  if (
    url.origin === 'https://fonts.googleapis.com' ||
    url.origin === 'https://fonts.gstatic.com'
  ) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(FONT_CACHE_NAME);
        const cached = await cache.match(request);
        if (cached) {
          return cached;
        }
        try {
          const networkRes = await fetch(request);
          if (networkRes && (networkRes.ok || networkRes.type === 'opaque')) {
            cache.put(request, networkRes.clone());
          }
          return networkRes;
        } catch (_err) {
          return new Response('', { status: 503, statusText: 'Offline' });
        }
      })()
    );
    return;
  }

  // SheetJS CDN: cache-first
  if (url.origin === 'https://cdn.sheetjs.com') {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        const cached = await cache.match(request);
        if (cached) {
          return cached;
        }
        try {
          const networkRes = await fetch(request);
          if (networkRes && (networkRes.ok || networkRes.type === 'opaque')) {
            cache.put(request, networkRes.clone());
          }
          return networkRes;
        } catch (_err) {
          return new Response('', { status: 503, statusText: 'Offline' });
        }
      })()
    );
    return;
  }

  // Same-origin app shell: cache-first with background refresh + offline fallback
  if (url.origin === self.location.origin) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        const cached = await cache.match(request);
        if (cached) {
          event.waitUntil(
            fetch(request)
              .then((res) => {
                if (res && res.ok) {
                  return cache.put(request, res.clone());
                }
              })
              .catch(() => {})
          );
          return cached;
        }
        try {
          const networkRes = await fetch(request);
          if (networkRes && networkRes.ok) {
            cache.put(request, networkRes.clone());
          }
          return networkRes;
        } catch (_err) {
          if (request.mode === 'navigate') {
            const fallback = await cache.match('./index.html');
            if (fallback) {
              return fallback;
            }
          }
          return new Response('Offline', { status: 503, statusText: 'Offline' });
        }
      })()
    );
  }
});
