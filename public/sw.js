/**
 * Shows saved articles when there is no connection. A browser gets this script only after its reader
 * saved an article; `src/lib/offline.ts` puts the pages and everything they need into the cache.
 *
 * With a connection everything comes from the network as if this script did not exist, so nobody
 * sees an old page.
 */
const CACHE = "devlogia-offline";
/** How long a stored page waits for a slow network. */
const PATIENCE_MS = 5000;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

async function findStored(request) {
  const cache = await caches.open(CACHE);
  const isPage = request.mode === "navigate";
  const stored = await cache.match(request, { ignoreVary: true, ignoreSearch: isPage });
  if (stored) {
    return stored;
  }
  const { pathname, searchParams } = new URL(request.url);
  if (pathname === "/_next/image") {
    // One size of every picture is stored, and the screen may ask for another.
    const picture = searchParams.get("url");
    const other = (await cache.keys()).find((key) => new URL(key.url).searchParams.get("url") === picture);
    return other && cache.match(other, { ignoreVary: true });
  }
  return undefined;
}

async function offlinePage(request) {
  const isIndonesian = /^\/id(\/|$)/.test(new URL(request.url).pathname);
  const cache = await caches.open(CACHE);
  // The app starts in English, whatever language its reader saved an article in.
  const [first, second] = isIndonesian ? ["/id/offline", "/offline"] : ["/offline", "/id/offline"];
  return (await cache.match(first, { ignoreVary: true })) ?? cache.match(second, { ignoreVary: true });
}

async function answerPage(request) {
  const network = fetch(request);
  const stored = await findStored(request);
  if (!stored) {
    return network.catch(async (error) => (await offlinePage(request)) ?? Promise.reject(error));
  }
  const patience = new Promise((resolve) => setTimeout(resolve, PATIENCE_MS, stored));
  const answer = await Promise.race([network, patience]).catch(() => stored);
  return answer.status >= 500 ? stored : answer;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const { origin, pathname } = new URL(request.url);
  if (request.method !== "GET" || origin !== self.location.origin || /^\/(api|admin)(\/|$)/.test(pathname)) {
    return;
  }
  if (request.mode === "navigate") {
    event.respondWith(answerPage(request));
  } else if (/^\/(_next\/(static|image)|uploads)(\/|$)/.test(pathname)) {
    event.respondWith(fetch(request).catch(async (error) => (await findStored(request)) ?? Promise.reject(error)));
  }
});
