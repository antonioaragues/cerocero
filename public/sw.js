/**
 * Offline support for the installable PWA (§2).
 * - The app shell and the latest edition are cached so the front page opens without network.
 * - Everything same-origin is network-first: readers always get the newest edition when online.
 * - Cross-origin requests (outlet photos) are left to the browser. Fonts are same-origin.
 */
const CACHE_NAME = "cerocero-v3";
const SHELL = [
  "/",
  "/styles.css",
  "/app.js",
  "/manifest.webmanifest",
  "/icon.svg",
  "/icon-192.png",
  "/fonts/public-sans-latin.woff2",
  "/fonts/source-serif-4-latin.woff2",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function isCacheable(url) {
  if (url.pathname.startsWith("/api/admin/")) return false;
  if (url.pathname.startsWith("/api/") && url.pathname !== "/api/edition") return false;
  return true;
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !isCacheable(url)) return;

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      try {
        const response = await fetch(request);
        // Shared story links (/historia/<id>) are a hand-off page, never the app shell
        const isSharePage = request.mode === "navigate" && url.pathname.startsWith("/historia/");
        if (response.ok && response.status === 200 && !isSharePage) {
          // Navigations are stored under "/" so any deep link opens offline
          const key = request.mode === "navigate" ? "/" : request;
          cache.put(key, response.clone());
        }
        return response;
      } catch (err) {
        const cached = await cache.match(request.mode === "navigate" ? "/" : request);
        if (cached) return cached;
        throw err;
      }
    })()
  );
});
