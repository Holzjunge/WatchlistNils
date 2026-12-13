// End-to-End-Checks für die Statistik-Seite (Rückblick): Öffnen über die Stunden-Box, Besetzung nachladen und
// Abbruch, Jahr-Wähler mit aus dem Mock berechneten Zahlen (inkl. Serie über die Jahresgrenze), Titel ohne Datum,
// Start-Kachel und Duoton-Karten, Genre-Umschalter, Top-Liste → Detail, Liste der Titel ohne Datum (Datum nachtragen), 360 px, Screenshots.
// Wird von tests/e2e.mjs aufgerufen (eigener Browser-Kontext, eigener TMDB-Mock, kein Netzwerk).
import path from "node:path";
import { recapHelpers, tmdbOnly, playChecks, typeChecks } from "./e2e-insightsRecap.mjs";
import { checkTilePad } from "./e2e-tiles.mjs";

const READ = "READ_IN";
const ACC = "acc_in";
const SETTINGS = { readToken: READ, accessToken: ACC, sessionId: "sess_in", accountId: 42, accountObjectId: "obj_in", detailsListId: 50 };
const CREDIT_DELAY = 400; // ms je Besetzungs-Antwort, damit Fortschritt und Abbruch sichtbar sind

// ---------- Mock-Daten ----------
const G = {
  drama: { id: 18, name: "Drama" }, hist: { id: 36, name: "Historie" }, krieg: { id: 10752, name: "Kriegsfilm" }, krimi: { id: 80, name: "Krimi" },
  kom: { id: 35, name: "Komödie" }, western: { id: 37, name: "Western" }, thr: { id: 53, name: "Thriller" },
  scifi: { id: 10765, name: "Sci-Fi & Fantasy" }, myst: { id: 9648, name: "Mystery" }, anim: { id: 16, name: "Animation" },
};
const P = {
  louis: { id: 900, name: "Louis Hofmann", profile_path: "/louis.jpg" }, volker: { id: 901, name: "Volker Bruch", profile_path: "/volker.jpg" },
  tykwer: { id: 902, name: "Tom Tykwer", profile_path: "/tykwer.jpg" }, lisa: { id: 903, name: "Lisa Vicari", profile_path: null },
  sandra: { id: 904, name: "Sandra Hüller", profile_path: "/sandra.jpg" }, bully: { id: 905, name: "Michael Bully Herbig", profile_path: "/bully.jpg" },
};
// key → Titel, Erscheinungsjahr, Laufzeit (Film) bzw. Folgen je Staffel und Folgenlänge (Serie), Genres, Länder,
// Kommentar der Details-Liste (s = bis Staffel, n = Anzahl, a/b = Datum), Besetzung, Regie, Serien-Schöpfer.
const T = {
  "movie:1": { title: "Oppenheimer", year: 2023, runtime: 180, r: 9, genres: [G.drama, G.hist], countries: ["US", "GB"], c: { a: "2026-03-14", n: 2 }, cast: [], dir: [] },
  "movie:2": { title: "Das Lehrerzimmer", year: 2023, runtime: 98, r: 8, genres: [G.drama], countries: ["DE"], c: { a: "2026-02-02" }, cast: [P.louis, P.lisa], dir: [] },
  "movie:3": { title: "Im Westen nichts Neues", year: 2022, runtime: 148, r: 8.5, genres: [G.krieg, G.drama], countries: ["DE", "US"], c: { a: "2025-11-10" }, cast: [P.volker], dir: [] },
  "movie:4": { title: "Anatomie eines Falls", year: 2023, runtime: 151, r: 9, genres: [G.krimi, G.drama], countries: ["FR"], c: { a: "2026-07-20" }, cast: [P.sandra], dir: [] },
  "movie:5": { title: "Toni Erdmann", year: 2016, runtime: 162, r: 7.5, genres: [G.kom, G.drama], countries: ["DE", "AT"], c: { a: "2025-05-05" }, cast: [P.sandra], dir: [] },
  "movie:6": { title: "Der Schuh des Manitu", year: 2001, runtime: 87, r: 7, genres: [G.kom, G.western], countries: ["DE"], c: { a: "2026-10-03", n: 3 }, cast: [P.bully], dir: [P.bully] },
  "movie:7": { title: "Lola rennt", year: 1998, runtime: 81, r: 8, genres: [G.thr], countries: ["DE"], c: { a: "2026-02-14" }, cast: [], dir: [P.tykwer] },
  "movie:8": { title: "Das Boot", year: 1981, runtime: 149, r: 8, genres: [G.krieg, G.drama], countries: ["DE"], c: null, cast: [], dir: [] },
  "movie:9": { title: "Balance", year: 1989, runtime: 7, genres: [G.anim], countries: ["DE"], c: null, cast: [], dir: [] },
  "tv:10": { title: "Dark", year: 2017, seasons: [10, 8, 8], ep: 55, genres: [G.scifi, G.drama, G.myst], countries: ["DE"], c: { s: 3, a: "2025-12-10", b: "2026-02-20" }, cast: [P.louis, P.lisa],
    created_by: [{ id: 906, name: "Baran bo Odar", profile_path: "/baran.jpg" }, { id: 907, name: "Jantje Friese", profile_path: null }] },
  "tv:11": { title: "Babylon Berlin", year: 2017, seasons: [8, 8], ep: 50, genres: [G.krimi, G.drama], countries: ["DE"], c: { s: 2, a: "2026-04-01", b: "2026-05-15" }, cast: [P.volker], created_by: [P.tykwer] },
  "tv:12": { title: "How to Sell Drugs Online (Fast)", year: 2019, seasons: [6, 6], ep: 30, genres: [G.kom, G.drama], countries: ["DE"], c: { a: "2025-08-01", b: "2025-08-20" }, cast: [P.lisa], created_by: [] },
  "tv:13": { title: "Der Pass", year: 2019, seasons: [8], ep: 50, genres: [G.krimi, G.drama, G.thr], countries: ["DE", "AT"], c: { a: "2026-09-01", b: "2026-09-30" }, cast: [P.louis], created_by: [] },
};
/*
 * Erwartete Zahlen (Laufzeit je Sichtung × Anzahl; Serien ohne „s“ zählen alle Staffeln, alle Folgen sind erschienen):
 *   Filme:  Oppenheimer 180×2 = 360 (2026-03) · Lehrerzimmer 98 (2026-02) · Im Westen 148 (2025-11) · Anatomie 151 (2026-07)
 *           Toni Erdmann 162 (2025-05) · Schuh des Manitu 87×3 = 261 (2026-10) · Lola rennt 81 (2026-02) · Das Boot 149 (OHNE Datum)
 *           Balance 7 (Kurzfilm, OHNE Datum)
 *   Serien: Dark 26 Folgen × 55 = 1430 · Babylon Berlin 16 × 50 = 800 (2026-04-01…05-15)
 *           How to Sell Drugs 12 × 30 = 360 (2025-08) · Der Pass 8 × 50 = 400 (2026-09)
 *
 * Dark über die Jahresgrenze, 2025-12-10…2026-02-20 = 22 + 31 + 20 = 73 Tage, tagesgenau verteilt:
 *   Dez 1430×22/73 = 430,96 → 431 · Jan 1430×31/73 = 607,26 → 607 · Feb 1430×20/73 = 391,78 → 392 (größter Rest; Summe 1430)
 *   → 2025: 431 Min. (22/73 der 26 Folgen = 7,84), 2026: 999 Min. (51/73 der Folgen = 18,16)
 * Babylon Berlin: 45 Tage → Apr 800×30/45 = 533, Mai 267.
 *
 * 2026:  Filme 360+98+151+261+81 = 951, Serien 999+800+400 = 2199 → 3150 Min. = 52,5 Std. → „53“
 *        5 Filme, 3 Serien, Folgen 18,16 + 16 + 8 = 42,16 → 42
 *        Monate: Jan 607 (Dark) · Feb 98+81+392 = 571 · … → stärkster Monat Januar (10 Std.)
 *        Schauspieler: Louis Hofmann (Lehrerzimmer, Dark, Der Pass) = 3 Titel, Lisa Vicari nur 2 → Louis Hofmann
 * 2025:  Filme 148+162 = 310, Serien 431+360 = 791 → 1101 Min. = 18,35 Std. → „18“
 *        2 Filme, 2 Serien, Folgen 7,84 + 12 = 19,84 → 20
 *        stärkster Monat Dezember (431 Min. aus Dark ≈ 7 Std.); Lisa Vicari (Dark, How to Sell Drugs) 2 Titel, Louis nur 1
 * Alle Zeiten: 1101 + 3150 + Das Boot 149 + Balance 7 = 4407 Min. = 73,5 Std. → „73“ (gleich der Gesamtsumme auf Gesehen)
 *        9 Filme, 4 Serien, 26+16+12+8 = 62 Folgen; Stunden pro Jahr 2025 = 18 Std., 2026 = 53 Std. (Das Boot, Balance fehlen dort)
 *        Louis und Lisa je 3 Titel; Minuten Louis 98+1430+400 = 1928 > Lisa 98+1430+360 = 1888 → Louis Hofmann
 *        Jahrzehnt 1980er nur hier (Das Boot 1981, Balance 1989, ohne Datum)
 * Genres „Alle Zeiten“ (Minuten auf die Genres eines Titels geteilt):
 *        Stunden/Alle: Drama 180+98+74+75,5+81+74,5+476,7+400+180+133,3 = 1773 → 30 Std., Krimi 75,5+400+133,3 = 608,8 → 10 Std.
 *        Titel/Alle: Drama 10 · Titel/Serien: Drama 4, Krimi 2 · Titel/Filme: Drama 6, Komödie 2, Kriegsfilm 2 (Animation 1)
 * Filme und Serien (v10), eigene Bewertung r (Mock: rated-Liste, sonst 8):
 *   2026: Filme 951 Min. → 16 Std., Serien 2199 → 37 Std. · Lieblingsfilm: Oppenheimer und Anatomie je 9,
 *         Oppenheimer 2× gesehen → Oppenheimer · Genre Filme: Drama (180+98+75,5 = 353,5 von 951 = 37 %),
 *         Genre Serien: Drama (333+400+133 = 867 von 2199 = 39 %), danach Krimi
 *         Jahrzehnte: 2010er = Dark, Babylon Berlin, Der Pass (3 Serien, 2199 Min.) vor 2020er (3 Filme, 609 Min.)
 *         Länder: DE 41 Std. mit 3 Filmen und 3 Serien (Oppenheimer US/GB, Anatomie FR fehlen dort)
 *   2025: Lieblingsfilm Im Westen nichts Neues (8,5 > Toni Erdmann 7,5) · je Art 2 Titel mit Genre → beide Genre-Szenen · Alle Zeiten: Oppenheimer (9, 2×) vor Anatomie (9, 1×)
 * Datum nachtragen (Abschnitt 10, Jahr 2026): Balance → 2026-06-01: 6 Filme, 3150 + 7 = 3157 Min. → „53“;
 *        Das Boot → 2026-01-05: 7 Filme, 3157 + 149 = 3306 Min. → „55“, kein Hinweis mehr.
 */

