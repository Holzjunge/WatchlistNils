// Service Worker der Watchlist (liegt im Root, damit der Scope …/WatchlistNils/ umfasst).
// App-Shell nur aus dem versionierten Cache, TMDB-Daten Netz zuerst, Poster Cache zuerst. Nie gecacht: alles außer GET
// sowie Login/Auth-Endpunkte (siehe strategyFor in sw-core.js).
/* global WLSW */
importScripts("./sw-core.js");

const { VERSION, SHELL_CACHE, DATA_CACHE, IMG_CACHE, DATA_MAX, IMG_MAX, IMG_TRIM_EVERY, IMG_REFRESH_MS, SHELL, strategyFor } = self.WLSW;
const INDEX_URL = new URL("./index.html", self.registration.scope).href;

// Zählt jedes „clear-data“ hoch: Antworten, die vorher losgeschickt wurden, landen danach nicht mehr im Cache
// (sonst könnten Daten des alten Kontos nach dem Abmelden wieder auftauchen).
let generation = 0;

self.addEventListener("install", (event) => {
  // Erst alles laden, dann speichern (schlägt eine Datei fehl, scheitert die Installation, der alte SW bleibt).
  // ?v=VERSION und cache: "reload" umgehen HTTP-Cache und CDN (GitHub Pages: max-age 600); gespeichert wird
  // unter der normalen URL.
  event.waitUntil((async () => {
    const files = await Promise.all(SHELL.map(async (p) => {
      const res = await fetch(new Request(`${p}?v=${VERSION}`, { cache: "reload" }));
      if (!res.ok) throw new Error(`${p}: ${res.status}`);
      return [new URL(p, self.location).href, res];
    }));
    const cache = await caches.open(SHELL_CACHE);
    await Promise.all(files.map(([url, res]) => cache.put(url, res)));
  })());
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

// Kürzen kostet ein cache.keys() über alles: nur nach jeweils IMG_TRIM_EVERY neuen Einträgen pro Cache.
const putsSinceTrim = {};
function maybeTrim(name, max) {
  putsSinceTrim[name] = (putsSinceTrim[name] || 0) + 1;
  if (putsSinceTrim[name] < IMG_TRIM_EVERY) return Promise.resolve();
  putsSinceTrim[name] = 0;
  return trim(name, max);
}

/** Speichert nur, wenn seitdem nicht abgemeldet wurde; danach gelegentlich auf max kürzen. */
async function store(name, key, res, gen, max) {
  if (gen !== generation) return;
  const cache = await caches.open(name);
  if (gen !== generation) return;
  await cache.put(key, res);
  await maybeTrim(name, max);
}

// Die ganze App kommt aus EINEM versionierten Cache (index.html und alle Dateien passen immer zusammen).
// Neue Versionen kommen nur über einen neuen SW: dessen install lädt die komplette Shell (schlägt eine Datei fehl,
// bleibt der alte SW samt altem Cache). Kein Nachschreiben im Hintergrund, also keine gemischten Stände.
async function fromShell(url) {
  const cache = await caches.open(SHELL_CACHE);
  return cache.match(url);
}

// Seitenaufruf: index.html aus dem Shell-Cache, nur ohne Cache-Eintrag aus dem Netz.
async function navigate(event) {
  return (await fromShell(INDEX_URL)) || fetch(event.request);
}

// App-Dateien: aus dem Shell-Cache, sonst Netz (ohne zu speichern).
async function shell(event) {
  const req = event.request;
  return (await fromShell(req.url.split("?")[0])) || fetch(req);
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

const STAMP = "x-wl-cached-at";

/** Kopie der Antwort mit Zeitstempel (für „höchstens einmal am Tag nach hinten rücken“). */
async function stamped(res) {
  const headers = new Headers(res.headers);
  headers.set(STAMP, String(Date.now()));
  return new Response(await res.blob(), { status: res.status, statusText: res.statusText, headers });
}

// Poster: Cache zuerst, ungefähr „zuletzt benutzt“: ein Treffer wird höchstens einmal am Tag neu gespeichert und
// rückt damit ans Ende der Kürzungs-Reihenfolge. Geladen wird per CORS (keine undurchsichtigen Antworten, die den
// Speicher aufblähen); klappt CORS nicht, lädt der Browser das Bild normal und es wird nicht gespeichert.
async function image(event) {
  const req = event.request;
  const key = req.url;
  const gen = generation;
  const cached = await caches.match(key, { cacheName: IMG_CACHE });
  if (cached) {
    const at = Number(cached.headers.get(STAMP)) || 0;
    if (Date.now() - at > IMG_REFRESH_MS) {
      event.waitUntil(stamped(cached.clone()).then((r) => store(IMG_CACHE, key, r, gen, IMG_MAX)).catch(() => {}));
    }
    return cached;
  }
  let res;
  try {
    res = await fetch(key, { mode: "cors", credentials: "omit" });
  } catch {
    return fetch(req);
  }
  if (res.status === 200) event.waitUntil(stamped(res.clone()).then((r) => store(IMG_CACHE, key, r, gen, IMG_MAX)).catch(() => {}));
  return res;
}
