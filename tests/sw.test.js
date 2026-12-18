import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { DATA_CACHES, OFFLINE_TEXT, OFFLINE_ERROR, canUseServiceWorker, reloadedRecently, isOfflineError, alreadyActive, offlineOr, updateCheckDue, UPDATE_CHECK_MS } from "../js/pwa.js";
import { computeVersion } from "../tools/sw-version.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ctx = { URL }; // wie im Service Worker: URL ist global
vm.runInNewContext(fs.readFileSync(path.join(ROOT, "sw-core.js"), "utf8"), ctx);
const SW = ctx.WLSW;
const SCOPE = "https://holzjunge.github.io/WatchlistNils/";
const s = (url, method = "GET", mode = "cors") => SW.strategyFor(url, method, { mode, scope: SCOPE });

test("strategyFor: TMDB-API GET → data, schreibend nie", () => {
  const u = "https://api.themoviedb.org/3/account/42/watchlist/movies?page=1&language=de-DE&session_id=abc";
  assert.equal(s(u), "data");
  assert.equal(s("https://api.themoviedb.org/4/list/77"), "data");
  assert.equal(s("https://api.themoviedb.org/3/movie/1?append_to_response=watch/providers"), "data");
  for (const m of ["POST", "PUT", "DELETE", "PATCH", "post"]) assert.equal(s(u, m), "pass", m);
  assert.equal(s("https://api.themoviedb.org/3/account/42/watchlist", "POST"), "pass");
});

test("strategyFor: Auth-Endpunkte werden nie gecacht (auch bei GET)", () => {
  for (const u of [
    "https://api.themoviedb.org/3/authentication/token/new",
    "https://api.themoviedb.org/3/authentication/session/convert/4",
    "https://api.themoviedb.org/3/authentication",
    "https://api.themoviedb.org/4/auth/request_token",
    "https://api.themoviedb.org/4/auth/access_token",
    "https://api.themoviedb.org/3/foo/request_token",
    "https://api.themoviedb.org/3/session",
  ]) assert.equal(s(u), "pass", u);
  // session_id in der Query ist kein Auth-Endpunkt
  assert.equal(s("https://api.themoviedb.org/3/account/42/rated/tv?session_id=x"), "data");
  assert.equal(SW.isAuthPath("/3/account/42/watchlist/tv"), false);
});

test("strategyFor: Bilder, Shell, Navigation, Fremdes", () => {
  assert.equal(s("https://image.tmdb.org/t/p/w342/dune.jpg", "GET", "no-cors"), "image");
  assert.equal(s("http://image.tmdb.org/t/p/w342/dune.jpg"), "pass");
  assert.equal(s(`${SCOPE}js/app.js`), "shell");
  assert.equal(s(`${SCOPE}js/views/list.js?x=1`), "shell");
  assert.equal(s(`${SCOPE}css/style.css`), "shell");
  assert.equal(s(`${SCOPE}css/fonts.css`), "shell");
  assert.equal(s(`${SCOPE}fonts/bricolage-latin.woff2`), "shell");
  assert.equal(s(`${SCOPE}fonts/OFL.txt`), "pass");
  assert.equal(s(SCOPE, "GET", "navigate"), "navigate");
  assert.equal(s(`${SCOPE}?request_token=x`, "GET", "navigate"), "navigate");
  assert.equal(s(`${SCOPE}index.html`, "GET", "navigate"), "navigate");
  assert.equal(s(`${SCOPE}index.html#freund=12`, "GET", "navigate"), "navigate");
  // andere Seiten im Scope kommen nicht als App aus dem Cache
  assert.equal(s(`${SCOPE}docs/superpowers/plan.html`, "GET", "navigate"), "pass");
  assert.equal(s(`${SCOPE}tests/screenshots/liste-390.png`, "GET", "navigate"), "pass");
  assert.equal(s(`${SCOPE}manifest.webmanifest`, "GET", "navigate"), "pass");
  assert.equal(s(`${SCOPE}docs/README.md`), "pass"); // nicht in der Shell
  assert.equal(s(`${SCOPE}sw.js`), "pass");
  assert.equal(s("https://holzjunge.github.io/Anderes/js/app.js"), "pass"); // anderer Pfad, nicht im Scope
  assert.equal(s("https://holzjunge.github.io/Anderes/", "GET", "navigate"), "pass");
  assert.equal(s("https://fonts.googleapis.com/css2?family=x"), "pass");
  assert.equal(s("https://www.themoviedb.org/auth/access?request_token=x", "GET", "navigate"), "pass");
  assert.equal(s("data:image/png;base64,AA"), "pass");
  assert.equal(s("kaputt"), "pass");
  assert.equal(SW.strategyFor(`${SCOPE}js/app.js`, "GET"), "pass"); // ohne Scope: lieber nichts tun
  // Nutzer-Übersicht (Cloudflare Worker): Meldung und Admin-Abfragen nie aus dem bzw. in den Cache
  assert.equal(s("https://watchlist-usage.example.workers.dev/ping", "POST"), "pass");
  assert.equal(s("https://watchlist-usage.example.workers.dev/users", "GET"), "pass");
  assert.equal(s("https://watchlist-usage.example.workers.dev/users/42", "DELETE"), "pass");
});

