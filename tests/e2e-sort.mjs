// End-to-End-Checks für das Sortieren auf Watchlist und Gesehen: jede Sortierung, Titel ohne Wert am Ende,
// Neuordnen beim Nachladen der Laufzeit ohne neue Kacheln, Speichern pro Reiter (Neuladen, ungültige Werte),
// Löschen/Rückgängig (Grundreihenfolge, Fokus auf die nächste angezeigte Karte), „Alle auswählen“, 360/1280 px.
// Sortiert wird über das Sortier-Menü (Radio-Einträge mit Häkchen) statt eines <select>.
// Wird von tests/e2e.mjs aufgerufen (eigener Browser-Kontext, eigener TMDB-Mock, kein Netzwerk).
import { sortBy, sortValue, menuClick, checkMenuKeys } from "./e2e-menus.mjs";

const SETTINGS = { readToken: "READ_SO", accessToken: "acc_so", sessionId: "sess_so", accountId: 42, accountObjectId: "obj_so", detailsListId: 60 };

// Watchlist: Grundreihenfolge = Filme, dann Serien (wie TMDB sie liefert).
const mv = (id, title, date, vote) => ({ id, title, release_date: date, poster_path: `/m${id}.jpg`, vote_average: vote, overview: "" });
// Zoo erscheint erst im nächsten Jahr (Zukunftsdatum steht bei „Neueste“ oben, die Karte zeigt „ab TT.MM.JJJJ“).
const FUTURE_YEAR = new Date().getFullYear() + 1;
const MOVIES = [mv(901, "Zoo", `${FUTURE_YEAR}-03-14`, 6.0), mv(902, "Ärzte", "2022-05-01", 8.0), mv(903, "alpha", "2015-03-01", 0), mv(904, "Öde", "", 7.0)];
const SHOWS = [{ id: 951, name: "Babylon", first_air_date: "2017-10-13", poster_path: "/t951.jpg", vote_average: 8.0, overview: "" }];
// Laufzeiten: Filme runtime, Serien Folgenlänge; 902 ohne Laufzeit, 903 kommt verzögert.
const RUNTIME = { 901: 100, 902: 0, 903: 90, 904: 150, 801: 100, 802: 116, 803: 0 };
// Gesehen: Grundreihenfolge 801, 802, 803, tv:851 (Dark: 1 Staffel × 2 Folgen × 45 Min. = 90 Min.)
const RATED = {
  movie: [{ ...mv(801, "Nomadland", "2020-09-11", 7.0), rating: 6 }, { ...mv(802, "Arrival", "2016-09-01", 7.6), rating: 9 }, { ...mv(803, "Her", "2013-12-18", 7.9), rating: 9 }],
  tv: [{ id: 851, name: "Dark", first_air_date: "2017-12-01", poster_path: "/t851.jpg", vote_average: 8.4, overview: "", rating: 7.5 }],
};

const BASE = ["movie:901", "movie:902", "movie:903", "movie:904", "tv:951"];
const EXPECT = {
  added: BASE,
  tmdb: ["movie:902", "tv:951", "movie:904", "movie:901", "movie:903"], // 8,0 gleich → Grundreihenfolge; 0 = kein Wert
  newest: ["movie:901", "movie:902", "tv:951", "movie:903", "movie:904"], // Zukunft oben, 904 ohne Datum ans Ende
  oldest: ["movie:903", "tv:951", "movie:902", "movie:901", "movie:904"], // 904 ohne Datum auch hier am Ende
  az: ["movie:903", "movie:902", "tv:951", "movie:904", "movie:901"], // alpha, Ärzte, Babylon, Öde, Zoo
  runtime: ["tv:951", "movie:903", "movie:901", "movie:904", "movie:902"],
};

