// End-to-End-Checks für „Nochmal schauen“ (v14): Umschalter (gemerkt, ohne Vorschlags-Anfragen), Themen-Reihen mit
// Grund-Zeilen, keine Titel unter 8 oder unter 1 Jahr, „Gerade geschaut“ (Kommentar mit n+1 und Datum heute, Karte
// weg, Rückgängig), „+“ für die Watchlist, Blättern, Leer-Zustand, 360 px. Screenshots nochmal-390/1280.
// Wird von tests/e2e.mjs aufgerufen (eigener Browser-Kontext, eigener TMDB-Mock, feste Uhr: 13.12.2026).
import path from "node:path";

const SETTINGS = { readToken: "READ_RW", accessToken: "acc_rw", sessionId: "sess_rw", accountId: 42, accountObjectId: "obj_rw", detailsListId: 50 };
const TODAY = "2026-12-13";
const FAMILY = 10751, DRAMA = 18, CRIME = 80;
const MOVIES = [ // [id, Titel, Sterne, Kommentar]
  [1, "Der Pate", 10, { n: 3, a: "2014-03-01" }],
  [2, "Heat", 9, { a: "2016-06-01" }],
  [3, "Alien", 8, { a: "2019-02-01" }],
  [4, "Arrival", 9, { a: "2026-05-01" }], // vor weniger als 1 Jahr: fehlt
  [5, "Memento", 9, null], // ohne Datum: nur bei den Lieblingen, nicht bei „Lange nicht gesehen“
  [6, "Dune", 6, { a: "2012-01-01" }], // unter 8: fehlt
  [7, "Inception", 10, { a: "2015-09-09" }],
  [8, "Zodiac", 8, { a: "2013-04-01" }],
  [9, "Prisoners", 8, { a: "2017-10-01" }],
];
const SHOWS = [ // [id, Titel, Sterne, Kommentar, Genres, Erstausstrahlung, Status]
  [101, "Breaking Bad", 10, { n: 3, a: "2015-01-01", b: "2018-04-01" }, [DRAMA, CRIME], "2008-01-20", "Ended"],
  [102, "Dark", 9, { b: "2021-03-01" }, [DRAMA], "2017-12-01", "Ended"],
  [103, "Chernobyl", 10, { n: 2, a: "2019-07-01" }, [DRAMA], "2019-05-06", "Ended"],
  [104, "Weihnachtsmann & Co. KG", 8, null, [16, FAMILY], "1997-09-08", "Ended"],
  [105, "Dash & Lily", 8, { a: "2020-12-20" }, [FAMILY, 35], "2020-12-10", "Ended"],
  [106, "Christmas Flow", 8, { a: "2021-12-01" }, [35], "2021-11-17", "Ended"],
  [107, "The Wire", 8, { b: "2012-05-01" }, [CRIME], "2002-06-02", "Ended"],
  [108, "Fargo", 8, { a: "2017-01-01" }, [CRIME], "2014-04-15", "Ended"],
  [109, "Mad Men", 8, null, [DRAMA], "2007-07-19", "Canceled"],
  [110, "Läuft noch", 8, { a: "2018-01-01" }, [DRAMA], "2016-01-01", "Returning Series"], // laufend: fehlt nach dem Laden
];

