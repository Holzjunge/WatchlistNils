// End-to-End-Checks für „Seh-Verlauf importieren“: Datei, Spaltenwahl, Vorschau mit Sternen, Entwurf, Speichern,
// offene Staffeln nach Neuladen, Fehler und „Erneut versuchen“, Datum aus der Datei und „Datum nachtragen“.
// Wird von tests/e2e.mjs aufgerufen (eigener Browser-Kontext, eigener TMDB-Mock, kein Netzwerk).
import path from "node:path";
import { CHOOSE_SEARCH, runChooseE2E } from "./e2e-importChoose.mjs";
import { menuClick } from "./e2e-menus.mjs";

const READ = "READ_IM";
const ACC = "acc_im";
const SETTINGS = { readToken: READ, accessToken: ACC, sessionId: "sess_im", accountId: 42, accountObjectId: "obj_im", detailsListId: 50 };

// ---------- Mock-Daten ----------
const mv = (id, title, year) => ({ id, media_type: "movie", title, original_title: title, release_date: `${year}-05-01`, poster_path: `/movie${id}.jpg`, vote_average: 7.4, popularity: 10, overview: "" });
const tv = (id, name, year) => ({ id, media_type: "tv", name, original_name: name, first_air_date: `${year}-09-01`, poster_path: `/tv${id}.jpg`, vote_average: 8.1, popularity: 20, overview: "" });
const DARK = tv(2001, "Dark", 2017);
const BABYLON = tv(2002, "Babylon Berlin", 2017);
const PASS = tv(3002, "Der Pass", 2019);
const MISSION = mv(954, "Mission: Impossible", 1996);
const PHANTOM = mv(56292, "Mission: Impossible – Phantom Protokoll", 2011);
const OPPENHEIMER = mv(1003, "Oppenheimer", 2023);
const KLEO = tv(2003, "Kleo", 2022);
const SEARCH = {
  "dark": [DARK, { ...mv(9001, "Dark", 2005), popularity: 2 }],
  "babylon berlin": [BABYLON],
  "der pass": [PASS],
  "mission impossible": [MISSION, mv(955, "Mission: Impossible II", 2000)],
  "mission impossible phantom protokoll": [PHANTOM],
  "oppenheimer": [OPPENHEIMER],
  "kleo": [KLEO],
  ...CHOOSE_SEARCH,
};
const SHOW_SEASONS = { 2001: 3, 2002: 5, 3002: 3 };
const norm = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

// Netflix-Verlauf (NetflixViewingHistory.csv, deutsches Profil): 10 Einträge, 6 Titel
const NETFLIX = `Title,Date
"Der Pass: Staffel 2: Folge 8","28.11.26"
"Der Pass: Staffel 2: Folge 1","20.11.26"
"Der Pass: Staffel 1: Folge 1","12.11.26"
"Babylon Berlin: Staffel 4: Folge 12","05.11.26"
"Babylon Berlin: Staffel 1: Folge 1","15.10.26"
"Mission: Impossible – Phantom Protokoll","10.10.26"
"Mission: Impossible","03.10.26"
"Oppenheimer","21.09.26"
"Dark: Staffel 2: Verloren","14.09.26"
"Dark: Staffel 1: Geheimnisse","02.09.26"
`;
// Zweiter Import: Kleo (schon gesehen, Kommentar ohne Datum) und Dark (schon gesehen, mit Datum aus dem ersten Import)
const NETFLIX2 = `Title,Date
"Dark: Staffel 3: Das Paradies","30.11.26"
"Kleo: Staffel 1: Folge 3","20.08.26"
"Kleo: Staffel 1: Folge 1","01.08.26"
`;
// Unbekanntes Format → Spaltenwahl
const GENERIC = `Sendung;Wann;Notiz
Dark;2026-11-01;super
Toni Erdmann;2026-10-12;
`;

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