const res = (key, extra = {}) => {
  const [type, id] = key.split(":");
  const t = T[key];
  return { id: Number(id), media_type: type, poster_path: `/${type}${id}.jpg`, vote_average: 7.5, overview: "",
    ...(type === "movie" ? { title: t.title, release_date: `${t.year}-05-01` } : { name: t.title, first_air_date: `${t.year}-05-01` }), ...extra };
};
const COLORS = [["#3b2f5c", "#c06c84"], ["#1f4e5f", "#79c2a8"], ["#5c3d2e", "#e0a458"], ["#2b2d42", "#8d99ae"], ["#4a1c40", "#ee6f57"]];
// Poster-Attrappe mit vollem Tonwertumfang (heller Himmel, dunkle Silhouette, Titelzeilen), damit das Duoton prüfbar aussieht.
function img(p) {
  let h = 0;
  for (const c of p) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const [a, b] = COLORS[h % COLORS.length];
  const x = 70 + (h % 160), y = 230 + (h % 60);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="450"><defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="${b}"/><stop offset=".7" stop-color="${a}"/><stop offset="1" stop-color="#000"/></linearGradient></defs><rect width="300" height="450" fill="url(#g)"/>`
    + `<circle cx="${x}" cy="130" r="${48 + (h % 30)}" fill="#fff" opacity=".85"/><path d="M0 ${y} Q${x} ${y - 90} 300 ${y + 20} V450 H0Z" fill="#0a0a0a"/>`
    + `<ellipse cx="${300 - x}" cy="${y - 10}" rx="26" ry="34" fill="#0a0a0a"/><rect x="${300 - x - 34}" y="${y + 20}" width="68" height="120" rx="20" fill="#0a0a0a"/>`
    + `<rect x="40" y="370" width="220" height="22" fill="#fff" opacity=".9"/><rect x="80" y="402" width="140" height="8" fill="#fff" opacity=".6"/></svg>`;
}

export async function runInsightsE2E({ browser, ORIGIN, PAGE_URL, SHOTS, check, story = null }) {
  const problems = [];
  let creditCalls = 0;
  let inFlight = 0; // gleichzeitig offene Besetzungs-Anfragen
  let maxInFlight = 0;
  const ratings = []; // gespeicherte Bewertungen (Gesehen-Dialog)
  const json = (route, status, body, delay = 0) => (delay ? new Promise((r) => setTimeout(r, delay)) : Promise.resolve())
    .then(() => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) })).catch(() => {});

  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: "block" });
  await context.addInitScript((s) => { if (!localStorage.getItem("watchlist.settings")) localStorage.setItem("watchlist.settings", JSON.stringify(s)); }, SETTINGS);
  await context.route("**/*", async (route) => {
    const u = new URL(route.request().url());
    if (u.origin === ORIGIN) return route.continue();
    if (/fonts\.(googleapis|gstatic)\.com/.test(u.hostname)) return route.abort();
    if (u.hostname === "image.tmdb.org") return /kaputt/.test(u.pathname) ? route.fulfill({ status: 404, body: "" }) // Ausfall (Raster neu verteilen)
      : route.fulfill({ status: 200, contentType: "image/svg+xml", body: img(u.pathname) });
    if (u.hostname !== "api.themoviedb.org") { problems.push("Unerwartete Anfrage: " + u.href); return route.abort(); }
    const p = u.pathname;
    let m;
    if (p.startsWith("/4/")) {
      if (p === "/4/account/obj_in/lists") return json(route, 200, { page: 1, total_pages: 1, results: [{ id: 50, name: "Watchlist-App: Gesehen-Details" }] });
      if (p === "/4/list/50") {
        const comments = {};
        for (const [k, t] of Object.entries(T)) comments[k] = t.c ? JSON.stringify(t.c) : null;
        return json(route, 200, { name: "Watchlist-App: Gesehen-Details", description: "", public: false, page: 1, total_pages: 1, results: Object.keys(T).map((k) => res(k)), comments });
      }
      return json(route, 200, { page: 1, total_pages: 1, results: [] });
    }
    const q = p.replace(/^\/3/, "");
    if (/^\/(movie|tv)\/\d+\/rating$/.test(q)) { ratings.push(q); return json(route, 201, { success: true }); }
    if (q === "/account") return json(route, 200, { id: 42, username: "nils" });
    if (/^\/account\/42\/watchlist\/(movies|tv)$/.test(q)) return json(route, 200, { page: 1, total_pages: 1, results: [] });
    if ((m = q.match(/^\/account\/42\/rated\/(movies|tv)$/))) {
      const t = m[1] === "movies" ? "movie" : "tv";
      return json(route, 200, { page: 1, total_pages: 1, results: Object.keys(T).filter((k) => k.startsWith(t + ":")).map((k) => res(k, { rating: T[k].r ?? 8 })) });
    }
    if ((m = q.match(/^\/(movie|tv)\/(\d+)\/(credits|aggregate_credits)$/))) {
      creditCalls++;
      maxInFlight = Math.max(maxInFlight, ++inFlight);
      const t = T[`${m[1]}:${m[2]}`];
      return json(route, 200, { cast: t.cast.map((c, i) => ({ ...c, order: i, total_episode_count: 10 })), crew: (t.dir || []).map((d) => ({ ...d, job: "Director" })) }, CREDIT_DELAY)
        .finally(() => { inFlight--; });
    }
    if ((m = q.match(/^\/tv\/(\d+)\/season\/(\d+)$/))) {
      const t = T[`tv:${m[1]}`];
      const n = t.seasons[Number(m[2]) - 1] || 0;
      return json(route, 200, { season_number: Number(m[2]), episodes: Array.from({ length: n }, (_, i) => ({ episode_number: i + 1, air_date: "2020-01-01", runtime: t.ep })) });
    }
    if (/^\/genre\/(movie|tv)\/list$/.test(q)) return json(route, 200, { genres: [] }); // Vorschläge: Genre-Listen
    if (/^\/(movie|tv)\/(\d+)\/recommendations$/.test(q) || q === "/trending/all/week" || /^\/discover\/(movie|tv)$/.test(q)) return json(route, 200, { page: 1, total_pages: 1, results: [] });
    if ((m = q.match(/^\/(movie|tv)\/(\d+)$/))) {
      const t = T[`${m[1]}:${m[2]}`];
      const tv = m[1] === "tv";
      return json(route, 200, { id: Number(m[2]), overview: "Beschreibung", genres: t.genres, runtime: tv ? undefined : t.runtime,
        production_countries: tv ? undefined : t.countries.map((c) => ({ iso_3166_1: c })), origin_country: tv ? t.countries : undefined,
        created_by: tv ? t.created_by : undefined, number_of_seasons: tv ? t.seasons.length : undefined, episode_run_time: tv ? [t.ep] : undefined,
        seasons: tv ? t.seasons.map((n, i) => ({ season_number: i + 1, air_date: "2020-01-01", episode_count: n })) : undefined,
        "watch/providers": { results: {} }, videos: { results: [] } });
    }
    problems.push("Ungemockt: " + q);
    return json(route, 404, {});
  });

  const page = await context.newPage();
  page.on("pageerror", (e) => problems.push(`Seitenfehler: ${e.message}`));
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const url = msg.location()?.url || "";
    if (/fonts\.(googleapis|gstatic)\.com/.test(url)) return;
    if (page.expectPosterCorsErrors && /image\.tmdb\.org/.test(`${msg.text()} ${url}`)) return; // gewollt (tests/e2e-storyShare.mjs)
    problems.push(`Konsolenfehler: ${msg.text()} (${url})`);
  });

  const noHScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
  const text = (sel) => page.textContent(sel);
  const texts = (sel) => page.$$eval(sel, (els) => els.map((e) => e.textContent.trim()));
  // Karten über ihre Beschriftung finden (nicht über Farbe oder Position); die Stunden-Karte ist die erste.
  const hours = () => text(".recap-card:first-child .recap-figure");
  const facts = async () => (await texts(".recap-card:first-child .recap-facts li")).join(", ");
  const card = (label, part) => page.$$eval(".recap-card", (cards, [l, p]) => {
    const c = cards.find((x) => x.querySelector(".recap-label")?.textContent.trim() === l);
    return c ? c.querySelector(`.recap-${p}`)?.textContent.trim() ?? "" : `(keine Karte „${l}“)`;
  }, [label, part]);
  const genres = async () => {
    const [names, values] = [await texts(".bars[aria-label=Genres] .bars-label"), await texts(".bars[aria-label=Genres] .bars-value")];
    return names.map((n, i) => `${n} ${values[i]}`);
  };
  // Tabelle unter dem Säulendiagramm („Als Tabelle“): Zeile → Wert
  const chartTable = () => page.$$eval(".insights-box", (boxes) => {
    const box = boxes.find((b) => /^Stunden pro/.test(b.querySelector("h3")?.textContent || ""));
    return Object.fromEntries([...(box?.querySelectorAll("table tbody tr") || [])].map((r) => [...r.cells].map((c) => c.textContent.trim())));
  });
  const year = async (label) => { await page.click(`#insights-years .chip:has-text("${label}")`); await page.waitForTimeout(50); };
  const { tile, duo } = recapHelpers(page);
  const imgsReady = () => page.waitForFunction(() => [...document.querySelectorAll("img")]
    .filter((i) => { const r = i.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight && r.width > 0; })
    .every((i) => i.complete));

  try {
    await page.goto(PAGE_URL);
    await page.waitForSelector("#app:not([hidden])");
    await page.click('#tabs [data-view="seen"]');
    // Gesamtsumme auf Gesehen: 4407 Min. → 73 Std. (alle Laufzeiten geladen)
    await page.waitForFunction(() => /\b73 Std\./.test(document.querySelector("#seen-stats")?.textContent || ""), null, { timeout: 15000 });
    check("Statistik: Laufzeiten geladen, Gesehen zeigt 73 Std.", true);

    // ---------- 1. Öffnen über die Stunden-Box, sofort zurück: keine weiteren Besetzungs-Anfragen ----------
    await page.click("#seen-stats .stats-line");
    await page.waitForSelector("#insights-view:not([hidden])");
    check("Statistik: Tippen auf die Stunden-Box öffnet die Seite", await page.isHidden("#seen-main"));
    await page.waitForFunction(() => /Lade Besetzung \d+ \/ 13 …/.test(document.querySelector("#insights-progress")?.textContent || ""), null, { timeout: 5000 });
    check("Statistik: Fortschritt „Lade Besetzung x / 13 …“", true, await text("#insights-progress"));
    await page.click("#insights-back");
    check("Statistik: „Zurück“ zeigt wieder Gesehen", await page.isVisible("#seen-main") && await page.isHidden("#insights-view"));
    await page.waitForTimeout(100); // schon vor dem Klick gestartete Anfragen kommen noch an
    const afterBack = creditCalls;
    await page.waitForTimeout(CREDIT_DELAY * 3);
    check("Statistik: nach „Zurück“ keine weiteren Besetzungs-Anfragen", creditCalls === afterBack && afterBack < 13, `${afterBack} → ${creditCalls}`);

    // ---------- 2. Wieder öffnen: Rest nachladen, jeder Titel genau einmal ----------
    await page.click("#insights-open");
    await page.waitForFunction(() => /Lade Besetzung \d+ \/ \d+ …/.test(document.querySelector("#insights-progress")?.textContent || ""), null, { timeout: 5000 });
    await page.waitForSelector("#insights-progress[hidden]", { state: "attached", timeout: 15000 });
    await page.waitForTimeout(700); // gedrosseltes Neuzeichnen
    check("Statistik: Besetzung vollständig, je Titel genau eine Anfrage", creditCalls === 13, String(creditCalls));
    check("Statistik: höchstens 3 Besetzungs-Anfragen gleichzeitig", maxInFlight <= 3 && maxInFlight >= 1, String(maxInFlight));
    const nowYear = new Date().getFullYear();
    const expDefault = [2025, 2026].includes(nowYear) ? `Dein Jahr ${nowYear}` : "Deine Watchlist-Geschichte";
    check("Statistik: Standard ist das aktuelle Jahr (falls mit Daten)", (await tile()).title === expDefault, (await tile()).title);
    check("Statistik: Überschrift „Statistik“", (await text("#insights-heading")) === "Statistik", await text("#insights-heading"));
    const chips = await texts("#insights-years .chip");
    check("Statistik: Jahr-Chips „2026 · 2025 · Alle Zeiten“", chips.join(" · ") === "2026 · 2025 · Alle Zeiten", chips.join(" · "));

    // ---------- 3. Jahr 2026 (Rechnung oben im Kommentar) ----------
    await year("2026");
    let t = await tile();
    check("2026: Start-Kachel zuerst, „Dein Jahr 2026“, „Rückblick ansehen“ mit Play-Icon", t.first && t.title === "Dein Jahr 2026" && t.play === "Rückblick ansehen" && t.icon, JSON.stringify(t));
    // meiste Stunden 2026: Dark 999, Babylon Berlin 800, Der Pass 400, Oppenheimer 360, Schuh des Manitu 261, Anatomie 151
    check("2026: Collage aus 6 TMDB-Postern, meistgeschaute zuerst", t.posters.length === 6 && tmdbOnly(t.posters)
      && ["/tv10.jpg", "/tv11.jpg", "/tv13.jpg", "/movie1.jpg", "/movie6.jpg", "/movie4.jpg"].every((f, i) => t.posters[i].endsWith(f)), t.posters.join());
    let d = await duo("Meistgeschaute Serie");
    check("2026: Serien-Karte im Duoton (TMDB-Poster, Graustufen, Text auf dem Boden)", d && /has-media/.test(d.cls) && tmdbOnly([d.src]) && d.src.endsWith("/tv10.jpg")
      && /grayscale\(1\)/.test(d.filter) && d.floor, JSON.stringify(d));
    d = await duo("Lieblingsschauspieler");
    check("2026: Schauspieler-Karte mit Foto im Duoton", d && /has-media/.test(d.cls) && tmdbOnly([d.src]) && d.src.endsWith("/louis.jpg"), JSON.stringify(d));
    d = await duo("Lieblingsgenre bei Filmen");
    check("2026: Genre-Karte Filme = Wand aus den 3 Drama-Filmen (nach Stunden), plum, Text auf dem Boden", d && /has-media/.test(d.cls) && /gel-plum/.test(d.cls)
      && d.wall.length === 3 && tmdbOnly(d.wall) && ["/movie1.jpg", "/movie4.jpg", "/movie2.jpg"].every((f, i) => d.wall[i].endsWith(f)) && d.floor, JSON.stringify(d));
    d = await duo("Lieblingsgenre bei Serien");
    check("2026: Genre-Karte Serien = Wand aus den 3 Drama-Serien, violet", d && /has-media/.test(d.cls) && /gel-violet/.test(d.cls) && d.wall.length === 3
      && ["/tv10.jpg", "/tv11.jpg", "/tv13.jpg"].every((f, i) => d.wall[i].endsWith(f)) && d.floor, JSON.stringify(d));
    check("2026: Genre je Art mit Anteil (Filme 37 %, Serien 39 %), keine Gesamt-Karte", (await card("Lieblingsgenre bei Filmen", "name")) === "Drama"
      && (await page.textContent('.recap-card[data-scene="genreMovie"] .genre-pct')) === "37 %" && (await page.textContent('.recap-card[data-scene="genreTv"] .genre-pct')) === "39 %"
      && !(await page.$('.recap-card[data-scene="genre"]')), await page.textContent('.recap-card[data-scene="genreMovie"] .genre-pct'));
    await typeChecks(page, check); // v10: Lieblingsfilm, geteilte Stunden, Jahrzehnt und Länder je Art (e2e-insightsRecap.mjs)
    check("2026: 53 Stunden", (await hours()) === "53", await hours());
    check("2026: 5 Filme, 3 Serien, 42 Folgen", (await facts()) === "5 Filme, 3 Serien, 42 Folgen", await facts());
    check("2026: Hinweis „2 Titel ohne Datum anzeigen“, zugeklappt", (await text(".undated-toggle")) === "2 Titel ohne Datum anzeigen" && (await page.locator(".undated-toggle .undated-arrow svg.icon-chevron-down").count()) === 1
      && (await page.getAttribute(".undated-toggle", "aria-expanded")) === "false" && await page.isHidden("#insights-undated"), await text(".undated-toggle"));
    check("2026: Erklärung „Sie zählen hier nicht mit“", (await text(".undated-why")).startsWith("Sie zählen hier nicht mit, nur unter „Alle Zeiten“."), await text(".undated-why"));
    check("2026: stärkster Monat Januar (Dark-Anteil 607 Min.)", (await card("Stärkster Monat", "figure")) === "Januar" && (await card("Stärkster Monat", "sub")) === "10 Std. in einem Monat", await card("Stärkster Monat", "sub"));
    check("2026: Lieblingsschauspieler Louis Hofmann (3 Titel)", (await card("Lieblingsschauspieler", "name")) === "Louis Hofmann" && (await card("Lieblingsschauspieler", "sub")).startsWith("in 3 deiner Titel"), await card("Lieblingsschauspieler", "name"));
    let tbl = await chartTable();
    check("2026: Monatswerte Jan 10 Std., Feb 10 Std., Apr 9 Std., Mai 4 Std.",
      tbl["Januar 2026"] === "10 Std." && tbl["Februar 2026"] === "10 Std." && tbl["April 2026"] === "9 Std." && tbl["Mai 2026"] === "4 Std.", JSON.stringify(tbl));
    check("2026: Titel ohne Datum fehlt (kein 1980er-Jahrzehnt)", !(await texts(".bars[aria-label=Jahrzehnte] .bars-label")).includes("1980er"));
    check("2026: kein horizontales Scrollen bei 390 px", await noHScroll());
    await page.evaluate(() => window.scrollTo(0, 0));
    await imgsReady();
    await page.screenshot({ path: path.join(SHOTS, "statistik-390.png") });
    await checkTilePad({ page, check, label: "Start-Kachel „Rückblick ansehen“", tile: ".recap-start", items: ".recap-start .scene-body > *" });

    // ---------- 4. Jahr 2025: Dezember-Anteil von Dark ----------
    await year("2025");
    t = await tile();
    check("2025: Start-Kachel „Dein Jahr 2025“ mit den 4 Postern des Jahres", t.title === "Dein Jahr 2025" && t.posters.length === 4 && tmdbOnly(t.posters)
      && t.posters[0].endsWith("/tv10.jpg"), JSON.stringify(t));
    check("2025: 18 Stunden", (await hours()) === "18", await hours());
    check("2025: 2 Filme, 2 Serien, 20 Folgen", (await facts()) === "2 Filme, 2 Serien, 20 Folgen", await facts());
    check("2025: stärkster Monat Dezember (Dark 431 Min.)", (await card("Stärkster Monat", "figure")) === "Dezember" && (await card("Stärkster Monat", "sub")) === "7 Std. in einem Monat", await card("Stärkster Monat", "sub"));
    check("2025: Lieblingsfilm Im Westen nichts Neues ★ 8,5/10, beide Genre-Karten (je 2 Titel)", (await card("Lieblingsfilm", "name")) === "Im Westen nichts Neues"
      && (await page.textContent(".scene-movie .movie-stars")) === "★ 8,5/10" && !!(await page.$('.recap-card[data-scene="genreMovie"]')) && !!(await page.$('.recap-card[data-scene="genreTv"]')));
    tbl = await chartTable();
    check("2025: Dezember 7 Std., August 6 Std.", tbl["Dezember 2025"] === "7 Std." && tbl["August 2025"] === "6 Std.", JSON.stringify(tbl));
    check("2025: Lieblingsschauspielerin Lisa Vicari (2 Titel)", (await card("Lieblingsschauspieler", "name")) === "Lisa Vicari" && (await card("Lieblingsschauspieler", "sub")).startsWith("in 2 deiner Titel"), await card("Lieblingsschauspieler", "name"));
    d = await duo("Lieblingsschauspieler");
    check("2025: Lisa Vicari ohne Foto → Karte ohne Bild (Gel-Fläche, Initialen)", d && /no-media/.test(d.cls) && d.src === null
      && (await page.textContent(".scene-actor .scene-initials")) === "LV", JSON.stringify(d));

    // ---------- 5. Alle Zeiten: Titel ohne Datum zählt mit ----------
    await year("Alle Zeiten");
    t = await tile();
    check("Alle Zeiten: Start-Kachel „Deine Watchlist-Geschichte“ mit 6 TMDB-Postern", t.title === "Deine Watchlist-Geschichte" && t.posters.length === 6
      && tmdbOnly(t.posters) && t.posters[0].endsWith("/tv10.jpg"), JSON.stringify(t));
    check("Alle Zeiten: 73 Stunden (= Gesehen)", (await hours()) === "73", await hours());
    check("Alle Zeiten: 9 Filme, 4 Serien, 62 Folgen", (await facts()) === "9 Filme, 4 Serien, 62 Folgen", await facts());
    check("Alle Zeiten: Hinweis „2 Titel ohne Datum anzeigen“, fehlen in den Jahren", (await text(".undated-toggle")) === "2 Titel ohne Datum anzeigen" && (await page.locator(".undated-toggle .undated-arrow svg.icon-chevron-down").count()) === 1
      && (await text(".undated-why")).startsWith("In den einzelnen Jahren fehlen sie."), await text("#insights-note"));
    tbl = await chartTable();
    check("Alle Zeiten: Stunden pro Jahr 2025 = 18, 2026 = 53", Object.keys(tbl).join() === "2025,2026" && tbl["2025"] === "18 Std." && tbl["2026"] === "53 Std.", JSON.stringify(tbl));
    check("Alle Zeiten: 1980er (Das Boot ohne Datum) zählt mit", (await texts(".bars[aria-label=Jahrzehnte] .bars-label")).includes("1980er"));
    check("Alle Zeiten: Lieblingsschauspieler Louis Hofmann (Gleichstand, mehr Minuten)", (await card("Lieblingsschauspieler", "name")) === "Louis Hofmann");

    // ---------- 6. Genre-Umschalter ----------
    let g = await genres();
    check("Genres Stunden/Alle: Drama 30 Std., Krimi 10 Std.", g[0] === "Drama 30 Std." && g[1] === "Krimi 10 Std.", g.join(", "));
    await page.click('[data-fid="w-titles"]');
    g = await genres();
    check("Genres Titel/Alle: Drama 10 Titel, alle Werte in Titeln", g[0] === "Drama 10 Titel" && g.every((x) => x.endsWith("Titel")), g.join(", "));
    check("Genres Titel: Notiz „Anteil der Titel“", (await text(".insights-box:has(.bars[aria-label=Genres]) .insights-box-note")).startsWith("Anteil der Titel"));
    check("Genres: Fokus bleibt auf dem Umschalter", await page.evaluate(() => document.activeElement?.dataset?.fid === "w-titles"));
    await page.click('[data-fid="t-tv"]');
    g = await genres();
    check("Genres Titel/Serien: Drama 4, Krimi 2, keine Film-Genres", g[0] === "Drama 4 Titel" && g[1] === "Krimi 2 Titel" && !g.some((x) => /^(Western|Historie|Kriegsfilm)/.test(x)), g.join(", "));
    await page.click('[data-fid="t-movie"]');
    g = await genres();
    check("Genres Titel/Filme: Drama 6, Komödie 2, Kriegsfilm 2, keine Serien-Genres", g.slice(0, 3).join() === "Drama 6 Titel,Komödie 2 Titel,Kriegsfilm 2 Titel" && !g.some((x) => x.startsWith("Sci-Fi")), g.join(", "));
    await page.click('[data-fid="w-hours"]');
    await page.click('[data-fid="t-all"]');

    // ---------- 7. Titel in einer Top-Liste öffnet das Detail ----------
    const topItem = page.locator(".insights-box", { hasText: "Meiste Stunden" }).getByRole("button").first();
    const first = (await topItem.textContent()).trim();
    await topItem.click();
    await page.waitForSelector("#detail[open]");
    check("Top-Liste: Titel öffnet die Detailansicht", first.includes((await text("#detail-title")).trim()), `${first} → ${await text("#detail-title")}`);
    await page.click("#detail-close");

    // ---------- 8. 360 px ----------
    await page.setViewportSize({ width: 360, height: 780 });
    await page.waitForTimeout(150);
    check("Statistik: kein horizontales Scrollen bei 360 px (Alle Zeiten)", await noHScroll(), String(await page.evaluate(() => document.documentElement.scrollWidth)));
    await year("2026");
    check("Statistik: kein horizontales Scrollen bei 360 px (2026)", await noHScroll(), String(await page.evaluate(() => document.documentElement.scrollWidth)));
    await playChecks(page, check, 2026);
    await story?.({ page, check, SHOTS }); // Story im Vollbild (tests/e2e-story.mjs), auf denselben Mock-Daten

    // ---------- 9. Screenshot 1280 (Start-Kachel und erste Kartenreihe) ----------
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(200);
    check("1280: Start-Kachel zweispaltig (Titel links, Collage rechts)", await page.evaluate(() => {
      const [c, h] = [".recap-start .intro-collage", ".recap-start .intro-title"].map((q) => document.querySelector(q).getBoundingClientRect());
      return h.right <= c.left && document.documentElement.scrollWidth <= innerWidth;
    }));
    await page.evaluate(() => window.scrollTo(0, document.querySelector(".recap-start").getBoundingClientRect().top + window.scrollY - 92));
    await page.waitForTimeout(100);
    await imgsReady();
    await page.screenshot({ path: path.join(SHOTS, "statistik-1280.png") });
    await page.setViewportSize({ width: 390, height: 844 });

    // ---------- 10. Titel ohne Datum: aufklappen, Datum nachtragen (2026, 360 px) ----------
    await page.setViewportSize({ width: 360, height: 780 });
    await page.waitForTimeout(150);
    await year("2026");
    const undated = () => texts(".undated-item .toplist-title");
    const focusFid = () => page.evaluate(() => document.activeElement?.dataset?.fid ?? document.activeElement?.id ?? "");
    await page.click(".undated-toggle");
    check("Ohne Datum: Knopf klappt auf (aria-expanded, aria-controls)", (await page.getAttribute(".undated-toggle", "aria-expanded")) === "true"
      && (await page.getAttribute(".undated-toggle", "aria-controls")) === "insights-undated" && await page.isVisible("#insights-undated"));
    check("Ohne Datum: aufgeklappt heißt der Knopf „… ausblenden“, Pfeil gedreht", (await text(".undated-toggle")) === "2 Titel ohne Datum ausblenden" && (await page.getAttribute(".undated-toggle", "aria-expanded")) === "true" && (await page.locator(".undated-toggle .undated-arrow svg").count()) === 1, await text(".undated-toggle"));
    check("Ohne Datum: genau Balance und Das Boot (nach Titel)", (await undated()).join() === "Balance,Das Boot", (await undated()).join());
    check("Ohne Datum: Art und Jahr", (await texts(".undated-item .toplist-meta")).join() === "Film · 1989,Film · 1981");
    check("Ohne Datum: Poster von TMDB", (await page.$$eval(".undated-item img", (i) => i.map((x) => x.getAttribute("src")))).every((u) => u.startsWith("https://image.tmdb.org/")));
    await imgsReady();
    check("Ohne Datum: kein horizontales Scrollen bei 360 px (Liste offen)", await noHScroll(), String(await page.evaluate(() => document.documentElement.scrollWidth)));
    await page.click('.undated-item:has-text("Balance")');
    await page.waitForSelector("#seen-dialog[open]");
    check("Ohne Datum: Antippen öffnet den Gesehen-Dialog, Fokus im Datumsfeld", (await text("#seen-title")) === "Balance" && (await focusFid()) === "seen-from", await focusFid());
    await page.fill("#seen-from", "2026-06-01");
    await page.click("#seen-save");
    await page.waitForSelector("#seen-dialog", { state: "hidden" });
    await page.waitForFunction(() => document.querySelectorAll(".undated-item").length === 1, null, { timeout: 5000 });
    await page.waitForTimeout(50);
    check("Ohne Datum: Balance gespeichert (Bewertung) und aus der Liste", ratings.includes("/movie/9/rating") && (await undated()).join() === "Das Boot", (await undated()).join());
    check("Ohne Datum: Liste bleibt offen, Zahl aktualisiert", (await page.getAttribute(".undated-toggle", "aria-expanded")) === "true"
      && (await text(".undated-toggle")) === "1 Titel ohne Datum ausblenden" && (await text(".undated-why")).startsWith("Er zählt hier nicht mit"), await text(".undated-toggle"));
    check("Ohne Datum: Fokus auf dem nächsten Titel (Das Boot)", (await focusFid()) === "undated-movie:8", await focusFid());
    check("Ohne Datum: 2026 zählt jetzt 6 Filme, 53 Stunden", (await facts()).startsWith("6 Filme, 3 Serien") && (await hours()) === "53", await facts());
    await page.keyboard.press("Enter"); // Tastatur: der fokussierte Titel öffnet den Dialog
    await page.waitForSelector("#seen-dialog[open]");
    check("Ohne Datum: Enter öffnet Das Boot, Fokus im Datumsfeld", (await text("#seen-title")) === "Das Boot" && (await focusFid()) === "seen-from", await focusFid());
    await page.fill("#seen-from", "2026-01-05");
    await page.click("#seen-save");
    await page.waitForSelector("#seen-dialog", { state: "hidden" });
    await page.waitForSelector("#insights-note", { state: "hidden", timeout: 5000 });
    await page.waitForTimeout(50);
    check("Ohne Datum: letzter Titel datiert → Hinweis verschwindet, Fokus auf der Überschrift", (await focusFid()) === "insights-heading", await focusFid());
    check("Ohne Datum: 2026 zählt jetzt 7 Filme, 55 Stunden", (await facts()).startsWith("7 Filme, 3 Serien") && (await hours()) === "55", `${await facts()} / ${await hours()}`);
    check("Ohne Datum: kein horizontales Scrollen bei 360 px (danach)", await noHScroll());
    await page.setViewportSize({ width: 390, height: 844 });

    // ---------- 11. Erneut öffnen: Besetzung kommt aus dem Cache ----------
    await page.click("#insights-back");
    await page.click("#insights-open");
    await page.waitForTimeout(CREDIT_DELAY);
    check("Statistik: erneutes Öffnen lädt keine Besetzung (Cache)", creditCalls === 13 && await page.isHidden("#insights-progress"), String(creditCalls));
    await page.click("#insights-back");

    check("Statistik: keine Konsolenfehler, keine unerwarteten Anfragen", problems.length === 0, problems.join(" | "));
  } finally {
    await context.close();
  }
}
