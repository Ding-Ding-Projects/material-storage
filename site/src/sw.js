// Keeps this site for use without a connection, only after a person switched that on. With a connection the site always comes fresh.
const NAME = 'material-storage-page';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin || !u.pathname.startsWith(new URL(self.registration.scope).pathname)) return;
  e.respondWith((async () => {
    const kept = async () => { const c = await caches.open(NAME); return (await c.match(e.request, { ignoreSearch: true })) || (u.pathname.endsWith('/') && (await c.match(u.origin + u.pathname + 'index.html'))); };
    try { const r = await fetch(e.request); if (r.ok || r.type === 'opaqueredirect') return r; return (await kept()) || r; } catch (x) { const r = await kept(); if (r) return r; throw x; }
  })());
});
