'use strict';
/* BUY CAR — service worker: cache do app shell e página offline em PT-BR.
   Só o próprio domínio é cacheado. Requisições ao Supabase (*.supabase.co)
   e ao CDN da biblioteca nunca são cacheadas: dados e sessão vêm sempre
   da rede, frescos. */
const CACHE = 'buycar-v24';
const APP_SHELL = [
  '/',
  '/index.html',
  '/styles.css?v=24',
  '/config.js?v=24',
  '/app.js?v=24',
  '/manifest.webmanifest',
  '/offline.html',
  '/icons/icon-192.png?v=24',
  '/icons/icon-512.png?v=24',
  '/icons/icon-maskable-512.png?v=24',
  '/icons/apple-touch-icon.png?v=24',
  '/icons/favicon-32.png?v=24',
  '/icons/logo.svg?v=24',
  '/assets/marcas/alfa-romeo.png?v=24',
  '/assets/marcas/audi.png?v=24',
  '/assets/marcas/bmw.png?v=24',
  '/assets/marcas/byd.png?v=24',
  '/assets/marcas/chery.png?v=24',
  '/assets/marcas/chevrolet.png?v=24',
  '/assets/marcas/citroen.png?v=24',
  '/assets/marcas/fiat.png?v=24',
  '/assets/marcas/ford.png?v=24',
  '/assets/marcas/gwm.png?v=24',
  '/assets/marcas/honda.png?v=24',
  '/assets/marcas/hyundai.png?v=24',
  '/assets/marcas/iveco.png?v=24',
  '/assets/marcas/jeep.png?v=24',
  '/assets/marcas/kia.png?v=24',
  '/assets/marcas/land-rover.png?v=24',
  '/assets/marcas/lexus.png?v=24',
  '/assets/marcas/mercedes-benz.png?v=24',
  '/assets/marcas/mini.png?v=24',
  '/assets/marcas/mitsubishi.png?v=24',
  '/assets/marcas/nissan.png?v=24',
  '/assets/marcas/peugeot.png?v=24',
  '/assets/marcas/porsche.png?v=24',
  '/assets/marcas/ram.png?v=24',
  '/assets/marcas/renault.png?v=24',
  '/assets/marcas/subaru.png?v=24',
  '/assets/marcas/suzuki.png?v=24',
  '/assets/marcas/tesla.png?v=24',
  '/assets/marcas/toyota.png?v=24',
  '/assets/marcas/volkswagen.png?v=24',
  '/assets/marcas/volvo.png?v=24'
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
            caches.open(CACHE).then(cache => cache.put(
              request.mode === 'navigate' ? '/index.html' : request, copia));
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
