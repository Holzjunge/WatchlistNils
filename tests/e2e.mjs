// End-to-End-Check mit Playwright. Start: node tests/e2e.mjs
// Alle TMDB-Anfragen werden gemockt; es wird kein Netzwerk benötigt.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { execSync } from "node:child_process";
import { runFriendsE2E } from "./e2e-friends.mjs";
import { runImportE2E } from "./e2e-import.mjs";
import { runInsightsE2E } from "./e2e-insights.mjs";
import { runStoryE2E } from "./e2e-story.mjs";
import { runStoryShareE2E } from "./e2e-storyShare.mjs";
import { runDeleteE2E } from "./e2e-delete.mjs";
import { runProvidersE2E } from "./e2e-providers.mjs";
import { runSuggestE2E } from "./e2e-suggest.mjs";
import { runRewatchE2E } from "./e2e-rewatch.mjs";
import { runSortE2E } from "./e2e-sort.mjs";
import { runTonightE2E } from "./e2e-tonight.mjs";
import { runRateE2E } from "./e2e-rate.mjs";
import { runNewE2E } from "./e2e-new.mjs";
import { runPwaE2E, runLoginResumeE2E } from "./e2e-pwa.mjs";
import { runAuthE2E } from "./e2e-auth.mjs";
import { runAccountMenuE2E } from "./e2e-menus.mjs";
import { runAdminE2E } from "./e2e-admin.mjs";
import { runLegalE2E } from "./e2e-legal.mjs";
import { checkTabBar, checkTilePad } from "./e2e-tiles.mjs";

const require = createRequire(import.meta.url);
function loadPlaywright() {
  try { return require("playwright"); } catch { /* weiter */ }
  const root = execSync("npm root -g").toString().trim();
  return require(path.join(root, "playwright"));
}
const { chromium } = loadPlaywright();

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SHOTS = path.join(ROOT, "tests", "screenshots");
const BASE_PATH = "/WatchlistNils/";
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json", ".woff2": "font/woff2" };
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGOICq0AAAI0AShO092oAAAAAElFTkSuQmCC", "base64");

let passed = 0;
function check(name, cond, detail = "") {
  if (!cond) throw new Error(`FEHLGESCHLAGEN: ${name}${detail ? " – " + detail : ""}`);
  passed++;
  console.log(`OK  ${name}`);
}

// ---------- statischer Server unter /WatchlistNils/ ----------
const overrides = new Map(); // relativer Pfad → Inhalt statt Datei (PWA-Update-Test)
const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (!url.pathname.startsWith(BASE_PATH)) { res.writeHead(404).end(); return; }
  let rel = decodeURIComponent(url.pathname.slice(BASE_PATH.length)) || "index.html";
  if (overrides.has(rel)) { // Inhalt oder {status} (z. B. 503 beim Deploy-Test)
    const o = overrides.get(rel);
    if (typeof o === "object") res.writeHead(o.status).end();
    else res.writeHead(200, { "content-type": TYPES[path.extname(rel)] }).end(o);
    return;
  }
  if (rel === "js/config.js") { // Tests melden nie an den echten Worker (e2e-admin.mjs setzt seine Test-URL per Route)
    const body = fs.readFileSync(path.join(ROOT, rel), "utf8").replace(/export const USAGE_URL = "[^"]*";/, 'export const USAGE_URL = "";');
    res.writeHead(200, { "content-type": TYPES[".js"] }).end(body);
    return;
  }
  const file = path.resolve(ROOT, rel);
  if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404).end(); return; }
  res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const ORIGIN = `http://127.0.0.1:${server.address().port}`;
const PAGE_URL = ORIGIN + BASE_PATH;

// ---------- TMDB-Mock ----------
const TOKEN = "tok_e2e_123";
const READ_TOKEN = "READ123";
const movieDune = { id: 100, title: "Dune: Part Two", release_date: "2024-02-27", poster_path: "/dune.jpg", vote_average: 8.2, overview: "Paul Atreides zieht in den Krieg." };
const tvPlain = { id: 200, name: "<b>Fette</b> Serie", first_air_date: "2019-05-01", poster_path: null, vote_average: 0, overview: "" };
const searchHit = { id: 300, media_type: "movie", title: "Dune", release_date: "1984-12-14", poster_path: "/dune84.jpg", vote_average: 6.3, overview: "Die Wüste lebt." };
const watchlist = { movie: [movieDune], tv: [tvPlain] };
const posts = [];
const apiLog = []; // alle schreibenden Anfragen: { method, path, body }
const rated = { movie: [], tv: [] };
const lists = []; // private TMDB-Listen des Kontos
const listComments = {}; // "tv:200" -> Kommentar-String
// Laufzeiten für die Statistik: Serie 200 hat 3 Staffeln (S3 noch nicht gestartet), Folgen-Fallback 40 Min.
const tvSeasons = {
  1: [{ air_date: "2019-05-01", runtime: 50 }, { air_date: "2019-05-08", runtime: 50 }],
  2: [{ air_date: "2020-05-01", runtime: 30 }, { air_date: "2020-05-08", runtime: 30 }, { air_date: "2020-05-15", runtime: null }, { air_date: "2999-01-01", runtime: 99 }],
  3: [{ air_date: "2999-02-01", runtime: 60 }],
};
const TV_EPISODE_FALLBACK = 40;
const MOVIE_RUNTIME = 166;
// Vorschläge: nur Film 100 liefert Empfehlungen; 300 steht auf der Liste, 100/200 sind gesehen.
// Mit genre_ids und vote_count (Filter in js/taste.js); die Trend-Serie ist ein halbes Jahr alt (→ „Neu & beliebt“).
const monthsAgo = (n) => { const d = new Date(); d.setMonth(d.getMonth() - n); return d.toISOString().slice(0, 10); };
const recMovie401 = { id: 401, title: "Wüstenplanet Neu", release_date: "2021-10-21", poster_path: "/neu.jpg", vote_average: 7.9, vote_count: 3200, genre_ids: [878], overview: "" };
const trendNew = { id: 402, media_type: "tv", name: "Trend Serie", first_air_date: monthsAgo(6), poster_path: "/trend.jpg", vote_average: 7.1, vote_count: 300, genre_ids: [18], overview: "" };
const sourceOf = (type, id) => (type === "movie" ? [movieDune, searchHit] : [tvPlain]).find((x) => x.id === id) || { id };
let failSearchWith401 = false;
const providerData = {
  100: { results: { DE: { link: "https://www.justwatch.com/de/film/dune", flatrate: [{ provider_id: 8, provider_name: "Netflix", logo_path: "/nf.jpg", display_priority: 1 }] } } },
};
const json = (route, status, body) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

