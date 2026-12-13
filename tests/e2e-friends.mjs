// End-to-End-Checks für „Freunde“: Profil freigeben, Abgleich, Freund per Link, Vergleich, Freigabe beenden.
// Wird von tests/e2e.mjs aufgerufen (eigener Browser-Kontext, eigener TMDB-Mock, kein Netzwerk).
import path from "node:path";
import { checkCalculating, checkLena, checkJonas, checkForeign } from "./e2e-compare.mjs";
import { menuClick, checkMenuKeys } from "./e2e-menus.mjs";
import { checkTilePad } from "./e2e-tiles.mjs";

const READ = "READ_FR";
const ACC = "acc_fr";
const SETTINGS = { readToken: READ, accessToken: ACC, sessionId: "sess_fr", accountId: 42, accountObjectId: "obj_42", detailsListId: 50 };
const PROFILE = "Watchlist-App: Profil";
const LENA = 600;
const JONAS = 604;
const MAXI = 606; // fremde Eingabe: HTML im Namen, Poster-Pfad mit fremder URL
const MAXI_NAME = "<b>Maximilian</b>-Alexander<img src=x>";

// ---------- Mock-Daten ----------
// Katalog: key → [Titel, Jahr, Laufzeit (nur Filme)]
const CATALOG = {
  "movie:1001": ["Das Lehrerzimmer", 2023, 98],
  "movie:1002": ["Im Westen nichts Neues", 2022, 148],
  "movie:1003": ["Oppenheimer", 2023, 180],
  "movie:1004": ["Anatomie eines Falls", 2023, 151],
  "tv:2001": ["Dark", 2017],
  "tv:2002": ["Babylon Berlin", 2017],
  "tv:2003": ["How to Sell Drugs Online (Fast)", 2019],
  "movie:3001": ["Toni Erdmann", 2016, 162],
  "tv:3002": ["Der Pass", 2019],
  "movie:3003": ["Der Schuh des Manitu", 2001, 87],
  "movie:3004": ["Systemsprenger", 2019, 125],
  "tv:3005": ["4 Blocks", 2017],
  "movie:9001": ["Fremdes Plakat", 2020, 100],
  "movie:9002": ["Echtes Plakat", 2021, 95],
};
const result = (key, extra = {}) => {
  const [type, id] = key.split(":");
  const [title, year] = CATALOG[key];
  const date = `${year}-09-01`;
  return { id: Number(id), media_type: type, poster_path: id === "9001" ? "https://evil.example/p.jpg" : `/${type}${id}.jpg`, vote_average: 7.6, overview: "",
    ...(type === "movie" ? { title, release_date: date } : { name: title, first_air_date: date }), ...extra };
};
// Eigene Sterne (Gesehen) und Watchlist
const myRated = { movie: new Map([[1001, 8], [1002, 9], [1003, 6]]), tv: new Map([[2001, 8], [2003, 7]]) };
const myWatch = { movie: [1004], tv: [2002] };
// Serien-Laufzeiten: Dark S1 10 × 50 Min., S2 8 × 55 Min., S3 8 × 60 Min.; HtSDO S1/S2 je 6 × 30 Min.
const SEASONS = {
  2001: { 1: [10, 50], 2: [8, 55], 3: [8, 60] },
  2003: { 1: [6, 30], 2: [6, 30] },
};
const SHOW_SEASONS = { 2001: 3, 2003: 2, 2002: 4, 3002: 2, 3005: 3 };

// Lena: Beschreibung (Statistik) und Einträge mit Kommentaren
const LENA_DESC = { v: 1, name: "Lena", min: 6000, rw: 600, mov: 12, tv: 4, ep: 60, wl: 9, at: "2026-12-02" };
const LENA_ITEMS = [
  ["movie:1001", '{"r":9}'], ["movie:1002", '{"r":9}'], ["movie:1003", '{"r":9}'],
  ["tv:2001", '{"r":10,"s":3}'], ["tv:2003", '{"r":3}'], // 7 vs. 3 → Größter Streitfall
  ["movie:1004", '{"r":8}'], // steht auf meiner Watchlist → kein Tipp
  ["tv:2002", '{"w":1}'], // ohne Sterne → kein Tipp
  ["movie:3001", '{"r":9}'], ["tv:3002", '{"r":8,"s":2}'], ["movie:3003", '{"r":6}'], // 6 Sterne → kein Tipp
  ["movie:3004", '{"r":7}'], ["tv:3005", '{"r":10,"n":2}'],
];
const JONAS_DESC = { v: 1, name: "Jonas", min: 3100, rw: 240, mov: 9, tv: 2, ep: 31, wl: 4, at: "2026-12-03" };
const JONAS_ITEMS = [["movie:1001", '{"r":7}'], ["movie:1002", '{"r":10}'], ["tv:2001", '{"r":9}'], ["movie:3003", '{"r":8}']];
const MAXI_DESC = { v: 1, name: MAXI_NAME, min: 9000, rw: 0, mov: 20, tv: 5, ep: 100, wl: 10, at: "2026-12-04" };
const MAXI_ITEMS = [["movie:9001", '{"r":10}'], ["movie:9002", '{"r":9}']];

