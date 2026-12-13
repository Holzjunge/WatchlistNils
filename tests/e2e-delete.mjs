// End-to-End-Checks für das Löschen: im Detail-Fenster („Von der Liste entfernen“, „Aus Gesehen entfernen“) mit „Rückgängig“ (Position, Bewertung
// mit halben Sternen, Details-Kommentar s/n/a/b, Stunden-Box), zwei Rückgängig in umgekehrter Reihenfolge,
// Auswahl-Modus (Markieren statt Details, „Alle auswählen“ mit Filter, Fortschritt, Teilfehler 500, Esc, Tab-Wechsel),
// „Aus Gesehen entfernen“ im Dialog, 360 px, Screenshots.
// Wird von tests/e2e.mjs aufgerufen (eigener Browser-Kontext, eigener TMDB-Mock, kein Netzwerk).
import path from "node:path";
import { logout, menuClick, checkMenuKeys } from "./e2e-menus.mjs";

const SETTINGS = { readToken: "READ_DEL", accessToken: "acc_del", sessionId: "sess_del", accountId: 42, accountObjectId: "obj_del", detailsListId: 77 };
const POST_DELAY = 150; // ms je Watchlist-Antwort, damit der Fortschritt sichtbar ist
const SLOW_DELAY = 1200; // Abmelden mitten im Mehrfach-Löschen

// ---------- Mock-Daten ----------
const MOVIES = ["Dune: Part Two", "Oppenheimer", "Arrival", "Past Lives", "Poor Things", "Perfect Days"]
  .map((title, i) => ({ id: 100 + i, title, release_date: `202${i % 4}-03-01`, poster_path: `/m${100 + i}.jpg`, vote_average: 7 + i / 10, overview: "" }));
const SHOWS = [{ id: 150, name: "Severance", first_air_date: "2022-02-18", poster_path: "/t150.jpg", vote_average: 8.4, overview: "" },
  { id: 151, name: "The Bear", first_air_date: "2022-06-23", poster_path: "/t151.jpg", vote_average: 8.1, overview: "" }];
// Gesehen: Dark mit halbem Stern und vollem Kommentar, zwei Filme. Filme 150 Min., Dark 3 Staffeln × 10 Folgen × 55 Min.
const DARK_COMMENT = { s: 2, n: 2, a: "2025-12-10", b: "2026-02-20" };
const rated = {
  movie: [{ id: 500, title: "Aftersun", release_date: "2022-10-21", poster_path: "/m500.jpg", rating: 8 },
    { id: 501, title: "Anatomie eines Falls", release_date: "2023-08-23", poster_path: "/m501.jpg", rating: 6 }],
  tv: [{ id: 600, name: "Dark", first_air_date: "2017-12-01", poster_path: "/t600.jpg", rating: 7.5 }],
};
const comments = { "tv:600": JSON.stringify(DARK_COMMENT) };
/*
 * Stunden: Dark bis Staffel 2 = 20 Folgen × 55 = 1100 Min. × 2 Sichtungen = 2200 + Filme 2 × 150 = 300 → 2500 Min. = „42 Std.“
 *          ohne Dark 300 Min. = „5 Std.“
 */
const HOURS_ALL = "42 Std.";
const HOURS_NO_DARK = "5 Std.";

