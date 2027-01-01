// BandNotes Service Worker — offline-first shell caching
const SHELL_CACHE = 'bandnotes-shell-v53';
const CDN_CACHE   = 'bandnotes-cdn-v2';
const ASSET_CACHE = 'bandnotes-assets-v1';
const ALL_CACHES  = [SHELL_CACHE, CDN_CACHE, ASSET_CACHE];
const HERO_URL    = './band-hero.jpg';

const CDN_PRECACHE = [
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js',
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth-compat.js',
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore-compat.js',
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-storage-compat.js',
];

// Install: pre-cache CDN scripts and the opening photo; skip waiting so new SW activates immediately
self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(
    Promise.all([
      caches.open(CDN_CACHE).then(cache =>
        Promise.allSettled(
          CDN_PRECACHE.map(url =>
            fetch(url, { mode: 'no-cors' })
              .then(r => cache.put(url, r))
              .catch(() => {})
          )
        )
      ),
      caches.open(ASSET_CACHE).then(cache =>
        fetch(HERO_URL, { cache: 'no-cache' })
          .then(r => r.ok ? cache.put(HERO_URL, r) : null)
          .catch(() => {})
      )
    ])
  );
});

// Activate: delete old shell caches, keep the photo cache, then claim clients immediately
self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(k => !ALL_CACHES.includes(k)).map(k => caches.delete(k))
      ))
      .then(() => clients.claim())
  );
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;

  const url = new URL(e.request.url);

  // NEVER intercept the service worker script itself — browser must always
  // fetch it fresh from the network to detect updates.
  if (url.pathname.endsWith('/sw.js')) return;

  // ── Known CDN library scripts — cache-first ───────────────────────────────
  if (CDN_PRECACHE.includes(url.href)) {
    e.respondWith(
      caches.match(e.request).then(cached => {
        if (cached) return cached;
        return fetch(e.request).then(response => {
          const clone = response.clone();
          caches.open(CDN_CACHE).then(cache => cache.put(e.request, clone));
          return response;
        });
      })
    );
    return;
  }

  // ── Cross-origin (Firebase APIs, etc.) — pass through untouched ───────────
  if (url.origin !== self.location.origin) return;

  // ── Opening photo — keep a durable copy across app updates ───────────────
  if (url.pathname.endsWith('/band-hero.jpg')) {
    e.respondWith(
      caches.open(ASSET_CACHE).then(cache =>
        cache.match(HERO_URL).then(cached => {
          const fetched = fetch(e.request, { cache: 'no-cache' })
            .then(response => {
              if (response.ok) cache.put(HERO_URL, response.clone());
              return response.ok ? response : (cached || response);
            })
            .catch(() => cached);
          return cached || fetched;
        })
      )
    );
    return;
  }

  // ── Same-origin app shell — network-first, cache as fallback ─────────────
  // Use cache:'no-cache' so the HTTP cache is always revalidated.
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' })
      .then(response => {
        if (response.ok) {
          const clone = response.clone();
          caches.open(SHELL_CACHE).then(cache => cache.put(e.request, clone));
          return response;
        }
        return caches.match(e.request).then(cached => cached || response);
      })
      .catch(() => caches.match(e.request))
  );
});
