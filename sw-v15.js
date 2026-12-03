const CACHE = 'vault-shell-v15-caja-izquierda';
const shell = ['./', './index.html', './vault-v15.css?v=19', './app-v15.js?v=19', './daily-refresh.js', './ledger-v15.js', './protection-v15.js', './manifest.webmanifest?v=19',
  './vault-caja-marca.png', './vault-caja-izquierda-180.png', './vault-caja-izquierda-192.png', './vault-caja-izquierda-512.png'];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(shell.map(url => new Request(url, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('vault-shell-') && key !== CACHE)
    .map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || new URL(event.request.url).origin !== self.location.origin) return;
  if (event.request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const response = await fetch(event.request, { cache: 'no-cache' });
        if (response.ok) return response;
      } catch {}
      return await caches.match('./index.html') || Response.error();
    })());
    return;
  }
  event.respondWith(caches.match(event.request).then(hit => hit || fetch(event.request)));
});
