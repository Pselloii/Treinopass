const CACHE_NAME = 'haltera-cache-v2.11.1';
const PRECACHE_URLS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .catch((err) => console.error('[SW] Falha no pré-cache durante install:', err))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME && (key.startsWith('haltera-cache-') || key.startsWith('treinopass-cache-') || key.startsWith('treinopass-')))
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
      .catch((err) => console.error('[SW] Falha ao limpar caches antigos durante activate:', err))
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

function isHtmlPageRequest(request, url) {
  if (request.mode === 'navigate') return true;
  const accept = request.headers.get('accept') || '';
  if (accept.includes('text/html')) return true;
  return url.pathname.endsWith('/') || url.pathname.endsWith('/index.html');
}

function fetchWithTimeout(request, timeoutMs) {
  return new Promise((resolve, reject) => {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = setTimeout(() => {
      if (controller) controller.abort();
      reject(new Error('Tempo limite de rede excedido (' + timeoutMs + 'ms)'));
    }, timeoutMs);

    const fetchOpts = { cache: 'no-cache' };
    if (controller) fetchOpts.signal = controller.signal;

    fetch(request, fetchOpts)
      .then((response) => {
        clearTimeout(timer);
        resolve(response);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

async function handlePageRequest(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const networkResponse = await fetchWithTimeout(request, 3000);
    if (networkResponse && networkResponse.ok) {
      await cache.put(request, networkResponse.clone());
    }
    return networkResponse;
  } catch (err) {
    const cached = (await cache.match(request)) || (await cache.match('./index.html')) || (await cache.match('./'));
    if (cached) return cached;
    return new Response('Offline e sem versão em cache disponível.', {
      status: 503,
      statusText: 'Service Unavailable',
      headers: { 'Content-Type': 'text/plain; charset=utf-8' }
    });
  }
}

async function handleAssetRequest(request) {
  const cache = await caches.open(CACHE_NAME);
  const cachedResponse = await cache.match(request);

  const networkUpdatePromise = fetch(request, { cache: 'no-cache' })
    .then(async (networkResponse) => {
      if (networkResponse && networkResponse.ok) {
        await cache.put(request, networkResponse.clone());
      }
      return networkResponse;
    })
    .catch(() => null);

  if (cachedResponse) {
    networkUpdatePromise.catch(() => {});
    return cachedResponse;
  }

  const fresh = await networkUpdatePromise;
  if (fresh) return fresh;

  return new Response('Recurso indisponível offline.', {
    status: 503,
    statusText: 'Service Unavailable'
  });
}

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  if (isHtmlPageRequest(event.request, url)) {
    event.respondWith(handlePageRequest(event.request));
  } else {
    event.respondWith(handleAssetRequest(event.request));
  }
});
