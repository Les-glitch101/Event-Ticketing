// A door that keeps working with no connection. It caches the check-in page and
// the scripts that page needs, so reloading it offline still renders and
// hydrates.
// The ticket data is not cached here: the page keeps its signed bundle in
// IndexedDB.
//
// The saved page and its scripts are stored as one set, from one build. A page
// whose scripts come from a different build is the worst state this worker can
// leave behind: the server's HTML arrives, the page paints, and React never
// takes over, so the volunteer sees the loading line with no form under it and
// nothing to scan, online or off.
const CACHE = "door-v5";
// The check-in page is the only door now. /door redirects there, so it is not
// cached: a saved redirect would send an offline phone nowhere.
const DOOR_PATH = /^\/organiser\/events\/[^/]+\/checkin$/;
const ASSET_PATH = /^\/_next\/static\//;

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      // Older caches hold page and chunk sets from different builds, which is
      // exactly the dead door this version exists to stop serving.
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

  if (ASSET_PATH.test(url.pathname)) {
    event.respondWith(asset(request));
    return;
  }

  if (DOOR_PATH.test(url.pathname) && request.mode === "navigate") {
    event.respondWith(doorPage(request));
  }
});

// The page asks for this after the service worker is ready, and it is the only
// thing that writes a page into the cache.
self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || data.type !== "cache-door" || typeof data.url !== "string") {
    return;
  }

  event.waitUntil(
    cacheDoorPage(data.url, Array.isArray(data.urls) ? data.urls : []),
  );
});

// A phone with one bar of signal can sit on a request for a minute. The door is
// on the device, so the server gets a short wait and then the saved page is
// used.
const PAGE_TIMEOUT_MS = 3_000;

// With a connection the server's own page is used, because the saved copy
// belongs to whatever build was current when it was stored, and its scripts may
// have moved on since. Offline, or behind a captive portal that does not answer,
// the saved page is the door. Network-first was the wrong way round when the
// answer was allowed to be anything: a portal page or a sign-in redirect was
// returned and then cached over the copy that worked. Here only a real door page
// from this origin is taken, and the short wait keeps it from costing a venue
// anything.
async function doorPage(request) {
  const fresh = await fetchDoorPage(request);
  if (fresh) {
    return fresh;
  }

  const cache = await caches.open(CACHE);
  const saved = await cache.match(request, { ignoreSearch: true });
  if (saved) {
    return saved;
  }

  return new Response(
    "This door has not been saved on this device yet. Open it once with a connection.",
    { status: 503, headers: { "content-type": "text/plain; charset=utf-8" } },
  );
}

async function fetchDoorPage(request) {
  try {
    const response = await fetch(request, {
      signal: AbortSignal.timeout(PAGE_TIMEOUT_MS),
    });
    if (response.ok && isDoorResponse(request, response)) {
      return response;
    }
  } catch {
    // No connection, or one that never answered.
  }
  return null;
}

function isDoorResponse(request, response) {
  if (!response.url) {
    return false;
  }
  const landed = new URL(response.url);
  if (landed.origin !== self.location.origin) {
    return false;
  }
  if (landed.pathname !== new URL(request.url).pathname) {
    return false;
  }
  return (response.headers.get("content-type") ?? "").includes("text/html");
}

// Read the page and every build URL it names. Next also names chunks inside its
// inline payload, which a tag scan would miss, and a chunk missing from this set
// is a page that renders and never hydrates.
async function readDoorPage(url) {
  const response = await fetch(url, { credentials: "same-origin" });
  if (!response.ok || !isDoorResponse({ url: url.href }, response)) {
    return null;
  }

  const html = await response.clone().text();
  const names = new Set();
  for (const match of html.matchAll(/\/_next\/static\/[^"'\\\s>]+/g)) {
    names.add(match[0]);
  }
  return { response, names };
}

// Store every script the page needs, and say whether that worked. A cached copy
// is reused: build output is content-addressed, so a name that is already here
// is the same file.
async function cacheAssets(cache, url, names) {
  for (const name of names) {
    const assetUrl = new URL(name, url);
    if (assetUrl.origin !== self.location.origin) {
      continue;
    }
    if (await cache.match(assetUrl.pathname, { ignoreSearch: true })) {
      continue;
    }
    try {
      const response = await fetch(assetUrl, { credentials: "same-origin" });
      if (response.ok) {
        await cache.put(assetUrl.pathname, response);
      }
    } catch {
      // The phone lost its signal part-way through. Nothing is stored for this
      // attempt, so the page already on the device stays the one that is used.
      return false;
    }
  }
  return true;
}

async function cacheDoorPage(page, reported) {
  const cache = await caches.open(CACHE);
  const url = new URL(page, self.location.origin);
  if (url.origin !== self.location.origin) {
    return;
  }

  // The page is read again after its scripts are stored, because a development
  // server recompiles while this runs and hands out new chunk names as it goes.
  // Storing a page whose scripts were fetched from an earlier build is what made
  // the door show a loading line for ever, so that set is never kept: the second
  // read has to name the same files as the first before anything is written.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    let first;
    try {
      first = await readDoorPage(url);
    } catch {
      return;
    }
    if (!first) {
      return;
    }

    const names = new Set(first.names);
    for (const entry of reported) {
      if (typeof entry === "string" && ASSET_PATH.test(new URL(entry, url).pathname)) {
        names.add(new URL(entry, url).pathname);
      }
    }

    if (!(await cacheAssets(cache, url, names))) {
      return;
    }

    let second;
    try {
      second = await readDoorPage(url);
    } catch {
      return;
    }
    if (!second) {
      return;
    }

    const settled = [...second.names].every((name) => names.has(name));
    if (!settled) {
      // The server moved on mid-fill. One more pass, with the newer names.
      continue;
    }

    await cache.put(url.pathname, second.response);
    return;
  }
}

// Build output is fetched while the phone has a connection and read from the
// cache when it does not. Serving the saved copy first was wrong: a development
// server hands out the same chunk names for different code, so a page opened
// after a rebuild was given the previous build's scripts, and it painted without
// ever hydrating. The cache is still written on the way through, so the copies
// used offline are the ones this build actually loaded.
async function asset(request) {
  const cache = await caches.open(CACHE);

  if (self.navigator.onLine !== false) {
    try {
      const response = await fetch(request);
      if (response.ok) {
        await cache.put(request, response.clone());
      }
      return response;
    } catch {
      // The connection dropped between the check and the request.
    }
  }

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