export async function runSortE2E({ browser, ORIGIN, PAGE_URL, check }) {
  const problems = [];
  let release;
  const gate = new Promise((r) => { release = r; }); // Details von Film 903 kommen erst später
  const json = (route, status, body) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) }).catch(() => {});

  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: "block" });
  await context.addInitScript((s) => { if (!localStorage.getItem("watchlist.settings")) localStorage.setItem("watchlist.settings", JSON.stringify(s)); }, SETTINGS);
  await context.route("**/*", async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const method = req.method();
    if (u.origin === ORIGIN) return route.continue();
    if (/fonts\.(googleapis|gstatic)\.com/.test(u.hostname)) return route.abort();
    if (u.hostname === "image.tmdb.org") return route.fulfill({ status: 200, contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="15"><rect width="10" height="15" fill="#3b2f5c"/></svg>' });
    if (u.hostname !== "api.themoviedb.org") { problems.push("Unerwartete Anfrage: " + u.href); return route.abort(); }
    const p = u.pathname;
    let m;
    if (p.startsWith("/4/")) {
      if (p === "/4/list/60" && method === "GET") return json(route, 200, { name: "Watchlist-App: Gesehen-Details", description: "", page: 1, total_pages: 1, comments: {}, results: [] });
      if (p === "/4/account/obj_so/lists") return json(route, 200, { page: 1, total_pages: 1, results: [{ id: 60, name: "Watchlist-App: Gesehen-Details" }] });
      problems.push(`Ungemockt: ${method} ${p}`);
      return json(route, 404, {});
    }
    const q = p.replace(/^\/3/, "");
    if (q === "/account") return json(route, 200, { id: 42, username: "nils" });
    if ((m = q.match(/^\/account\/42\/watchlist\/(movies|tv)$/))) return json(route, 200, { page: 1, total_pages: 1, results: m[1] === "movies" ? MOVIES : SHOWS });
    if ((m = q.match(/^\/account\/42\/rated\/(movies|tv)$/))) return json(route, 200, { page: 1, total_pages: 1, results: RATED[m[1] === "movies" ? "movie" : "tv"] });
    if (q === "/account/42/watchlist" && method === "POST") return json(route, 201, { success: true, status_code: 1 });
    if (/^\/watch\/providers\/(movie|tv)$/.test(q)) return json(route, 200, { results: [] });
    if ((m = q.match(/^\/tv\/851\/season\/(\d+)$/))) {
      return json(route, 200, { season_number: 1, episodes: [1, 2].map((n) => ({ episode_number: n, air_date: "2017-12-01", runtime: 45 })) });
    }
    if ((m = q.match(/^\/(movie|tv)\/(\d+)$/))) {
      const id = Number(m[2]);
      if (id === 903) await gate;
      const tv = m[1] === "tv";
      return json(route, 200, { id, overview: "", genres: [], runtime: tv ? undefined : RUNTIME[id],
        number_of_seasons: tv ? 1 : undefined, episode_run_time: tv ? [45] : undefined,
        seasons: tv ? [{ season_number: 1, air_date: "2017-12-01", episode_count: 2 }] : undefined,
        "watch/providers": { results: {} }, videos: { results: [] } });
    }
    problems.push(`Ungemockt: ${method} ${q}`);
    return json(route, 404, {});
  });

  const page = await context.newPage();
  page.on("pageerror", (e) => problems.push(`Seitenfehler: ${e.message}`));
  page.on("console", (msg) => {
    if (msg.type() !== "error" || /fonts\.(googleapis|gstatic)\.com/.test(msg.location()?.url || "")) return;
    problems.push(`Konsolenfehler: ${msg.text()}`);
  });
  const keys = (grid) => page.$$eval(`#${grid} .card[data-key]`, (cs) => cs.map((c) => c.dataset.key));
  const waitOrder = async (grid, want) => {
    try {
      await page.waitForFunction(([g, w]) => [...document.querySelectorAll(`#${g} .card[data-key]`)].map((c) => c.dataset.key).join() === w.join(), [grid, want], { timeout: 3000 });
    } catch { /* unten mit Detail geprüft */ }
    return (await keys(grid)).join() === want.join();
  };
  const noHScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
  const selectFits = (id) => page.evaluate((sid) => { // Sortier-Knopf: 44 px und im Bild
    const r = document.getElementById(sid).getBoundingClientRect();
    return r.height >= 44 && r.left >= 0 && r.right <= document.documentElement.clientWidth;
  }, id);

  try {
    await page.goto(PAGE_URL);
    await page.waitForSelector("#app:not([hidden])");
    check("Sortieren: Watchlist in Grundreihenfolge („Zuletzt hinzugefügt“)", await waitOrder("list-grid", BASE), (await keys("list-grid")).join());
    check("Sortieren: Icon-Knopf sichtbar, Standard „added“, Name „Sortieren: …“, Menü ohne „Meine Bewertung“", await page.evaluate(() => {
      const s = document.getElementById("list-sort");
      const items = [...document.querySelectorAll("#list-sort-menu [role=menuitemradio]")];
      return !s.closest("[hidden]") && s.dataset.value === "added" && s.getAttribute("aria-label") === "Sortieren: Zuletzt hinzugefügt"
        && s.getAttribute("aria-haspopup") === "menu" && !!s.querySelector("svg.icon-sort")
        && items.map((i) => i.textContent).join("|") === "Zuletzt hinzugefügt|TMDB-Bewertung|Laufzeit|Neueste zuerst|Älteste zuerst|A–Z"
        && !items.some((o) => o.dataset.value === "mine");
    }));
    await checkMenuKeys({ page, check, trigger: "list-sort", menu: "list-sort-menu", label: "Sortier-Menü" });
    await page.click("#list-sort");
    if (process.env.SHOT_DIR) { await page.waitForTimeout(300); await page.screenshot({ path: `${process.env.SHOT_DIR}/menu-sortieren-390.png` }); } // nur zur Durchsicht
    check("Sortier-Menü: genau „Zuletzt hinzugefügt“ angehakt, Fokus darauf", await page.evaluate(() =>
      [...document.querySelectorAll("#list-sort-menu [aria-checked=true]")].map((i) => i.dataset.value).join() === "added"
      && document.activeElement?.dataset.value === "added"));
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    check("Sortier-Menü: per Tastatur gewählt, Menü zu, Fokus auf dem Knopf", await waitOrder("list-grid", EXPECT.tmdb)
      && (await sortValue(page, "list")) === "tmdb" && await page.evaluate(() => document.getElementById("list-sort-menu").hidden
      && document.activeElement?.id === "list-sort" && document.getElementById("list-sort").classList.contains("is-active")));
    await sortBy(page, "list", "added");

    // ---------- 1. Laufzeit, während eine Laufzeit noch fehlt; Nachladen ordnet ohne neue Kacheln ----------
    await sortBy(page, "list", "runtime");
    const pending = ["tv:951", "movie:901", "movie:904", "movie:902", "movie:903"]; // 902 ohne Wert, 903 noch nicht geladen
    check("Sortieren: Laufzeit – Titel ohne (geladenen) Wert am Ende in Grundreihenfolge", await waitOrder("list-grid", pending), (await keys("list-grid")).join());
    await page.evaluate(() => document.querySelectorAll("#list-grid .card[data-key]").forEach((c) => { c.sortMark = c.dataset.key; }));
    release();
    check("Sortieren: Laufzeit nach dem Nachladen neu geordnet", await waitOrder("list-grid", EXPECT.runtime), (await keys("list-grid")).join());
    check("Sortieren: beim Neuordnen dieselben Kacheln (kein Neuaufbau)", await page.evaluate(() =>
      [...document.querySelectorAll("#list-grid .card[data-key]")].every((c) => c.sortMark === c.dataset.key)));

    // ---------- 2. Jede Sortierung auf der Watchlist ----------
    for (const key of ["tmdb", "newest", "oldest", "az", "added"]) {
      await sortBy(page, "list", key);
      check(`Sortieren: Watchlist „${key}“`, await waitOrder("list-grid", EXPECT[key]), (await keys("list-grid")).join());
    }
    await sortBy(page, "list", "newest");
    check("Sortieren: Zukunftstitel zeigt „ab TT.MM.JJJJ“ statt des Jahres", (await page.textContent('#list-grid .card[data-key="movie:901"] .card-meta')) === `Film, ab 14.03.${FUTURE_YEAR}`
      && (await page.textContent('#list-grid .card[data-key="movie:902"] .card-meta')) === "Film, 2022");
    await page.click('#filters .segmented button[data-type="movie"]');
    await sortBy(page, "list", "tmdb");
    check("Sortieren: nach dem Filter angewendet (nur Filme)", await waitOrder("list-grid", EXPECT.tmdb.filter((k) => k.startsWith("movie:"))));
    await page.click('#filters .segmented button[data-type="all"]');

    // ---------- 3. Speichern pro Reiter ----------
    await sortBy(page, "list", "az");
    check("Sortieren: in localStorage watchlist.sort.list gespeichert", await page.evaluate(() => localStorage.getItem("watchlist.sort.list") === "az"));
    await page.reload();
    await page.waitForSelector("#app:not([hidden])");
    check("Sortieren: nach Neuladen wieder A–Z", await waitOrder("list-grid", EXPECT.az) && (await sortValue(page, "list")) === "az", (await keys("list-grid")).join());

    // ---------- 4. Löschen/Rückgängig unter A–Z ----------
    const before = await page.evaluate(async () => (await import("./js/state.js")).state.items.map((x) => `${x.mediaType}:${x.id}`));
    await page.focus('#list-grid .card[data-key="movie:902"] .card-poster');
    await page.keyboard.press("Enter");
    await page.waitForSelector("#detail[open]");
    await page.waitForFunction(() => document.getElementById("detail-toggle").textContent === "Von der Liste entfernen");
    await page.focus("#detail-toggle");
    await page.keyboard.press("Enter");
    await waitOrder("list-grid", EXPECT.az.filter((k) => k !== "movie:902"));
    check("Sortieren: Fokus nach dem Entfernen auf der nächsten angezeigten Karte", await page.evaluate(() =>
      document.activeElement?.closest(".card")?.dataset.key === "tv:951"));
    await page.locator("#toasts .toast-action", { hasText: "Rückgängig" }).click();
    check("Sortieren: Rückgängig zeigt wieder die A–Z-Reihenfolge", await waitOrder("list-grid", EXPECT.az), (await keys("list-grid")).join());
    const after = await page.evaluate(async () => (await import("./js/state.js")).state.items.map((x) => `${x.mediaType}:${x.id}`));
    check("Sortieren: Rückgängig stellt die Grundreihenfolge in state.items wieder her", before.join() === BASE.join() && after.join() === BASE.join(), after.join());

    // ---------- 5. Auswahl-Modus ----------
    await menuClick(page, "list-more", "list-select");
    await page.click("#select-all");
    check("Sortieren: „Alle auswählen“ nimmt alle sortierten Karten", (await page.textContent("#select-count")) === "5 ausgewählt");
    await page.click("#select-cancel");

    // ---------- 6. Gesehen ----------
    await page.click('#tabs [data-view="seen"]');
    check("Sortieren: Gesehen in Grundreihenfolge, eigener Wert", await waitOrder("seen-grid", ["movie:801", "movie:802", "movie:803", "tv:851"])
      && (await sortValue(page, "seen")) === "added");
    await sortBy(page, "seen", "mine");
    check("Sortieren: Gesehen „Meine Bewertung“ absteigend, gleiche Werte stabil", await waitOrder("seen-grid", ["movie:802", "movie:803", "tv:851", "movie:801"]), (await keys("seen-grid")).join());
    await sortBy(page, "seen", "runtime");
    check("Sortieren: Gesehen „Laufzeit“ (geschaute Zeit), ohne Laufzeit ans Ende", await waitOrder("seen-grid", ["tv:851", "movie:801", "movie:802", "movie:803"]), (await keys("seen-grid")).join());
    await sortBy(page, "seen", "mine");
    await page.reload();
    await page.waitForSelector("#app:not([hidden])");
    await page.click('#tabs [data-view="seen"]');
    check("Sortieren: Gesehen-Wahl nach Neuladen erhalten, Watchlist unabhängig", await waitOrder("seen-grid", ["movie:802", "movie:803", "tv:851", "movie:801"])
      && (await sortValue(page, "seen")) === "mine" && (await page.evaluate(() => localStorage.getItem("watchlist.sort.list"))) === "az");

    // ---------- 7. Früheres „Jahr“ und ungültige Werte ----------
    await page.evaluate(() => localStorage.setItem("watchlist.sort.list", "year"));
    await page.reload();
    await page.waitForSelector("#app:not([hidden])");
    check("Sortieren: gespeichertes „year“ wird zu „Neueste zuerst“", await waitOrder("list-grid", EXPECT.newest) && (await sortValue(page, "list")) === "newest",
      (await keys("list-grid")).join());
    await page.evaluate(() => { localStorage.setItem("watchlist.sort.list", "mine"); localStorage.setItem("watchlist.sort.seen", "<b>x</b>"); });
    await page.reload();
    await page.waitForSelector("#app:not([hidden])");
    check("Sortieren: ungültige gespeicherte Werte → „Zuletzt hinzugefügt“", await waitOrder("list-grid", BASE)
      && (await sortValue(page, "list")) === "added" && (await sortValue(page, "seen")) === "added");

    // ---------- 8. Layout ----------
    for (const width of [360, 390, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await page.click('#tabs [data-view="list"]');
      const listOk = await noHScroll() && await selectFits("list-sort");
      await page.click('#tabs [data-view="seen"]');
      await page.waitForSelector("#seen-sort-field:not([hidden])");
      const seenOk = await noHScroll() && await selectFits("seen-sort");
      check(`Sortieren: ${width} px ohne horizontales Scrollen, Sortier-Knopf 44 px und im Bild`, listOk && seenOk);
    }

    check("Sortieren: keine Konsolenfehler, keine ungemockten Anfragen", problems.length === 0, problems.join(" | "));
  } finally {
    release();
    await context.close();
  }
}
