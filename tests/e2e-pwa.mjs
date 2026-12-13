// End-to-End-Checks für die App fürs Handy (PWA): Manifest und Icons, Service Worker aktiv und steuernd,
// Offline-Neuladen zeigt die Watchlist aus dem Cache samt Banner, Schreibfehler offline mit klarer Meldung,
// POST und Auth nie im Cache, Abmelden leert die Daten-Caches. Updates: tests/e2e-pwaUpdate.mjs. Dazu die Login-Rückkehr (iPhone-App).
// Wird von tests/e2e.mjs aufgerufen. Einziger Kontext MIT Service Worker (alle anderen: serviceWorkers "block").
//
// Playwright und SW: Chromium meldet Anfragen, die der SW selbst per fetch() stellt, an context.route (nicht an
// page.route). Anfragen der Seite, die der SW beantwortet, sieht die Route dagegen nicht. Deshalb hängt der Mock
// am Kontext, und „offline“ wird doppelt simuliert: context.setOffline(true) (navigator.onLine, Ereignisse) und
// zusätzlich bricht der Mock jede Anfrage mit „internetdisconnected“ ab, falls die Emulation den SW nicht erfasst.

import { runPwaUpdateE2E } from "./e2e-pwaUpdate.mjs";
import { logout } from "./e2e-menus.mjs";

const SETTINGS = { readToken: "READ_PWA", accessToken: "acc_pwa", sessionId: "sess_pwa", accountId: 42, accountObjectId: "obj_pwa", detailsListId: 81 };
const mv = (id, title) => ({ id, title, release_date: "2020-01-01", poster_path: `/m${id}.jpg`, vote_average: 7.5, overview: "" });
const MOVIES = [mv(701, "Offline-Film"), mv(702, "Zweiter Film")];
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="30"><rect width="20" height="30" fill="#5b4a86"/></svg>';

