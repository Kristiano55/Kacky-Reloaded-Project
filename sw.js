// Service worker for the deployed site (registered from js/main.js only on the HTTPS bundled build).
//   network first (3 s timeout, cache fallback):  page navigations and data/site.json
//   cache first:                                  same-origin ?v=<hash> assets; fonts/ and thumbs/ (long-lived cache)
//   untouched:                                    data/version.json (polled by js/live.js), everything else (TMTAS Exchange, data/inputs, m/ p/ pages, ...)
// scripts/cache_bust.mjs stamps VERSION with a hash of the app's code, so only a code change starts a fresh cache.
// Fonts and thumbnails live in their own cache that outlives code changes (their URLs never change meaning).
const VERSION = 'dev';
const CACHE = `kacky-${VERSION}`;
const STATIC = 'kacky-static-1';
const TIMEOUT = 3000;

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE && k !== STATIC) await caches.delete(k);
    await self.clients.claim();
  })());
});

/** 'network' | 'cache' | null (let the browser handle it). */
function strategy(req) {
  if (req.method !== 'GET') return null;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return null;
  const base = new URL(self.registration.scope).pathname;
  const path = url.pathname.startsWith(base) ? url.pathname.slice(base.length) : url.pathname.replace(/^\//, '');
  if (req.mode === 'navigate') return path === '' || path === 'index.html' ? 'network' : null;
  if (path === 'data/site.json') return 'network'; // before the ?v= rule: live.js asks for site.json?v=<hash>
  if (path.startsWith('fonts/') || path.startsWith('thumbs/')) return 'static';
  if (url.searchParams.has('v')) return 'cache';
  return null;
}

// only complete same-origin answers (a redirected response can't answer a navigation)
const keep = (res) => res && res.ok && res.type === 'basic' && !res.redirected;

// data/site.json?v=<hash> is one file whatever its hash: keep a single copy, not one per data update
const keyOf = (req) => {
  const url = new URL(req.url);
  return url.pathname.endsWith('/data/site.json') ? url.origin + url.pathname : req;
};

async function put(req, res, cache = CACHE) {
  if (!keep(res)) return;
  const c = await caches.open(cache);
  await c.put(keyOf(req), res);
}

async function networkFirst(req) {
  const net = fetch(req).then((res) => { if (keep(res)) put(req, res.clone()); return res; });
  net.catch(() => {}); // a late failure after the cache answered is not an error
  const timeout = new Promise((resolve) => setTimeout(resolve, TIMEOUT));
  try {
    const res = await Promise.race([net, timeout]);
    if (res) return res;
  } catch { /* offline: try the cache */ }
  // the page is one document whatever its query (?ed=2&q=...), so any cached copy will do offline
  const hit = await caches.match(keyOf(req), { ignoreVary: true, ignoreSearch: req.mode === 'navigate' });
  return hit || net; // slow network and nothing cached: keep waiting for it
}

async function cacheFirst(req, cache = CACHE) {
  const hit = await caches.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (keep(res)) put(req, res.clone(), cache);
  return res;
}

self.addEventListener('fetch', (e) => {
  const s = strategy(e.request);
  if (s === 'network') e.respondWith(networkFirst(e.request));
  else if (s === 'cache') e.respondWith(cacheFirst(e.request));
  else if (s === 'static') e.respondWith(cacheFirst(e.request, STATIC));
});
