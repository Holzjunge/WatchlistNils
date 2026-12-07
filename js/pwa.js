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

export const UPDATE_CHECK_MS = 60 * 60 * 1000;

/** Beim Zurückkehren zur App höchstens einmal pro Stunde nach einer neuen Version fragen. */
export function updateCheckDue(lastAt, now = Date.now()) {
  return !(lastAt > 0) || now - lastAt >= UPDATE_CHECK_MS || now < lastAt;
}

let updateToast = null;
let reloadReason = null; // "user" (Klick auf „Neu laden“) oder "startup" (wartende Version beim Start)

/** Ist dieser SW schon aktiv (z. B. über einen anderen Tab)? Dann bringt skip-waiting nichts mehr: gleich neu laden. */
export function alreadyActive(state, isController) {
  return isController || state === "activating" || state === "activated" || state === "redundant";
}

function activate(worker, reason) {
  reloadReason = reason;
  if (alreadyActive(worker.state, navigator.serviceWorker.controller === worker)) { reloadNow(); return; }
  worker.postMessage({ type: "skip-waiting" });
  // Wird die Version beim Start nicht aktiv (Browser hält den alten SW noch), bleibt der Hinweis „Neu laden“.
  if (reason === "startup") {
    setTimeout(() => { if (reloadReason === "startup") { reloadReason = null; offerUpdate(worker); } }, 3000);
  }
}

function reloadNow() {
  const reason = reloadReason;
  reloadReason = null;
  if (reason === "startup") {
    // Automatisch höchstens einmal in 10 s (Schutz vor Neulade-Schleifen); ein Klick des Nutzers lädt immer.
    let last = null;
    try { last = sessionStorage.getItem(RELOAD_KEY); } catch { /* egal */ }
    if (reloadedRecently(last)) return;
    try { sessionStorage.setItem(RELOAD_KEY, String(Date.now())); } catch { /* egal */ }
  }
  location.reload();
}

/** Nach dem Laden der Seite und einer kurzen Pause (laufende Update-Prüfung des Browsers abwarten). */
function whenSettled(fn) {
  const later = () => setTimeout(fn, 300);
  if (document.readyState === "complete") later();
  else window.addEventListener("load", later, { once: true });
}

function offerUpdate(worker) {
  if (updateToast && updateToast.el.isConnected) return; // abgelaufene/geschlossene Hinweise kommen wieder
  updateToast = toast("Neue Version verfügbar", "info", {
    ms: 10 * 60 * 1000,
    action: { label: "Neu laden", onClick: () => { updateToast = null; activate(worker, "user"); } },
  });
}

/**
 * Meldet ./sw.js an (Scope = Ordner der Seite). Wartet beim Start schon eine neue Version, wird sie sofort aktiv
 * (ein Neuladen), außer applyWaiting ist false (z. B. mitten in der Anmeldung) – dann wie während der Sitzung:
 * Hinweis „Neue Version verfügbar“ mit „Neu laden“.
 */
export function registerServiceWorker({ applyWaiting = true } = {}) {
  if (!canUseServiceWorker()) return;
  const sw = navigator.serviceWorker;
  let hadController = !!sw.controller;
  sw.addEventListener("controllerchange", () => {
    // Nach „Neu laden“ bzw. beim Start: neu laden. Erstes Installieren (clients.claim): nichts tun.
    if (reloadReason) { reloadNow(); return; }
    if (!hadController) { hadController = true; return; }
    // Ein anderer Tab hat die neue Version aktiviert: diese Seite läuft noch alt → Hinweis zum Neuladen.
    if (updateToast && updateToast.el.isConnected) return;
    updateToast = toast("Neue Version verfügbar", "info", {
      ms: 10 * 60 * 1000,
      action: { label: "Neu laden", onClick: () => { updateToast = null; location.reload(); } },
    });
  });
  // updateViaCache "none": auch sw-core.js an GitHub Pages' HTTP-Cache (10 Min.) vorbei auf Updates prüfen.
  sw.register("./sw.js", { scope: "./", updateViaCache: "none" }).then((reg) => {
    if (reg.waiting && sw.controller) {
      if (applyWaiting) whenSettled(() => reg.waiting && activate(reg.waiting, "startup"));
      else offerUpdate(reg.waiting);
    }
    reg.addEventListener("updatefound", () => {
      const worker = reg.installing;
      if (!worker) return;
      worker.addEventListener("statechange", () => {
        if (worker.state === "installed" && sw.controller) offerUpdate(worker);
      });
    });
    let lastCheck = Date.now(); // register() prüft gerade selbst
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState !== "visible" || !updateCheckDue(lastCheck)) return;
      lastCheck = Date.now();
      reg.update().catch(() => { /* offline o. Ä. – beim nächsten Mal */ });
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

export const OFFLINE_ERROR = "Du bist offline. Versuch es noch einmal, sobald du wieder online bist.";

/** Fehlertext für eine Aktion: offline (ohne HTTP-Status) die klare Offline-Meldung, sonst text. */
export function offlineOr(err, text, online = globalThis.navigator?.onLine) {
  if (!isOfflineError(err, online)) return text;
  return `${text}${/[.!?]$/.test(text) ? "" : "."} ${OFFLINE_ERROR}`;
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
