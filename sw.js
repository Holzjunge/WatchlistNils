// Service Worker der Watchlist (liegt im Root, damit der Scope …/WatchlistNils/ umfasst).
// App-Shell vorab im Cache, TMDB-Daten Netz zuerst, Poster Cache zuerst. Nie gecacht: alles außer GET
// sowie Login/Auth-Endpunkte (siehe strategyFor in sw-core.js).
/* global WLSW */
importScripts("./sw-core.js");

const { SHELL_CACHE, DATA_CACHE, IMG_CACHE, DATA_MAX, IMG_MAX, SHELL, strategyFor } = self.WLSW;
const INDEX_URL = new URL("./index.html", self.registration.scope).href;

// Zählt jedes „clear-data“ hoch: Antworten, die vorher losgeschickt wurden, landen danach nicht mehr im Cache
// (sonst könnten Daten des alten Kontos nach dem Abmelden wieder auftauchen).
let generation = 0;

self.addEventListener("install", (event) => {
  // cache: "reload" umgeht den HTTP-Cache (GitHub Pages: max-age 600), damit die neue Version wirklich neu ist.
  event.waitUntil(caches.open(SHELL_CACHE).then((c) => c.addAll(SHELL.map((p) => new Request(p, { cache: "reload" })))));
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((n) => n.startsWith("wl-shell-") && n !== SHELL_CACHE).map((n) => caches.delete(n)));
    await self.clients.claim();
  })());
});

self.addEventListener("message", (event) => {
  const type = event.data && event.data.type;
  if (type === "skip-waiting") self.skipWaiting();
  if (type === "clear-data") {
    generation++;
    event.waitUntil(Promise.all([caches.delete(DATA_CACHE), caches.delete(IMG_CACHE)]));
  }
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const kind = strategyFor(req.url, req.method, { mode: req.mode, scope: self.registration.scope });
  if (kind === "navigate") event.respondWith(navigate(event));
  else if (kind === "shell") event.respondWith(shell(event));
  else if (kind === "data") event.respondWith(data(event));
  else if (kind === "image") event.respondWith(image(event));
  // "pass": der Browser lädt normal, nichts wird gespeichert
});

/** Ältestes zuerst löschen, bis höchstens max Einträge übrig sind. */
async function trim(name, max) {
  const cache = await caches.open(name);
  const keys = await cache.keys();
  await Promise.all(keys.slice(0, Math.max(0, keys.length - max)).map((k) => cache.delete(k)));
}

/** Speichert nur, wenn seitdem nicht abgemeldet wurde; danach auf max kürzen. */
async function store(name, key, res, gen, max) {
  if (gen !== generation) return;
  const cache = await caches.open(name);
  if (gen !== generation) return;
  await cache.put(key, res);
  if (max) await trim(name, max);
}

// Seitenaufruf: Netz zuerst (neue index.html sofort), offline die zuletzt gespeicherte index.html.
async function navigate(event) {
  const req = event.request;
  try {
    const res = await fetch(req);
    const path = new URL(req.url).pathname;
    const scopePath = new URL(self.registration.scope).pathname;
    if (res.ok && !res.redirected && (path === scopePath || path === `${scopePath}index.html`)) {
      event.waitUntil(caches.open(SHELL_CACHE).then((c) => c.put(INDEX_URL, res.clone())));
    }
    return res;
  } catch (err) {
    const cached = await caches.match(INDEX_URL, { cacheName: SHELL_CACHE }) || await caches.match(INDEX_URL);
    if (cached) return cached;
    throw err;
  }
}

// App-Dateien: sofort aus dem Cache, im Hintergrund neu holen (nächster Start hat die neue Datei).
async function shell(event) {
  const req = event.request;
  const key = req.url.split("?")[0];
  const cache = await caches.open(SHELL_CACHE);
  const cached = await cache.match(key);
  const fresh = fetch(key, { cache: "no-cache", credentials: "same-origin" }).then((res) => {
    if (res.ok && !res.redirected) return cache.put(key, res.clone()).then(() => res);
    return res;
  });
  if (cached) {
    event.waitUntil(fresh.catch(() => {}));
    return cached;
  }
  return fresh;
}

// TMDB-API (nur GET, ohne Auth): Netz zuerst, offline die letzte Antwort. Fehler-Antworten werden nicht gespeichert.
async function data(event) {
  const req = event.request;
  const gen = generation;
  try {
    const res = await fetch(req);
    if (res.status === 200) event.waitUntil(store(DATA_CACHE, req, res.clone(), gen, DATA_MAX).catch(() => {}));
    return res;
  } catch (err) {
    const cached = await caches.match(req, { cacheName: DATA_CACHE, ignoreVary: true });
    if (cached) return cached;
    throw err;
  }
}

// Poster: Cache zuerst. Geladen wird per CORS (keine undurchsichtigen Antworten, die den Speicher aufblähen);
// klappt CORS nicht, lädt der Browser das Bild normal und es wird nicht gespeichert.
async function image(event) {
  const req = event.request;
  const key = req.url;
  const cached = await caches.match(key, { cacheName: IMG_CACHE });
  if (cached) return cached;
  const gen = generation;
  let res;
  try {
    res = await fetch(key, { mode: "cors", credentials: "omit" });
  } catch {
    return fetch(req);
  }
  if (res.status === 200) event.waitUntil(store(IMG_CACHE, key, res.clone(), gen, IMG_MAX).catch(() => {}));
  return res;
}
