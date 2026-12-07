// End-to-End-Checks für „Meine Dienste“ und die Links zu den Streaming-Diensten: Laden aus der Listenbeschreibung,
// Dialog (Katalog, Reihenfolge, Speichern mit Lesen → Zusammenführen → Schreiben, Freunde bleiben), Katalog-Cache,
// Fallback ohne TMDB, Logo-Links auf Karten (keine Details, Auswahl-Modus) und in der Detailansicht, 360 px.
// Wird von tests/e2e.mjs aufgerufen (eigener Browser-Kontext, eigener TMDB-Mock, kein Netzwerk).
import path from "node:path";
import fs from "node:fs";
import { menuClick } from "./e2e-menus.mjs";

const SETTINGS = { readToken: "READ_PV", accessToken: "acc_pv", sessionId: "sess_pv", accountId: 42, accountObjectId: "obj_pv", detailsListId: 50 };
const LOGO = (id) => `/p${id}.jpg`;
const prov = (id, name, prio) => ({ provider_id: id, provider_name: name, logo_path: LOGO(id), display_priority: prio });
// Katalog (DE): Filme und Serien überschneiden sich; 2 = Apple-TV-Store (Leihen/Kaufen) fällt weg.
const CATALOG_MOVIE = [prov(8, "Netflix", 1), prov(9, "Amazon Prime Video", 2), prov(337, "Disney Plus", 3), prov(2, "Apple TV", 4), prov(219, "ARD Mediathek", 20)];
const CATALOG_TV = [prov(8, "Netflix", 1), prov(29, "Sky Go", 6), prov(30, "WOW", 5), prov(537, "ZDF", 21)];
const JW = "https://www.justwatch.com/de/film/pv";

const MOVIES = [
  { id: 701, title: "Dune: Part Two", release_date: "2024-02-27", poster_path: "/m701.jpg", vote_average: 8.2, overview: "" },
  { id: 702, title: "Der Pass & Co", release_date: "2019-01-01", poster_path: "/m702.jpg", vote_average: 7.4, overview: "" },
];
const SHOWS = [{ id: 801, name: "Babylon Berlin", first_air_date: "2017-10-13", poster_path: "/t801.jpg", vote_average: 8.1, overview: "" }];
const PROVIDERS = {
  "movie:701": { link: JW, flatrate: [prov(8, "Netflix", 1)] },
  "movie:702": { link: JW, flatrate: [prov(29, "Sky Go", 6)] }, // ohne eigene Suche → JustWatch
  "tv:801": { link: JW, flatrate: [prov(30, "WOW", 5), prov(8, "Netflix", 1)] },
};