function listFiles(dir) {
  return fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? listFiles(`${dir}/${e.name}`) : [`${dir}/${e.name}`]);
}

test("App-Shell: jede Datei unter js/, css/, img/ und jede Schrift unter fonts/ ist vorab gecacht, alle Einträge existieren", () => {
  const shell = new Set(SW.SHELL);
  const fonts = listFiles("fonts").filter((f) => f.endsWith(".woff2")); // OFL.txt muss nicht in den Cache
  const missing = [...listFiles("js"), ...listFiles("css"), ...listFiles("img"), ...fonts, "index.html", "manifest.webmanifest"]
    .filter((f) => !shell.has(`./${f}`));
  assert.deepEqual(missing, [], "In sw-core.js SHELL eintragen");
  for (const p of SW.SHELL) {
    assert.ok(p.startsWith("./") && !p.includes(".."), p);
    assert.ok(fs.existsSync(path.join(ROOT, p)), `fehlt: ${p}`);
  }
  assert.equal(shell.size, SW.SHELL.length, "keine doppelten Einträge");
});

test("Cache-Namen: versionierte Shell, Daten-Caches wie in js/pwa.js", () => {
  assert.match(SW.SHELL_CACHE, /^wl-shell-[0-9a-f]{12}$/);
  assert.equal(SW.SHELL_CACHE, `wl-shell-${SW.VERSION}`);
  assert.deepEqual([SW.DATA_CACHE, SW.IMG_CACHE], DATA_CACHES);
  assert.ok(SW.IMG_MAX >= 400 && SW.IMG_MAX <= 2000 && SW.DATA_MAX > 0);
  assert.ok(SW.IMG_TRIM_EVERY > 1 && SW.IMG_REFRESH_MS >= 60 * 60 * 1000);
});

test("VERSION = Inhalts-Hash der Shell (sonst kommt die neue Version nicht an)", () => {
  assert.equal(SW.VERSION, computeVersion(ROOT), "Shell changed → run node tools/sw-version.mjs");
});

function pngSize(file) {
  const b = fs.readFileSync(path.join(ROOT, file));
  assert.equal(b.toString("ascii", 1, 4), "PNG", file);
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}