export async function runRewatchE2E({ browser, PAGE_URL, ORIGIN, SHOTS, check }) {
  const problems = [];
  const log = [];
  const comments = {};
  for (const [id, , , c] of MOVIES) if (c) comments[`movie:${id}`] = JSON.stringify(c);
  for (const [id, , , c] of SHOWS) if (c) comments[`tv:${id}`] = JSON.stringify(c);
  let lowRatings = false; // Leer-Zustand: alles unter 8
  const json = (route, status, body) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: "block" });
  await context.clock.setFixedTime(new Date(`${TODAY}T12:00:00`));
  await context.addInitScript((s) => { if (!localStorage.getItem("watchlist.settings")) localStorage.setItem("watchlist.settings", JSON.stringify(s)); }, SETTINGS);
  await context.route("**/*", async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const method = req.method();
    if (u.origin === ORIGIN) return route.continue();
    if (/fonts\.(googleapis|gstatic)\.com/.test(u.hostname)) return route.abort();
    if (u.hostname === "image.tmdb.org") {
      const hue = [...u.pathname].reduce((a, c) => a + c.charCodeAt(0) * 7, 0) % 360;
      return route.fulfill({ status: 200, contentType: "image/svg+xml", body: `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="30"><rect width="20" height="30" fill="hsl(${hue} 42% 34%)"/><rect y="18" width="20" height="12" fill="hsl(${(hue + 30) % 360} 50% 22%)"/><circle cx="10" cy="11" r="4.5" fill="hsl(${(hue + 50) % 360} 60% 68%)" opacity=".75"/></svg>` });
    }
    if (u.hostname !== "api.themoviedb.org") { problems.push("Unerwartete Anfrage: " + u.href); return route.abort(); }
    const p = u.pathname;
    const body = JSON.parse(req.postData() || "{}");
    log.push({ method, path: p, body });
    let m;
    if (p.startsWith("/4/")) {
      if (p === "/4/list/50" && method === "GET") return json(route, 200, { name: "Watchlist-App: Gesehen-Details", description: "", public: false, page: 1, total_pages: 1, comments, results: [] });
      if (p === "/4/account/obj_rw/lists") return json(route, 200, { page: 1, total_pages: 1, results: [{ id: 50, name: "Watchlist-App: Gesehen-Details" }] });
      if (p === "/4/list/50/items") {
        const results = (body.items || []).map((it) => {
          if (method === "PUT") comments[`${it.media_type}:${it.media_id}`] = it.comment;
          if (method === "DELETE") delete comments[`${it.media_type}:${it.media_id}`];
          return { ...it, success: true };
        });
        return json(route, 200, { success: true, results });
      }
      problems.push(`Ungemockt: ${method} ${p}`);
      return json(route, 404, {});
    }
    const q = p.replace(/^\/3/, "");
    if (q === "/account") return json(route, 200, { id: 42 });
    if (q === "/account/42/watchlist" && method === "POST") return json(route, 201, { success: true });
    if ((m = q.match(/^\/account\/42\/watchlist\/(movies|tv)$/))) return json(route, 200, { page: 1, total_pages: 1, results: [] });
    if ((m = q.match(/^\/account\/42\/rated\/(movies|tv)$/))) {
      const r = (stars) => (lowRatings ? Math.min(stars, 7) : stars);
      const results = m[1] === "movies"
        ? MOVIES.map(([id, title, stars]) => ({ id, title, rating: r(stars), release_date: "2001-05-01", poster_path: `/m${id}.jpg`, vote_average: 7.9, vote_count: 9000, genre_ids: [DRAMA], overview: "" }))
        : SHOWS.map(([id, name, stars, , genres, first]) => ({ id, name, rating: r(stars), first_air_date: first, poster_path: `/t${id}.jpg`, vote_average: 8.1, vote_count: 3000, genre_ids: genres, overview: "" }));
      return json(route, 200, { page: 1, total_pages: 1, results });
    }
    if (/\/(recommendations|discover|trending|genre)\b/.test(q)) return json(route, 200, { page: 1, total_pages: 1, results: [], genres: [] });
    if ((m = q.match(/^\/(movie|tv)\/(\d+)$/))) {
      const id = Number(m[2]);
      const show = SHOWS.find((s) => s[0] === id);
      const providers = id % 2 ? { DE: { link: "https://www.themoviedb.org/x", flatrate: [{ provider_id: 8, provider_name: "Netflix", logo_path: "/netflix.jpg", display_priority: 1 }] } } : {};
      return json(route, 200, { id, runtime: 120, genres: (show?.[4] || [DRAMA]).map((g) => ({ id: g, name: "x" })), status: show?.[6] ?? "Released",
        number_of_seasons: 1, episode_run_time: [45], seasons: [], "watch/providers": { results: providers }, videos: { results: [] } });
    }
    problems.push(`Ungemockt: ${method} ${q}`);
    return json(route, 404, {});
  });

  const page = await context.newPage();
  page.on("pageerror", (e) => problems.push(`Seitenfehler: ${e.message}`));
  page.on("console", (msg) => {
    if (msg.type() === "error" && !/fonts\.(googleapis|gstatic)\.com/.test(msg.location().url || "")) problems.push(`Konsolenfehler: ${msg.text()}`);
  });
  const rowTitles = () => page.$$eval("#rewatch-rows .rewatch-row .section-title", (els) => els.map((e) => e.textContent));
  const rowCards = (id) => page.$$eval(`#rewatch-rows .rewatch-row[data-row="${id}"] .card .card-title`, (els) => els.map((e) => e.textContent));
  const allCards = () => page.$$eval("#rewatch-rows .card .card-title", (els) => els.map((e) => e.textContent));
  const reason = (title) => page.locator("#rewatch-rows .card", { has: page.locator(".card-title", { hasText: title }) }).locator(".card-reason").textContent();
  const card = (title) => page.locator("#rewatch-rows .card", { has: page.locator(`.card-title:text-is("${title}")`) });
  const writes = (key) => log.filter((e) => e.method === "PUT" && e.path === "/4/list/50/items" && e.body.items?.some((it) => `${it.media_type}:${it.media_id}` === key));
  const until = async (fn, ms = 4000) => { const t = Date.now(); while (!fn() && Date.now() - t < ms) await page.waitForTimeout(50); };
  const clearToasts = () => page.evaluate(() => document.querySelectorAll("#toasts .toast").forEach((t) => t.remove()));
  const noHScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

  try {
    // ---------- 1. Umschalter ----------
    await page.goto(PAGE_URL);
    await page.waitForSelector("#app:not([hidden])");
    await page.click('#tabs [data-view="suggest"]');
    const seg = await page.$$eval("#suggest-mode button", (els) => els.map((b) => [b.textContent, b.getAttribute("aria-pressed")]));
    check("Nochmal schauen: Umschalter „Neu entdecken | Nochmal schauen“, Neu entdecken aktiv",
      JSON.stringify(seg) === JSON.stringify([["Neu entdecken", "true"], ["Nochmal schauen", "false"]]) && await page.isVisible("#suggest-discover") && await page.isHidden("#suggest-rewatch"), JSON.stringify(seg));
    await page.focus('#suggest-mode [data-mode="rewatch"]');
    await page.keyboard.press("Enter");
    await page.waitForSelector("#rewatch-rows .rewatch-row");
    check("Umschalter per Tastatur: Nochmal schauen sichtbar, Neu entdecken verborgen, Zustand gemerkt",
      await page.isHidden("#suggest-discover") && await page.isVisible("#suggest-rewatch")
      && (await page.getAttribute('#suggest-mode [data-mode="rewatch"]', "aria-pressed")) === "true"
      && (await page.evaluate(() => localStorage.getItem("watchlist.suggestMode"))) === "rewatch");

    // ---------- 2. Reihen ----------
    await page.waitForFunction(async () => (await import("./js/state.js")).state.seenRuntime.size === 19);
    await page.waitForFunction(() => ![...document.querySelectorAll("#rewatch-rows .card-title")].some((t) => t.textContent === "Läuft noch"));
    const rows = await rowTitles();
    check("Reihen in der Reihenfolge des Plans (Dezember: Passt zur Jahreszeit)",
      rows.join("|") === "Deine Lieblinge|Passt zur Jahreszeit|Lange nicht gesehen|Serien für einen neuen Durchlauf", rows.join("|"));
    const favs = (await rowCards("favs")).join("|");
    check("Deine Lieblinge: 9er und 10er nach Rewatch-Anzahl, dann am längsten her (ohne Datum neutral)",
      favs === "Der Pate|Breaking Bad|Chernobyl|Inception|Heat|Dark|Memento", favs);
    const long = await rowCards("long");
    check("Lange nicht gesehen: nur Filme mit Datum, längster Abstand zuerst",
      long.join("|") === "Zodiac|Prisoners|Alien", long.join("|"));
    const season = await rowCards("season");
    check("Passt zur Jahreszeit: Stichwort im Titel, Familie + Dezember-Start",
      [...season].sort().join("|") === "Christmas Flow|Dash & Lily|Weihnachtsmann & Co. KG", season.join("|"));
    check("Serien für einen neuen Durchlauf: abgeschlossen, laufende fehlen", [...await rowCards("series")].sort().join("|") === "Fargo|Mad Men|The Wire", (await rowCards("series")).join("|"));
    const all = await allCards();
    check("Keine Dopplungen; unter 8 Sternen und unter 1 Jahr fehlen", new Set(all).size === all.length && !all.includes("Arrival") && !all.includes("Dune"), all.join("|"));
    check("Grund-Zeile „Vor 12 Jahren gesehen · ★ 10“", (await reason("Der Pate")) === "Vor 12 Jahren gesehen · ★ 10", await reason("Der Pate"));
    check("Grund-Zeile „Gesehen: unbekannt · ★ 9“", (await reason("Memento")) === "Gesehen: unbekannt · ★ 9", await reason("Memento"));
    check("Serie: Grund-Zeile nach dem Ende („bis“)", (await reason("Breaking Bad")) === "Vor 8 Jahren gesehen · ★ 10", await reason("Breaking Bad"));
    const pate = card("Der Pate");
    check("Karte: rundes „+“ und „Gerade geschaut“ mit Häkchen",
      await pate.getByRole("button", { name: "Der Pate auf die Watchlist" }).isVisible()
      && (await pate.getByRole("button", { name: "Gerade geschaut: Der Pate" }).textContent()) === "Gerade geschaut"
      && await pate.locator(".rewatch-done svg.icon-check").count() === 1);

    // ---------- 3. Gemerkt, keine Vorschlags-Anfragen ----------
    log.length = 0;
    await page.reload();
    await page.waitForSelector("#app:not([hidden])");
    await page.click('#tabs [data-view="suggest"]');
    await page.waitForSelector("#rewatch-rows .rewatch-row");
    await page.waitForTimeout(300);
    check("Nach dem Neuladen: Nochmal schauen bleibt gewählt", await page.isVisible("#suggest-rewatch") && await page.isHidden("#suggest-discover"));
    check("Nochmal schauen: keine Empfehlungs-, Discover- oder Trend-Anfragen", !log.some((e) => /recommendations|discover|trending/.test(e.path)), log.map((e) => e.path).join(" "));
    await page.waitForFunction(() => ![...document.querySelectorAll("#rewatch-rows .card-title")].some((t) => t.textContent === "Läuft noch"));

    // ---------- 4. Gerade geschaut (Film), Rückgängig ----------
    const rates = () => log.filter((e) => /\/rating$/.test(e.path)).length;
    await clearToasts();
    await card("Heat").getByRole("button", { name: "Gerade geschaut: Heat" }).click();
    await until(() => writes("movie:2").length > 0);
    await page.waitForFunction(() => ![...document.querySelectorAll("#rewatch-rows .card-title")].some((t) => t.textContent === "Heat"));
    check("Gerade geschaut (Film): Kommentar mit n=2 und „von“ heute, keine neue Bewertung",
      writes("movie:2").at(-1).body.items[0].comment === JSON.stringify({ n: 2, a: TODAY }) && rates() === 0, JSON.stringify(writes("movie:2").at(-1)?.body));
    const t1 = await page.locator("#toasts .toast-text").last().textContent();
    check("Hinweis „„Heat“ als wieder geschaut gespeichert“, Karte verschwunden", t1 === "„Heat“ als wieder geschaut gespeichert", t1);
    await page.locator("#toasts .toast-action", { hasText: "Rückgängig" }).last().click();
    await until(() => writes("movie:2").length > 1);
    await page.waitForSelector('#rewatch-rows .card-title:text-is("Heat")');
    check("Rückgängig: alter Kommentar zurück, Karte wieder da, Fokus auf ihrem Knopf",
      writes("movie:2").at(-1).body.items[0].comment === JSON.stringify({ a: "2016-06-01" })
      && await page.evaluate(() => document.activeElement?.getAttribute("aria-label")) === "Gerade geschaut: Heat", comments["movie:2"]);

    // ---------- 5. Gerade geschaut (Serie) per Tastatur, Fokus wandert weiter ----------
    await clearToasts();
    await card("Breaking Bad").getByRole("button", { name: "Gerade geschaut: Breaking Bad" }).focus();
    await page.keyboard.press("Enter");
    await until(() => writes("tv:101").length > 0);
    await page.waitForFunction(() => ![...document.querySelectorAll("#rewatch-rows .card-title")].some((t) => t.textContent === "Breaking Bad"));
    check("Gerade geschaut (Serie): n=4, „bis“ heute, Anfang bleibt",
      writes("tv:101").at(-1).body.items[0].comment === JSON.stringify({ n: 4, a: "2015-01-01", b: TODAY }), writes("tv:101").at(-1)?.body.items[0].comment);
    const focus = await page.evaluate(() => document.activeElement?.getAttribute("aria-label"));
    check("Fokus danach auf „Gerade geschaut“ der Nachbarkarte", focus === "Gerade geschaut: Chernobyl", focus);
    check("Breaking Bad fehlt in den Lieblingen, Chernobyl rückt nach vorn",
      (await rowCards("favs")).join("|") === "Der Pate|Chernobyl|Inception|Heat|Dark|Memento", (await rowCards("favs")).join("|"));
    await page.locator("#toasts .toast-action", { hasText: "Rückgängig" }).last().click();
    await page.waitForSelector('#rewatch-rows .card-title:text-is("Breaking Bad")');
    check("Rückgängig (Serie): Kommentar wie vorher", comments["tv:101"] === JSON.stringify({ n: 3, a: "2015-01-01", b: "2018-04-01" }), comments["tv:101"]);

    // ---------- 6. „+“ für die Watchlist ----------
    const plus = card("Alien").getByRole("button", { name: "Alien auf die Watchlist" });
    await Promise.all([page.waitForRequest((r) => r.method() === "POST" && r.url().includes("/account/42/watchlist")), plus.click()]);
    await page.waitForFunction(() => [...document.querySelectorAll("#rewatch-rows .add-btn")].some((b) => b.getAttribute("aria-label") === "Alien auf die Watchlist" && b.getAttribute("aria-pressed") === "true"));
    check("„+“: Titel auf die Watchlist, Knopf wird zum Häkchen", true);

    // ---------- 6b. Gerade geschaut nimmt den Titel von der Watchlist, Rückgängig setzt ihn zurück ----------
    const onWatchlist = () => page.evaluate(async () => (await import("./js/state.js")).state.items.some((x) => x.mediaType === "movie" && x.id === 3));
    const listPosts = (flag) => log.filter((e) => e.method === "POST" && e.path === "/3/account/42/watchlist" && e.body.media_id === 3 && e.body.watchlist === flag).length;
    await clearToasts();
    await card("Alien").getByRole("button", { name: "Gerade geschaut: Alien" }).click();
    await page.waitForFunction(() => ![...document.querySelectorAll("#rewatch-rows .card-title")].some((t) => t.textContent === "Alien"));
    check("Gerade geschaut: Titel von der Watchlist genommen", listPosts(false) === 1 && !(await onWatchlist()));
    await page.locator("#toasts .toast-action", { hasText: "Rückgängig" }).last().click();
    await page.waitForSelector('#rewatch-rows .card-title:text-is("Alien")');
    await until(() => listPosts(true) === 2);
    await page.waitForFunction(async () => (await import("./js/state.js")).state.items.some((x) => x.mediaType === "movie" && x.id === 3));
    check("Rückgängig: Titel wieder auf der Watchlist, „+“ zeigt das Häkchen", listPosts(true) === 2
      && (await card("Alien").getByRole("button", { name: "Alien auf die Watchlist" }).getAttribute("aria-pressed")) === "true",
      JSON.stringify([listPosts(true), listPosts(false)]));

    // ---------- 7. Blättern, 360 px ----------
    await clearToasts();
    await page.setViewportSize({ width: 360, height: 740 });
    await page.evaluate(() => { for (const t of document.querySelectorAll(".rewatch-track")) t.scrollLeft = 0; });
    await page.waitForTimeout(200);
    check("360 px: Seite ohne horizontales Scrollen, die Reihen scrollen selbst", await noHScroll()
      && await page.$eval('.rewatch-row[data-row="favs"] .rewatch-track', (t) => t.scrollWidth > t.clientWidth));
    const next = page.getByRole("button", { name: "Deine Lieblinge: weiter" });
    const prev = page.getByRole("button", { name: "Deine Lieblinge: zurück" });
    check("Blättern: „zurück“ am Anfang gesperrt", await prev.isDisabled() && await next.isEnabled());
    await next.click();
    await page.waitForFunction(() => document.querySelector('.rewatch-row[data-row="favs"] .rewatch-track').scrollLeft > 100);
    await page.waitForFunction(() => !document.querySelector('.rewatch-row[data-row="favs"] .rewatch-nav').disabled);
    check("Blättern: „weiter“ scrollt die Reihe, „zurück“ wird frei", await prev.isEnabled());
    const a11y = await page.evaluate(() => {
      const view = document.getElementById("suggest-view");
      const upper = [...view.querySelectorAll("*")].filter((e) => getComputedStyle(e).textTransform === "uppercase" && e.textContent.trim());
      const small = [...view.querySelectorAll("button")].filter((b) => b.offsetParent).map((b) => {
        const r = b.getBoundingClientRect();
        return { id: b.getAttribute("aria-label") || b.textContent, w: r.width, h: r.height };
      }).filter((s) => s.w < 44 || s.h < 44);
      return { upper: upper.length, small };
    });
    check("360 px: keine Versalien, alle Knöpfe mindestens 44 px", a11y.upper === 0 && a11y.small.length === 0, JSON.stringify(a11y));
    await page.focus("#rewatch-rows .add-btn");
    for (let i = 0; i < 6 && !(await page.evaluate(() => document.activeElement?.classList.contains("rewatch-done"))); i++) await page.keyboard.press("Tab");
    const ring = await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle);
    check("Sichtbarer Fokusring auf „Gerade geschaut“", ring === "solid", ring);

    // ---------- 8. Screenshots ----------
    const settle = async () => {
      await page.evaluate(() => {
        document.activeElement?.blur();
        window.scrollTo(0, 0);
        for (const t of document.querySelectorAll(".rewatch-track")) t.scrollLeft = 0;
      });
      await page.waitForFunction(() => [...document.querySelectorAll("#rewatch-rows img")]
        .filter((i) => { const r = i.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth; }).every((i) => i.complete));
      await clearToasts();
      await page.waitForTimeout(250);
    };
    await page.setViewportSize({ width: 390, height: 844 });
    await settle();
    await page.screenshot({ path: path.join(SHOTS, "nochmal-390.png") });
    await page.setViewportSize({ width: 1280, height: 800 });
    await settle();
    await page.screenshot({ path: path.join(SHOTS, "nochmal-1280.png") });
    check("1280 px: kurze Reihe ohne Blätter-Knöpfe", await page.isHidden('.rewatch-row[data-row="long"] .rewatch-navs'));

    // ---------- 9. Leer-Zustand ----------
    lowRatings = true;
    await page.reload();
    await page.waitForSelector("#app:not([hidden])");
    await page.click('#tabs [data-view="suggest"]');
    await page.waitForSelector("#rewatch-rows .empty");
    const empty = await page.locator("#rewatch-rows .empty").textContent();
    check("Leer-Zustand: „Noch keine Rewatch-Tipps“ mit Hinweis auf 8 oder mehr", /^Noch keine Rewatch-Tipps.*Bewerte Titel mit 8 oder mehr/.test(empty), empty);

    // zurück zu „Neu entdecken“: gemerkt
    await page.click('#suggest-mode [data-mode="discover"]');
    check("Zurück zu Neu entdecken: gemerkt", await page.isVisible("#suggest-discover")
      && (await page.evaluate(() => localStorage.getItem("watchlist.suggestMode"))) === "discover");

    check("Nochmal schauen: keine Konsolenfehler, keine ungemockten Anfragen", problems.length === 0, problems.join(" | "));
  } finally {
    await context.close();
  }
}
