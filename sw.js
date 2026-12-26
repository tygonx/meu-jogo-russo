const CACHE_NAME = 'jogo-russo-v0.74';
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './theme-dark.css',
  './theme-light.css',
  './storage.js',
  './game.js',
  './ui.js',
  './views.js',
  './share.js',
  './snapdom.js',
  './manifest.json',
  './sw.js',
  './icon32.png',
  './icon64.png',
  './icon180apple.png',
  './icon192.png',
  './icon256.png',
  './icon512.png',
  './icon512maskable.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await Promise.all(
        ASSETS.map(url =>
          cache.add(url).catch(err => console.warn('SW: falha ao cachear', url, err))
        )
      );
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(() => caches.match('./index.html'))
    );
    return;
  }

  event.respondWith(
    caches.match(req).then(cached => {
      if (cached) return cached;
      return fetch(req).then(res => {
        if (res && res.status === 200 && res.type === 'basic') {
          const clone = res.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(req, clone));
        }
        return res;
      }).catch(() => new Response('Offline', { status: 503 }));
    })
  );
});