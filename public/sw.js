// App shell only: pages and the hashed app code, so the installed app opens fast and offline.
// Never cached: IFC models (local files are read in the page and never fetched; samples and the
// IFC engine are large and stay with the browser's own HTTP cache), analytics, other sites.
const CACHE = 'bim-shell-v1';
const SHELL = /^\/(assets\/|icon|favicon|apple-icon|manifest\.webmanifest$)/;

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  if (req.mode === 'navigate') {
    // pages: fresh when online, the last copy (or the home shell) when offline
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req).then((hit) => hit ?? caches.match('/')).then((hit) => hit ?? Response.error())),
    );
  } else if (SHELL.test(url.pathname)) {
    // hashed names: a cached copy is always the right one
    event.respondWith(
      caches.open(CACHE).then(async (c) => {
        const hit = await c.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) c.put(req, res.clone());
        return res;
      }),
    );
  }
});
