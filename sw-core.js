// Gemeinsamer Kern des Service Workers: Cache-Namen, App-Shell-Liste und die Entscheidung, wie eine Anfrage
// behandelt wird. Klassisches Skript (kein Modul): sw.js lädt es per importScripts, die Unit-Tests per node:vm.
// Neue Datei unter js/, css/, img/ oder fonts/ (*.woff2)? → in SHELL eintragen (tests/sw.test.js prüft das).
// VERSION ist ein Inhalts-Hash der Shell: nach jeder Änderung `node tools/sw-version.mjs` (npm test prüft es).
// Nur ein neuer Hash bringt eine neue Version: der neue SW lädt die komplette Shell in einen neuen Cache.
(function (root) {
  "use strict";

  const VERSION = "3653d6804afa";
  const SHELL_CACHE = `wl-shell-${VERSION}`;
  const DATA_CACHE = "wl-data";
  const IMG_CACHE = "wl-img";
  const DATA_MAX = 1000; // TMDB-Antworten (FIFO, ein erneutes Speichern rückt nach hinten)
  const IMG_MAX = 1000; // Poster und Logos (zuletzt benutzte bleiben, siehe sw.js)
  const IMG_TRIM_EVERY = 25; // erst nach so vielen neuen Bildern kürzen
  const IMG_REFRESH_MS = 24 * 60 * 60 * 1000; // ein Treffer rückt höchstens einmal am Tag nach hinten

  // Pfade relativ zum Scope (…/WatchlistNils/).
  const SHELL = [
    "./index.html",
    "./manifest.webmanifest",
    "./css/fonts.css",
    "./css/style.css",
    "./css/recap.css",
    "./css/recapMore.css",
    "./css/compare.css",
    "./css/story.css",
    "./css/ui.css",
    "./css/toolbar.css",
    "./css/friends.css",
    "./css/tonight.css",
    "./css/rate.css",
    "./css/suggest.css",
    "./css/rewatch.css",
    "./css/admin.css",
    "./css/legal.css",
    "./fonts/bricolage-latin.woff2",
    "./fonts/bricolage-latin-ext.woff2",
    "./img/no-poster.svg",
    "./img/icons/icon.svg",
    "./img/icons/icon-180.png",
    "./img/icons/icon-192.png",
    "./img/icons/icon-512.png",
    "./img/icons/icon-maskable-512.png",
    "./js/actions.js",
    "./js/app.js",
    "./js/authCheck.js",
    "./js/compare.js",
    "./js/config.js",
    "./js/creditsCache.js",
    "./js/icons.js",
    "./js/importCsv.js",
    "./js/importModel.js",
    "./js/importParse.js",
    "./js/insights.js",
    "./js/legal.js",
    "./js/logic.js",
    "./js/menuKeys.js",
    "./js/myProviders.js",
    "./js/mySuggestPrefs.js",
    "./js/newProviders.js",
    "./js/paging.js",
    "./js/pick.js",
    "./js/providerLinks.js",
    "./js/providerPrefs.js",
    "./js/pwa.js",
    "./js/rateQueue.js",
    "./js/rewatch.js",
    "./js/runtimeCache.js",
    "./js/seenLoad.js",
    "./js/seenRemove.js",
    "./js/seenRemoveCore.js",
    "./js/seenSave.js",
    "./js/share.js",
    "./js/state.js",
    "./js/stats.js",
    "./js/store.js",
    "./js/suggest.js",
    "./js/suggestPrefs.js",
    "./js/taste.js",
    "./js/tmdb.js",
    "./js/ui.js",
    "./js/usage.js",
    "./js/views/adminUsers.js",
    "./js/views/cardRemove.js",
    "./js/views/cards.js",
    "./js/views/compareScenes.js",
    "./js/views/compareView.js",
    "./js/views/detail.js",
    "./js/views/friends.js",
    "./js/views/genreDialog.js",
    "./js/views/importRecord.js",
    "./js/views/importReview.js",
    "./js/views/importRow.js",
    "./js/views/importSave.js",
    "./js/views/importView.js",
    "./js/views/insights.js",
    "./js/views/insightsCards.js",
    "./js/views/insightsCharts.js",
    "./js/views/insightsUndated.js",
    "./js/views/legal.js",
    "./js/views/rate.js",
    "./js/views/rateCard.js",
    "./js/views/rateControls.js",
    "./js/views/rateHistory.js",
    "./js/views/recapFrame.js",
    "./js/views/recapScenes.js",
    "./js/views/recapScenesMore.js",
    "./js/views/rewatch.js",
    "./js/views/list.js",
    "./js/views/menu.js",
    "./js/views/nav.js",
    "./js/views/newAvail.js",
    "./js/views/providersDialog.js",
    "./js/views/search.js",
    "./js/views/seen.js",
    "./js/views/seenDialog.js",
    "./js/views/selection.js",
    "./js/views/share.js",
    "./js/views/sort.js",
    "./js/views/story.js",
    "./js/views/storyShare.js",
    "./js/views/storyShareLayout.js",
    "./js/views/suggest.js",
    "./js/views/suggestLoad.js",
    "./js/views/tiles.js",
    "./js/views/tonight.js",
  ];
  const SHELL_SET = new Set(SHELL.map((p) => p.slice(2)));

  /** Login/Auth bei TMDB: nie cachen (v3 /authentication…, v4 /4/auth…, Token- und Session-Pfade). */
  function isAuthPath(pathname) {
    return /^\/3\/authentication(\/|$)/.test(pathname)
      || /^\/4\/auth(\/|$)/.test(pathname)
      || /request_token|access_token/.test(pathname)
      || /(^|\/)session(\/|$)/.test(pathname);
  }

  /**
   * Wie behandelt der SW diese Anfrage? → "pass" (nicht anfassen), "navigate" (Netz zuerst, sonst index.html),
   * "shell" (App-Datei: nur aus dem versionierten Cache), "data" (TMDB-API: Netz zuerst, sonst Cache),
   * "image" (TMDB-Bilder: Cache zuerst, begrenzt).
   * opts: {mode: request.mode, scope: registration.scope}
   */
  function strategyFor(url, method, opts) {
    const { mode = "", scope = "" } = opts || {};
    if (String(method || "GET").toUpperCase() !== "GET") return "pass";
    let u;
    try { u = new URL(url); } catch (e) { return "pass"; }
    if (u.protocol !== "https:" && u.protocol !== "http:") return "pass";
    if (u.hostname === "api.themoviedb.org") return isAuthPath(u.pathname) ? "pass" : "data";
    if (u.hostname === "image.tmdb.org") return u.protocol === "https:" ? "image" : "pass";
    let s;
    try { s = new URL(scope); } catch (e) { return "pass"; }
    if (u.origin !== s.origin || !u.pathname.startsWith(s.pathname)) return "pass";
    const rel = u.pathname.slice(s.pathname.length);
    // Nur die App selbst (Ordner oder index.html) kommt aus dem Cache; andere Seiten im Scope normal laden.
    if (mode === "navigate") return rel === "" || rel === "index.html" ? "navigate" : "pass";
    return SHELL_SET.has(rel) && rel !== "index.html" ? "shell" : "pass";
  }

  root.WLSW = { VERSION, SHELL_CACHE, DATA_CACHE, IMG_CACHE, DATA_MAX, IMG_MAX, IMG_TRIM_EVERY, IMG_REFRESH_MS, SHELL, isAuthPath, strategyFor };
})(typeof self !== "undefined" ? self : globalThis);
