// End-to-End-Check mit Playwright. Start: node tests/e2e.mjs
// Alle TMDB-Anfragen werden gemockt; es wird kein Netzwerk benötigt.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { execSync } from "node:child_process";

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
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png" };
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGOICq0AAAI0AShO092oAAAAAElFTkSuQmCC", "base64");

let passed = 0;
function check(name, cond, detail = "") {
  if (!cond) throw new Error(`FEHLGESCHLAGEN: ${name}${detail ? " – " + detail : ""}`);
  passed++;
  console.log(`OK  ${name}`);
}

// ---------- statischer Server unter /WatchlistNils/ ----------
const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (!url.pathname.startsWith(BASE_PATH)) { res.writeHead(404).end(); return; }
  let rel = decodeURIComponent(url.pathname.slice(BASE_PATH.length)) || "index.html";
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
      return json(route, 404, { status_message: `ungemockt: ${u.pathname}` });
    }
    if (bearer !== `Bearer ${READ_TOKEN}`) fail(`Falscher Authorization-Header: ${bearer}`);
    const p = u.pathname.replace(/^\/3/, "");
    if (p === "/authentication/session/convert/4" && method === "POST") {
      const b = JSON.parse(route.request().postData() || "{}");
      return b.access_token === "acc_1" ? json(route, 200, { success: true, session_id: "sess_1" }) : json(route, 401, { status_message: "Invalid token" });
    }
    if (p === "/account") return json(route, 200, { id: 42 });
    let m;
    if ((m = p.match(/^\/account\/42\/watchlist\/(movies|tv)$/))) {
      const list = watchlist[m[1] === "movies" ? "movie" : "tv"];
      return json(route, 200, { page: 1, total_pages: 1, results: list });
    }
    if ((m = p.match(/^\/account\/42\/rated\/(movies|tv)$/))) {
      return json(route, 200, { page: 1, total_pages: 1, results: [] });
    }
    if ((m = p.match(/^\/(movie|tv)\/(\d+)\/rating$/)) && method === "POST") {
      posts.push({ rating: JSON.parse(route.request().postData() || "{}"), path: p });
      return json(route, 201, { success: true, status_code: 1 });
    }
    if (p === "/account/42/watchlist" && method === "POST") {
      const b = JSON.parse(route.request().postData() || "{}");
      posts.push(b);
      const list = watchlist[b.media_type];
      const idx = list.findIndex((x) => x.id === b.media_id);
      if (b.watchlist && idx < 0) list.unshift(b.media_id === 300 ? { ...searchHit } : { id: b.media_id });
      if (!b.watchlist && idx >= 0) list.splice(idx, 1);
      return json(route, 200, { success: true, status_code: 1 });
    }
    if (p === "/search/multi") {
      if (failSearchWith401) return json(route, 401, { status_message: "Invalid API key" });
      return json(route, 200, { page: 1, total_pages: 1, results: [{ id: 999, media_type: "person", name: "Dune Person" }, searchHit] });
    }
    if ((m = p.match(/^\/(movie|tv)\/(\d+)$/))) {
      const id = Number(m[2]);
      return json(route, 200, {
        id, overview: "Beschreibung", genres: [{ id: 1, name: "Science-Fiction" }], runtime: 166, number_of_seasons: 2,
        "watch/providers": providerData[id] || { results: {} },
        videos: { results: [{ type: "Trailer", site: "YouTube", key: "abc123", iso_639_1: "de" }] },
      });
    }
    return json(route, 404, { status_message: `ungemockt: ${p}` });
  });
}

// ---------- Lauf ----------
const problems = [];
function fail(msg) { problems.push(msg); }
let expect401 = false;

