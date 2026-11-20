// A door that keeps working with no connection. It caches the door page and the
// scripts that page needs, so reloading it offline still renders and hydrates.
// The ticket data is not cached here: the page keeps its signed bundle in
// IndexedDB.
const CACHE = "door-v2";
const DOOR_PATH = /^\/organiser\/events\/[^/]+\/door$/;
const ASSET_PATH = /^\/_next\/static\//;

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      // Older versions kept a partial set of chunks; drop them.
      const names = await caches.keys();
      await Promise.all(
        names.filter((name) => name !== CACHE).map((name) => caches.delete(name)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") {
    return;
  }

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) {
    return;
  }

  // Build output is content-addressed, so a cached copy is never stale.
  if (ASSET_PATH.test(url.pathname)) {
    event.respondWith(cacheFirst(request));
    return;
  }

  // A reload of the door with no connection falls back to the saved page.
  if (DOOR_PATH.test(url.pathname) && request.mode === "navigate") {
    event.respondWith(networkFirst(request));
  }
});

// The page asks for this after the service worker is ready. The page is fetched
// once and read for every script and stylesheet it names, because on a first
// visit the worker starts too late to see those requests, and the page's own
// list of loaded resources misses chunks that load later.
self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || data.type !== "cache-door" || typeof data.url !== "string") {
    return;
  }

  event.waitUntil(cacheDoorPage(data.url, Array.isArray(data.urls) ? data.urls : []));
});

async function cacheDoorPage(page, reported) {
  const cache = await caches.open(CACHE);
  const url = new URL(page, self.location.origin);
  if (url.origin !== self.location.origin) {
    return;
  }

  const assets = new Set(
    reported.filter((entry) => typeof entry === "string" && ASSET_PATH.test(new URL(entry, url).pathname)),
  );

  try {
    const response = await fetch(url, { credentials: "same-origin" });
    if (!response.ok) {
      return;
    }

    const html = await response.clone().text();
    await cache.put(url.pathname, response);

    for (const match of html.matchAll(/(?:src|href)="(\/_next\/static\/[^"]+)"/g)) {
      assets.add(match[1]);
    }
  } catch {
    // Offline already: whatever was collected stays.
  }

  for (const asset of assets) {
    const assetUrl = new URL(asset, url);
    if (assetUrl.origin !== self.location.origin) {
      continue;
    }
    try {
      const response = await fetch(assetUrl, { credentials: "same-origin" });
      if (response.ok) {
        await cache.put(assetUrl.pathname, response);
      }
    } catch {
      // Skip it; a later online visit fills the gap.
    }
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request, { ignoreSearch: true });
  if (hit) {
    return hit;
  }
  const response = await fetch(request);
  if (response.ok) {
    await cache.put(request, response.clone());
  }
  return response;
}

async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response.ok) {
      await cache.put(request, response.clone());
    }
    return response;
  } catch {
    const hit = await cache.match(request, { ignoreSearch: true });
    if (hit) {
      return hit;
    }
    return new Response(
      "This door has not been saved on this device yet. Open it once with a connection.",
      { status: 503, headers: { "content-type": "text/plain; charset=utf-8" } },
    );
  }
}
