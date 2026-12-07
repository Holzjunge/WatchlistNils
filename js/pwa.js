// App fürs Handy: Service Worker anmelden, Hinweis auf neue Versionen, Offline-Banner, Daten-Caches leeren.
import { $, toast } from "./ui.js";

// Gleiche Namen wie in sw-core.js (tests/sw.test.js prüft das).
export const DATA_CACHES = ["wl-data", "wl-img"];
export const OFFLINE_TEXT = "Offline – du siehst den letzten Stand. Änderungen gehen gerade nicht.";
const RELOAD_KEY = "watchlist.swReloadAt";
const RELOAD_GUARD_MS = 10000;

/** Nur mit SW-Unterstützung und in sicherem Kontext (HTTPS oder localhost). */
export function canUseServiceWorker(win = globalThis) {
  return !!win.isSecureContext && !!win.navigator && "serviceWorker" in win.navigator;
}

/** Schon kurz vorher wegen eines Updates neu geladen? Dann nicht noch einmal (Schutz vor Neulade-Schleifen). */
export function reloadedRecently(lastAt, now = Date.now()) {
  const t = Number(lastAt);
  return Number.isFinite(t) && t > 0 && now - t >= 0 && now - t < RELOAD_GUARD_MS;
}

let updateToast = null;
let userAskedReload = false;

function offerUpdate(worker) {
  if (updateToast) return;
  updateToast = toast("Neue Version verfügbar", "info", {
    ms: 10 * 60 * 1000,
    action: {
      label: "Neu laden",
      onClick: () => {
        updateToast = null;
        userAskedReload = true;
        if (worker.state === "redundant") { location.reload(); return; }
        worker.postMessage({ type: "skip-waiting" });
      },
    },
  });
}

/** Meldet ./sw.js an (Scope = Ordner der Seite). Neue Version wartend → Hinweis „Neu laden“. */
export function registerServiceWorker() {
  if (!canUseServiceWorker()) return;
  const sw = navigator.serviceWorker;
  sw.addEventListener("controllerchange", () => {
    // Nur nach „Neu laden“ – nicht beim ersten Installieren (clients.claim) und höchstens einmal.
    if (!userAskedReload) return;
    userAskedReload = false;
    let last = null;
    try { last = sessionStorage.getItem(RELOAD_KEY); } catch { /* egal */ }
    if (reloadedRecently(last)) return;
    try { sessionStorage.setItem(RELOAD_KEY, String(Date.now())); } catch { /* egal */ }
    location.reload();
  });
  // updateViaCache "none": auch sw-core.js an GitHub Pages' HTTP-Cache (10 Min.) vorbei auf Updates prüfen.
  sw.register("./sw.js", { scope: "./", updateViaCache: "none" }).then((reg) => {
    if (reg.waiting && sw.controller) offerUpdate(reg.waiting);
    reg.addEventListener("updatefound", () => {
      const worker = reg.installing;
      if (!worker) return;
      worker.addEventListener("statechange", () => {
        if (worker.state === "installed" && sw.controller) offerUpdate(worker);
      });
    });
  }).catch((err) => console.warn("Service Worker", err));
}

/** Abmelden/Kontowechsel: TMDB-Daten und Poster aus allen Caches löschen (SW und Seite). */
export function clearDataCaches() {
  try { globalThis.navigator?.serviceWorker?.controller?.postMessage({ type: "clear-data" }); } catch { /* egal */ }
  if (!globalThis.caches) return Promise.resolve();
  return Promise.all(DATA_CACHES.map((n) => globalThis.caches.delete(n))).catch(() => {});
}

export function isOffline() {
  return globalThis.navigator?.onLine === false;
}

/** Fehler ohne HTTP-Status (fetch-TypeError) bei getrenntem Gerät → eigene Offline-Meldung statt „Keine Verbindung“. */
export function isOfflineError(err, online = globalThis.navigator?.onLine) {
  return !err?.status && online === false;
}

/** Banner unter der Kopfzeile, solange das Gerät offline ist (Live-Region, Text nur wenn offline). */
export function bindOfflineBanner() {
  const banner = $("offline-banner");
  if (!banner) return;
  const sync = () => {
    const off = isOffline();
    if (off && banner.textContent !== OFFLINE_TEXT) banner.textContent = OFFLINE_TEXT;
    if (!off && banner.textContent) banner.textContent = "";
  };
  window.addEventListener("online", sync);
  window.addEventListener("offline", sync);
  sync();
}
