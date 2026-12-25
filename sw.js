'use strict';
/* BUY CAR — service worker: cache do app shell e página offline em PT-BR. */
const CACHE = 'buycar-v7';
const APP_SHELL = [
  '/',
  '/index.html',
  '/styles.css?v=7',
  '/app.js?v=7',
  '/manifest.webmanifest',
  '/offline.html',
  '/icons/icon-192.png?v=7',
  '/icons/icon-512.png?v=7',
  '/icons/icon-maskable-512.png?v=7',
  '/icons/apple-touch-icon.png?v=7',
  '/icons/favicon-32.png?v=7',
  '/icons/logo.svg?v=7',
  '/assets/cars/uno.jpg', '/assets/cars/gol.jpg', '/assets/cars/onix.jpg',
  '/assets/cars/hb20.jpg', '/assets/cars/argo.jpg', '/assets/cars/civic.jpg',
  '/assets/cars/corolla.jpg', '/assets/cars/tcross.jpg', '/assets/cars/compass.jpg',
  '/assets/cars/hilux.jpg', '/assets/cars/bmw320.jpg', '/assets/cars/q5.jpg',
  '/assets/cars/porsche911.jpg'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(chaves => Promise.all(chaves.filter(c => c !== CACHE).map(c => caches.delete(c))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then(resposta => {
          const copia = resposta.clone();
          caches.open(CACHE).then(cache => cache.put('/index.html', copia));
          return resposta;
        })
        .catch(() => caches.match('/index.html').then(r => r || caches.match('/offline.html')))
    );
    return;
  }

  event.respondWith(
    caches.match(request).then(cacheado => {
      const rede = fetch(request)
        .then(resposta => {
          if (resposta.ok) {
            const copia = resposta.clone();
            caches.open(CACHE).then(cache => cache.put(request, copia));
          }
          return resposta;
        })
        .catch(() => cacheado);
      return cacheado || rede;
    })
  );
});