export async function runImportE2E({ browser, ORIGIN, PAGE_URL, SHOTS, check }) {
  const problems = [];
  const log = []; // {method, path, body}
  const byKey = new Map(Object.values(SEARCH).flat().map((r) => [`${r.media_type}:${r.id}`, r]));
  const myRated = new Map([["movie:1003", 8]]); // Oppenheimer schon gesehen
  const myWatch = { movie: [954], tv: [] }; // Mission: Impossible auf der Watchlist
  const details = { name: "Watchlist-App: Gesehen-Details", description: "", items: new Map() };
  const rateMode = {}; // key → "hang" | Statuscode
  let expect500 = false;
  let listDown = false; // Details-Liste nicht ladbar → seenCommentsFailed
  const json = (route, status, body) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: "block" });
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
    log.push({ method, path: u.pathname, body });
    let m;
    if (u.pathname.startsWith("/4/")) {
      if (bearer !== `Bearer ${ACC}`) return json(route, 401, {});
      if (u.pathname === "/4/account/obj_im/lists") return json(route, 200, { page: 1, total_pages: 1, results: [{ id: 50, name: details.name }] });
      if (u.pathname === "/4/list/50" && method === "GET" && listDown) return json(route, 500, { status_message: "Interner Fehler" });
      if (u.pathname === "/4/list/50" && method === "GET") {
        return json(route, 200, { name: details.name, description: details.description, public: false, page: 1, total_pages: 1,
          results: [...details.items.keys()].map((k) => byKey.get(k)), comments: Object.fromEntries(details.items) });
      }
      if (u.pathname === "/4/list/50/items") {
        const results = body.items.map((it) => {
          const k = `${it.media_type}:${it.media_id}`;
          if (method === "POST") { if (details.items.has(k)) return { ...it, success: false }; details.items.set(k, null); }
          if (method === "PUT") { if (!details.items.has(k)) return { ...it, success: false }; details.items.set(k, it.comment); }
          if (method === "DELETE") details.items.delete(k);
          return { ...it, success: true };
        });
        return json(route, 200, { success: true, results });
      }
      return json(route, 404, { status_message: "ungemockt " + u.pathname });
    }
    if (bearer !== `Bearer ${READ}`) problems.push(`Falscher Lesetoken für ${u.pathname}`);
    const p = u.pathname.replace(/^\/3/, "");
    if (p === "/account") return json(route, 200, { id: 42, username: "nils", name: "" });
    if (p === "/search/multi") return json(route, 200, { page: 1, total_pages: 1, results: SEARCH[norm(u.searchParams.get("query") || "")] || [] });
    if ((m = p.match(/^\/account\/42\/watchlist\/(movies|tv)$/))) {
      const t = m[1] === "movies" ? "movie" : "tv";
      return json(route, 200, { page: 1, total_pages: 1, results: myWatch[t].map((id) => byKey.get(`${t}:${id}`)) });
    }
    if ((m = p.match(/^\/account\/42\/rated\/(movies|tv)$/))) {
      const t = m[1] === "movies" ? "movie" : "tv";
      const results = [...myRated].filter(([k]) => k.startsWith(t + ":")).map(([k, r]) => ({ ...byKey.get(k), rating: r }));
      return json(route, 200, { page: 1, total_pages: 1, results });
    }
    if ((m = p.match(/^\/(movie|tv)\/(\d+)\/rating$/)) && method === "POST") {
      const k = `${m[1]}:${m[2]}`;
      if (rateMode[k] === "hang") return; // Antwort bleibt aus (Neuladen mitten im Speichern)
      if (rateMode[k]) return json(route, rateMode[k], { status_message: "Interner Fehler" });
      myRated.set(k, body.value);
      return json(route, 201, { success: true });
    }
    if (p === "/account/42/watchlist" && method === "POST") {
      const arr = myWatch[body.media_type];
      const i = arr.indexOf(body.media_id);
      if (body.watchlist && i < 0) arr.unshift(body.media_id);
      if (!body.watchlist && i >= 0) arr.splice(i, 1);
      return json(route, 200, { success: true, status_code: 1 });
    }
    if (/^\/genre\/(movie|tv)\/list$/.test(p)) return json(route, 200, { genres: [] }); // Vorschläge: Genre-Listen
    if ((m = p.match(/^\/(movie|tv)\/(\d+)\/recommendations$/)) || p === "/trending/all/week" || /^\/discover\/(movie|tv)$/.test(p)) return json(route, 200, { page: 1, total_pages: 1, results: [] });
    if ((m = p.match(/^\/tv\/(\d+)\/season\/(\d+)$/))) {
      return json(route, 200, { season_number: Number(m[2]), episodes: Array.from({ length: 8 }, (_, i) => ({ episode_number: i + 1, air_date: `${2016 + Number(m[2])}-12-0${1 + i}`, runtime: 50 })) });
    }
    if ((m = p.match(/^\/(movie|tv)\/(\d+)$/))) {
      const n = SHOW_SEASONS[m[2]] || 1;
      return json(route, 200, { id: Number(m[2]), overview: "Beschreibung", genres: [{ id: 18, name: "Drama" }],
        runtime: m[1] === "movie" ? 120 : undefined, number_of_seasons: n, episode_run_time: [50],
        seasons: Array.from({ length: n + 1 }, (_, i) => ({ season_number: i, air_date: `${2016 + Math.max(i, 1)}-12-01` })),
        "watch/providers": { results: {} }, videos: { results: [] } });
    }
    return json(route, 404, { status_message: "ungemockt " + p });
  });

  const page = await context.newPage();
  page.on("pageerror", (e) => problems.push(`Seitenfehler: ${e.message}`));
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const url = msg.location().url || "";
    if (/fonts\.(googleapis|gstatic)\.com/.test(url)) return;
    // Einzige erwartete Fehlermeldung: der absichtliche 500 beim Bewerten von „Der Pass“
    if (expect500 && /status of 500/.test(msg.text()) && /\/3\/tv\/3002\/rating/.test(url)) return;
    if (listDown && /status of 500/.test(msg.text()) && /\/4\/list\/50/.test(url)) return; // Schritt 8: absichtlich
    problems.push(`Konsolenfehler: ${msg.text()} (${url})`);
  });
  const dialogs = [];
  page.on("dialog", (d) => { dialogs.push(d.message()); d.accept(); });

  const noHScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
  async function at360(name) {
    await page.setViewportSize({ width: 360, height: 740 });
    check(`360 px: ${name} ohne horizontales Scrollen`, await noHScroll());
    await page.setViewportSize({ width: 390, height: 844 });
  }
  const upload = (name, text) => page.setInputFiles("#import-file", { name, mimeType: "text/csv", buffer: Buffer.from(text, "utf8") });
  const rowTitles = () => page.$$eval(".import-row .import-title > span:first-child", (els) => els.map((e) => e.textContent));
  // Zeile genau nach TMDB-Titel („Mission: Impossible“ darf nicht auch „… Phantom Protokoll“ treffen)
  const row = (title) => page.locator(".import-row").filter({ has: page.locator(".import-title > span:first-child", { hasText: new RegExp(`^${title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`) }) });
  const box = (title) => row(title).locator('input[type="checkbox"]');
  const stars = (title, n) => row(title).locator(`[aria-label="${n} von 10 Sternen"]`).click();
  const starsOn = (title) => row(title).locator(".star.on").count();
  const since = (n, fn) => log.slice(n).filter(fn);
  const ratings = (entries) => Object.fromEntries(entries.filter((e) => e.method === "POST" && /^\/3\/(movie|tv)\/\d+\/rating$/.test(e.path))
    .map((e) => [e.path.split("/").slice(2, 4).join(":"), e.body.value]));
  const draft = () => page.evaluate(() => JSON.parse(localStorage.getItem("watchlist.importDraft.42") || "null"));
  // Offene Staffel-Kommentare (Schlüssel „watchlist.importPending“, ggf. mit Konto-Suffix)
  const pending = () => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("watchlist.importPending"))
    .flatMap((k) => JSON.parse(localStorage.getItem(k) || "null")?.items || []).map((x) => `${x.key}:${x.seasons}:${x.from}`).sort());
  async function openImport() {
    await page.click('#tabs [data-view="seen"]');
    await menuClick(page, "seen-more", "import-open");
    await page.waitForSelector("#import-view:not([hidden])");
  }
  async function shoot(name) {
    await page.evaluate(() => { document.querySelectorAll("#toasts .toast").forEach((t) => t.remove()); window.scrollTo(0, 0); });
    const imgsReady = () => page.waitForFunction(() => [...document.querySelectorAll("img")]
      .filter((i) => { const r = i.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight && r.width > 0; })
      .every((i) => i.complete));
    await imgsReady();
    await page.screenshot({ path: path.join(SHOTS, `${name}-390.png`) });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(150);
    await page.evaluate(() => window.scrollTo(0, 0));
    await imgsReady();
    await page.screenshot({ path: path.join(SHOTS, `${name}-1280.png`) });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(100);
  }

  try {
    // ---------- 1. Start und generisches CSV → Spaltenwahl ----------
    await page.goto(PAGE_URL);
    await page.waitForSelector("#app:not([hidden])");
    await openImport();
    check("Import: Datenschutz-Hinweis auf dem Start-Schritt", (await page.textContent(".import-privacy")).startsWith("Die Datei bleibt auf deinem Gerät."));
    await at360("Import-Start");
    await upload("export.csv", GENERIC);
    await page.waitForSelector(".import-cols:not([hidden])");
    check("Generisches CSV: Spaltenwahl offen, „Titel erkennen“ gesperrt", await page.isDisabled("text=Titel erkennen"));
    check("Generisches CSV: Vorschau-Tabelle mit 2 Zeilen", (await page.$$eval(".import-table tbody tr", (r) => r.length)) === 2);
    await at360("Spaltenwahl");
    await page.selectOption("#import-col-title", "0");
    check("Generisches CSV: Titelspalte gewählt → Erkennen frei", !(await page.isDisabled("text=Titel erkennen")));
    await page.click('button:has-text("Andere Datei")');

    // ---------- 2. Netflix-Datei → Zerlegung und Gruppen ----------
    await upload("NetflixViewingHistory.csv", NETFLIX);
    await page.waitForSelector(".import-format");
    const lead = await page.textContent(".import-format .import-lead");
    check("Netflix erkannt: „Netflix-Verlauf · 10 Einträge“", lead === "Erkannt: Netflix-Verlauf · 10 Einträge", lead);
    await page.click("text=Titel erkennen");
    await page.waitForSelector(".import-list");
    await page.waitForFunction(() => !document.querySelector(".import-go").disabled); // Gesehen geladen
    const titles = await rowTitles();
    const expTitles = ["Babylon Berlin", "Dark", "Der Pass", "Mission: Impossible", "Mission: Impossible – Phantom Protokoll", "Oppenheimer"];
    check("Gruppen: 6 Titel (3 Serien, 3 Filme)", JSON.stringify([...titles].sort()) === JSON.stringify(expTitles), JSON.stringify(titles));
    const src = async (t) => row(t).locator(".import-src").textContent();
    check("Dark: bis Staffel 2 · 2 Folgen", (await src("Dark")) === "aus Datei: Dark · bis Staffel 2 · 2 Folgen", await src("Dark"));
    check("Babylon Berlin: höchste Staffel 4", (await src("Babylon Berlin")).includes("bis Staffel 4"), await src("Babylon Berlin"));
    check("Der Pass: höchste Staffel 2 · 3 Folgen", (await src("Der Pass")).includes("bis Staffel 2 · 3 Folgen"), await src("Der Pass"));
    const badge = (t) => row(t).locator(".type-badge").textContent();
    check("„Mission: Impossible“ und „… Phantom Protokoll“ bleiben zwei Filme",
      (await badge("Mission: Impossible")) === "Film" && (await badge("Mission: Impossible – Phantom Protokoll")) === "Film");
    check("Serien als Serie erkannt", (await badge("Dark")) === "Serie" && (await badge("Babylon Berlin")) === "Serie" && (await badge("Der Pass")) === "Serie");
    check("Oppenheimer: „schon gesehen ★ 8“ und abgewählt", (await row("Oppenheimer").textContent()).includes("schon gesehen ★ 8") && !(await box("Oppenheimer").isChecked()));
    const dateFlag = (t) => row(t).locator(".flag-date").isVisible();
    check("Nachtragen: Schalter sichtbar und an", (await page.isVisible(".import-backfill")) && (await page.isChecked(".import-backfill input")));
    check("Oppenheimer (gesehen ohne Datum): „Datum wird nachgetragen“", await dateFlag("Oppenheimer"));
    check("Neue Titel: kein Nachtragen-Hinweis", !(await dateFlag("Dark")) && !(await dateFlag("Mission: Impossible")));
    await box("Oppenheimer").check();
    check("Oppenheimer angehakt: kein Nachtragen-Hinweis", !(await dateFlag("Oppenheimer")));
    await box("Oppenheimer").uncheck();

    // ---------- 3. Sterne, abwählen ----------
    await stars("Dark", 9);
    await stars("Mission: Impossible", 7);
    await stars("Der Pass", 8);
    await box("Mission: Impossible – Phantom Protokoll").uncheck();
    // Babylon Berlin bleibt ohne Sterne → 6
    check("Sterne gesetzt (Dark 9, Mission 7, Der Pass 8)", (await starsOn("Dark")) === 9 && (await starsOn("Mission: Impossible")) === 7 && (await starsOn("Der Pass")) === 8);
    const summary = await page.textContent(".import-summary .long");
    check("Leiste: 4 ausgewählt · davon 1 ohne Sterne", summary === "4 ausgewählt · davon 1 ohne Sterne (werden mit 6 gespeichert)", summary);
    const goShort = await page.textContent(".import-go .short");
    check("Knopf: „Importieren (4) · 1 Datum“", goShort === "Importieren (4) · 1 Datum", goShort);
    await at360("Vorschau");
    await page.waitForTimeout(600); // gedrosseltes Speichern des Entwurfs
    await shoot("import");

    // ---------- 4. Neuladen mitten in der Vorschau → Entwurf mit Sternen ----------
    await page.reload();
    await page.waitForSelector("#app:not([hidden])");
    await openImport();
    const resume = await page.textContent(".import-resume-text");
    check("Nach Neuladen: „Angefangenen Import fortsetzen (6 Titel, 3 bewertet)“", resume === "Angefangenen Import fortsetzen (6 Titel, 3 bewertet)", resume);
    await page.click('.import-resume button:has-text("Fortsetzen")');
    await page.waitForSelector(".import-list");
    await page.waitForFunction(() => !document.querySelector(".import-go").disabled);
    check("Entwurf: Sterne und Häkchen erhalten",
      (await starsOn("Dark")) === 9 && (await starsOn("Mission: Impossible")) === 7 && (await starsOn("Der Pass")) === 8 && (await starsOn("Babylon Berlin")) === 0
      && !(await box("Mission: Impossible – Phantom Protokoll").isChecked()) && !(await box("Oppenheimer").isChecked()));

    // ---------- 5. Speichern; „Der Pass“ hängt, dann Neuladen → offene Staffeln werden nachgeholt ----------
    rateMode["tv:3002"] = "hang";
    const t0 = log.length;
    await page.click(".import-go");
    await page.waitForFunction(() => /Speichere 3 \/ 4/.test(document.querySelector(".import-run")?.textContent || ""));
    check("Rückfrage: „4 Titel als gesehen speichern? 1 davon ohne Sterne … Bei 1 schon gesehenen Titel wird das Datum nachgetragen.“",
      dialogs.at(-1) === "4 Titel als gesehen speichern? 1 davon ohne Sterne werden mit 6 gespeichert. Bei 1 schon gesehenen Titel wird das Datum nachgetragen.", dialogs.at(-1));
    const r1 = ratings(log.slice(t0));
    check("Gesendet: Dark 9, Babylon Berlin ohne Sterne → 6, Mission 7 (Der Pass hängt)",
      JSON.stringify(r1, Object.keys(r1).sort()) === JSON.stringify({ "movie:954": 7, "tv:2001": 9, "tv:2002": 6, "tv:3002": 8 }), JSON.stringify(r1));
    check("Mission: Impossible von der Watchlist entfernt",
      since(t0, (e) => e.path === "/3/account/42/watchlist" && e.body.media_id === 954 && e.body.watchlist === false).length === 1 && !myWatch.movie.includes(954));
    const pend1 = JSON.stringify(await pending());
    check("Offene Kommentare im localStorage (Dark 2, Babylon Berlin 4, Mission und Oppenheimer nur Datum)",
      pend1 === '["movie:1003:null:2026-09-21","movie:954:null:2026-10-03","tv:2001:2:2026-09-02","tv:2002:4:2026-10-15"]', pend1);
    const t1 = log.length;
    await page.reload();
    await page.waitForSelector("#app:not([hidden])");
    await page.waitForFunction(() => !Object.keys(localStorage).some((k) => k.startsWith("watchlist.importPending")), null, { timeout: 10000 });
    check("Nach Neuladen: neue Serien mit Staffel und a/b (Dark, Babylon Berlin)",
      details.items.get("tv:2001") === '{"s":2,"a":"2026-09-02","b":"2026-09-14"}' && details.items.get("tv:2002") === '{"s":4,"a":"2026-10-15","b":"2026-11-05"}',
      JSON.stringify([...details.items]));
    check("Nach Neuladen: neuer Film mit a = letztes Datum (Mission {\"a\":\"2026-10-03\"})", details.items.get("movie:954") === '{"a":"2026-10-03"}', details.items.get("movie:954"));
    check("Nach Neuladen: Oppenheimer-Datum nachgetragen (nur Kommentar)", details.items.get("movie:1003") === '{"a":"2026-09-21"}', details.items.get("movie:1003"));
    check("Kommentare als ein PUT geschrieben", since(t1, (e) => e.method === "PUT" && e.path === "/4/list/50/items").length === 1);
    const seenNow = await page.evaluate(async () => (await import("./js/state.js")).state.seen.map((s) => `${s.key}:${s.seasons}:${s.from}:${s.to}`).sort());
    check("Gesehen zeigt nachgeholte Staffeln und Daten", JSON.stringify(seenNow) === JSON.stringify([
      "movie:1003:null:2026-09-21:null", "movie:954:null:2026-10-03:null", "tv:2001:2:2026-09-02:2026-09-14", "tv:2002:4:2026-10-15:2026-11-05"]), JSON.stringify(seenNow));
    const d1 = await draft();
    check("Entwurf: nur Ungespeichertes (Der Pass, Phantom Protokoll, Oppenheimer)",
      JSON.stringify((d1?.entries || []).map((e) => e.g.name).sort()) === JSON.stringify(["Der Pass", "Mission: Impossible – Phantom Protokoll", "Oppenheimer"]),
      JSON.stringify(d1?.entries?.map((e) => e.g.name)));

    // ---------- 6. Fortsetzen: 500 → Fehlerliste → „Erneut versuchen“ ----------
    await openImport();
    await page.click('.import-resume button:has-text("Fortsetzen")');
    await page.waitForSelector(".import-list");
    await page.waitForFunction(() => !document.querySelector(".import-go").disabled);
    check("Fortsetzen: Oppenheimer hat jetzt ein Datum → kein Nachtragen mehr",
      !(await row("Oppenheimer").locator(".flag-date").isVisible()) && (await page.textContent(".import-go .short")) === "Importieren (1)");
    rateMode["tv:3002"] = 500;
    expect500 = true;
    await page.click(".import-go");
    await page.waitForSelector(".import-done");
    const doneText = await page.textContent(".import-done .import-run-text");
    check("500: „0 Titel importiert · 1 fehlgeschlagen“", doneText === "0 Titel importiert · 1 fehlgeschlagen", doneText);
    check("500: „Nicht gespeichert: Der Pass“", (await page.textContent(".import-failed")) === "Der Pass");
    await at360("Fehlerliste");
    delete rateMode["tv:3002"];
    const t2 = log.length;
    await page.click('button:has-text("Erneut versuchen")');
    await page.waitForFunction(() => document.querySelector(".import-done .import-run-text")?.textContent === "1 Titel importiert");
    expect500 = false;
    check("Erneut versuchen: nur Der Pass (8) gesendet", JSON.stringify(ratings(log.slice(t2))) === '{"tv:3002":8}', JSON.stringify(ratings(log.slice(t2))));
    check("Erneut versuchen: Kommentar Der Pass {\"s\":2,\"a\":…,\"b\":…}", details.items.get("tv:3002") === '{"s":2,"a":"2026-11-12","b":"2026-11-28"}', JSON.stringify([...details.items]));
    check("Danach Entwurf gelöscht", !(await draft()));
    const all = ratings(log);
    check("Abgewählt (Phantom Protokoll) und schon gesehen (Oppenheimer) nie gesendet", !("movie:56292" in all) && !("movie:1003" in all), JSON.stringify(all));
    check("Oppenheimer-Bewertung unverändert", myRated.get("movie:1003") === 8);
    await page.click('.import-done button:has-text("Zu Gesehen")');
    await page.waitForSelector("#seen-grid .card");
    check("Gesehen: 5 Titel", (await page.$$eval("#seen-grid .card", (c) => c.length)) === 5);
    check("Oppenheimer nie auf/von der Watchlist geändert", !log.some((e) => e.path === "/3/account/42/watchlist" && e.body.media_id === 1003));

    // ---------- 7. Zweiter Import: nur Datum nachtragen (Kleo), vorhandenes Datum bleibt (Dark) ----------
    myRated.set("tv:2003", 7);
    details.items.set("tv:2003", '{"s":1,"n":2}');
    const darkBefore = details.items.get("tv:2001");
    await page.reload();
    await page.waitForSelector("#app:not([hidden])");
    await openImport();
    await upload("NetflixViewingHistory.csv", NETFLIX2);
    await page.click("text=Titel erkennen");
    await page.waitForSelector(".import-list");
    await page.waitForFunction(() => !document.querySelector(".import-go").disabled);
    const dateFlag2 = (t) => row(t).locator(".flag-date").isVisible();
    check("Kleo (gesehen, ohne Datum): abgewählt, „Datum wird nachgetragen“", !(await box("Kleo").isChecked()) && (await dateFlag2("Kleo")));
    check("Dark (gesehen, mit Datum): kein Nachtragen", !(await box("Dark").isChecked()) && !(await dateFlag2("Dark")));
    check("Nur Daten: Knopf „Importieren (0) · 1 Datum“ und aktiv",
      (await page.textContent(".import-go .short")) === "Importieren (0) · 1 Datum" && !(await page.isDisabled(".import-go")));
    await page.uncheck(".import-backfill input");
    check("Schalter aus: kein Hinweis, Knopf gesperrt", !(await dateFlag2("Kleo")) && (await page.isDisabled(".import-go")));
    await page.check(".import-backfill input");
    await at360("Vorschau mit „Datum nachtragen“");
    const t3 = log.length;
    await page.click(".import-go");
    await page.waitForSelector(".import-done");
    check("Rückfrage nennt die Anzahl", dialogs.at(-1) === "Bei 1 schon gesehenen Titel das Datum nachtragen?", dialogs.at(-1));
    const done2 = await page.textContent(".import-done .import-run-text");
    check("Zusammenfassung: „1 Datum nachgetragen“", done2 === "1 Datum nachgetragen", done2);
    check("Kleo: nur Kommentar mit s/n erhalten {\"s\":1,\"n\":2,\"a\":…,\"b\":…}",
      details.items.get("tv:2003") === '{"s":1,"n":2,"a":"2026-08-01","b":"2026-08-20"}', details.items.get("tv:2003"));
    check("Nachtragen: keine Bewertung, keine Watchlist-Änderung",
      !since(t3, (e) => /\/rating$/.test(e.path) || e.path === "/3/account/42/watchlist").length && myRated.get("tv:2003") === 7);
    check("Dark (mit Datum) unverändert", details.items.get("tv:2001") === darkBefore
      && !since(t3, (e) => e.method !== "GET" && (e.body.items || []).some((it) => it.media_id === 2001)).length);
    const kleo = await page.evaluate(async () => (await import("./js/state.js")).state.seen.find((s) => s.key === "tv:2003"));
    check("Gesehen: Kleo mit Zeitraum, Staffel und Anzahl", kleo?.from === "2026-08-01" && kleo?.to === "2026-08-20" && kleo?.seasons === 1 && kleo?.count === 2, JSON.stringify(kleo));

    // ---------- 8. Details-Liste nicht ladbar (seenCommentsFailed): kein Nachtragen ----------
    listDown = true;
    await page.reload();
    await page.waitForSelector("#app:not([hidden])");
    const t4 = log.length;
    await openImport();
    await upload("NetflixViewingHistory.csv", NETFLIX2);
    await page.click("text=Titel erkennen");
    await page.waitForSelector(".import-list");
    await page.waitForFunction(async () => (await import("./js/state.js")).state.seenCommentsFailed === true);
    await page.waitForFunction(() => document.querySelector(".import-row .flag")); // „schon gesehen“ markiert
    check("seenCommentsFailed: Schalter versteckt, kein Hinweis, Knopf gesperrt",
      !(await page.isVisible(".import-backfill")) && (await page.locator(".flag-date:visible").count()) === 0 && (await page.isDisabled(".import-go")));
    check("seenCommentsFailed: keine Listen-Schreibzugriffe", !since(t4, (e) => e.path.startsWith("/4/list/50/items")).length);
    listDown = false;

    // ---------- 9. Treffer selbst wählen (e2e-importChoose.mjs) ----------
    await runChooseE2E({ page, check, upload, openImport, row, rowTitles, draft });

    check("Import: keine Konsolenfehler, keine unerwarteten Anfragen", problems.length === 0, problems.join(" | "));
  } finally {
    await context.close();
  }
}
