'use strict';
/* BUY CAR — service worker: cache do app shell e página offline em PT-BR.
   Só o próprio domínio é cacheado. Requisições ao Supabase (*.supabase.co)
   e ao CDN da biblioteca nunca são cacheadas: dados e sessão vêm sempre
   da rede, frescos. */
const CACHE = 'buycar-v20';
const APP_SHELL = [
  '/',
  '/index.html',
  '/styles.css?v=20',
  '/config.js?v=20',
  '/app.js?v=20',
  '/manifest.webmanifest',
  '/offline.html',
  '/icons/icon-192.png?v=20',
  '/icons/icon-512.png?v=20',
  '/icons/icon-maskable-512.png?v=20',
  '/icons/apple-touch-icon.png?v=20',
  '/icons/favicon-32.png?v=20',
  '/icons/logo.svg?v=20',
  '/assets/marcas/alfa-romeo.png?v=20',
  '/assets/marcas/audi.png?v=20',
  '/assets/marcas/bmw.png?v=20',
  '/assets/marcas/byd.png?v=20',
  '/assets/marcas/chery.png?v=20',
  '/assets/marcas/chevrolet.png?v=20',
  '/assets/marcas/citroen.png?v=20',
  '/assets/marcas/fiat.png?v=20',
  '/assets/marcas/ford.png?v=20',
  '/assets/marcas/gwm.png?v=20',
  '/assets/marcas/honda.png?v=20',
  '/assets/marcas/hyundai.png?v=20',
  '/assets/marcas/iveco.png?v=20',
  '/assets/marcas/jeep.png?v=20',
  '/assets/marcas/kia.png?v=20',
  '/assets/marcas/land-rover.png?v=20',
  '/assets/marcas/lexus.png?v=20',
  '/assets/marcas/mercedes-benz.png?v=20',
  '/assets/marcas/mini.png?v=20',
  '/assets/marcas/mitsubishi.png?v=20',
  '/assets/marcas/nissan.png?v=20',
  '/assets/marcas/peugeot.png?v=20',
  '/assets/marcas/porsche.png?v=20',
  '/assets/marcas/ram.png?v=20',
  '/assets/marcas/renault.png?v=20',
  '/assets/marcas/subaru.png?v=20',
  '/assets/marcas/suzuki.png?v=20',
  '/assets/marcas/tesla.png?v=20',
  '/assets/marcas/toyota.png?v=20',
  '/assets/marcas/volkswagen.png?v=20',
  '/assets/marcas/volvo.png?v=20'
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
  /* Cross-origin (Supabase, CDN, fotos externas): deixa passar direto. */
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

  /* config.js sempre da rede primeiro, para valer a configuração nova. */
  if (url.pathname === '/config.js') {
    event.respondWith(
      fetch(request)
        .then(resposta => {
          if (resposta.ok) {
            const copia = resposta.clone();
            caches.open(CACHE).then(cache => cache.put(request, copia));
          }
          return resposta;
        })
        .catch(() => caches.match(request))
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