// overrides: Map relativer Pfad → Inhalt, die der Test-Server statt der Datei ausliefert. Nötig für den Update-Test:
// die Update-Prüfung des Browsers (sw.js, sw-core.js) läuft an context.route vorbei.
export async function runPwaE2E({ browser, ORIGIN, PAGE_URL, check, overrides, ROOT }) {
  const problems = [];
  let offline = false;
  const hits = { api: 0, apiWhileOffline: 0, posts: 0 };
  const json = (route, status, body) => route.fulfill({ status, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(body) }).catch(() => {});

  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: "allow" });
  await context.addInitScript((s) => { if (!localStorage.getItem("watchlist.settings")) localStorage.setItem("watchlist.settings", JSON.stringify(s)); }, SETTINGS);
  await context.route("**/*", async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const method = req.method();
    if (offline) { if (u.hostname === "api.themoviedb.org") hits.apiWhileOffline++; return route.abort("internetdisconnected"); }
    if (u.origin === ORIGIN) {
      return route.continue();
    }
    if (/fonts\.(googleapis|gstatic)\.com/.test(u.hostname)) return route.abort();
    if (u.hostname === "image.tmdb.org") return route.fulfill({ status: 200, contentType: "image/svg+xml", headers: { "access-control-allow-origin": "*" }, body: SVG });
    if (u.hostname !== "api.themoviedb.org") { problems.push("Unerwartete Anfrage: " + u.href); return route.abort(); }
    hits.api++;
    const p = u.pathname;
    if (p.startsWith("/4/")) {
      if (p === "/4/list/81" && method === "GET") return json(route, 200, { name: "Watchlist-App: Gesehen-Details", description: "", page: 1, total_pages: 1, comments: {}, results: [] });
      if (p === "/4/account/obj_pwa/lists") return json(route, 200, { page: 1, total_pages: 1, results: [{ id: 81, name: "Watchlist-App: Gesehen-Details" }] });
      problems.push(`Ungemockt: ${method} ${p}`);
      return json(route, 404, {});
    }
    const q = p.replace(/^\/3/, "");
    if (q === "/account") return json(route, 200, { id: 42, username: "nils" });
    if (q === "/authentication/token/new") return json(route, 200, { success: true, request_token: "geheim" });
    if (/^\/account\/42\/watchlist\/movies$/.test(q)) return json(route, 200, { page: 1, total_pages: 1, results: MOVIES });
    if (/^\/account\/42\/(watchlist\/tv|rated\/(movies|tv))$/.test(q)) return json(route, 200, { page: 1, total_pages: 1, results: [] });
    if (q === "/account/42/watchlist" && method === "POST") { hits.posts++; return json(route, 201, { success: true, status_code: 1 }); }
    if (/^\/watch\/providers\/(movie|tv)$/.test(q)) return json(route, 200, { results: [] });
    if (/^\/(movie|tv)\/\d+$/.test(q)) {
      return json(route, 200, { id: Number(q.split("/")[2]), overview: "", genres: [], runtime: 100, "watch/providers": { results: {} }, videos: { results: [] } });
    }
    if (/^\/genre\/(movie|tv)\/list$/.test(q)) return json(route, 200, { genres: [] }); // Vorschläge: Genre-Listen
    if (/^\/trending\//.test(q) || /\/recommendations$/.test(q) || /^\/discover\/(movie|tv)$/.test(q)) return json(route, 200, { page: 1, total_pages: 1, results: [] });
    problems.push(`Ungemockt: ${method} ${q}`);
    return json(route, 404, {});
  });

  const page = await context.newPage();
  page.on("pageerror", (e) => problems.push(`Seitenfehler: ${e.message}`));
  page.on("console", (msg) => {
    // Offline sind fehlgeschlagene Ladeversuche erwartbar (Schriften, nicht gecachte Anfragen).
    if (offline || msg.type() !== "error" || /fonts\.(googleapis|gstatic)\.com/.test(msg.location()?.url || "")) return;
    problems.push(`Konsolenfehler: ${msg.text()}`);
  });
  const cacheKeys = (name) => page.evaluate(async (n) => (await caches.has(n)) ? (await (await caches.open(n)).keys()).map((r) => r.url) : null, name);
  const titles = () => page.$$eval("#list-grid .card-title", (els) => els.map((e) => e.textContent));

  try {
    await page.goto(PAGE_URL);
    await page.waitForSelector("#list-grid .card-title");

    // ---------- Manifest und Icons ----------
    const man = await page.evaluate(async () => {
      const link = document.querySelector('link[rel="manifest"]');
      const res = await fetch(link.href);
      const m = await res.json();
      const icons = await Promise.all(m.icons.map(async (i) => {
        const url = new URL(i.src, link.href).href;
        const img = new Image();
        img.src = url;
        await img.decode();
        return { purpose: i.purpose, sizes: i.sizes, w: img.naturalWidth, h: img.naturalHeight, type: (await fetch(url)).headers.get("content-type") };
      }));
      const apple = document.querySelector('link[rel="apple-touch-icon"]');
      const appleImg = new Image();
      appleImg.src = apple.href;
      await appleImg.decode();
      return { href: link.href, type: res.headers.get("content-type"), m, icons, apple: appleImg.naturalWidth,
        theme: document.querySelector('meta[name="theme-color"]').content };
    });
    check("PWA: Manifest verlinkt (relativ unter /WatchlistNils/) und gültiges JSON", man.href === `${PAGE_URL}manifest.webmanifest` && man.m.name === "Watchlist", man.href);
    check("PWA: start_url/scope „./“, standalone, Farben = Theme", man.m.start_url === "./" && man.m.scope === "./" && man.m.display === "standalone"
      && man.m.background_color === man.theme && man.m.theme_color === man.theme);
    check("PWA: Icons 192, 512 und maskable 512 laden als PNG in richtiger Größe", man.icons.length === 3
      && man.icons.every((i) => `${i.w}x${i.h}` === i.sizes && i.type === "image/png") && man.icons.some((i) => i.purpose === "maskable"), JSON.stringify(man.icons));
    check("PWA: Apple-Touch-Icon 180 px", man.apple === 180);

    // ---------- Service Worker ----------
    const reg = await page.evaluate(async () => {
      const r = await navigator.serviceWorker.ready;
      if (r.active.state !== "activated") await new Promise((ok) => r.active.addEventListener("statechange", ok, { once: true }));
      return { scope: r.scope, script: r.active.scriptURL, state: r.active.state };
    });
    check("PWA: Service Worker aktiv, Scope = /WatchlistNils/", reg.scope === PAGE_URL && reg.script === `${PAGE_URL}sw.js` && reg.state === "activated", JSON.stringify(reg));
    await page.reload();
    await page.waitForSelector("#list-grid .card-title");
    check("PWA: nach dem Neuladen steuert der SW die Seite", await page.evaluate(() => !!navigator.serviceWorker.controller));
    const apiBefore = hits.api;
    await page.waitForFunction(async () => (await (await caches.open("wl-data")).keys()).some((r) => r.url.includes("/account/42/watchlist/movies")));
    check("PWA: SW-Anfragen laufen über den Kontext-Mock (kein echtes Netz)", apiBefore > 0 && problems.length === 0, problems.join(" | "));
    const shellName = (await page.evaluate(() => caches.keys())).find((n) => n.startsWith("wl-shell-"));
    const shellKeys = await cacheKeys(shellName);
    check("PWA: App-Shell vorab im Cache (index.html, app.js, pwa.js, Icons)", ["index.html", "js/app.js", "js/pwa.js", "js/views/list.js", "img/icons/icon-192.png"]
      .every((f) => shellKeys?.includes(PAGE_URL + f)), String(shellKeys?.length));
    await page.waitForFunction(async () => (await caches.has("wl-img")) && (await (await caches.open("wl-img")).keys()).length > 0);
    check("PWA: Poster im Bild-Cache", (await cacheKeys("wl-img")).every((u) => u.startsWith("https://image.tmdb.org/")));
    check("PWA: Poster mit Zeitstempel gespeichert (für „zuletzt benutzt“)", await page.evaluate(async () => {
      const c = await caches.open("wl-img");
      const rs = await Promise.all((await c.keys()).map((k) => c.match(k)));
      return rs.every((r) => Number(r.headers.get("x-wl-cached-at")) > 0 && r.headers.get("content-type") === "image/svg+xml");
    }));

    // ---------- POST und Auth werden nie gecacht ----------
    const writeRes = await page.evaluate(async () => {
      const h = { Authorization: "Bearer READ_PWA", "Content-Type": "application/json" };
      const r = await fetch("https://api.themoviedb.org/3/account/42/watchlist?session_id=sess_pwa", { method: "POST", headers: h, body: JSON.stringify({ media_type: "movie", media_id: 1, watchlist: true }) });
      const a = await fetch("https://api.themoviedb.org/3/authentication/token/new", { headers: h });
      return r.status + "/" + a.status;
    });
    await page.waitForTimeout(200);
    const dataKeys = await cacheKeys("wl-data");
    check("PWA: POST erreicht TMDB, landet aber nie im Cache", writeRes === "201/200" && hits.posts === 1
      && !dataKeys.some((u) => /\/account\/42\/watchlist\?/.test(u)), writeRes);
    check("PWA: Auth-Endpunkte nie im Cache", !dataKeys.some((u) => /authentication|request_token|access_token/.test(u)));
    check("PWA: online kein Offline-Banner", (await page.textContent("#offline-banner")) === "");

    // ---------- Offline neu laden ----------
    offline = true;
    await context.setOffline(true);
    await page.reload();
    await page.waitForSelector("#list-grid .card-title");
    check("PWA: offline zeigt die Watchlist aus dem Cache", (await titles()).join() === "Offline-Film,Zweiter Film", (await titles()).join());
    check("PWA: offline – der SW versucht erst das Netz (abgebrochen), die Antworten kommen aus wl-data", hits.apiWhileOffline > 0, String(hits.apiWhileOffline));
    await page.waitForFunction(() => document.getElementById("offline-banner").textContent.length > 0);
    const banner = await page.evaluate(() => {
      const b = document.getElementById("offline-banner");
      const r = b.getBoundingClientRect();
      return { text: b.textContent, role: b.getAttribute("role"), live: b.getAttribute("aria-live"), visible: r.height > 0, inHeader: !!b.closest(".topbar"),
        sticky: getComputedStyle(b.closest(".topbar")).position };
    });
    check("PWA: Offline-Banner sichtbar, höflich angesagt, klebt mit der Kopfzeile", banner.visible && banner.text === "Offline – du siehst den letzten Stand. Änderungen gehen gerade nicht."
      && banner.role === "status" && banner.live === "polite" && banner.inHeader && banner.sticky === "sticky", JSON.stringify(banner));
    check("PWA: offline keine Seitenfehler", !problems.some((p) => p.startsWith("Seitenfehler")), problems.join(" | "));

    // Schreiben offline: klare Meldung statt „Keine Verbindung zu TMDB“
    await page.locator("#list-grid .card", { hasText: "Offline-Film" }).locator(".card-poster").click();
    await page.waitForSelector("#detail[open]");
    await page.waitForFunction(() => !document.getElementById("detail-toggle").disabled && document.getElementById("detail-toggle").textContent.length > 0);
    await page.click("#detail-toggle");
    const t = page.locator("#toasts .toast.error", { hasText: "offline" });
    await t.waitFor();
    check("PWA: Schreibfehler offline → „Du bist offline …“", (await t.textContent()).includes("Du bist offline. Versuch es noch einmal, sobald du wieder online bist."), await t.textContent());
    check("PWA: offline kein POST an TMDB durchgekommen", hits.posts === 1);
    await page.keyboard.press("Escape");

    offline = false;
    await context.setOffline(false);
    await page.waitForFunction(() => document.getElementById("offline-banner").textContent === "");
    check("PWA: wieder online → Banner weg", true);

    // ---------- Updates (Deploy mit Fehler, Start mit wartender Version, „Neu laden“) ----------
    const updatedShell = await runPwaUpdateE2E({ page, check, overrides, ROOT, problems });

    // ---------- Abmelden leert die Daten-Caches ----------
    await page.waitForFunction(async () => (await caches.has("wl-data")) && (await caches.has("wl-img")));
    await logout(page);
    await page.waitForSelector("#setup:not([hidden])");
    await page.waitForTimeout(300); // späte Antworten des alten Kontos dürfen nicht zurückkommen
    const left = await page.evaluate(async (n) => ({ data: await caches.has("wl-data"), img: await caches.has("wl-img"), shell: await caches.has(n) }), updatedShell);
    check("PWA: Abmelden löscht wl-data und wl-img, App-Shell bleibt", !left.data && !left.img && left.shell, JSON.stringify(left));

    check("PWA: keine Konsolenfehler, keine unerwarteten Anfragen", problems.length === 0, problems.join(" | "));
  } finally {
    overrides.clear();
    await context.close();
  }
}