const browser = await chromium.launch();
let exitCode = 0;
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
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
  check("Titel ohne Anbieter zeigt Hinweis", true);
  check("Titel mit <b> wird als Text angezeigt", (await plainCard.locator(".card-title").textContent()) === "<b>Fette</b> Serie" && (await plainCard.locator(".card-title b").count()) === 0);
  await page.waitForFunction(() => [...document.querySelectorAll("#list-grid img")].every((i) => i.complete));
  check("Titel ohne Poster nutzt Platzhalter", (await plainCard.locator(".card-poster img").getAttribute("src")).endsWith("no-poster.svg"));

  // Screenshots
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, "dashboard-390.png") });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(SHOTS, "dashboard-1280.png") });
  await page.setViewportSize({ width: 390, height: 844 });
  check("Screenshots gespeichert", fs.existsSync(path.join(SHOTS, "dashboard-390.png")) && fs.existsSync(path.join(SHOTS, "dashboard-1280.png")));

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
  check("Button wechselt zu „Auf der Liste“", true);
  await page.click("#back-btn");
  await page.waitForFunction(() => document.querySelector("#list-count").textContent === "3 Titel");
  check("Liste zeigt 3 Titel", true);

  // 6. Detail + Gesehen
  await page.locator("#list-grid .card", { hasText: "Dune: Part Two" }).locator(".card-poster").click();
  await page.waitForSelector("#detail[open]");
  await page.waitForFunction(() => document.querySelector("#detail-genres").textContent.includes("Science-Fiction"));
  check("Detail zeigt Genre, Laufzeit und Anbieter",
    (await page.textContent("#detail-facts")).includes("2 Std. 46 Min.") && (await page.textContent("#detail-providers")).includes("Netflix"));
  check("Trailer-Link vorhanden", (await page.getAttribute("#detail-trailer", "href")) === "https://www.youtube.com/watch?v=abc123");
  await page.waitForFunction(() => document.querySelector("#detail-seen").textContent === "Gesehen ✓");
  check("Button „Gesehen“ sichtbar", true);
  await page.click("#detail-seen");
  await page.waitForSelector("#seen-dialog[open]");
  await page.click('[aria-label="8 von 10 Sternen"]');
  const [reqRate, req2] = await Promise.all([
    page.waitForRequest((r) => r.method() === "POST" && r.url().includes("/movie/100/rating")),
    page.waitForRequest((r) => r.method() === "POST" && r.url().includes("/account/42/watchlist")),
    page.click("#seen-save"),
  ]);
  const body2 = JSON.parse(req2.postData());
  check("Gesehen sendet POST mit watchlist=false", body2.media_id === 100 && body2.watchlist === false && JSON.parse(reqRate.postData()).value === 8, JSON.stringify(body2));
  await page.waitForFunction(() => !document.querySelector("#detail").open);
  await page.waitForFunction(() => document.querySelector("#list-count").textContent === "2 Titel");
  check("Kachel ist entfernt, Dialog geschlossen", (await page.locator("#list-grid .card", { hasText: "Dune: Part Two" }).count()) === 0);

  // 7. 401 führt zurück zur Einrichtung
  expect401 = true;
  failSearchWith401 = true;
  await page.fill("#search-input", "matrix");
  await page.press("#search-input", "Enter");
  await page.waitForSelector("#setup:not([hidden])");
  check("401 führt zur Einrichtung", await page.locator("#app").isHidden());
  check("Meldung zur abgelaufenen Anmeldung", (await page.textContent("#setup-message")).includes("abgelaufen"));
  const after = await page.evaluate(() => JSON.parse(localStorage.getItem("watchlist.settings")));
  check("Session gelöscht, Lesezugriffstoken bleibt", after.sessionId === null && after.accessToken === null && after.readToken === READ_TOKEN);

  // 8. Altes v3-Setup (nur API-Schlüssel) → Hinweis zum neuen Anmelden
  await page.evaluate(() => localStorage.setItem("watchlist.settings", JSON.stringify({ apiKey: "OLD", sessionId: "s", accountId: 1 })));
  await page.goto(PAGE_URL);
  await page.waitForSelector("#setup:not([hidden])");
  check("Legacy-apiKey zeigt Hinweis zum Neuanmelden", (await page.textContent("#setup-message")).includes("Einmal neu anmelden") && await page.locator("#app").isHidden());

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
