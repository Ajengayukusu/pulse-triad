// Pulse Triad service worker: offline booth hardening.
//
// Strategy:
// - Navigations are network-first, falling back to the cached index.html,
//   so a booth machine that loses its network still opens the game (and a
//   machine with network always gets the freshest page).
// - Same-origin assets (hashed JS/CSS, manifest, icons) are cache-first and
//   cached at runtime, so after the first successful load the whole game
//   runs offline. Hashed asset names make cache-first safe: a new build
//   references new URLs.
// - Fonts are self-hosted same-origin (fonts/ Russo One + Chakra Petch)
//   and cached like other same-origin assets, so offline typography is
//   identical. Any cross-origin request is left to the network.
// - Caches are versioned; old versions are deleted on activate. Bump
//   CACHE_VERSION when this file's strategy changes.
//
// The worker is registered (production builds only) with the app base URL
// as its scope, so it works both at a domain root and under a project path
// such as /pulse-triad/ on GitHub Pages. All URLs below are relative to
// the worker's own location for the same reason.

const CACHE_VERSION = "pulse-triad-v1";
const SHELL = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./fonts/RussoOne.ttf",
  "./fonts/ChakraPetch-Regular.ttf",
  "./fonts/ChakraPetch-SemiBold.ttf",
  "./fonts/ChakraPetch-Bold.ttf",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_VERSION);
      // Cache the shell piece by piece: one missing file must not fail
      // the whole install.
      await Promise.allSettled(SHELL.map((url) => cache.add(url)));
      // The hashed JS/CSS bundle names are only known from index.html.
      // Parse them out and cache them now, so the game is offline-ready
      // after the very first visit instead of the second.
      try {
        const res = await fetch("./index.html", { cache: "no-cache" });
        if (res.ok) {
          const html = await res.clone().text();
          await cache.put("./index.html", res);
          const urls = new Set();
          for (const match of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
            const url = new URL(match[1], self.registration.scope);
            if (url.origin === self.location.origin) urls.add(url.href);
          }
          await Promise.allSettled([...urls].map((url) => cache.add(url)));
        }
      } catch {
        // Offline during install: the runtime cache will fill in later.
      }
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith("pulse-triad-") && key !== CACHE_VERSION)
          .map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // fonts etc.: network only

  if (request.mode === "navigate") {
    // Network-first navigation with cached-index fallback.
    event.respondWith(
      (async () => {
        try {
          const res = await fetch(request);
          if (res.ok) {
            const cache = await caches.open(CACHE_VERSION);
            await cache.put("./index.html", res.clone());
          }
          return res;
        } catch {
          const cache = await caches.open(CACHE_VERSION);
          const cached =
            (await cache.match("./index.html")) || (await cache.match("./"));
          if (cached) return cached;
          throw new Error("Offline and no cached index.html yet");
        }
      })(),
    );
    return;
  }

  // Cache-first for same-origin assets, filling the cache at runtime.
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_VERSION);
      const cached = await cache.match(request, { ignoreSearch: true });
      if (cached) return cached;
      const res = await fetch(request);
      if (res.ok) await cache.put(request, res.clone());
      return res;
    })(),
  );
});
