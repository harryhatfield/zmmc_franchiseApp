/*
 * Lets Slaughter Assist and the van page open without a signal. Each registers this with its own
 * address as the scope. Only that page and the app's build files, fonts and logos are kept: never
 * records, which the pages keep themselves.
 */
const PAGE = new URL(self.registration.scope).pathname;
const CACHE = `zmmc-${PAGE.slice(1)}-1`;
const isAsset = (path) => path.startsWith("/_next/static/") || path.startsWith("/brand/");

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.add(PAGE)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

// The page names the files it loaded, as they arrived before this was running. Older builds' files go.
self.addEventListener("message", (event) => {
  if (event.data?.type !== "keep") return;
  event.waitUntil(
    caches.open(CACHE).then(async (cache) => {
      const wanted = new Set(event.data.paths.filter(isAsset));
      const kept = await cache.keys();
      const have = new Set(kept.map((r) => new URL(r.url).pathname));
      await Promise.all([...wanted].filter((p) => !have.has(p)).map((p) => cache.add(p)));
      await cache.add(PAGE);
      await Promise.all(kept.filter((r) => { const p = new URL(r.url).pathname; return p !== PAGE && !wanted.has(p); }).map((r) => cache.delete(r)));
    }).catch(() => {}),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (request.mode === "navigate" && url.pathname === PAGE) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE);
        const kept = await cache.match(PAGE);
        const live = fetch(request);
        if (!kept) return live;
        // A weak signal can hang for a minute: after three seconds open the kept page.
        const slow = new Promise((resolve) => setTimeout(() => resolve(kept), 3000));
        return Promise.race([live.then((r) => (r.ok ? r : kept)).catch(() => kept), slow]);
      })(),
    );
  } else if (isAsset(url.pathname)) {
    event.respondWith(caches.open(CACHE).then(async (cache) => (await cache.match(url.pathname)) ?? fetch(request)));
  }
});