export async function runProvidersE2E({ browser, ORIGIN, PAGE_URL, check, SHOT_DIR }) {
  const problems = [];
  const log = []; // {method, path, body}
  const list50 = { name: "Watchlist-App: Gesehen-Details", description: JSON.stringify({ friends: ["600"], providers: [8, "kaputt"] }) };
  let catalogRequests = 0;
  let failPut = false;
  let expect500 = false;
  const json = (route, status, body) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: "block" });
  await context.addInitScript((s) => { if (!localStorage.getItem("watchlist.settings")) localStorage.setItem("watchlist.settings", JSON.stringify(s)); }, SETTINGS);
  await context.route("**/*", async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const method = req.method();
    if (u.origin === ORIGIN) return route.continue();
    if (/fonts\.(googleapis|gstatic)\.com/.test(u.hostname)) return route.abort();
    if (u.hostname === "image.tmdb.org") return route.fulfill({ status: 200, contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="#c06c84"/></svg>' });
    // Geöffnete Dienst-Seiten (Popup) nicht wirklich laden
    if (["www.netflix.com", "www.justwatch.com"].includes(u.hostname)) return route.fulfill({ status: 200, contentType: "text/html", body: "<title>extern</title>" });
    if (u.hostname !== "api.themoviedb.org") { problems.push("Unerwartete Anfrage: " + u.href); return route.abort(); }
    const p = u.pathname;
    const body = JSON.parse(req.postData() || "{}");
    if (method !== "GET") log.push({ method, path: p, body });
    let m;
    if (p.startsWith("/4/")) {
      if (p === "/4/list/50" && method === "GET") return json(route, 200, { ...list50, public: false, page: 1, total_pages: 1, comments: {}, results: [] });
      if (p === "/4/list/50" && method === "PUT") {
        if (failPut) return json(route, 500, { status_message: "Interner Fehler" });
        list50.description = body.description;
        return json(route, 200, { success: true });
      }
      if (p === "/4/account/obj_pv/lists") return json(route, 200, { page: 1, total_pages: 1, results: [{ id: 50, name: list50.name }] });
      problems.push(`Ungemockt: ${method} ${p}`);
      return json(route, 404, {});
    }
    const q = p.replace(/^\/3/, "");
    if (q === "/account") return json(route, 200, { id: 42, username: "nils" });
    if ((m = q.match(/^\/account\/42\/watchlist\/(movies|tv)$/))) return json(route, 200, { page: 1, total_pages: 1, results: m[1] === "movies" ? MOVIES : SHOWS });
    if (/^\/account\/42\/rated\/(movies|tv)$/.test(q)) return json(route, 200, { page: 1, total_pages: 1, results: [] });
    if ((m = q.match(/^\/watch\/providers\/(movie|tv)$/))) {
      if (u.searchParams.get("watch_region") !== "DE") problems.push("watch_region fehlt");
      catalogRequests++;
      return json(route, 200, { results: m[1] === "movie" ? CATALOG_MOVIE : CATALOG_TV });
    }
    if ((m = q.match(/^\/(movie|tv)\/(\d+)$/))) {
      const r = PROVIDERS[`${m[1]}:${m[2]}`];
      return json(route, 200, { id: Number(m[2]), overview: "Beschreibung", genres: [], runtime: 120, number_of_seasons: 2, episode_run_time: [45], seasons: [],
        "watch/providers": { results: r ? { DE: r } : {} }, videos: { results: [] } });
    }
    problems.push(`Ungemockt: ${method} ${q}`);
    return json(route, 404, {});
  });

  const page = await context.newPage();
  page.on("pageerror", (e) => problems.push(`Seitenfehler: ${e.message}`));
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const url = msg.location().url || "";
    if (/fonts\.(googleapis|gstatic)\.com/.test(url)) return;
    if (expect500 && /status of 500/.test(msg.text())) return;
    problems.push(`Konsolenfehler: ${msg.text()} (${url})`);
  });
  const noHScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
  const puts = () => log.filter((e) => e.method === "PUT" && e.path === "/4/list/50");

  try {
    // ---------- 1. Start: Auswahl aus der Listenbeschreibung ----------
    await page.goto(PAGE_URL);
    await page.waitForSelector("#app:not([hidden])");
    await page.waitForFunction(() => document.querySelector("#providers-btn").textContent === "Meine Dienste (1)");
    check("Dienste: beim Start aus der Beschreibung geladen (ungültige Werte ignoriert)", (await page.getAttribute("#providers-btn", "aria-label")) === "Meine Dienste, 1 gewählt");
    check("Dienste: Getter myProviders() liefert Set {8}", await page.evaluate(async () => {
      const m = await import("./js/myProviders.js");
      const s = m.myProviders();
      return s instanceof Set && [...s].join() === "8";
    }));

    // ---------- 2. Karten-Links ----------
    const dune = page.locator("#list-grid .card", { hasText: "Dune: Part Two" });
    const nfLink = dune.locator("a.provider-link");
    await nfLink.waitFor();
    check("Karte: Netflix-Logo ist ein Link zur Netflix-Suche (Titel kodiert)",
      (await nfLink.getAttribute("href")) === `https://www.netflix.com/search?q=${encodeURIComponent("Dune: Part Two")}`, await nfLink.getAttribute("href"));
    check("Karte: target=_blank, rel=noopener noreferrer, aria-label",
      (await nfLink.getAttribute("target")) === "_blank" && (await nfLink.getAttribute("rel")) === "noopener noreferrer"
      && (await nfLink.getAttribute("aria-label")) === "Dune: Part Two bei Netflix suchen");
    const sky = page.locator("#list-grid .card", { hasText: "Der Pass & Co" }).locator("a.provider-link");
    await sky.waitFor();
    check("Karte: Dienst ohne Suche nutzt den JustWatch-Link", (await sky.getAttribute("href")) === JW);
    const [popup] = await Promise.all([context.waitForEvent("page"), nfLink.click()]);
    await page.waitForTimeout(200);
    check("Karte: Logo öffnet neuen Tab, nicht die Details", popup.url().startsWith("https://www.netflix.com/search?q=Dune") && !(await page.locator("#detail[open]").count()), popup.url());
    await popup.close();

    // Auswahl-Modus: Tippen auf das Logo markiert die Karte, kein neuer Tab
    let popups = 0;
    const countPopup = () => { popups++; };
    context.on("page", countPopup);
    await menuClick(page, "list-more", "list-select");
    // Logo ist im Modus kein Klickziel (pointer-events: none): an seiner Stelle klicken, auch mit der mittleren Taste
    await nfLink.evaluate((a) => a.scrollIntoView({ block: "center" }));
    await nfLink.click({ force: true });
    await nfLink.click({ force: true, button: "middle" });
    await page.waitForTimeout(300);
    check("Auswahl-Modus: Logo markiert die Karte, öffnet nichts (auch Mittelklick)", popups === 0 && (await dune.getAttribute("class")).includes("is-selected") && !(await page.locator("#detail[open]").count()));
    await page.click("#select-cancel");
    context.off("page", countPopup);

    // ---------- 3. Detailansicht ----------
    await page.locator("#list-grid .card", { hasText: "Babylon Berlin" }).locator(".card-poster").click();
    await page.waitForSelector("#detail[open] #detail-providers a.provider-link");
    const dLinks = await page.$$eval("#detail-providers a.provider-link", (a) => a.map((x) => [x.getAttribute("href"), x.getAttribute("aria-label"), x.target, x.rel]));
    check("Detail: Logos sind Links (Netflix-Suche, WOW-Suche)", JSON.stringify(dLinks) === JSON.stringify([
      ["https://www.netflix.com/search?q=Babylon%20Berlin", "Babylon Berlin bei Netflix suchen", "_blank", "noopener noreferrer"],
      ["https://www.wowtv.de/suche?q=Babylon%20Berlin", "Babylon Berlin bei WOW suchen", "_blank", "noopener noreferrer"],
    ]), JSON.stringify(dLinks));
    await page.click("#detail-close");

    // ---------- 4. Dialog ----------
    await menuClick(page, "list-more", "providers-btn");
    await page.waitForSelector("#providers-dialog[open] .provider-option");
    await page.waitForFunction(() => document.querySelectorAll("#providers-options fieldset").length === 2);
    const groups = await page.$$eval("#providers-options fieldset", (fs) => fs.map((f) => [f.querySelector("legend").textContent,
      [...f.querySelectorAll(".provider-option")].map((o) => o.textContent)]));
    // Auf der Liste: Netflix (2 Titel), dann WOW und Sky Go (je 1, nach Priorität). Rest nach Priorität, ohne Store.
    check("Dialog: Dienste der Watchlist oben, Rest nach Priorität, ohne Leihen/Kaufen-Shop", JSON.stringify(groups) === JSON.stringify([
      ["Auf deiner Liste", ["Netflix", "WOW", "Sky Go"]],
      ["Weitere Dienste", ["Amazon Prime Video", "Disney Plus", "ARD Mediathek", "ZDF"]],
    ]), JSON.stringify(groups));
    check("Dialog: Katalog für Filme und Serien geladen", catalogRequests === 2, String(catalogRequests));
    check("Dialog: gespeicherte Auswahl ist angehakt", await page.isChecked('#providers-options input[value="8"]') && !(await page.isChecked('#providers-options input[value="337"]')));
    check("Dialog: Logos als Bilder", (await page.locator("#providers-options img.logo").count()) === 7);
    await page.setViewportSize({ width: 360, height: 740 });
    await page.waitForTimeout(100);
    check("Dialog: kein horizontales Scrollen bei 360 px", await noHScroll()
      && await page.evaluate(() => { const d = document.querySelector("#providers-dialog"); return d.scrollWidth <= d.clientWidth; }));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.check('#providers-options input[value="337"]');
    if (SHOT_DIR) {
      fs.mkdirSync(SHOT_DIR, { recursive: true });
      await page.waitForFunction(() => [...document.querySelectorAll("#providers-dialog img")].every((i) => i.complete));
      await page.screenshot({ path: path.join(SHOT_DIR, "dienste-390.png") });
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.waitForTimeout(150);
      await page.screenshot({ path: path.join(SHOT_DIR, "dienste-1280.png") });
      await page.setViewportSize({ width: 390, height: 844 });
    }
    // Ein anderes Gerät hat inzwischen einen Freund ergänzt: Speichern muss den aktuellen Stand zusammenführen.
    list50.description = JSON.stringify({ friends: ["600", "604"], providers: [8], fremd: { a: 1 } });
    const before = puts().length;
    await page.click("#providers-save");
    await page.waitForFunction(() => !document.querySelector("#providers-dialog").open);
    const put = puts().slice(before);
    const saved = put.length === 1 ? JSON.parse(put[0].body.description) : null;
    check("Speichern: ein PUT mit friends (aktueller Stand) und providers", put.length === 1
      && JSON.stringify(saved) === JSON.stringify({ friends: ["600", "604"], providers: [8, 337], fremd: { a: 1 } }), JSON.stringify(put.map((e) => e.body)));
    check("Speichern: Button zeigt 2 Dienste, lokal gemerkt", (await page.textContent("#providers-btn")) === "Meine Dienste (2)"
      && (await page.evaluate(() => localStorage.getItem("watchlist.myProviders.42"))) === '{"ids":[8,337],"pending":false}');

    // Abbrechen: nichts gespeichert, Katalog aus dem Cache
    await menuClick(page, "list-more", "providers-btn");
    await page.waitForSelector("#providers-dialog[open] .provider-option");
    await page.uncheck('#providers-options input[value="8"]');
    await page.click("#providers-cancel");
    check("Abbrechen: kein PUT, Auswahl unverändert, Katalog nicht erneut geladen",
      puts().length === before + 1 && (await page.textContent("#providers-btn")) === "Meine Dienste (2)" && catalogRequests === 2);

    // ---------- 5. TMDB nicht erreichbar → lokal gespeichert ----------
    failPut = true;
    expect500 = true;
    await menuClick(page, "list-more", "providers-btn");
    await page.waitForSelector("#providers-dialog[open] .provider-option");
    await page.uncheck('#providers-options input[value="337"]');
    await page.click("#providers-save");
    await page.waitForFunction(() => [...document.querySelectorAll(".toast")].some((t) => t.textContent.startsWith("Nur auf diesem Gerät gespeichert")));
    check("Fehler beim Speichern: Hinweis, lokal gespeichert, Liste unverändert",
      (await page.evaluate(() => localStorage.getItem("watchlist.myProviders.42"))) === '{"ids":[8],"pending":true}' && JSON.parse(list50.description).providers.join() === "8,337");
    failPut = false;
    expect500 = false;

    // ---------- 6. Neu laden: nicht bestätigte Auswahl gewinnt und wird erneut gespeichert; Katalog aus dem Cache ----------
    const beforeReload = puts().length;
    await page.reload();
    await page.waitForFunction(() => document.querySelector("#providers-btn").textContent === "Meine Dienste (1)");
    for (let i = 0; i < 50 && puts().length === beforeReload; i++) await page.waitForTimeout(100);
    await page.waitForFunction(() => localStorage.getItem("watchlist.myProviders.42") === '{"ids":[8],"pending":false}');
    const retryPut = puts().slice(beforeReload);
    check("Neu laden: Offline-Auswahl gewinnt, wird erneut gespeichert (Freunde bleiben)", retryPut.length === 1
      && JSON.stringify(JSON.parse(retryPut[0].body.description)) === JSON.stringify({ friends: ["600", "604"], providers: [8], fremd: { a: 1 } }),
    JSON.stringify(retryPut.map((e) => e.body)));
    await menuClick(page, "list-more", "providers-btn");
    await page.waitForSelector("#providers-dialog[open] .provider-option");
    check("Neu laden: Katalog aus localStorage (Schlüssel mit Region), Auswahl angehakt", catalogRequests === 2
      && await page.isChecked('#providers-options input[value="8"]') && !(await page.isChecked('#providers-options input[value="337"]'))
      && await page.evaluate(() => !!localStorage.getItem("watchlist.providerCatalog.DE")));
    await page.mouse.click(5, 5); // Klick auf den Hintergrund schließt
    await page.waitForFunction(() => !document.querySelector("#providers-dialog").open);
    check("Dialog: Klick auf den Hintergrund schließt ohne Speichern", puts().length === beforeReload + 1);
    check("Liste: kein horizontales Scrollen bei 360 px", await (async () => {
      await page.setViewportSize({ width: 360, height: 740 });
      await page.waitForTimeout(100);
      const ok = await noHScroll();
      await page.setViewportSize({ width: 390, height: 844 });
      return ok;
    })());
    check("Dienste: keine Konsolenfehler, keine unerwarteten Anfragen", problems.length === 0, problems.join(" | "));
  } finally {
    await context.close();
  }
}
