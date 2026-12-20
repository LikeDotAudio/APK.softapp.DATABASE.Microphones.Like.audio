/* The service worker: the thing that makes the site installable, and useful
 * on a train.
 *
 * Network first, cache second. A cache-first shell is faster by a few
 * milliseconds and wrong for weeks — a stale copy of main.js against a fresh
 * data file is a bug nobody can reproduce. So every request goes to the
 * network, the answer is filed as it passes, and the cache only speaks when
 * the network cannot.
 *
 * Only this origin is cached. The photographs come from someone else's CDN;
 * they are their bandwidth to serve and not ours to hoard.
 *
 * Bump CACHE when the shell changes shape — activate then sweeps every older
 * cache away.
 */

const CACHE = "mic-v3";

/* Enough to open the app cold with no network: the page, its stylesheet, its
   entry script and the icon. Every other module and data file joins the cache
   the first time it is fetched. */
const SHELL = [
  "./",
  "./index.html",
  "./vendor/apk-contracts/apk-tokens.css",
  "./vendor/apk-contracts/apk-contracts.global.js",
  "./vendor/apk-softapp/apk-softapp.js",
  "./css/app.css",
  "./js/main.js",
  "./icon.svg",
  "./manifest.webmanifest",
];

self.addEventListener("install", (installEvent) => {
  installEvent.waitUntil(
    caches.open(CACHE)
      // addAll is all-or-nothing; one 404 would leave the worker uninstalled,
      // so each file is allowed to fail on its own.
      .then((cache) => Promise.all(SHELL.map((url) => cache.add(url).catch(() => {}))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (activateEvent) => {
  activateEvent.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (fetchEvent) => {
  const request = fetchEvent.request;
  if (request.method !== "GET") return;
  if (new URL(request.url).origin !== location.origin) return;

  fetchEvent.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() =>
        caches.match(request).then((hit) =>
          // A navigation to any route is still the same single page, so an
          // offline deep link lands on the app rather than a browser error.
          hit || (request.mode === "navigate" ? caches.match("./index.html") : undefined)
        )
      )
  );
});