const COLORS = [["#3b2f5c", "#c06c84"], ["#1f4e5f", "#79c2a8"], ["#5c3d2e", "#e0a458"], ["#2b2d42", "#8d99ae"], ["#4a1c40", "#ee6f57"]];
function img(p) {
  let h = 0;
  for (const c of p) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const [a, b] = COLORS[h % COLORS.length];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="450"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="300" height="450" fill="url(#g)"/><circle cx="${80 + (h % 140)}" cy="160" r="70" fill="#fff" opacity=".13"/></svg>`;
}

export async function runDeleteE2E({ browser, ORIGIN, PAGE_URL, SHOTS, check }) {
  const problems = [];
  const log = []; // schreibende Anfragen: { method, path, body }
  const failWatch = new Set(); // media_id → Watchlist-POST antwortet 500
  let postDelay = POST_DELAY;
  let served500 = 0;
  let console500 = 0;
  const json = (route, status, body, delay = 0) => (delay ? new Promise((r) => setTimeout(r, delay)) : Promise.resolve())
    .then(() => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) })).catch(() => {});

  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: "block" });
  await context.addInitScript((s) => { if (!localStorage.getItem("watchlist.settings")) localStorage.setItem("watchlist.settings", JSON.stringify(s)); }, SETTINGS);
  await context.route("**/*", async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const method = req.method();
    if (u.origin === ORIGIN) return route.continue();
    if (/fonts\.(googleapis|gstatic)\.com/.test(u.hostname)) return route.abort();
    if (u.hostname === "image.tmdb.org") return route.fulfill({ status: 200, contentType: "image/svg+xml", body: img(u.pathname) });
    if (u.hostname !== "api.themoviedb.org") { problems.push("Unerwartete Anfrage: " + u.href); return route.abort(); }
    const p = u.pathname;
    const body = JSON.parse(req.postData() || "{}");
    if (method !== "GET") log.push({ method, path: p, body });
    let m;
    if (p.startsWith("/4/")) {
      if (p === "/4/list/77" && method === "GET") return json(route, 200, { name: "Watchlist-App: Gesehen-Details", page: 1, total_pages: 1, comments: { ...comments }, results: [] });
      if (p === "/4/list/77/items") {
        const results = (body.items || []).map((it) => {
          const k = `${it.media_type}:${it.media_id}`;
          if (method === "PUT") comments[k] = it.comment;
          if (method === "DELETE") delete comments[k];
          return { media_type: it.media_type, media_id: it.media_id, success: true };
        });
        return json(route, 200, { success: true, results });
      }
      return json(route, 200, { page: 1, total_pages: 1, results: [] });
    }
    const q = p.replace(/^\/3/, "");
    if (q === "/account") return json(route, 200, { id: 42, username: "nils" });
    if ((m = q.match(/^\/account\/42\/watchlist\/(movies|tv)$/))) return json(route, 200, { page: 1, total_pages: 1, results: m[1] === "movies" ? MOVIES : SHOWS });
    if ((m = q.match(/^\/account\/42\/rated\/(movies|tv)$/))) return json(route, 200, { page: 1, total_pages: 1, results: rated[m[1] === "movies" ? "movie" : "tv"] });
    if (q === "/account/42/watchlist" && method === "POST") {
      if (failWatch.has(body.media_id)) { served500++; return json(route, 500, { status_message: "Interner Fehler" }, postDelay); }
      return json(route, 201, { success: true, status_code: 1 }, postDelay);
    }
    if ((m = q.match(/^\/(movie|tv)\/(\d+)\/rating$/)) && (method === "POST" || method === "DELETE")) return json(route, 200, { success: true, status_code: 1 });
    if ((m = q.match(/^\/tv\/(\d+)\/season\/(\d+)$/))) {
      return json(route, 200, { season_number: Number(m[2]), episodes: Array.from({ length: 10 }, (_, i) => ({ episode_number: i + 1, air_date: "2019-01-01", runtime: 55 })) });
    }
    if (/^\/genre\/(movie|tv)\/list$/.test(q)) return json(route, 200, { genres: [] }); // Vorschläge: Genre-Listen
    if (/^\/(movie|tv)\/(\d+)\/recommendations$/.test(q) || q === "/trending/all/week" || /^\/discover\/(movie|tv)$/.test(q)) return json(route, 200, { page: 1, total_pages: 1, results: [] });
    if ((m = q.match(/^\/(movie|tv)\/(\d+)$/))) {
      const tv = m[1] === "tv";
      return json(route, 200, { id: Number(m[2]), overview: "Beschreibung", genres: [{ id: 18, name: "Drama" }], runtime: tv ? undefined : 150,
        number_of_seasons: tv ? 3 : undefined, episode_run_time: tv ? [55] : undefined,
        seasons: tv ? [1, 2, 3].map((n) => ({ season_number: n, air_date: "2019-01-01", episode_count: 10 })) : undefined,
        "watch/providers": { results: {} }, videos: { results: [] } });
    }
    problems.push(`Ungemockt: ${method} ${q}`);
    return json(route, 404, {});
  });

  const page = await context.newPage();
  page.on("pageerror", (e) => problems.push(`Seitenfehler: ${e.message}`));
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const url = msg.location()?.url || "";
    if (/fonts\.(googleapis|gstatic)\.com/.test(url)) return;
    if (/status of 500/.test(msg.text())) { console500++; return; } // der absichtlich simulierte Fehler (unten gezählt)
    problems.push(`Konsolenfehler: ${msg.text()} (${url})`);
  });

  const noHScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
  const keys = (grid) => page.$$eval(`#${grid} .card[data-key]`, (cs) => cs.map((c) => c.dataset.key));
  const card = (grid, key) => page.locator(`#${grid} .card[data-key="${key}"]`);
  const undoToast = (text) => page.locator("#toasts .toast.has-action", { has: page.locator(".toast-text", { hasText: text }) });
  const since = (n, pred) => log.slice(n).filter(pred);
  const waitFor = async (pred, ms = 3000) => { for (let i = 0; i < ms / 50 && !pred(); i++) await page.waitForTimeout(50); return pred(); };
  const detailOpen = () => page.evaluate(() => !!document.querySelector("#detail")?.open);
  const isWatchPost = (id, on) => (e) => e.method === "POST" && e.path === "/3/account/42/watchlist" && e.body.media_id === id && e.body.watchlist === on;
  const imgsReady = () => page.waitForFunction(() => [...document.querySelectorAll("img")]
    .filter((i) => { const r = i.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight && r.width > 0; })
    .every((i) => i.complete));

  try {
    await page.goto(PAGE_URL);
    await page.waitForSelector("#app:not([hidden])");
    await page.waitForSelector('#list-grid .card[data-key="movie:105"]');
    const ORDER = await keys("list-grid");
    check("Löschen: Watchlist mit 8 Karten geladen", ORDER.length === 8 && ORDER.includes("tv:150"), ORDER.join());

    // ---------- 1. Entfernen im Detail-Fenster der Watchlist ----------
    check("Karten ohne ✕: kein Lösch-Knopf auf den Postern", (await page.locator(".card-remove, .card-removable").count()) === 0);
    const removeInDetail = async (grid, key, btn) => {
      await card(grid, key).locator(".card-poster").click();
      await page.waitForSelector("#detail[open]");
      await page.waitForSelector(`#${btn}:not([hidden]):not([disabled])`);
      await page.click(`#${btn}`);
    };
    let n0 = log.length;
    await card("list-grid", "movie:101").locator(".card-poster").click();
    await page.waitForSelector("#detail[open]");
    await page.waitForFunction(() => document.getElementById("detail-toggle").textContent === "Von der Liste entfernen");
    check("Detail: „Von der Liste entfernen“ rot mit Papierkorb-Icon", await page.evaluate(() => {
      const b = document.getElementById("detail-toggle");
      return b.classList.contains("btn-danger") && !!b.querySelector("svg.icon-trash");
    }));
    await page.click("#detail-toggle");
    check("Detail entfernen: Karte sofort weg, Fenster zu", (await card("list-grid", "movie:101").count()) === 0 && !(await detailOpen()));
    check("Detail entfernen: Fokus auf dem Poster der nächsten Karte", await page.evaluate(() =>
      document.activeElement?.classList.contains("card-poster") && document.activeElement.closest(".card")?.dataset.key) === ORDER[2]);
    const t101 = undoToast("„Oppenheimer“ entfernt");
    await t101.waitFor();
    check("Detail entfernen: Toast „„Oppenheimer“ entfernt“ mit „Rückgängig“", (await t101.locator(".toast-action").textContent()) === "Rückgängig");
    check("Detail entfernen: Mock erhält Watchlist-POST mit watchlist:false", await waitFor(() => since(n0, isWatchPost(101, false)).length === 1));
    n0 = log.length;
    await t101.locator(".toast-action").click();
    await card("list-grid", "movie:101").waitFor();
    check("Rückgängig: Mock erhält Watchlist-POST mit watchlist:true", await waitFor(() => since(n0, isWatchPost(101, true)).length === 1));
    check("Rückgängig: Karte wieder an alter Position", (await keys("list-grid")).join() === ORDER.join(), (await keys("list-grid")).join());

    // ---------- 2. Zwei Entfernungen, Rückgängig in umgekehrter Reihenfolge ----------
    await removeInDetail("list-grid", "movie:101", "detail-toggle");
    await removeInDetail("list-grid", "movie:103", "detail-toggle");
    check("Zweimal entfernt: beide Karten weg", (await keys("list-grid")).join() === ORDER.filter((k) => k !== "movie:101" && k !== "movie:103").join());
    await undoToast("„Past Lives“ entfernt").locator(".toast-action").click();
    await card("list-grid", "movie:103").waitFor();
    await undoToast("„Oppenheimer“ entfernt").locator(".toast-action").click();
    await card("list-grid", "movie:101").waitFor();
    check("Zweimal entfernt, umgekehrt rückgängig: ursprüngliche Reihenfolge", (await keys("list-grid")).join() === ORDER.join(), (await keys("list-grid")).join());

    // ---------- 3. „Aus Gesehen entfernen“ im Detail-Fenster: Bewertung + Kommentar, Stunden ----------
    await page.click('#tabs [data-view="seen"]');
    await page.waitForSelector('#seen-grid .card[data-key="tv:600"]');
    await page.waitForFunction((h) => document.querySelector("#seen-hours")?.textContent === h, HOURS_ALL, { timeout: 10000 });
    const SEEN_ORDER = await keys("seen-grid");
    const countsBefore = await page.textContent("#seen-counts");
    check("Gesehen: Stunden-Box zeigt 42 Std.", true, HOURS_ALL);
    n0 = log.length;
    await card("seen-grid", "tv:600").locator(".card-poster").click();
    await page.waitForSelector("#detail[open]");
    await page.waitForSelector("#detail-unseen:not([hidden])");
    check("Detail: „Aus Gesehen entfernen“ rot mit Papierkorb-Icon", (await page.textContent("#detail-unseen")) === "Aus Gesehen entfernen"
      && await page.evaluate(() => document.getElementById("detail-unseen").classList.contains("btn-danger") && !!document.querySelector("#detail-unseen svg.icon-trash")));
    await page.click("#detail-unseen");
    check("Gesehen entfernen: Karte weg, Fenster zu", (await card("seen-grid", "tv:600").count()) === 0 && !(await detailOpen()));
    check("Gesehen entfernen: Fokus auf dem Poster der nächsten Karte", await page.evaluate((k) =>
      document.activeElement?.classList.contains("card-poster") && document.activeElement.closest(".card")?.dataset.key === k, SEEN_ORDER[SEEN_ORDER.indexOf("tv:600") + 1] || SEEN_ORDER[SEEN_ORDER.indexOf("tv:600") - 1]));
    const tDark = undoToast("„Dark“ aus Gesehen gelöscht · Bewertung gelöscht");
    await tDark.waitFor();
    check("Gesehen entfernen: Toast nennt „Bewertung gelöscht“", true);
    check("Gesehen entfernen: Mock erhält DELETE der Bewertung", await waitFor(() => since(n0, (e) => e.method === "DELETE" && e.path === "/3/tv/600/rating").length === 1));
    check("Gesehen entfernen: Mock erhält Entfernen aus der Details-Liste", await waitFor(() => since(n0, (e) => e.method === "DELETE" && e.path === "/4/list/77/items"
      && e.body.items?.some((it) => it.media_type === "tv" && it.media_id === 600)).length === 1));
    await page.waitForFunction((h) => document.querySelector("#seen-hours")?.textContent === h, HOURS_NO_DARK, { timeout: 5000 }).catch(() => {});
    check("Gesehen entfernen: Stunden-Box ändert sich (42 → 5 Std.)", (await page.textContent("#seen-hours")) === HOURS_NO_DARK, await page.textContent("#seen-hours"));
    check("Gesehen entfernen: Zähler ändern sich", (await page.textContent("#seen-counts")) !== countsBefore, await page.textContent("#seen-counts"));
    n0 = log.length;
    await tDark.locator(".toast-action").click();
    await card("seen-grid", "tv:600").waitFor();
    check("Gesehen Rückgängig: POST der Bewertung mit 7,5", await waitFor(() => since(n0, (e) => e.method === "POST" && e.path === "/3/tv/600/rating" && e.body.value === 7.5).length === 1),
      JSON.stringify(since(n0, () => true)));
    const addOk = await waitFor(() => since(n0, (e) => e.method === "POST" && e.path === "/4/list/77/items" && e.body.items?.some((it) => it.media_id === 600)).length === 1);
    check("Gesehen Rückgängig: Titel wieder in der Details-Liste (POST)", addOk);
    await waitFor(() => since(n0, (e) => e.method === "PUT" && e.path === "/4/list/77/items").length === 1);
    const put = since(n0, (e) => e.method === "PUT" && e.path === "/4/list/77/items")[0];
    const putComment = put?.body.items?.find((it) => it.media_type === "tv" && it.media_id === 600)?.comment;
    let parsed = null;
    try { parsed = JSON.parse(putComment); } catch { /* bleibt null */ }
    check("Gesehen Rückgängig: Kommentar mit s/n/a/b wie vorher (PUT)",
      parsed && parsed.s === DARK_COMMENT.s && parsed.n === DARK_COMMENT.n && parsed.a === DARK_COMMENT.a && parsed.b === DARK_COMMENT.b, String(putComment));
    await page.waitForFunction((h) => document.querySelector("#seen-hours")?.textContent === h, HOURS_ALL, { timeout: 5000 }).catch(() => {});
    check("Gesehen Rückgängig: Stunden wieder 42 Std.", (await page.textContent("#seen-hours")) === HOURS_ALL, await page.textContent("#seen-hours"));
    check("Gesehen Rückgängig: Zähler wie vorher", (await page.textContent("#seen-counts")) === countsBefore, await page.textContent("#seen-counts"));
    check("Gesehen Rückgängig: Karte an alter Position", (await keys("seen-grid")).join() === SEEN_ORDER.join(), (await keys("seen-grid")).join());
    check("Gesehen Rückgängig: Sterne 7,5 auf der Karte", (await card("seen-grid", "tv:600").locator(".rating").textContent()) === "★ 7,5");

    // ---------- 4. „Aus Gesehen entfernen“ im Bewertungs-Dialog funktioniert weiter ----------
    n0 = log.length;
    await card("seen-grid", "movie:501").locator(".card-poster").click();
    await page.waitForSelector("#detail[open]");
    await page.waitForSelector("#detail-seen:not([disabled])");
    await page.click("#detail-seen");
    await page.waitForSelector("#seen-dialog[open]");
    await page.click("#seen-remove");
    await page.waitForFunction(() => !document.querySelector("#seen-dialog").open, null, { timeout: 5000 });
    await page.waitForFunction(() => [...document.querySelectorAll("#toasts .toast")].some((t) => t.textContent === "„Anatomie eines Falls“ aus Gesehen entfernt."));
    check("Dialog „Entfernen“: DELETE der Bewertung, Karte weg",
      since(n0, (e) => e.method === "DELETE" && e.path === "/3/movie/501/rating").length === 1 && (await card("seen-grid", "movie:501").count()) === 0);
    if (await detailOpen()) await page.click("#detail-close");

    // ---------- 5. Auswahl-Modus ----------
    await page.click('#tabs [data-view="list"]');
    await page.waitForSelector('#list-grid .card[data-key="movie:100"]');
    check("„…“ auf Meine Liste: Auswählen und Meine Dienste", (await page.$$eval("#list-more-menu [role^=menuitem]", (els) => els.map((e) => e.textContent))).join("|")
      .startsWith("Auswählen|Meine Dienste") && (await page.getAttribute("#list-more", "aria-label")) === "Weitere Aktionen");
    await checkMenuKeys({ page, check, trigger: "list-more", menu: "list-more-menu", label: "„…“-Menü Liste" });
    await page.click('#tabs [data-view="seen"]');
    check("„…“ auf Gesehen: Auswählen und Importieren", (await page.$$eval("#seen-more-menu [role^=menuitem]", (els) => els.map((e) => e.textContent))).join("|") === "Auswählen|Importieren");
    await checkMenuKeys({ page, check, trigger: "seen-more", menu: "seen-more-menu", label: "„…“-Menü Gesehen" });
    await page.click('#tabs [data-view="list"]');
    await menuClick(page, "list-more", "list-select");
    check("Auswählen (im „…“-Menü): Leiste sichtbar, body.select-mode, Eintrag angehakt",
      await page.isVisible("#select-bar") && await page.evaluate(() => document.body.classList.contains("select-mode"))
      && (await page.getAttribute("#list-select", "aria-checked")) === "true" && (await page.getAttribute("#list-select", "role")) === "menuitemcheckbox");
    check("Auswählen: „Löschen“ bei 0 gesperrt", await page.isDisabled("#select-delete"));
    check("Auswahl-Leiste ersetzt den Seitenkopf: Abbrechen (close), Zähler, Alle, roter Papierkorb; Reiterleiste frei", await page.evaluate(() => {
      const bar = document.getElementById("select-bar");
      const tabs = document.getElementById("tabs").getBoundingClientRect();
      const b = bar.getBoundingClientRect();
      const del = document.getElementById("select-delete");
      const order = [...bar.children].map((n) => n.id).join();
      return !!bar.closest("header.topbar") && getComputedStyle(document.querySelector(".topbar-inner")).display === "none"
        && order === "select-cancel,select-count,select-all,select-delete"
        && !!document.querySelector("#select-cancel svg.icon-close") && document.getElementById("select-cancel").getAttribute("aria-label") === "Abbrechen"
        && document.getElementById("select-all").textContent === "Alle" && !!del.querySelector("svg.icon-trash") && !del.textContent.trim()
        && getComputedStyle(del).backgroundColor === "rgb(255, 138, 122)"
        && b.bottom <= tabs.top && document.elementFromPoint(tabs.left + tabs.width / 2, tabs.top + tabs.height / 2)?.closest("#tabs") != null
        && [...bar.querySelectorAll("button")].every((x) => x.getBoundingClientRect().height >= 44);
    }));
    await card("list-grid", "movie:100").locator(".card-poster").click();
    await card("list-grid", "movie:102").locator(".card-poster").click();
    check("Auswählen: Antippen öffnet keine Details", !(await detailOpen()));
    check("Auswählen: Zähler „2 ausgewählt“", (await page.textContent("#select-count")) === "2 ausgewählt", await page.textContent("#select-count"));
    check("Auswählen: Papierkorb heißt „2 Titel löschen“", (await page.getAttribute("#select-delete", "aria-label")) === "2 Titel löschen");
    check("Auswählen: Markierung mit Häkchen-Icon statt ✓-Zeichen", await page.evaluate(() =>
      [...document.querySelectorAll("#list-grid .card.is-selected .card-poster .select-mark")].every((m) => m.querySelector("svg.icon-check") && !m.textContent)
      && document.querySelectorAll("#list-grid .card.is-selected .select-mark").length === 2
      && getComputedStyle(document.querySelector("#list-grid .card:not(.is-selected) .select-mark svg.icon-check")).visibility === "hidden"));
    check("Auswählen: 2 Karten markiert (is-selected, aria-pressed)", (await page.locator("#list-grid .card.is-selected").count()) === 2
      && (await page.locator('#list-grid .card-poster[aria-pressed="true"]').count()) === 2);
    await card("list-grid", "movie:102").locator(".card-poster").click();
    check("Auswählen: erneutes Antippen hebt Markierung auf", (await page.textContent("#select-count")) === "1 ausgewählt");
    await card("list-grid", "movie:102").locator(".card-poster").click();
    check("Auswahl-Modus: kein horizontales Scrollen bei 390 px", await noHScroll());

    // Screenshots: 2 ausgewählt, Leiste sichtbar
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.mouse.move(1, 1);
    await page.waitForFunction(() => !document.querySelector("#toasts .toast"), null, { timeout: 10000 }); // ältere Hinweise abwarten
    await imgsReady();
    await page.screenshot({ path: path.join(SHOTS, "loeschen-390.png") });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(200);
    await imgsReady();
    await page.screenshot({ path: path.join(SHOTS, "loeschen-1280.png") });
    await page.setViewportSize({ width: 360, height: 740 });
    await page.waitForTimeout(150);
    check("Auswahl-Modus: kein horizontales Scrollen bei 360 px", await noHScroll(), String(await page.evaluate(() => document.documentElement.scrollWidth)));
    const barFits = await page.evaluate(() => { const r = document.querySelector("#select-bar").getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; });
    check("Auswahl-Modus: Leiste passt bei 360 px", barFits);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(100);

    await page.keyboard.press("Escape");
    check("Esc beendet den Modus, Markierungen weg, Kopfzeile zurück", await page.isVisible("#search-input") && (await page.locator("#list-grid .select-mark").count()) === 0 && await page.isHidden("#select-bar") && !(await page.evaluate(() => document.body.classList.contains("select-mode")))
      && (await page.locator("#list-grid .card.is-selected").count()) === 0 && (await page.locator("#list-grid .card-poster[aria-pressed]").count()) === 0);
    check("Esc: Fokus zurück auf „…“ (dort steht „Auswählen“), nicht mehr angehakt", await page.evaluate(() => document.activeElement?.id) === "list-more"
      && (await page.getAttribute("#list-select", "aria-checked")) === "false");
    await menuClick(page, "list-more", "list-select");
    await card("list-grid", "movie:100").locator(".card-poster").click();
    await page.click('#tabs [data-view="seen"]');
    check("Tab-Wechsel beendet den Modus", await page.isHidden("#select-bar") && !(await page.evaluate(() => document.body.classList.contains("select-mode"))));
    await page.click('#tabs [data-view="list"]');
    check("Nach Tab-Wechsel: keine Markierung übrig", (await page.locator("#list-grid .card.is-selected").count()) === 0);
    check("Nach Tab-Wechsel: Antippen öffnet wieder die Details", await (async () => {
      await card("list-grid", "movie:100").locator(".card-poster").click();
      await page.waitForSelector("#detail[open]");
      await page.click("#detail-close");
      await page.waitForFunction(() => !document.querySelector("#detail").open);
      return true;
    })());

    // „Alle auswählen“ mit Filter „Filme“, Löschen mit einem 500
    await page.click('#filters .segmented button[data-type="movie"]');
    await menuClick(page, "list-more", "list-select");
    await page.click("#select-all");
    check("Alle auswählen beachtet den Filter (6 Filme, keine Serien)", (await page.textContent("#select-count")) === "6 ausgewählt"
      && (await page.locator('#list-grid .card[data-key^="tv:"]').count()) === 0, await page.textContent("#select-count"));
    check("Alle auswählen → „Alle“ gedrückt (aria-pressed=true), Papierkorb „6 Titel löschen“", (await page.getAttribute("#select-all", "aria-pressed")) === "true"
      && (await page.getAttribute("#select-delete", "aria-label")) === "6 Titel löschen");
    await card("list-grid", "movie:105").locator(".card-poster").click();
    check("Eine abgewählt: 5 ausgewählt, „Alle“ nicht mehr gedrückt", (await page.textContent("#select-count")) === "5 ausgewählt"
      && (await page.getAttribute("#select-all", "aria-pressed")) === "false");
    failWatch.add(104);
    n0 = log.length;
    await page.click("#select-delete");
    await page.waitForFunction(() => /^Lösche [1-5] \/ 5 …$/.test(document.querySelector("#select-count").textContent));
    const progress = await page.textContent("#select-count");
    check("Löschen: Fortschritt „Lösche x / 5 …“ (mindestens einer fertig)", /^Lösche [1-5] \/ 5 …$/.test(progress), progress);
    await page.waitForSelector("#select-bar", { state: "hidden" });
    const multi = undoToast("4 Titel entfernt");
    await multi.waitFor();
    check("Löschen: Toast „4 Titel entfernt“ mit Rückgängig", (await multi.locator(".toast-action").textContent()) === "Rückgängig");
    await page.waitForSelector("#toasts .toast.error");
    check("Teilfehler: Toast „1 konnte nicht gelöscht werden“", (await page.locator("#toasts .toast.error").allTextContents()).includes("1 konnte nicht gelöscht werden"),
      (await page.locator("#toasts .toast.error").allTextContents()).join("|"));
    check("Teilfehler: fehlgeschlagene Karte kommt zurück, nicht ausgewählte bleibt", (await keys("list-grid")).join() === "movie:104,movie:105", (await keys("list-grid")).join());
    check("Löschen: 5 Watchlist-POSTs mit watchlist:false", since(n0, (e) => e.path === "/3/account/42/watchlist" && e.body.watchlist === false).length === 5);
    failWatch.clear();
    n0 = log.length;
    await multi.locator(".toast-action").click();
    await page.waitForFunction(() => document.querySelectorAll("#list-grid .card[data-key]").length === 6);
    await page.waitForFunction(() => [...document.querySelectorAll("#toasts .toast")].some((t) => t.textContent === "4 Titel wiederhergestellt"));
    const restored = since(n0, (e) => e.path === "/3/account/42/watchlist" && e.body.watchlist === true).map((e) => e.body.media_id).sort();
    check("Rückgängig: nur die 4 gelöschten zurück (watchlist:true)", restored.join() === "100,101,102,103", restored.join());
    await page.click('#filters .segmented button[data-type="all"]');
    check("Rückgängig: ursprüngliche Reihenfolge aller Karten", (await keys("list-grid")).join() === ORDER.join(), (await keys("list-grid")).join());

    // Abmelden mitten im Mehrfach-Löschen: kein „Rückgängig“ auf der Anmeldeseite, keine weiteren Schreibzugriffe
    await page.evaluate(() => document.querySelectorAll("#toasts .toast").forEach((t) => t.remove()));
    postDelay = SLOW_DELAY;
    await menuClick(page, "list-more", "list-select");
    await page.click("#select-all");
    check("Abmelden-Test: 8 ausgewählt", (await page.textContent("#select-count")) === "8 ausgewählt", await page.textContent("#select-count"));
    n0 = log.length;
    await page.click("#select-delete");
    await page.waitForFunction(() => /^Lösche 0 \/ 8 …$/.test(document.querySelector("#select-count").textContent));
    await waitFor(() => since(n0, (e) => e.path === "/3/account/42/watchlist").length === 6);
    // Im Auswahl-Modus ersetzt die Leiste den Kopf: Reiter wechseln (beendet den Modus, Löschen läuft weiter), dann abmelden.
    await page.click('#tabs [data-view="seen"]');
    check("Reiterwechsel mitten im Löschen: Kopfzeile mit Konto wieder da", await page.isVisible("#account-btn") && await page.isHidden("#select-bar"));
    await logout(page);
    await page.waitForSelector("#setup:not([hidden])");
    const nLogout = log.length;
    await page.waitForTimeout(SLOW_DELAY + 800);
    check("Abmelden mitten im Löschen: kein Rückgängig-Toast", (await page.locator("#toasts .toast-action").count()) === 0,
      (await page.locator("#toasts .toast").allTextContents()).join("|"));
    check("Abmelden mitten im Löschen: keine Meldung auf der Anmeldeseite", (await page.locator("#toasts .toast").count()) === 0,
      (await page.locator("#toasts .toast").allTextContents()).join("|"));
    check("Abmelden mitten im Löschen: keine weiteren Schreibzugriffe (2 wartende nicht gesendet)", log.length === nLogout
      && since(n0, (e) => e.path === "/3/account/42/watchlist").length === 6, JSON.stringify(log.slice(nLogout)));
    check("Abmelden mitten im Löschen: Auswahl-Leiste weg", await page.locator("#select-bar").isHidden() && !(await page.locator("body.select-mode").count()));
    postDelay = POST_DELAY;

    check("Löschen: genau der simulierte 500er in der Konsole", served500 === 1 && console500 <= served500, `${served500} / ${console500}`);
    check("Löschen: keine Konsolenfehler, keine unerwarteten Anfragen", problems.length === 0, problems.join(" | "));
  } finally {
    await context.close();
  }
}
