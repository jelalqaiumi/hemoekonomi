// Service workern visar en sida när internet saknas (ARKITEKTUR.md, "Etapp 6.2") och
// gör inget annat. Den sparar bara filerna i OFFLINE_FILES, som är lika för alla. Inget
// som appen hämtar sparas, och nätets svar gäller alltid när det finns ett.
const CACHE = 'offline-b619061018e4';
const OFFLINE_PAGE = '/offline.html';
const OFFLINE_FILES = [OFFLINE_PAGE, '/offline.css', '/tema.css'];

async function fromNetworkOr(request, fallbackPath) {
  try {
    return await fetch(request);
  } catch (error) {
    const cache = await caches.open(CACHE);
    const saved = await cache.match(fallbackPath);
    if (saved === undefined) {
      throw error;
    }
    return saved;
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // reload går förbi webbläsarens egen cache, så att en gammal fil inte sparas.
    await cache.addAll(OFFLINE_FILES.map((path) => new Request(path, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name !== CACHE).map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const { origin, pathname } = new URL(request.url);
  if (request.method !== 'GET' || origin !== self.location.origin) {
    return;
  }
  if (request.mode === 'navigate') {
    event.respondWith(fromNetworkOr(request, OFFLINE_PAGE));
  } else if (pathname !== OFFLINE_PAGE && OFFLINE_FILES.includes(pathname)) {
    event.respondWith(fromNetworkOr(request, pathname));
  }
});