// iPhone-App vom Home-Bildschirm: die Weiterleitung zu TMDB kommt nicht auf diese Seite zurück (hier: Antwort 204,
// die Seite bleibt bei „Weiterleitung zu TMDB …“). Kommt die App wieder nach vorn, geht die Anmeldung weiter.
export async function runLoginResumeE2E({ browser, ORIGIN, check }) {
  const PAGE_URL = `${ORIGIN}/WatchlistNils/`;
  let approved = false;
  const errors = [];
  const json = (route, status, body) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) }).catch(() => {});
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
  await context.route("**/*", (route) => {
    const req = route.request();
    const u = new URL(req.url());
    if (u.origin === ORIGIN) return route.continue();
    if (u.hostname === "www.themoviedb.org") return route.fulfill({ status: 204 });
    if (u.hostname !== "api.themoviedb.org") return route.abort();
    const p = u.pathname;
    if (p === "/4/auth/request_token") return json(route, 200, { success: true, request_token: "tok_resume" });
    if (p === "/4/auth/access_token") {
      return approved ? json(route, 200, { success: true, access_token: "acc_r", account_id: "obj_r" }) : json(route, 401, { status_message: "not approved" });
    }
    if (p === "/3/authentication/session/convert/4") return json(route, 200, { success: true, session_id: "sess_r" });
    if (p === "/3/account") return json(route, 200, { id: 42, username: "nils" });
    return json(route, 200, { page: 1, total_pages: 1, results: [] });
  });
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  const visible = () => page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  try {
    await page.goto(PAGE_URL);
    await page.fill("#read-token", "READ_R");
    await page.click("#login-btn");
    await page.waitForFunction(() => !!localStorage.getItem("watchlist.pendingLogin"));
    await page.waitForTimeout(300);
    check("Login-Rückkehr: Seite hängt bei „Weiterleitung zu TMDB …“", (await page.textContent("#login-btn")) === "Weiterleitung zu TMDB …" && await page.isDisabled("#login-btn"));
    await visible(); // noch nicht bei TMDB bestätigt
    await page.waitForFunction(() => !document.getElementById("login-btn").disabled);
    check("Login-Rückkehr: noch nicht bestätigt → Hinweis, Button wieder frei, Token bleibt gemerkt",
      (await page.textContent("#setup-message")).includes("nicht freigegeben") && await page.evaluate(() => !!localStorage.getItem("watchlist.pendingLogin")));
    approved = true;
    await visible();
    await page.waitForSelector("#app:not([hidden])");
    const s = await page.evaluate(() => JSON.parse(localStorage.getItem("watchlist.settings")));
    check("Login-Rückkehr: bestätigt → zurück in der App angemeldet, gemerkter Token gelöscht",
      s.accessToken === "acc_r" && s.sessionId === "sess_r" && s.accountId === 42 && await page.evaluate(() => !localStorage.getItem("watchlist.pendingLogin")));
    check("Login-Rückkehr: keine Seitenfehler", errors.length === 0, errors.join(" | "));
  } finally {
    await context.close();
  }
}
