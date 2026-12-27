'use strict';
/* BUY CAR — service worker: cache do app shell e página offline em PT-BR.
   Só o próprio domínio é cacheado. Requisições ao Supabase (*.supabase.co)
   e ao CDN da biblioteca nunca são cacheadas: dados e sessão vêm sempre
   da rede, frescos. */
const CACHE = 'buycar-v37';
const APP_SHELL = [
  '/',
  '/index.html',
  '/styles.css?v=37',
  '/config.js?v=37',
  '/app.js?v=37',
  '/manifest.webmanifest',
  '/offline.html',
  '/icons/icon-192.png?v=37',
  '/icons/icon-512.png?v=37',
  '/icons/icon-maskable-512.png?v=37',
  '/icons/apple-touch-icon.png?v=37',
  '/icons/favicon-32.png?v=37',
  '/icons/logo.svg?v=37',
  '/assets/marcas/alfa-romeo.png?v=37',
  '/assets/marcas/audi.png?v=37',
  '/assets/marcas/bmw.png?v=37',
  '/assets/marcas/byd.png?v=37',
  '/assets/marcas/chery.png?v=37',
  '/assets/marcas/chevrolet.png?v=37',
  '/assets/marcas/citroen.png?v=37',
  '/assets/marcas/fiat.png?v=37',
  '/assets/marcas/ford.png?v=37',
  '/assets/marcas/gwm.png?v=37',
  '/assets/marcas/honda.png?v=37',
  '/assets/marcas/hyundai.png?v=37',
  '/assets/marcas/iveco.png?v=37',
  '/assets/marcas/jeep.png?v=37',
  '/assets/marcas/kia.png?v=37',
  '/assets/marcas/land-rover.png?v=37',
  '/assets/marcas/lexus.png?v=37',
  '/assets/marcas/mercedes-benz.png?v=37',
  '/assets/marcas/mini.png?v=37',
  '/assets/marcas/mitsubishi.png?v=37',
  '/assets/marcas/nissan.png?v=37',
  '/assets/marcas/peugeot.png?v=37',
  '/assets/marcas/porsche.png?v=37',
  '/assets/marcas/ram.png?v=37',
  '/assets/marcas/renault.png?v=37',
  '/assets/marcas/subaru.png?v=37',
  '/assets/marcas/suzuki.png?v=37',
  '/assets/marcas/tesla.png?v=37',
  '/assets/marcas/toyota.png?v=37',
  '/assets/marcas/volkswagen.png?v=37',
  '/assets/marcas/volvo.png?v=37',
  '/assets/cars/argo.jpg?v=37',
  '/assets/cars/bmw320.jpg?v=37',
  '/assets/cars/civic.jpg?v=37',
  '/assets/cars/compass.jpg?v=37',
  '/assets/cars/corolla.jpg?v=37',
  '/assets/cars/gol.jpg?v=37',
  '/assets/cars/hb20.jpg?v=37',
  '/assets/cars/hilux.jpg?v=37',
  '/assets/cars/onix.jpg?v=37',
  '/assets/cars/porsche911.jpg?v=37',
  '/assets/cars/q5.jpg?v=37',
  '/assets/cars/tcross.jpg?v=37',
  '/assets/cars/uno.jpg?v=37',
  '/icons/og-image.png?v=37'
];

self.addEventListener('install', event => {
  /* Um arquivo que falhe não pode travar a atualização inteira:
     guarda o que conseguir e assume na hora (skipWaiting). */
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => Promise.allSettled(APP_SHELL.map(u => cache.add(u))))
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

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  /* Cross-origin (Supabase, CDN, fotos externas): deixa passar direto. */
  if (url.origin !== self.location.origin) return;

  /* Núcleo do app (HTML, JS, CSS, config): SEMPRE rede primeiro,
     sem cache HTTP no caminho — versão nova vale na hora e ninguém
     fica preso em tela velha. O cache é só o plano B offline. */
  const nucleo = request.mode === 'navigate' ||
    ['/', '/index.html', '/app.js', '/styles.css', '/config.js', '/manifest.webmanifest']
      .includes(url.pathname);
  if (nucleo) {
    event.respondWith(
      fetch(request, { cache: 'no-cache' })
        .then(resposta => {
          if (resposta.ok) {
            const copia = resposta.clone();
            /* Só a raiz vira o shell offline: outra navegação
               (ex.: CREDITOS.md) nunca sobrescreve o /index.html. */
            const chaveCache = request.mode === 'navigate'
              ? (url.pathname === '/' || url.pathname === '/index.html' ? '/index.html' : null)
              : request;
            if (chaveCache) caches.open(CACHE).then(cache => cache.put(chaveCache, copia));
          }
          return resposta;
        })
        .catch(() => caches.match(request, { ignoreSearch: true })
          .then(r => r || caches.match('/index.html'))
          .then(r => r || (request.mode === 'navigate'
            ? caches.match('/offline.html') : Response.error())))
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