async function mockNetwork(context) {
  await context.route("**/*", async (route) => {
    const u = new URL(route.request().url());
    const method = route.request().method();
    if (u.origin === ORIGIN) return route.continue();
    if (u.hostname === "fonts.googleapis.com" || u.hostname === "fonts.gstatic.com") return route.abort();
    if (u.hostname === "image.tmdb.org") return route.fulfill({ status: 200, contentType: "image/png", body: PNG });
    if (u.hostname === "www.themoviedb.org" && u.pathname === "/auth/access") {
      // Freigabe simulieren: TMDB schickt den Nutzer ohne verlässliche Parameter auf die Seite zurück.
      if (u.searchParams.get("request_token") !== TOKEN) fail("Falscher request_token bei der Freigabe");
      return route.fulfill({ status: 302, headers: { location: PAGE_URL } });
    }
    if (u.hostname !== "api.themoviedb.org") {
      fail(`Unerwartete externe Anfrage: ${u.href}`);
      return route.abort();
    }
    const bearer = route.request().headers()["authorization"];
    if (u.searchParams.has("api_key")) fail("api_key darf nicht gesendet werden");
    if (u.pathname.startsWith("/4/")) {
      const b4 = JSON.parse(route.request().postData() || "{}");
      if (u.pathname === "/4/auth/request_token" && method === "POST") {
        if (bearer !== `Bearer ${READ_TOKEN}`) return json(route, 401, { status_message: "Invalid token" });
        return b4.redirect_to === PAGE_URL ? json(route, 200, { success: true, request_token: TOKEN }) : json(route, 422, { status_message: "bad redirect" });
      }
      if (u.pathname === "/4/auth/access_token" && method === "POST") {
        return b4.request_token === TOKEN
          ? json(route, 200, { success: true, access_token: "acc_1", account_id: "obj_42" })
          : json(route, 401, { status_message: "Invalid token" });
      }
      // Listen-Endpunkte (v4) brauchen den Access-Token.
      if (bearer !== "Bearer acc_1") return json(route, 401, { status_message: "Invalid token" });
      if (method !== "GET") apiLog.push({ method, path: u.pathname, body: b4 });
      if (u.pathname === "/4/account/obj_42/lists" && method === "GET") return json(route, 200, { page: 1, total_pages: 1, results: lists });
      if (u.pathname === "/4/list" && method === "POST") {
        lists.push({ id: 77, name: b4.name });
        return json(route, 201, { success: true, id: 77 });
      }
      if (u.pathname === "/4/list/77" && method === "GET") return json(route, 200, { page: 1, total_pages: 1, comments: listComments, results: [] });
      if (u.pathname === "/4/list/77/items") {
        const results = (b4.items || []).map((it) => {
          const key = `${it.media_type}:${it.media_id}`;
          if (method === "PUT") listComments[key] = it.comment;
          if (method === "DELETE") delete listComments[key];
          return { ...it, success: true };
        });
        return json(route, 200, { success: true, results });
      }
      return json(route, 404, { status_message: `ungemockt: ${u.pathname}` });
    }
    if (bearer !== `Bearer ${READ_TOKEN}`) fail(`Falscher Authorization-Header: ${bearer}`);
    const p = u.pathname.replace(/^\/3/, "");
    if (p === "/authentication/session/convert/4" && method === "POST") {
      const b = JSON.parse(route.request().postData() || "{}");
      return b.access_token === "acc_1" ? json(route, 200, { success: true, session_id: "sess_1" }) : json(route, 401, { status_message: "Invalid token" });
    }
    if (p === "/account") return failSearchWith401 ? json(route, 401, { status_code: 3, status_message: "Authentication failed" }) : json(route, 200, { id: 42 });
    let m;
    if ((m = p.match(/^\/account\/42\/watchlist\/(movies|tv)$/))) {
      const list = watchlist[m[1] === "movies" ? "movie" : "tv"];
      return json(route, 200, { page: 1, total_pages: 1, results: list });
    }
    if ((m = p.match(/^\/account\/42\/rated\/(movies|tv)$/))) {
      return json(route, 200, { page: 1, total_pages: 1, results: rated[m[1] === "movies" ? "movie" : "tv"] });
    }
    if ((m = p.match(/^\/(movie|tv)\/(\d+)\/rating$/)) && (method === "POST" || method === "DELETE")) {
      const id = Number(m[2]);
      const b = JSON.parse(route.request().postData() || "{}");
      apiLog.push({ method, path: p, body: b });
      const arr = rated[m[1]];
      const idx = arr.findIndex((x) => x.id === id);
      if (idx >= 0) arr.splice(idx, 1);
      if (method === "POST") arr.unshift({ ...sourceOf(m[1], id), rating: b.value });
      return json(route, method === "POST" ? 201 : 200, { success: true, status_code: 1 });
    }
    if ((m = p.match(/^\/(movie|tv)\/(\d+)\/recommendations$/))) {
      return json(route, 200, { page: 1, total_pages: 1, results: m[1] === "movie" && m[2] === "100" ? [recMovie401, searchHit, movieDune] : [] });
    }
    if (/^\/discover\/(movie|tv)$/.test(p)) return json(route, 200, { page: 1, total_pages: 1, results: [] });
    if ((m = p.match(/^\/genre\/(movie|tv)\/list$/))) {
      return json(route, 200, { genres: m[1] === "movie" ? [{ id: 878, name: "Science-Fiction" }, { id: 18, name: "Drama" }] : [{ id: 18, name: "Drama" }] });
    }
    if (p === "/trending/all/week") {
      return json(route, 200, { page: 1, total_pages: 1, results: [{ ...searchHit }, { id: 999, media_type: "person", name: "Dune Person" }, trendNew, { ...tvPlain, media_type: "tv" }] });
    }
    if ((m = p.match(/^\/tv\/200\/season\/(\d+)$/)) && tvSeasons[m[1]]) {
      return json(route, 200, { season_number: Number(m[1]), episodes: tvSeasons[m[1]].map((e, i) => ({ episode_number: i + 1, ...e })) });
    }
    if (p === "/account/42/watchlist" && method === "POST") {
      const b = JSON.parse(route.request().postData() || "{}");
      posts.push(b);
      apiLog.push({ method, path: p, body: b });
      const list = watchlist[b.media_type];
      const idx = list.findIndex((x) => x.id === b.media_id);
      if (b.watchlist && idx < 0) list.unshift(b.media_id === 300 ? { ...searchHit } : { id: b.media_id });
      if (!b.watchlist && idx >= 0) list.splice(idx, 1);
      return json(route, 200, { success: true, status_code: 1 });
    }
    if (p === "/search/multi") {
      if (failSearchWith401) return json(route, 401, { status_code: 7, status_message: "Invalid API key" });
      return json(route, 200, { page: 1, total_pages: 1, results: [{ id: 999, media_type: "person", name: "Dune Person" }, searchHit] });
    }
    if ((m = p.match(/^\/(movie|tv)\/(\d+)$/))) {
      const id = Number(m[2]);
      const isShow200 = m[1] === "tv" && id === 200;
      return json(route, 200, {
        id, overview: "Beschreibung", genres: [{ id: 1, name: "Science-Fiction" }], runtime: m[1] === "movie" ? MOVIE_RUNTIME : undefined,
        number_of_seasons: isShow200 ? 3 : 2, episode_run_time: isShow200 ? [TV_EPISODE_FALLBACK] : [],
        seasons: isShow200 ? [0, 1, 2, 3].map((n) => ({ season_number: n, air_date: n === 0 ? "2019-01-01" : tvSeasons[n][0].air_date })) : [],
        "watch/providers": providerData[id] || { results: {} },
        videos: { results: [{ type: "Trailer", site: "YouTube", key: "abc123", iso_639_1: "de" }] },
      });
    }
    if (/^\/watch\/providers\/(movie|tv)$/.test(p)) { // Katalog für „Meine Dienste“ (Konto-Menü)
      return json(route, 200, { results: [{ provider_id: 8, provider_name: "Netflix", logo_path: "/netflix.png", display_priorities: { DE: 1 } }] });
    }
    return json(route, 404, { status_message: `ungemockt: ${p}` });
  });
}

