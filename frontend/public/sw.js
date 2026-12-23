/* RevierCockpit Service Worker – App-Shell + Assets offline, API niemals cachen. */
const CACHE_VERSION = "reviercockpit-v2";
const SHELL = [
  "/",
  "/index.html",
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-maskable-512.png",
  "/icons/apple-touch-icon-180.png",
  "/favicon.svg",
  "/favicon.ico",
];

// Beim Installieren index.html laden und alle gehashten Vite-Assets (JS/CSS)
// mit in den Cache legen – so startet die PWA schon nach dem ersten Besuch offline.
async function precacheApp() {
  const cache = await caches.open(CACHE_VERSION);
  const response = await fetch("/index.html", { cache: "reload" });
  if (!response.ok) {
    await cache.addAll(SHELL);
    return;
  }
  const html = await response.clone().text();
  await cache.put("/index.html", response.clone());
  await cache.put("/", response);
  const assets = new Set();
  const re = /(?:src|href)=["'](\/assets\/[^"']+)["']/g;
  let match;
  while ((match = re.exec(html)) !== null) assets.add(match[1]);
  const staticShell = SHELL.filter((url) => url !== "/" && url !== "/index.html");
  await Promise.all([
    ...staticShell.map((url) => cache.add(url)),
    ...[...assets].map((url) => cache.add(url)),
  ]);
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    precacheApp()
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith("reviercockpit-") && key !== CACHE_VERSION)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (
    url.pathname.startsWith("/api/") ||
    url.pathname === "/health" ||
    url.pathname === "/sw.js"
  ) {
    return;
  }

  // Gehashte Vite-Assets: cache-first (unveränderlich pro Build).
  if (url.pathname.startsWith("/assets/")) {
    event.respondWith(
      caches.match(request).then(
        (hit) =>
          hit ||
          fetch(request).then((res) => {
            if (res && res.ok) {
              const copy = res.clone();
              caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy));
            }
            return res;
          })
      )
    );
    return;
  }

  // Navigationen und App-Shell: network-first, offline auf gecachte Shell.
  event.respondWith(
    fetch(request)
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          const cacheKey = request.mode === "navigate" ? "/index.html" : request;
          caches.open(CACHE_VERSION).then((cache) => cache.put(cacheKey, copy));
        }
        return res;
      })
      .catch(async () => {
        const direct = await caches.match(request);
        if (direct) return direct;
        if (request.mode === "navigate") {
          const shell = await caches.match("/index.html");
          if (shell) return shell;
        }
        return new Response(
          "RevierCockpit ist offline. Bitte später erneut versuchen.",
          { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } }
        );
      })
  );
});
