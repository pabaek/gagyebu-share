/* 가계부 — 인터넷이 있으면 항상 새 화면을 받고, 없을 때만 저장해 둔 화면을 연다.
   이 페이지의 화면 파일(같은 주소의 GET)만 다룬다. 내역은 IndexedDB에만 있고 여기를 지나가지 않는다. */
const C = 'gagyebu-share-1', SHELL = ['./', 'icon-180.png', 'icon-192.png', 'manifest.webmanifest'], HOME = new URL(self.registration.scope).pathname;
self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(caches.open(C).then((c) => Promise.all(SHELL.map((u) => fetch(u, { cache: 'no-cache' }).then((r) => r.ok && c.put(u, r)).catch(() => {}))))); });
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((n) => n.startsWith('gagyebu-share-') && n !== C).map((n) => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const q = e.request, u = new URL(q.url);
  if (q.method !== 'GET' || u.origin !== location.origin || !u.pathname.startsWith(HOME)) return;
  const home = q.mode === 'navigate' && (u.pathname === HOME || u.pathname === `${HOME}index.html`), key = home ? './' : q;
  e.respondWith((async () => {
    const c = await caches.open(C);
    try { const r = await fetch(home ? HOME : q, { cache: 'no-cache' }); if (r.ok) e.waitUntil(c.put(key, r.clone())); return r; }
    catch (x) { const h = await c.match(key); if (h) return h; throw x; }
  })());
});