const hours = (min) => `${Math.round(min / 60)} Std.`;
const days = (min) => `≈ ${(min / 1440).toFixed(1).replace(".", ",")} Tage`;

// ---------- Lauf ----------
const problems = [];
function fail(msg) { problems.push(msg); }
let expect401 = false;

const browser = await chromium.launch();
let exitCode = 0;
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: "block" });
  await mockNetwork(context);
  const page = await context.newPage();
  page.on("pageerror", (e) => fail(`Seitenfehler: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const url = m.location().url || "";
    if (/fonts\.(googleapis|gstatic)\.com/.test(url)) return;
    if (expect401 && /401/.test(m.text())) return;
    fail(`Konsolenfehler: ${m.text()} (${url})`);
  });

  // 1. Einrichtung
  await page.goto(PAGE_URL);
  await page.waitForSelector("#setup:not([hidden])");
  check("Einrichtung wird angezeigt", await page.locator("#app").isHidden());
  await page.fill("#read-token", READ_TOKEN);
  await page.click("#login-btn");

  // 2. Login-Rückkehr (Weiterleitung auf TMDB wird auf die Seite zurückgebogen)
  await page.waitForSelector("#app:not([hidden])");
  const settings = await page.evaluate(() => JSON.parse(localStorage.getItem("watchlist.settings")));
  check("Anmeldung gespeichert (Token, Access-Token, Session, Konto)", settings.readToken === READ_TOKEN && settings.accessToken === "acc_1" && settings.accountObjectId === "obj_42" && settings.sessionId === "sess_1" && settings.accountId === 42, JSON.stringify(settings));
  check("URL nach Login bereinigt", !page.url().includes("request_token") && page.url().startsWith(PAGE_URL));

  // 3. Dashboard
  await page.waitForSelector("#list-grid .card-title");
  check("Dashboard zeigt 2 Titel", (await page.locator("#list-grid .card").count()) === 2);
  check("Zähler zeigt „2 Titel“", (await page.textContent("#list-count")) === "2 Titel");
  const netflixCard = page.locator("#list-grid .card", { hasText: "Dune: Part Two" });
  await netflixCard.locator('img.logo[alt="Netflix"]').waitFor();
  check("Titel mit Netflix-Logo", (await netflixCard.locator('img.logo[alt="Netflix"]').count()) === 1);
  const plainCard = page.locator("#list-grid .card", { hasText: "Fette" });
  await plainCard.locator(".status", { hasText: "Derzeit nicht im Streaming" }).waitFor();
  check("Titel ohne Anbieter zeigt Hinweis", (await plainCard.locator(".status").textContent()).includes("Derzeit nicht im Streaming"));
  check("Titel mit <b> wird als Text angezeigt", (await plainCard.locator(".card-title").textContent()) === "<b>Fette</b> Serie" && (await plainCard.locator(".card-title b").count()) === 0);
  await page.waitForFunction(() => [...document.querySelectorAll("#list-grid img")].every((i) => i.complete));
  check("Titel ohne Poster nutzt Platzhalter", (await plainCard.locator(".card-poster img").getAttribute("src")).endsWith("no-poster.svg"));

  // 3b. Konto-Menü im Kopf (Tastatur, Maus, Einträge)
  await runAccountMenuE2E({ page, check });

  // Screenshots (nur Viewport, 390 und 1280 px, deviceScaleFactor 2 aus dem Kontext)
  fs.mkdirSync(SHOTS, { recursive: true });
  for (const f of fs.readdirSync(SHOTS)) if (f.endsWith(".png")) fs.rmSync(path.join(SHOTS, f));
  async function shoot(name) {
    await page.evaluate(() => document.querySelectorAll("#toasts .toast").forEach((t) => t.remove())); // Hinweise nicht im Bild
    await page.waitForFunction(() => [...document.querySelectorAll("img")].every((i) => i.complete));
    await page.screenshot({ path: path.join(SHOTS, `${name}-390.png`) });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(SHOTS, `${name}-1280.png`) });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(100);
  }
  const shotOk = (name, widths = [390, 1280]) => widths.every((w) => fs.statSync(path.join(SHOTS, `${name}-${w}.png`)).size > 2000);

  await shoot("liste");
  check("Screenshots „Liste“ gespeichert (390 und 1280 px)", shotOk("liste"));
  await checkTabBar({ page, check });

  // 4. Filter
  await page.click('.segmented button[data-type="tv"]');
  check("Filter „Serien“ zeigt nur die Serie", (await page.locator("#list-grid .card").count()) === 1 && (await page.locator("#list-grid .card-title").textContent()) === "<b>Fette</b> Serie");
  await page.click('.segmented button[data-type="all"]');
  check("Filter „Alle“ zeigt wieder 2 Titel", (await page.locator("#list-grid .card").count()) === 2);

  // 5. Suche + Hinzufügen
  await page.fill("#search-input", "dune");
  await page.press("#search-input", "Enter");
  const hit = page.locator("#search-grid .card", { hasText: "Dune" });
  await hit.waitFor();
  check("Suche blendet Personen aus", (await page.locator("#search-grid .card").count()) === 1);
  const addBtn = hit.locator("button.btn");
  await page.waitForFunction(() => /Watchlist/.test(document.querySelector("#search-grid .card .btn").textContent));
  const [req] = await Promise.all([
    page.waitForRequest((r) => r.method() === "POST" && r.url().includes("/account/42/watchlist")),
    addBtn.click(),
  ]);
  const body = JSON.parse(req.postData());
  check("Hinzufügen sendet POST", body.media_type === "movie" && body.media_id === 300 && body.watchlist === true, JSON.stringify(body));
  await page.waitForFunction(() => document.querySelector("#search-grid .btn")?.textContent.includes("Auf der Liste"));
  check("Button wechselt zu „Auf der Liste“ (Häkchen-Icon, kein ✓-Zeichen)", (await page.locator("#search-grid .card .btn").textContent()) === "Auf der Liste"
    && await page.locator("#search-grid .card .btn > svg.icon-check").count() === 1);
  await page.click("#back-btn");
  await page.waitForFunction(() => document.querySelector("#list-count").textContent === "3 Titel");
  check("Liste zeigt 3 Titel", (await page.locator("#list-grid .card").count()) === 3);

  // 6. Detail + Gesehen
  await page.locator("#list-grid .card", { hasText: "Dune: Part Two" }).locator(".card-poster").click();
  await page.waitForSelector("#detail[open]");
  await page.waitForFunction(() => document.querySelector("#detail-genres").textContent.includes("Science-Fiction"));
  check("Detail zeigt Genre, Laufzeit und Anbieter",
    (await page.textContent("#detail-facts")).includes("2 Std. 46 Min.") && (await page.textContent("#detail-providers")).includes("Netflix"));
  check("Trailer-Link vorhanden", (await page.getAttribute("#detail-trailer", "href")) === "https://www.youtube.com/watch?v=abc123");
  await page.waitForFunction(() => document.querySelector("#detail-seen").textContent === "Gesehen");
  check("Button „Gesehen“ sichtbar, mit Häkchen-Icon statt ✓-Zeichen", (await page.textContent("#detail-seen")) === "Gesehen"
    && await page.locator("#detail-seen > svg.icon-check").count() === 1);
  await page.click("#detail-seen");
  await page.waitForSelector("#seen-dialog[open]");
  await page.click('[aria-label="8 von 10 Sternen"]');
  const localToday = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; })();
  check("Neuer Eintrag: „Gesehen am“ ist mit heute vorbelegt, ohne „bis“", (await page.inputValue("#seen-from")) === localToday && await page.locator("#seen-to-wrap").isHidden(), await page.inputValue("#seen-from"));
  await page.fill("#seen-from", ""); // leer = ohne Datum
  const [reqRate, req2] = await Promise.all([
    page.waitForRequest((r) => r.method() === "POST" && r.url().includes("/movie/100/rating")),
    page.waitForRequest((r) => r.method() === "POST" && r.url().includes("/account/42/watchlist")),
    page.click("#seen-save"),
  ]);
  const body2 = JSON.parse(req2.postData());
  check("Gesehen sendet POST mit watchlist=false", body2.media_id === 100 && body2.watchlist === false && JSON.parse(reqRate.postData()).value === 8, JSON.stringify(body2));
  check("Film ohne Staffeln/Wiederholung/Datum legt keinen Listeneintrag an", !apiLog.some((e) => e.path.startsWith("/4/list/77/items")));
  await page.waitForFunction(() => !document.querySelector("#detail").open);
  await page.waitForFunction(() => document.querySelector("#list-count").textContent === "2 Titel");
  check("Kachel ist entfernt, Dialog geschlossen", (await page.locator("#list-grid .card", { hasText: "Dune: Part Two" }).count()) === 0);

  // 6b. Serie: 8 Sterne, bis Staffel 2, 4-mal gesehen
  await page.locator("#list-grid .card", { hasText: "Fette" }).locator(".card-poster").click();
  await page.waitForSelector("#detail[open]");
  await page.waitForFunction(() => document.querySelector("#detail-seen").textContent === "Gesehen");
  await page.click("#detail-seen");
  await page.waitForSelector("#seen-dialog[open]");
  check("Serie zeigt „Bis Staffel …“ und „Wie oft gesehen?“", await page.locator("#seen-seasons-row").isVisible() && (await page.textContent("#seen-count-label")) === "Wie oft gesehen?");
  await page.waitForFunction(() => !document.querySelector("#seen-seasons").disabled);
  const seasonOptions = await page.locator("#seen-seasons option").allTextContents();
  check("Staffelauswahl bietet 1–3 und „alle“", seasonOptions.join(",") === "1,2,3,alle", seasonOptions.join(","));
  await page.click('[aria-label="8 von 10 Sternen"]');
  await page.selectOption("#seen-seasons", "2");
  for (let i = 0; i < 3; i++) await page.click("#seen-plus");
  check("Zähler zeigt „4×“", (await page.textContent("#seen-count-value")) === "4×");
  check("Serie zeigt „von“ und „bis“", await page.locator("#seen-to-wrap").isVisible() && await page.locator("#seen-from-label").isVisible());
  await page.fill("#seen-from", "2026-11-20");
  await page.fill("#seen-to", "2026-11-01"); // vertauscht → wird beim Speichern getauscht
  const logStart = apiLog.length;
  await page.click("#seen-save");
  await page.waitForFunction(() => !document.querySelector("#seen-dialog").open && !document.querySelector("#detail").open);
  await page.waitForFunction(() => document.querySelector("#list-count").textContent === "1 Titel");
  const tvLog = apiLog.slice(logStart);
  const rateReq = tvLog.find((e) => e.method === "POST" && e.path === "/tv/200/rating");
  check("Gesehen (Serie) sendet Bewertung {value:8}", rateReq && JSON.stringify(rateReq.body) === '{"value":8}', JSON.stringify(rateReq));
  check("Neue private Liste „Watchlist-App: Gesehen-Details“ wird angelegt", lists.length === 1 && lists[0].name === "Watchlist-App: Gesehen-Details" && tvLog.some((e) => e.method === "POST" && e.path === "/4/list" && e.body.public === false), JSON.stringify(tvLog));
  const putReq = tvLog.find((e) => e.method === "PUT" && e.path === "/4/list/77/items");
  const putItem = putReq?.body.items[0];
  check("Listeneintrag mit Kommentar {\"s\":2,\"n\":4,\"a\":…,\"b\":…}", putItem?.media_type === "tv" && putItem.media_id === 200 && putItem.comment === '{"s":2,"n":4,"a":"2026-11-01","b":"2026-11-20"}', JSON.stringify(putReq));
  const wlReq = tvLog.find((e) => e.path === "/account/42/watchlist");
  check("Watchlist-POST mit watchlist=false für die Serie", wlReq?.body.media_id === 200 && wlReq.body.media_type === "tv" && wlReq.body.watchlist === false, JSON.stringify(wlReq));
  check("Reihenfolge: Bewertung, Listeneintrag, Watchlist", tvLog.indexOf(rateReq) < tvLog.indexOf(putReq) && tvLog.indexOf(putReq) < tvLog.indexOf(wlReq));

  // 6c. Gesehen-Seite mit Statistik
  await page.click('#tabs [data-view="seen"]');
  await page.waitForFunction(() => document.querySelector("#seen-count").textContent === "2 Titel");
  await page.waitForFunction(() => document.querySelector("#seen-note").hidden);
  // Erwartete Minuten aus den Mock-Laufzeiten:
  //   Serie bis Staffel 2: S1 = 50 + 50 = 100; S2 = 30 + 30 + 40 (Fallback, Folge ohne Laufzeit) = 100;
  //   die Folge mit Datum 2999 und Staffel 3 zählen nicht -> 200 Min. x 4 = 800 Min.
  //   Film: 166 Min. x 1 -> gesamt 966 Min.; Rewatches: 200 x 3 = 600 Min.; Folgen: (2 + 3) x 4 = 20.
  const seriesOnce = tvSeasons[1].reduce((a, e) => a + e.runtime, 0)
    + tvSeasons[2].filter((e) => e.air_date < "2999").reduce((a, e) => a + (e.runtime || TV_EPISODE_FALLBACK), 0);
  const expSeries = seriesOnce * 4;
  const expTotal = MOVIE_RUNTIME + expSeries;
  const expRewatch = seriesOnce * 3;
  check("Erwartete Minuten (Selbsttest der Rechnung)", seriesOnce === 200 && expTotal === 966 && expRewatch === 600);
  check("Gesehen zeigt Gesamtstunden", (await page.textContent("#seen-hours")) === hours(expTotal) && (await page.textContent("#seen-hours")) === "16 Std.", await page.textContent("#seen-hours"));
  check("Gesehen zeigt „geschaut · Tage“", (await page.textContent("#seen-days")) === `geschaut · ${days(expTotal)}`, await page.textContent("#seen-days"));
  check("Gesehen zeigt Filme/Serien/Folgen", (await page.textContent("#seen-counts")) === "1 Film · 1 Serie · 20 Folgen", await page.textContent("#seen-counts"));
  check("Gesehen zeigt Aufteilung Filme/Serien (Legende)", (await page.textContent("#seen-split-movie")) === `${hours(MOVIE_RUNTIME)} Filme` && (await page.textContent("#seen-split-tv")) === `${hours(expSeries)} Serien`
    && await page.locator("#seen-split-movie").isVisible() && await page.locator("#seen-split-tv").isVisible(), await page.textContent("#seen-split"));
  check("Gesehen: geteilter Balken Filme/Serien im Verhältnis der Minuten", await page.evaluate(([m, t]) => {
    const [a, b] = document.querySelectorAll("#seen-bar span");
    return Math.abs(a.getBoundingClientRect().width / b.getBoundingClientRect().width - m / t) < 0.15 && !document.getElementById("seen-bar").hidden;
  }, [MOVIE_RUNTIME, expSeries]));
  check("Gesehen-Kachel: Hinweis „Statistik ansehen“ mit Icon, ohne Pfeil-Text", (await page.textContent("#insights-open")) === "Statistik ansehen"
    && (await page.locator("#insights-open svg.icon-chevron-right").count()) === 1);
  check("Gesehen zeigt „… Rewatches“ mit Wiederholen-Icon in der Legende", (await page.textContent("#seen-rewatch")) === `${hours(expRewatch)} Rewatches`
    && await page.locator("#seen-split #seen-rewatch > svg.icon-refresh").count() === 1 && await page.locator("#seen-rewatch").isVisible(), await page.textContent("#seen-rewatch"));
  const tvTile = page.locator("#seen-grid .card", { hasText: "Fette" });
  check("Serien-Kachel: Badge „4×“, „★ 8“ und „2 von 3 Staffeln“", (await tvTile.locator(".badge-count").textContent()) === "4×" && (await tvTile.locator(".rating").textContent()) === "★ 8" && (await tvTile.locator(".card-meta").textContent()).includes("2 von 3 Staffeln"), await tvTile.textContent());
  check("Film-Kachel ohne Wiederholungs-Badge", (await page.locator("#seen-grid .card", { hasText: "Dune: Part Two" }).locator(".badge-count").count()) === 0);
  await checkTilePad({ page, check, label: "Gesehen-Kachel", tile: "#seen-stats", items: ".seen-tile-main > *, .seen-tile-side > *" });
  await shoot("gesehen");
  check("Screenshots „Gesehen“ gespeichert (390 und 1280 px)", shotOk("gesehen"));

  // 6d. Vorschläge
  const recRequests = [];
  page.on("request", (r) => { if (/\/recommendations|\/trending\/|\/discover\//.test(r.url())) recRequests.push(r.url()); });
  await page.click('#tabs [data-view="suggest"]');
  await page.waitForSelector("#suggest-foryou-grid .card");
  await page.waitForSelector("#suggest-fresh-grid .card");
  const foryou = await page.locator("#suggest-foryou-grid .card .card-title").allTextContents();
  const trending = await page.locator("#suggest-fresh-grid .card .card-title").allTextContents();
  check("„Für dich“ zeigt nur unbekannte Titel", foryou.join("|") === "Wüstenplanet Neu", foryou.join("|"));
  check("„Neu & beliebt für dich“ ohne bekannte Titel und Personen", trending.join("|") === "Trend Serie", trending.join("|"));
  check("„Gerade angesagt“ gibt es nicht mehr", (await page.locator("#suggest-view h3", { hasText: "Gerade angesagt" }).count()) === 0);
  check("Empfehlungen (Seite 1 und 2), Discover und Trend wurden abgefragt", recRequests.some((u) => u.includes("/movie/100/recommendations") && u.includes("page=2"))
    && recRequests.some((u) => u.includes("/trending/all/week")) && recRequests.some((u) => u.includes("/discover/movie")) && recRequests.some((u) => u.includes("/discover/tv")));
  const recCard = page.locator("#suggest-foryou-grid .card", { hasText: "Wüstenplanet Neu" });
  check("Begründung „Weil du Dune: Part Two mochtest“", (await recCard.locator(".card-reason").textContent()) === "Weil du Dune: Part Two mochtest", await recCard.locator(".card-reason").textContent());
  check("Trend-Karte: Begründung „Neu · gerade beliebt“", (await page.locator("#suggest-fresh-grid .card .card-reason").textContent()) === "Neu · gerade beliebt");
  const [addReq] = await Promise.all([
    page.waitForRequest((r) => r.method() === "POST" && r.url().includes("/account/42/watchlist")),
    recCard.getByRole("button", { name: "Wüstenplanet Neu auf die Watchlist" }).click(),
  ]);
  const addBody = JSON.parse(addReq.postData());
  check("Runder „+“ bei Vorschlag sendet POST", addBody.media_type === "movie" && addBody.media_id === 401 && addBody.watchlist === true, JSON.stringify(addBody));
  check("Vorschlag: kein breiter Button mehr, runder Knopf 44 px unten rechts auf dem Poster", await recCard.evaluate((c) => {
    const b = c.querySelector(".add-btn").getBoundingClientRect();
    const p = c.querySelector(".card-poster").getBoundingClientRect();
    return !c.querySelector(".btn") && Math.round(b.width) === 44 && Math.round(b.height) === 44
      && b.right <= p.right && b.bottom <= p.bottom && b.left > p.left + p.width / 2 && b.top > p.top + p.height / 2;
  }));
  await page.waitForFunction(() => document.querySelector("#suggest-foryou-grid .add-btn")?.getAttribute("aria-pressed") === "true");
  check("Hinzugefügter Vorschlag bleibt mit Häkchen (aria-pressed=true)", await recCard.evaluate((c) =>
    c.querySelector(".add-btn").getAttribute("aria-pressed") === "true" && !!c.querySelector(".add-btn svg.icon-check") && !c.querySelector(".add-btn svg.icon-plus")));
  await page.click('#tabs [data-view="list"]');
  await page.click('#tabs [data-view="suggest"]');
  await page.waitForFunction(() => !document.querySelector("#suggest-foryou-grid")?.textContent.includes("Wüstenplanet Neu"));
  check("Nach erneutem Öffnen ist der hinzugefügte Vorschlag weg", (await page.locator("#suggest-foryou-grid .card", { hasText: "Wüstenplanet Neu" }).count()) === 0);

  // 6e. Aus Gesehen entfernen
  await page.click('#tabs [data-view="seen"]');
  await tvTile.locator(".card-poster").click();
  await page.waitForSelector("#detail[open]");
  await page.waitForFunction(() => /Gesehen/.test(document.querySelector("#detail-seen").textContent) && document.querySelector("#detail-seen").textContent.includes("8"));
  await page.click("#detail-seen");
  await page.waitForSelector("#seen-dialog[open]");
  check("Dialog ist vorbelegt (4×, Staffel 2, von/bis)", (await page.textContent("#seen-count-value")) === "4×" && (await page.inputValue("#seen-seasons")) === "2"
    && (await page.inputValue("#seen-from")) === "2026-11-01" && (await page.inputValue("#seen-to")) === "2026-11-20");
  const rmStart = apiLog.length;
  await page.click("#seen-remove");
  await page.waitForFunction(() => document.querySelector("#seen-count").textContent === "1 Titel");
  const rmLog = apiLog.slice(rmStart);
  const delRating = rmLog.find((e) => e.method === "DELETE" && e.path === "/tv/200/rating");
  const delItem = rmLog.find((e) => e.method === "DELETE" && e.path === "/4/list/77/items");
  check("„Aus Gesehen entfernen“ sendet DELETE rating", !!delRating, JSON.stringify(rmLog));
  check("Listeneintrag wird ebenfalls gelöscht", delItem?.body.items[0].media_id === 200 && delItem.body.items[0].media_type === "tv" && !("tv:200" in listComments), JSON.stringify(delItem));
  await page.waitForFunction(() => !document.querySelector("#seen-dialog").open);
  check("Statistik nach dem Entfernen nur noch Film", (await page.textContent("#seen-hours")) === hours(MOVIE_RUNTIME) && await page.locator("#seen-split-tv").isHidden() && await page.locator("#seen-rewatch").isHidden() && (await page.textContent("#seen-counts")) === "1 Film · 0 Serien · 0 Folgen", await page.textContent("#seen-counts"));
  if (await page.locator("#detail[open]").count()) await page.evaluate(() => document.querySelector("#detail").close());
  await page.click('#tabs [data-view="list"]');

  // 7. 401 führt zurück zur Einrichtung (auch die Gegenprobe /account antwortet 401)
  expect401 = true;
  failSearchWith401 = true;
  await page.fill("#search-input", "matrix");
  await page.press("#search-input", "Enter");
  await page.waitForSelector("#setup:not([hidden])");
  check("401 führt zur Einrichtung", await page.locator("#app").isHidden());
  check("Meldung zur abgelaufenen Anmeldung", (await page.textContent("#setup-message")).includes("abgelaufen"));
  const after = await page.evaluate(() => JSON.parse(localStorage.getItem("watchlist.settings")));
  check("Session gelöscht, Lesezugriffstoken bleibt", after.sessionId === null && after.accessToken === null && after.readToken === READ_TOKEN);
  check("Technische Info nennt Kontext, Pfad und Code", (await page.textContent("#setup-tech")) === "Technische Info: Suche – /3/search/multi – Code 7", await page.textContent("#setup-tech"));
  failSearchWith401 = false;

  // 8. Altes v3-Setup (nur API-Schlüssel) → Hinweis zum neuen Anmelden
  await page.evaluate(() => localStorage.setItem("watchlist.settings", JSON.stringify({ apiKey: "OLD", sessionId: "s", accountId: 1 })));
  await page.goto(PAGE_URL);
  await page.waitForSelector("#setup:not([hidden])");
  check("Legacy-apiKey zeigt Hinweis zum Neuanmelden", (await page.textContent("#setup-message")).includes("Einmal neu anmelden") && await page.locator("#app").isHidden());

  // 9. Rückkehr in einem neuen Tab: sessionStorage leer, gemerkter Token in localStorage
  await page.evaluate(({ token, readToken }) => {
    localStorage.setItem("watchlist.settings", JSON.stringify({ readToken }));
    localStorage.setItem("watchlist.pendingLogin", JSON.stringify({ token, at: Date.now() }));
  }, { token: TOKEN, readToken: READ_TOKEN });
  const tab = await context.newPage();
  tab.on("pageerror", (e) => fail(`Seitenfehler (Tab): ${e.message}`));
  tab.on("console", (m) => { if (m.type() === "error" && !/fonts\.(googleapis|gstatic)\.com/.test(m.location().url || "")) fail(`Konsolenfehler (Tab): ${m.text()}`); });
  await tab.goto(PAGE_URL + "?approved=true");
  await tab.waitForSelector("#app:not([hidden])");
  const tabSettings = await tab.evaluate(() => JSON.parse(localStorage.getItem("watchlist.settings")));
  check("Login im neuen Tab über localStorage-Token abgeschlossen", tabSettings.accessToken === "acc_1" && tabSettings.sessionId === "sess_1", JSON.stringify(tabSettings));
  check("Technische Info nach erfolgreicher Anmeldung gelöscht", await tab.evaluate(() => localStorage.getItem("watchlist.lastAuthError") === null));
  check("Gemerkter Login-Token nach Gebrauch gelöscht", await tab.evaluate(() => localStorage.getItem("watchlist.pendingLogin") === null && sessionStorage.getItem("watchlist.pendingToken") === null));

  // 10. Bereits angemeldet + fremde Rückkehr-Parameter: App zeigen, URL bereinigen
  await tab.goto(PAGE_URL + "?request_token=STRAY&approved=true");
  await tab.waitForSelector("#app:not([hidden])");
  check("Angemeldet + fremder request_token zeigt die App", await tab.locator("#setup").isHidden());
  check("URL nach fremdem request_token bereinigt", !tab.url().includes("request_token") && !tab.url().includes("approved"), tab.url());
  await tab.close();

  // 11. Freunde: Profil freigeben, Freund per Link, Vergleich, Freigabe beenden (eigener Kontext und Mock)
  await runFriendsE2E({ browser, ORIGIN, PAGE_URL, SHOTS, check });
  check("Freunde-Screenshots gespeichert (390 und 1280 px)", shotOk("freunde") && shotOk("vergleich"));

  // 12. Seh-Verlauf importieren: Datei, Vorschau mit Sternen, Entwurf, Speichern, Fehler (eigener Kontext und Mock)
  await runImportE2E({ browser, ORIGIN, PAGE_URL, SHOTS, check });
  check("Import-Screenshots gespeichert (390 und 1280 px)", shotOk("import"));

  // 13. Statistik-Seite: Jahr-Wähler, Besetzung nachladen, Genre-Umschalter (eigener Kontext und Mock)
  await runInsightsE2E({ browser, ORIGIN, PAGE_URL, SHOTS, check, story: async (o) => { await runStoryE2E(o); await runStoryShareE2E(o); } });
  check("Statistik-Screenshots gespeichert (390 und 1280 px)", shotOk("statistik"));

  // 14. Löschen auf den Karten: ✕, Rückgängig, Auswahl-Modus mit Teilfehler (eigener Kontext und Mock)
  await runDeleteE2E({ browser, ORIGIN, PAGE_URL, SHOTS, check });
  check("Löschen-Screenshots gespeichert (390 und 1280 px)", shotOk("loeschen"));

  // 15. Meine Dienste und Links zu den Diensten (eigener Kontext und Mock), Screenshot des Dialogs in tests/screenshots
  await runProvidersE2E({ browser, ORIGIN, PAGE_URL, check, SHOT_DIR: SHOTS });
  check("Dienste-Screenshots gespeichert (390 und 1280 px)", shotOk("dienste"));

  // 15b. Vorschläge: Filter, Profil, Kein Interesse, Genres ausblenden, Mehr laden (eigener Kontext und Mock)
  await runSuggestE2E({ browser, ORIGIN, PAGE_URL, SHOTS, check });
  check("Vorschläge-Screenshots gespeichert (390 und 1280 px, Genre-Dialog 390 px)", shotOk("vorschlaege") && shotOk("genres", [390]));
  // 15c. Nochmal schauen: Umschalter, Reihen, Gerade geschaut mit Rückgängig (eigener Kontext, Mock, feste Uhr)
  await runRewatchE2E({ browser, ORIGIN, PAGE_URL, SHOTS, check });
  check("Nochmal-schauen-Screenshots gespeichert (390 und 1280 px)", shotOk("nochmal"));

  // 16. Sortieren auf Watchlist und Gesehen (eigener Kontext und Mock)
  await runSortE2E({ browser, ORIGIN, PAGE_URL, check });

  // 17. „Was schaue ich heute?“ (eigener Kontext und Mock, fester Zufall)
  await runTonightE2E({ browser, ORIGIN, PAGE_URL, SHOTS, check });
  check("Heute-Screenshots gespeichert (390 und 1280 px)", shotOk("heute"));

  // 17b. „Bewertungen nachholen“: Stapel der Import-6er mit Wisch-Gesten (eigener Kontext und Mock)
  await runRateE2E({ browser, ORIGIN, PAGE_URL, SHOTS, check });
  check("Nachholen-Screenshots gespeichert (390 und 1280 px, Abschluss und Wisch-Hilfe 390 px)", shotOk("nachholen") && shotOk("nachholen-ende", [390]) && shotOk("nachholen-hilfe", [390]));

  // 18. „Neu verfügbar“ (eigener Kontext und Mock, Anbieter ändern sich zwischen zwei Ladevorgängen). Screenshot nur mit SHOT_DIR=….
  await runNewE2E({ browser, ORIGIN, PAGE_URL, check, SHOT_DIR: process.env.SHOT_DIR || null });

  // 18b. 401 auf einem Nebenpfad meldet nicht ab; echte Abmeldung mit Technischer Info (eigener Kontext und Mock)
  await runAuthE2E({ browser, ORIGIN, PAGE_URL, check });

  // 18c. Nutzer-Übersicht (Admin): Tages-Meldung, Admin-Schlüssel, Kachel und Liste, Löschen, leere URL (eigene Kontexte)
  await runAdminE2E({ browser, ORIGIN, PAGE_URL, SHOTS, check });
  check("Nutzer-Screenshots gespeichert (390 und 1280 px)", shotOk("nutzer"));

  // 18d. Impressum & Datenschutz: Einrichtung und Konto-Menü, leere und ausgefüllte Config, 360 px (eigene Kontexte)
  await runLegalE2E({ browser, ORIGIN, PAGE_URL, SHOTS, check });

  // 19. App fürs Handy: Manifest, Service Worker, Offline-Neuladen, Abmelden leert Caches (einziger Kontext mit SW)
  await runPwaE2E({ browser, ORIGIN, PAGE_URL, check, overrides, ROOT });
  await runLoginResumeE2E({ browser, ORIGIN, check });

  check("Keine Konsolenfehler, keine unerwarteten Anfragen", problems.length === 0, problems.join(" | "));
  console.log(`\nAlle ${passed} Checks bestanden.`);
} catch (err) {
  console.error(`\n${err.message}`);
  if (problems.length) console.error("Weitere Probleme:\n- " + problems.join("\n- "));
  exitCode = 1;
} finally {
  await browser.close();
  server.close();
}
process.exit(exitCode);