const COLORS = [["#3b2f5c", "#c06c84"], ["#1f4e5f", "#79c2a8"], ["#5c3d2e", "#e0a458"], ["#2b2d42", "#8d99ae"], ["#4a1c40", "#ee6f57"], ["#283c63", "#f85f73"]];
function posterSvg(p) {
  let h = 0;
  for (const ch of p) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const [a, b] = COLORS[h % COLORS.length];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="450" viewBox="0 0 300 450">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs>
<rect width="300" height="450" fill="url(#g)"/><circle cx="${70 + (h % 160)}" cy="${120 + (h % 90)}" r="${60 + (h % 40)}" fill="#fff" opacity=".12"/>
<rect x="30" y="360" width="${120 + (h % 110)}" height="14" rx="7" fill="#fff" opacity=".35"/><rect x="30" y="386" width="90" height="10" rx="5" fill="#fff" opacity=".2"/></svg>`;
}

export async function runFriendsE2E({ browser, ORIGIN, PAGE_URL, SHOTS, check }) {
  const problems = [];
  const log = []; // {method, path, body, bearer, t}
  const lists = new Map(); // id → {name, description, public, items: Map(key → comment|null)}
  lists.set(50, { name: "Watchlist-App: Gesehen-Details", description: "", public: false, items: new Map([["tv:2001", '{"s":2,"n":4}']]) });
  lists.set(LENA, { name: PROFILE, description: JSON.stringify(LENA_DESC), public: true, items: new Map(LENA_ITEMS) });
  lists.set(JONAS, { name: PROFILE, description: JSON.stringify(JONAS_DESC), public: true, items: new Map(JONAS_ITEMS) });
  lists.set(MAXI, { name: PROFILE, description: JSON.stringify(MAXI_DESC), public: true, items: new Map(MAXI_ITEMS) });
  let holdRated = null; // Promise: meine Bewertungen zurückhalten („wird berechnet …“)
  let nextId = 8234567;
  let goneExpected = false;
  const json = (route, status, body) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: "block" });
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: ORIGIN });
  await context.addInitScript((s) => {
    if (!localStorage.getItem("watchlist.settings")) localStorage.setItem("watchlist.settings", JSON.stringify(s));
  }, SETTINGS);
  await context.route("**/*", async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const method = req.method();
    if (u.origin === ORIGIN) return route.continue();
    if (u.hostname === "fonts.googleapis.com" || u.hostname === "fonts.gstatic.com") return route.abort();
    if (u.hostname === "image.tmdb.org") return route.fulfill({ status: 200, contentType: "image/svg+xml", body: posterSvg(u.pathname) });
    if (u.hostname !== "api.themoviedb.org") { problems.push(`Unerwartete Anfrage: ${u.href}`); return route.abort(); }
    const bearer = req.headers()["authorization"];
    const body = JSON.parse(req.postData() || "{}");
    log.push({ method, path: u.pathname, body, bearer, t: Date.now() });
    let m;
    if (u.pathname.startsWith("/4/")) {
      if (u.pathname === "/4/account/obj_42/lists") {
        if (bearer !== `Bearer ${ACC}`) return json(route, 401, {});
        const mine = [...lists].filter(([id]) => ![LENA, JONAS, MAXI].includes(id));
        return json(route, 200, { page: 1, total_pages: 1, results: mine.map(([id, l]) => ({ id, name: l.name })) });
      }
      if (u.pathname === "/4/list" && method === "POST") {
        const id = nextId++;
        lists.set(id, { name: body.name, description: body.description || "", public: body.public, items: new Map() });
        return json(route, 201, { success: true, id });
      }
      if ((m = u.pathname.match(/^\/4\/list\/(\d+)$/))) {
        const l = lists.get(Number(m[1]));
        if (!l) return json(route, 404, { status_message: "The resource you requested could not be found." });
        if (method === "GET") {
          if (bearer !== `Bearer ${ACC}` && !(l.public && bearer === `Bearer ${READ}`)) return json(route, 401, {});
          const results = [...l.items.keys()].map((k) => result(k));
          return json(route, 200, { name: l.name, description: l.description, public: l.public, page: 1, total_pages: 1, results,
            comments: Object.fromEntries([...l.items].map(([k, v]) => [k, v ?? null])) });
        }
        if (bearer !== `Bearer ${ACC}`) return json(route, 401, {});
        if (method === "PUT") { if ("description" in body) l.description = body.description; return json(route, 200, { success: true }); }
        if (method === "DELETE") { lists.delete(Number(m[1])); return json(route, 200, { success: true }); }
      }
      if ((m = u.pathname.match(/^\/4\/list\/(\d+)\/items$/))) {
        const l = lists.get(Number(m[1]));
        if (!l) return json(route, 404, {});
        if (bearer !== `Bearer ${ACC}`) return json(route, 401, {});
        const results = body.items.map((it) => {
          const k = `${it.media_type}:${it.media_id}`;
          if (method === "POST") { if (l.items.has(k)) return { ...it, success: false }; l.items.set(k, null); }
          if (method === "PUT") { if (!l.items.has(k)) return { ...it, success: false }; l.items.set(k, it.comment); }
          if (method === "DELETE") l.items.delete(k);
          return { ...it, success: true };
        });
        return json(route, 200, { success: true, results });
      }
      return json(route, 404, { status_message: "ungemockt " + u.pathname });
    }
    if (bearer !== `Bearer ${READ}`) problems.push(`Falscher Lesetoken für ${u.pathname}`);
    const p = u.pathname.replace(/^\/3/, "");
    if (p === "/account") return json(route, 200, { id: 42, username: "nils", name: "" });
    if ((m = p.match(/^\/account\/42\/watchlist\/(movies|tv)$/))) {
      const t = m[1] === "movies" ? "movie" : "tv";
      return json(route, 200, { page: 1, total_pages: 1, results: myWatch[t].map((id) => result(`${t}:${id}`)) });
    }
    if ((m = p.match(/^\/account\/42\/rated\/(movies|tv)$/))) {
      if (holdRated) await holdRated;
      const t = m[1] === "movies" ? "movie" : "tv";
      return json(route, 200, { page: 1, total_pages: 1, results: [...myRated[t]].map(([id, r]) => result(`${t}:${id}`, { rating: r })) });
    }
    if ((m = p.match(/^\/(movie|tv)\/(\d+)\/rating$/))) {
      if (method === "POST") myRated[m[1]].set(Number(m[2]), body.value);
      if (method === "DELETE") myRated[m[1]].delete(Number(m[2]));
      return json(route, method === "POST" ? 201 : 200, { success: true });
    }
    if (p === "/account/42/watchlist" && method === "POST") {
      const arr = myWatch[body.media_type];
      const i = arr.indexOf(body.media_id);
      if (body.watchlist && i < 0) arr.unshift(body.media_id);
      if (!body.watchlist && i >= 0) arr.splice(i, 1);
      return json(route, 200, { success: true, status_code: 1 });
    }
    if ((m = p.match(/^\/(movie|tv)\/(\d+)\/recommendations$/))) return json(route, 200, { page: 1, total_pages: 1, results: [] });
    if (/^\/genre\/(movie|tv)\/list$/.test(p)) return json(route, 200, { genres: [] }); // Vorschläge: Genre-Listen
    if (p === "/trending/all/week" || /^\/discover\/(movie|tv)$/.test(p)) return json(route, 200, { page: 1, total_pages: 1, results: [] });
    if ((m = p.match(/^\/tv\/(\d+)\/season\/(\d+)$/))) {
      const [count, runtime] = SEASONS[m[1]]?.[m[2]] || [0, 0];
      const year = 2016 + Number(m[2]);
      return json(route, 200, { season_number: Number(m[2]), episodes: Array.from({ length: count }, (_, i) => ({ episode_number: i + 1, air_date: `${year}-12-0${1 + (i % 9)}`, runtime })) });
    }
    if ((m = p.match(/^\/(movie|tv)\/(\d+)$/))) {
      const key = `${m[1]}:${m[2]}`;
      const n = SHOW_SEASONS[m[2]] || 1;
      return json(route, 200, { id: Number(m[2]), overview: "Beschreibung", genres: [{ id: 18, name: "Drama" }],
        runtime: m[1] === "movie" ? CATALOG[key]?.[2] || 0 : undefined, number_of_seasons: n, episode_run_time: [45],
        seasons: Array.from({ length: n + 1 }, (_, i) => ({ season_number: i, air_date: `${2016 + Math.max(i, 1)}-12-01` })),
        "watch/providers": { results: m[2] === "3005" ? { DE: { link: "https://www.justwatch.com/de", flatrate: [{ provider_id: 8, provider_name: "Netflix", logo_path: "/nf.jpg", display_priority: 1 }] } } : {} },
        videos: { results: [] } });
    }
    return json(route, 404, { status_message: "ungemockt " + p });
  });

  const page = await context.newPage();
  page.on("pageerror", (e) => problems.push(`Seitenfehler: ${e.message}`));
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const url = msg.location().url || "";
    if (/fonts\.(googleapis|gstatic)\.com/.test(url)) return;
    // Einzige erwartete Fehlermeldung: 404 beim gelöschten Profil (Check 7)
    if (goneExpected && /status of 404/.test(msg.text()) && new RegExp(`/4/list/(${LENA}|777)(\\?|$)`).test(url)) return;
    problems.push(`Konsolenfehler: ${msg.text()} (${url})`);
  });
  const dialogs = [];
  page.on("dialog", (d) => { dialogs.push(d.message()); d.accept(); });
  const noHScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
  const since = (n, fn) => log.slice(n).filter(fn);
  // fullPage: ganze Seite (Vergleich: alle Karten im Bild). Das Fenster wird so hoch wie die Seite, damit die feste
  // Reiterleiste unten bleibt; vorher ans Ende scrollen, damit „lazy“-Bilder laden.
  async function shoot(name, { fullPage = false } = {}) {
    await page.evaluate(() => { document.querySelectorAll("#toasts .toast").forEach((t) => t.remove()); window.scrollTo(0, 0); });
    // nur sichtbare Bilder abwarten (Kacheln außerhalb laden „lazy“ nie)
    const imgsReady = () => page.waitForFunction(() => [...document.querySelectorAll("img")]
      .filter((i) => { const r = i.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight && r.width > 0; })
      .every((i) => i.complete));
    const take = async (width, height) => {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(150);
      if (fullPage) {
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        await page.waitForTimeout(100);
        await page.setViewportSize({ width, height: await page.evaluate(() => document.documentElement.scrollHeight) });
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.waitForTimeout(150);
      }
      await imgsReady();
      await page.screenshot({ path: path.join(SHOTS, `${name}-${width}.png`) });
    };
    await take(390, 844);
    await take(1280, 800);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(100);
  }

  try {
    // ---------- 1. Profil freigeben ----------
    await page.goto(PAGE_URL);
    await page.waitForSelector("#app:not([hidden])");
    // Eigene Statistik vollständig: Filme 98 + 148 + 180 = 426 Min.;
    // Dark bis Staffel 2: 10 × 50 + 8 × 55 = 940 Min. × 4 = 3760; How to Sell…: 2 × 6 × 30 = 360 → 4546 Min. ≈ 76 Std.
    await page.waitForFunction(() => document.querySelector("#seen-hours")?.textContent === "76 Std.", null, { timeout: 10000 });
    await page.click('#tabs [data-view="friends"]');
    await page.waitForSelector("#profile-form:not([hidden])");
    // Vorschlag aus dem TMDB-Konto abwarten, dann überschreiben (sonst Wettlauf mit der Antwort).
    await page.waitForFunction(() => document.querySelector("#profile-name").value === "nils");
    await page.fill("#profile-name", "Nils");
    await page.check("#profile-ok");
    const t0 = log.length;
    await page.click("#profile-share");
    await page.waitForSelector("#profile-on:not([hidden])");
    await page.waitForFunction(() => /^Freigegeben · aktualisiert \d\d:\d\d$/.test(document.querySelector("#profile-last").textContent));
    const create = since(t0, (e) => e.method === "POST" && e.path === "/4/list")[0];
    check("Freigeben: POST /4/list mit public:true und Name „Watchlist-App: Profil“", create?.body.public === true && create.body.name === PROFILE, JSON.stringify(create?.body));
    const profileId = [...lists.keys()].find((id) => id >= 8234567);
    const pl = lists.get(profileId) || { items: new Map(), description: "{}" };
    const expectedItems = {
      "movie:1001": '{"r":8}', "movie:1002": '{"r":9}', "movie:1003": '{"r":6}',
      "tv:2001": '{"r":8,"s":2,"n":4}', "tv:2003": '{"r":7}',
      "movie:1004": '{"w":1}', "tv:2002": '{"w":1}',
    };
    const sorted = (o) => JSON.stringify(Object.fromEntries(Object.entries(o).sort()));
    check("Freigeben: Einträge und Kommentare exakt", pl && sorted(Object.fromEntries(pl.items)) === sorted(expectedItems), JSON.stringify([...pl.items]));
    const desc = JSON.parse(pl.description);
    check("Freigeben: Beschreibung mit Name und Statistik", desc.v === 1 && desc.name === "Nils" && desc.min === 4546 && desc.rw === 2820 && desc.mov === 3 && desc.tv === 2 && desc.ep === 84 && desc.wl === 2, pl.description);
    await page.evaluate(() => { delete Navigator.prototype.share; });
    await page.click("#profile-share-link");
    await page.waitForFunction(() => [...document.querySelectorAll(".toast")].some((t) => t.textContent === "Link kopiert."));
    check("Link teilen kopiert …#freund=ID", (await page.evaluate(() => navigator.clipboard.readText())) === `${PAGE_URL}#freund=${profileId}`);
    check("Visitenkarte: Name groß, „Freigegeben · aktualisiert HH:MM“, „Link teilen“ mit Share-Icon", await page.evaluate(() => {
      const name = document.getElementById("profile-shared-name");
      const link = document.getElementById("profile-share-link");
      return name.textContent === "Nils" && parseFloat(getComputedStyle(name).fontSize) >= 36 && getComputedStyle(name).fontFamily.includes("Bricolage")
        && /^Freigegeben · aktualisiert \d\d:\d\d$/.test(document.getElementById("profile-last").textContent)
        && link.textContent === "Link teilen" && !!link.querySelector("svg.icon-share") && link.getBoundingClientRect().height >= 44;
    }));
    check("Visitenkarte: „…“ enthält „Jetzt aktualisieren“ und „Freigabe beenden“ (rot)", (await page.$$eval("#profile-menu [role=menuitem]", (els) => els.map((e) => e.textContent))).join("|") === "Jetzt aktualisieren|Freigabe beenden"
      && await page.evaluate(() => document.getElementById("profile-stop").classList.contains("menu-danger") && document.getElementById("profile-menu").hidden));
    await page.waitForFunction(() => !document.getElementById("profile-sync").disabled);
    await checkMenuKeys({ page, check, trigger: "profile-more", menu: "profile-menu", label: "„…“-Menü Profil" });
    const tSync = log.length;
    await menuClick(page, "profile-more", "profile-sync");
    await page.waitForFunction(() => document.getElementById("profile-menu").hidden);
    for (let i = 0; i < 50 && !since(tSync, (e) => e.method === "GET" && e.path === `/4/list/${profileId}`).length; i++) await page.waitForTimeout(100);
    check("Visitenkarte: „Jetzt aktualisieren“ im Menü gleicht sofort ab, Fokus zurück auf „…“", since(tSync, (e) => e.method === "GET" && e.path === `/4/list/${profileId}`).length >= 1
      && await page.evaluate(() => document.activeElement?.id === "profile-more"));

    // ---------- 2. Gesehen-Änderung → nach 3 s genau ein Abgleich ----------
    await page.waitForTimeout(3500); // mögliche Nachzügler-Abgleiche vom Freigeben abwarten
    await page.click('#tabs [data-view="seen"]');
    await page.locator("#seen-grid .card", { hasText: "Oppenheimer" }).locator(".card-poster").click();
    await page.waitForSelector("#detail[open]");
    await page.waitForFunction(() => document.querySelector("#detail-seen").textContent.includes("6"));
    await page.click("#detail-seen");
    await page.waitForSelector("#seen-dialog[open]");
    await page.click('[aria-label="7 von 10 Sternen"]');
    const t1 = log.length;
    await page.click("#seen-save");
    await page.waitForFunction(() => !document.querySelector("#seen-dialog").open);
    const isProfileItemsPut = (e) => e.method === "PUT" && e.path === `/4/list/${profileId}/items`;
    for (let i = 0; i < 80 && !since(t1, isProfileItemsPut).length; i++) await page.waitForTimeout(100);
    await page.waitForTimeout(3500); // kein zweiter Abgleich danach
    const gets = since(t1, (e) => e.method === "GET" && e.path === `/4/list/${profileId}`);
    const puts = since(t1, isProfileItemsPut);
    check("Gesehen-Änderung → genau ein Abgleich (ein GET der Profil-Liste)", gets.length === 1, String(gets.length));
    check("Abgleich: ein PUT mit dem neuen Kommentar {\"r\":7}", puts.length === 1 && JSON.stringify(puts[0].body.items) === '[{"media_type":"movie","media_id":1003,"comment":"{\\"r\\":7}"}]', JSON.stringify(puts.map((e) => e.body)));
    if (await page.locator("#detail[open]").count()) await page.evaluate(() => document.querySelector("#detail").close());

    // ---------- 3. Freund per #freund=-Link ----------
    const t2 = log.length;
    let releaseRated;
    holdRated = new Promise((r) => { releaseRated = r; }); // meine Seite bleibt „wird berechnet …“
    await page.goto(`${PAGE_URL}?link=1#freund=${LENA}`); // echte Navigation (nicht nur hashchange)
    await page.waitForSelector("#compare-title");
    await checkCalculating(page, check);
    holdRated = null;
    releaseRated();
    check("Link: Bestätigung „Lena als Freund hinzufügen?“", dialogs.at(-1) === "Lena als Freund hinzufügen?", JSON.stringify(dialogs));
    const savePut = since(t2, (e) => e.method === "PUT" && e.path === "/4/list/50")[0];
    check("Link: PUT der privaten Details-Liste mit {\"friends\":[\"600\"]}", savePut && JSON.stringify(JSON.parse(savePut.body.description).friends) === `["${LENA}"]` && savePut.bearer === `Bearer ${ACC}`, JSON.stringify(savePut?.body));
    check("Link: Vergleich geöffnet, Hash entfernt", (await page.textContent("#compare-title")) === "Du vs. Lena" && await page.evaluate(() => location.hash === ""));
    check("Freundes-Profil mit Lesetoken gelesen", since(t2, (e) => e.path === `/4/list/${LENA}`).every((e) => e.bearer === `Bearer ${READ}`));

    // ---------- 4. Stunden-Duell ----------
    await page.waitForFunction(() => !document.querySelector("#duel")?.textContent.includes("wird berechnet"), null, { timeout: 10000 });
    // Ich: 4546 Min. = 75,8 Std., 3 Filme, 2 Serien, (18 × 4) + 12 = 84 Folgen, Rewatch 940 × 3 = 2820 Min. = 47 Std., Watchlist 2.
    // Lena (Beschreibung): 6000 Min. = 100 Std., 12 Filme, 4 Serien, 60 Folgen, 600 Min. = 10 Std., Watchlist 9.
    const expDuel = [["Stunden", "75,8 Std.", "100 Std.", "theirs"], ["Filme", "3", "12", "theirs"], ["Serien", "2", "4", "theirs"],
      ["Folgen", "84", "60", "mine"], ["Rewatch-Stunden", "47 Std.", "10 Std.", "mine"], ["Auf der Watchlist", "2", "9", "theirs"]];
    check("Duell: Stand 02.12.2026", (await page.textContent("#duel-at")) === "Stand: 02.12.2026");

    // ---------- 5. Geschmacks-Match ----------
    // Gemeinsam mit Sternen auf beiden Seiten (meine nach der Änderung in Check 2):
    //   Das Lehrerzimmer |8−9| = 1, Im Westen nichts Neues |9−9| = 0, Oppenheimer |7−9| = 2, Dark |8−10| = 2, How to Sell… |7−3| = 4
    //   → Summe 9, 5 gemeinsam, Ø 1,8 → round(100 · (1 − 1,8 / 9)) = 80 %
    const mine = { "movie:1001": 8, "movie:1002": 9, "movie:1003": 7, "tv:2001": 8, "tv:2003": 7 };
    const theirs = Object.fromEntries(LENA_ITEMS.map(([k, c]) => [k, JSON.parse(c).r]));
    const diffs = Object.keys(mine).filter((k) => theirs[k]).map((k) => Math.abs(mine[k] - theirs[k]));
    const expPercent = Math.round(100 * (1 - diffs.reduce((a, b) => a + b, 0) / diffs.length / 9));
    check("Match-Rechnung im Test ergibt 80 %", expPercent === 80 && diffs.length === 5);
    check("Match: Prozent wie berechnet", (await page.textContent("#match-percent")) === `${expPercent} %`, await page.textContent("#match-percent"));
    check("Match: 5 gemeinsam gesehen", (await page.textContent("#match-common")) === "5 gemeinsam gesehen");
    await checkLena(page, check, expDuel);

    // ---------- 6. Tipps ----------
    const tips = await page.$$eval("#tips-grid .card-title", (n) => n.map((x) => x.textContent));
    // 4 Blocks (10), Toni Erdmann (9), Der Pass (8), Systemsprenger (7); nicht: Gesehenes, Watchlist (Anatomie, Babylon Berlin), Manitu (6)
    check("Tipps: ohne Gesehenes/Watchlist und unter 7 Sternen, nach Sternen sortiert", tips.join("|") === "4 Blocks|Toni Erdmann|Der Pass|Systemsprenger", tips.join("|"));
    await page.waitForFunction(() => !document.querySelector("#tips-grid .skeleton-logo"));
    await page.setViewportSize({ width: 360, height: 740 });
    check("360 px: Vergleich ohne horizontales Scrollen", await noHScroll());
    await page.setViewportSize({ width: 390, height: 844 });
    for (const [label, tile] of [["Vergleich: Kopf-Kachel", ".compare-start"], ["Vergleich: Duell", ".compare-duel"], ["Vergleich: Match", ".match-hero"]]) {
      await checkTilePad({ page, check, label, tile, items: `${tile} .scene-body > *` });
    }
    await shoot("vergleich", { fullPage: true });
    const tipCard = page.locator("#tips-grid .card", { hasText: "Toni Erdmann" });
    const [wlReq] = await Promise.all([
      page.waitForRequest((r) => r.method() === "POST" && r.url().includes("/account/42/watchlist")),
      tipCard.getByRole("button", { name: "Toni Erdmann auf die Watchlist" }).click(),
    ]);
    const wlBody = JSON.parse(wlReq.postData());
    check("Tipp: runder „+“ sendet POST", wlBody.media_type === "movie" && wlBody.media_id === 3001 && wlBody.watchlist === true, JSON.stringify(wlBody));
    const tipBtn = tipCard.locator(".add-btn");
    await page.waitForFunction(() => [...document.querySelectorAll("#tips-grid .card")].find((c) => c.textContent.includes("Toni Erdmann"))
      ?.querySelector(".add-btn").getAttribute("aria-pressed") === "true");
    check("Tipp: Kachel bleibt, Knopf wird zum Häkchen (aria-pressed=true)", (await page.locator("#tips-grid .card").count()) === 4
      && await tipBtn.locator("svg.icon-check").count() === 1 && await tipBtn.locator("svg.icon-plus").count() === 0);
    const [wlReq2] = await Promise.all([
      page.waitForRequest((r) => r.method() === "POST" && r.url().includes("/account/42/watchlist")),
      tipBtn.click(),
    ]);
    check("Tipp: Häkchen erneut tippen nimmt den Titel wieder von der Liste", JSON.parse(wlReq2.postData()).watchlist === false, wlReq2.postData());
    await page.waitForFunction(() => [...document.querySelectorAll("#tips-grid .card")].find((c) => c.textContent.includes("Toni Erdmann"))
      ?.querySelector(".add-btn").getAttribute("aria-pressed") === "false");
    check("Tipp: wieder „+“ (aria-pressed=false)", await tipBtn.locator("svg.icon-plus").count() === 1);

    // Zweiter Freund über das Eingabefeld (für die Freundesliste)
    await page.click("#compare-back");
    await page.fill("#friend-input", String(JONAS));
    await page.click("#friend-add");
    await page.waitForFunction(() => document.querySelector("#compare-title")?.textContent === "Du vs. Jonas");
    await checkJonas(page, check);
    await page.click("#compare-back");
    await page.waitForFunction(() => document.querySelectorAll("#friend-list .friend-row").length === 2
      && [...document.querySelectorAll("#friend-list .friend-meta")].every((n) => n.textContent.includes("Match")));
    check("Freundesliste gespeichert: [600, 604]", JSON.parse(lists.get(50).description).friends.join() === `${LENA},${JONAS}`, lists.get(50).description);
    const lenaRow = await page.textContent("#friend-list .friend-row");
    check("Freundesliste: Lena mit Stand und 80 % Match", lenaRow.includes("Lena") && lenaRow.includes("Stand: 02.12.2026") && lenaRow.includes("80 % Match"), lenaRow);
    await page.setViewportSize({ width: 360, height: 740 });
    check("360 px: Freunde-Reiter ohne horizontales Scrollen", await noHScroll());
    await page.setViewportSize({ width: 390, height: 844 });
    // Nach dem Neuladen (Check 3) und Tipp hinzufügen/entfernen gleicht die App nach 3 s ab → „Freigegeben · aktualisiert HH:MM“
    await page.waitForFunction(() => /^Freigegeben · aktualisiert \d\d:\d\d$/.test(document.querySelector("#profile-last").textContent), null, { timeout: 10000 });
    await checkTilePad({ page, check, label: "Freunde: Visitenkarte", tile: "#profile-box", items: "#profile-box > *" });
    await shoot("freunde");

    // ---------- 7. Gelöschtes Profil → Hinweis, eigene Sitzung bleibt ----------
    await page.locator("#friend-list .friend-row", { hasText: "Lena" }).locator(".friend-open").click();
    await page.waitForSelector("#compare-refresh:not([disabled])");
    lists.delete(LENA);
    goneExpected = true;
    await page.click("#compare-refresh");
    await page.waitForSelector("#compare-gone");
    check("Gelöschtes Profil → „Dieses Profil ist nicht mehr freigegeben“", (await page.textContent("#compare-gone p")) === "Dieses Profil ist nicht mehr freigegeben");
    const st = await page.evaluate(() => JSON.parse(localStorage.getItem("watchlist.settings")));
    check("Gelöschtes Profil: weiter angemeldet, keine Einrichtung", st.accessToken === ACC && st.sessionId === "sess_fr" && await page.isVisible("#app") && await page.isHidden("#setup"));
    await page.click("#compare-back");

    // Anderes Gerät hat inzwischen Freund 777 gespeichert; Entfernen hier darf ihn nicht überschreiben.
    const d50 = JSON.parse(lists.get(50).description);
    lists.get(50).description = JSON.stringify({ ...d50, friends: [...d50.friends, "777"] });
    await page.locator("#friend-list .friend-row", { hasText: "Lena" }).getByRole("button", { name: "Entfernen" }).click();
    await page.waitForFunction(() => ![...document.querySelectorAll("#friend-list .friend-row")].some((n) => n.textContent.includes("Lena")));
    check("Entfernen baut auf dem Stand bei TMDB auf (Freund vom anderen Gerät bleibt)", JSON.parse(lists.get(50).description).friends.join() === `${JONAS},777`, lists.get(50).description);

    // ---------- 8. Freigabe beenden ----------
    const t3 = log.length;
    const nd = dialogs.length;
    await menuClick(page, "profile-more", "profile-stop");
    await page.waitForSelector("#profile-form:not([hidden])");
    check("Freigabe beenden: Rückfrage und DELETE /4/list/{id}", dialogs.length === nd + 1 && dialogs.at(-1).startsWith("Freigabe beenden?")
      && since(t3, (e) => e.method === "DELETE" && e.path === `/4/list/${profileId}`).length === 1 && !lists.has(profileId));
    check("Nicht freigegeben: dieselbe Karte mit „Profil freigeben“, ohne „…“", await page.evaluate(() =>
      document.getElementById("profile-box").classList.contains("profile-card") && document.getElementById("profile-more-wrap").hidden
      && document.getElementById("profile-share").textContent === "Profil freigeben" && document.activeElement?.id === "profile-title"));
    check("Freigabe beenden: gemerkte Profil-ID gelöscht", (await page.evaluate(() => JSON.parse(localStorage.getItem("watchlist.settings")).shareListId)) === null);

    // ---------- 9. Fremde Eingabe: HTML im Namen, fremde Poster-URL ----------
    await page.fill("#friend-input", String(MAXI));
    await page.click("#friend-add");
    await checkForeign(page, check, MAXI_NAME, noHScroll);
    check("Fremde Eingabe: kein Dialog aus dem Namen", !dialogs.some((d) => d.includes("1")), JSON.stringify(dialogs));

    check("Freunde: keine Konsolenfehler, keine unerwarteten Anfragen", problems.length === 0, problems.join(" | "));
  } finally {
    await context.close();
  }
}