test("Manifest: relativ, standalone, Farben, Icons mit passender Größe", () => {
  const m = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.webmanifest"), "utf8"));
  assert.equal(m.name, "Watchlist");
  assert.equal(m.short_name, "Watchlist");
  assert.equal(m.lang, "de");
  assert.equal(m.start_url, "./");
  assert.equal(m.scope, "./");
  assert.equal(m.display, "standalone");
  const css = fs.readFileSync(path.join(ROOT, "css/style.css"), "utf8");
  const bg = /--bg:\s*(#[0-9a-f]{6})/i.exec(css)[1];
  assert.equal(m.background_color, bg);
  assert.equal(m.theme_color, bg);
  const want = [["192x192", "any"], ["512x512", "any"], ["512x512", "maskable"]];
  for (const [sizes, purpose] of want) {
    const icon = m.icons.find((i) => i.sizes === sizes && i.purpose === purpose);
    assert.ok(icon, `${sizes} ${purpose}`);
    assert.ok(icon.src.startsWith("./"), icon.src);
    const n = Number(sizes.split("x")[0]);
    assert.deepEqual(pngSize(icon.src), [n, n]);
  }
  assert.deepEqual(pngSize("img/icons/icon-180.png"), [180, 180]);
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  assert.match(html, /<link rel="manifest" href="\.\/manifest\.webmanifest">/);
  assert.match(html, /<link rel="apple-touch-icon" href="\.\/img\/icons\/icon-180\.png">/);
  assert.match(html, new RegExp(`<meta name="theme-color" content="${bg}">`));
  assert.ok(!/(href|src)="\/(?!\/)/.test(html), "nur relative Pfade");
});

test("pwa.js: Registrierung nur sicher und mit SW, Neulade-Schutz, Offline-Fehler", () => {
  assert.equal(canUseServiceWorker({ isSecureContext: true, navigator: { serviceWorker: {} } }), true);
  assert.equal(canUseServiceWorker({ isSecureContext: false, navigator: { serviceWorker: {} } }), false);
  assert.equal(canUseServiceWorker({ isSecureContext: true, navigator: {} }), false);
  assert.equal(canUseServiceWorker({}), false);
  for (const st of ["activating", "activated", "redundant"]) assert.equal(alreadyActive(st, false), true, st);
  assert.equal(alreadyActive("installed", false), false);
  assert.equal(alreadyActive("installed", true), true);
  const now = 1_000_000;
  assert.equal(reloadedRecently(String(now - 2000), now), true);
  assert.equal(reloadedRecently(String(now - 20000), now), false);
  assert.equal(reloadedRecently(null, now), false);
  assert.equal(reloadedRecently("kaputt", now), false);
  assert.equal(reloadedRecently(String(now + 5000), now), false); // Uhr verstellt
  assert.equal(isOfflineError(new TypeError("Failed to fetch"), false), true);
  assert.equal(isOfflineError(new TypeError("Failed to fetch"), true), false);
  assert.equal(isOfflineError({ status: 500, message: "x" }, false), false);
  assert.equal(offlineOr(new TypeError("x"), "Profil konnte nicht aktualisiert werden", false), `Profil konnte nicht aktualisiert werden. ${OFFLINE_ERROR}`);
  assert.equal(offlineOr(new TypeError("x"), "Nicht gespeichert.", false), `Nicht gespeichert. ${OFFLINE_ERROR}`);
  assert.equal(offlineOr(new TypeError("x"), "Nicht gespeichert.", true), "Nicht gespeichert.");
  assert.equal(offlineOr({ status: 500 }, "Nicht gespeichert.", false), "Nicht gespeichert.");
  assert.equal(updateCheckDue(0, 1000), true);
  assert.equal(updateCheckDue(1000, 1000 + UPDATE_CHECK_MS - 1), false);
  assert.equal(updateCheckDue(1000, 1000 + UPDATE_CHECK_MS), true);
  assert.equal(updateCheckDue(5000, 1000), true); // Uhr zurückgestellt
  assert.match(OFFLINE_TEXT, /^Offline – du siehst den letzten Stand\. Änderungen gehen gerade nicht\.$/);
});

test("sw.js: lädt sw-core.js relativ und cacht nur über strategyFor", () => {
  const src = fs.readFileSync(path.join(ROOT, "sw.js"), "utf8");
  assert.match(src, /importScripts\("\.\/sw-core\.js"\)/);
  assert.match(src, /strategyFor\(req\.url, req\.method/);
  assert.match(src, /"clear-data"/);
  assert.match(src, /\?v=\$\{VERSION\}/); // Installation am HTTP-Cache vorbei
  assert.match(src, /cache: "reload"/);
  assert.ok(!/Authorization|Bearer|eyJ/.test(src + fs.readFileSync(path.join(ROOT, "sw-core.js"), "utf8")), "kein Token");
});
