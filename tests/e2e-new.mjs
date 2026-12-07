// End-to-End-Checks für „Neu verfügbar“: erster Lauf nur Grundlinie, zweiter Lauf mit neuem Netflix-Angebot →
// Badge, Chip „Neu verfügbar (N)“ (mit Art-Filter und Sortierung), Hinweis „Zeigen“ einmal pro Sitzung, Meine Dienste
// ohne Netflix → keine Marke, abgelaufene Marke (vorbereiteter Snapshot), nicht geladene Anbieter, Auswahl-Modus,
// Löschen, 360 px. Wird von tests/e2e.mjs aufgerufen (eigener Browser-Kontext, eigener TMDB-Mock, kein Netzwerk).
import { sortBy, menuClick } from "./e2e-menus.mjs";

const SETTINGS = { readToken: "READ_NV", accessToken: "acc_nv", sessionId: "sess_nv", accountId: 42, accountObjectId: "obj_nv", detailsListId: 71 };
const SNAP = "watchlist.providerSnap.42";
const prov = (id, name) => ({ provider_id: id, provider_name: name, logo_path: `/p${id}.jpg`, display_priority: id });
const NETFLIX = prov(8, "Netflix");
const PRIME = prov(9, "Amazon Prime Video");
const ZDF = prov(537, "ZDF");
const mv = (id, title, year, vote) => ({ id, title, release_date: `${year}-05-01`, poster_path: `/m${id}.jpg`, vote_average: vote, overview: "" });
const MOVIES = [mv(901, "Alpha", 2021, 7.8), mv(902, "Beta", 2019, 6.9), mv(903, "Gamma", 2015, 7.1)];
const SHOWS = [{ id: 951, name: "Delta", first_air_date: "2018-01-01", poster_path: "/t951.jpg", vote_average: 8.0, overview: "" }];
// Anbieter je Ladevorgang: A = Grundlinie; B = Netflix neu bei Alpha, Prime (nicht eigen) neu bei Gamma.
const PHASES = {
  A: { "movie:901": { flatrate: [PRIME] }, "movie:902": { flatrate: [NETFLIX] }, "movie:903": {}, "tv:951": { free: [ZDF] } },
  B: { "movie:901": { flatrate: [PRIME, NETFLIX] }, "movie:902": { flatrate: [NETFLIX] }, "movie:903": { flatrate: [PRIME] }, "tv:951": { free: [ZDF] } },
};

export async function runNewE2E({ browser, ORIGIN, PAGE_URL, check, SHOT_DIR = null }) {
  const problems = [];
  let phase = "A";
  const fail500 = new Set(); // Details mit 500 (Anbieter nicht geladen)
  const removed = new Set();
  const list71 = { name: "Watchlist-App: Gesehen-Details", description: JSON.stringify({ friends: ["600"], providers: [8] }) };
  const json = (route, status, body) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) }).catch(() => {});

  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: "block" });
  await context.addInitScript((s) => { if (!localStorage.getItem("watchlist.settings")) localStorage.setItem("watchlist.settings", JSON.stringify(s)); }, SETTINGS);
  await context.route("**/*", async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const method = req.method();
    if (u.origin === ORIGIN) return route.continue();
    if (/fonts\.(googleapis|gstatic)\.com/.test(u.hostname)) return route.abort();
    if (u.hostname === "image.tmdb.org") return route.fulfill({ status: 200, contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="30"><rect width="20" height="30" fill="#5b4a86"/></svg>' });
    if (u.hostname !== "api.themoviedb.org") { problems.push("Unerwartete Anfrage: " + u.href); return route.abort(); }
    const p = u.pathname;
    const body = JSON.parse(req.postData() || "{}");
    let m;
    if (p.startsWith("/4/")) {
      if (p === "/4/list/71" && method === "GET") return json(route, 200, { ...list71, public: false, page: 1, total_pages: 1, comments: {}, results: [] });
      if (p === "/4/list/71" && method === "PUT") { list71.description = body.description; return json(route, 200, { success: true }); }
      if (p === "/4/account/obj_nv/lists") return json(route, 200, { page: 1, total_pages: 1, results: [{ id: 71, name: list71.name }] });
      problems.push(`Ungemockt: ${method} ${p}`);
      return json(route, 404, {});
    }
    const q = p.replace(/^\/3/, "");
    if (q === "/account") return json(route, 200, { id: 42, username: "nils" });
    if ((m = q.match(/^\/account\/42\/watchlist\/(movies|tv)$/))) {
      const all = m[1] === "movies" ? MOVIES : SHOWS;
      return json(route, 200, { page: 1, total_pages: 1, results: all.filter((x) => !removed.has(x.id)) });
    }
    if (q === "/account/42/watchlist" && method === "POST") {
      if (body.watchlist === false) removed.add(body.media_id); else removed.delete(body.media_id);
      return json(route, 201, { success: true, status_code: 1 });
    }
    if (/^\/account\/42\/rated\/(movies|tv)$/.test(q)) return json(route, 200, { page: 1, total_pages: 1, results: [] });
    if (/^\/watch\/providers\/(movie|tv)$/.test(q)) return json(route, 200, { results: [] });
    if ((m = q.match(/^\/(movie|tv)\/(\d+)$/))) {
      const key = `${m[1]}:${m[2]}`;
      if (fail500.has(key)) return json(route, 500, { status_message: "Interner Fehler" });
      const d = PHASES[phase][key] || {};
      const de = { link: `https://www.justwatch.com/de/x/${m[2]}`, flatrate: d.flatrate, free: d.free };
      return json(route, 200, { id: Number(m[2]), overview: "", genres: [], runtime: 100, number_of_seasons: 1, episode_run_time: [40], seasons: [],
        "watch/providers": { results: { DE: de } }, videos: { results: [] } });
    }
    problems.push(`Ungemockt: ${method} ${q}`);
    return json(route, 404, {});
  });

  const page = await context.newPage();
  page.on("pageerror", (e) => problems.push(`Seitenfehler: ${e.message}`));
  page.on("console", (msg) => {
    if (msg.type() !== "error" || /fonts\.(googleapis|gstatic)\.com/.test(msg.location()?.url || "")) return;
    if (fail500.size && /status of 500/.test(msg.text())) return;
    problems.push(`Konsolenfehler: ${msg.text()}`);
  });
  const snap = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), SNAP);
  const badges = () => page.evaluate(() => [...document.querySelectorAll("#list-grid .card")]
    .filter((c) => c.querySelector(".new-badge")).map((c) => `${c.dataset.key}=${c.querySelector(".new-badge").textContent}`));
  const gridKeys = () => page.evaluate(() => [...document.querySelectorAll("#list-grid .card[data-key]")].map((c) => c.dataset.key));
  const chipNew = () => page.evaluate(() => {
    const c = document.querySelector("#provider-chips .chip-new");
    return c ? `${c.textContent}|${c.getAttribute("aria-pressed")}` : null;
  });
  const newToasts = () => page.locator(".toast", { hasText: "neu bei deinen Diensten" });
  const noHScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
  // Lauf fertig: alle Anbieter geladen (keine Platzhalter mehr), dann die Verzögerung des Vergleichs abwarten
  const waitRun = async (n) => {
    await page.waitForFunction((count) => document.querySelectorAll("#list-grid .card[data-key]").length === count
      && !document.querySelector("#list-grid .skeleton-logo"), n);
    await page.waitForTimeout(600);
  };
  const load = async () => {
    await page.waitForSelector("#app:not([hidden])");
    await page.waitForFunction(() => /\(\d\)/.test(document.getElementById("providers-btn").textContent));
  };

  try {
    // ---------- 1. Erster Lauf: nur Grundlinie ----------
    await page.goto(PAGE_URL);
    await load();
    await waitRun(4);
    const s1 = await snap();
    check("Neu: erster Lauf speichert die Grundlinie pro Konto (alle 4 Titel, Streaming-Dienste)",
      s1?.v === 1 && s1.baseline === true && JSON.stringify(s1.titles["movie:901"].p) === "[9]" && JSON.stringify(s1.titles["tv:951"].p) === "[537]"
      && JSON.stringify(s1.titles["movie:903"].p) === "[]", JSON.stringify(s1));
    check("Neu: erster Lauf – keine Marke, kein Badge, kein Chip, kein Hinweis",
      JSON.stringify(s1.marks) === "{}" && (await badges()).length === 0 && (await chipNew()) === null && (await newToasts().count()) === 0);

    // ---------- 2. Zweiter Lauf: Netflix neu bei Alpha ----------
    phase = "B";
    await page.reload();
    await load();
    await page.waitForSelector("#list-grid .new-badge");
    check("Neu: Badge „Neu bei Netflix“ nur auf Alpha (Prime bei Gamma ist kein eigener Dienst)",
      JSON.stringify(await badges()) === JSON.stringify(["movie:901=Neu bei Netflix"]), JSON.stringify(await badges()));
    check("Neu: Poster-Label nennt die Marke", (await page.getAttribute('#list-grid .card[data-key="movie:901"] .card-poster', "aria-label")) === "Details zu Alpha – Neu bei Netflix");
    check("Neu: Marke im Snapshot mit heutigem Datum", await page.evaluate((k) => {
      const s = JSON.parse(localStorage.getItem(k));
      const m = s.marks["movie:901"];
      return Object.keys(s.marks).length === 1 && JSON.stringify(m.ids) === "[8]" && m.since === s.titles["movie:901"].seen;
    }, SNAP));
    check("Neu: Chip „Neu verfügbar (1)“ in der Anbieterzeile, nicht gedrückt", (await chipNew()) === "Neu verfügbar (1)|false", String(await chipNew()));
    check("Neu: Badge überdeckt die Bewertung nicht (kein ✕ mehr auf der Karte)", await page.evaluate(() => {
      const card = document.querySelector('#list-grid .card[data-key="movie:901"]');
      const b = card.querySelector(".new-badge").getBoundingClientRect();
      const poster = card.querySelector(".card-poster").getBoundingClientRect();
      const hit = (r) => !(r.right <= b.left || r.left >= b.right || r.bottom <= b.top || r.top >= b.bottom);
      return !hit(card.querySelector(".rating").getBoundingClientRect()) && !card.querySelector(".card-remove")
        && b.left >= poster.left && b.right <= poster.right && b.bottom <= poster.bottom;
    }));
    const t = newToasts();
    await t.waitFor();
    check("Neu: Hinweis „1 Titel neu bei deinen Diensten“ mit „Zeigen“",
      (await t.locator(".toast-text").textContent()) === "1 Titel neu bei deinen Diensten" && (await t.locator(".toast-action").textContent()) === "Zeigen");
    await page.evaluate(() => window.scrollTo(0, 400));
    await t.locator(".toast-action").click();
    check("Neu: „Zeigen“ setzt den Chip und filtert auf Alpha", (await chipNew()) === "Neu verfügbar (1)|true" && JSON.stringify(await gridKeys()) === '["movie:901"]');
    check("Neu: „Zeigen“ scrollt nach oben", (await page.evaluate(() => window.scrollY)) === 0);
    check("Neu: „Alle Anbieter“ nicht gedrückt, solange der Chip aktiv ist", (await page.getAttribute("#provider-chips .chip:first-child", "aria-pressed")) === "false");
    await page.click('#filters .segmented button[data-type="tv"]');
    check("Neu: Chip + Art „Serien“ → nichts gefunden", (await gridKeys()).length === 0 && (await page.textContent("#list-grid")).includes("Nichts gefunden"));
    await page.click('#filters .segmented button[data-type="movie"]');
    await sortBy(page, "list", "az");
    check("Neu: Chip + Art „Filme“ + Sortierung A–Z → Alpha", JSON.stringify(await gridKeys()) === '["movie:901"]');
    await page.click('#filters .segmented button[data-type="all"]');
    await page.click("#provider-chips .chip-new");
    check("Neu: Chip erneut → alle Titel (sortiert A–Z)", JSON.stringify(await gridKeys()) === '["movie:901","movie:902","tv:951","movie:903"]', JSON.stringify(await gridKeys()));
    await page.click("#provider-chips .chip-new");
    await page.click("#provider-chips .chip:nth-child(3)"); // erster Anbieter-Chip
    check("Neu: Anbieter-Chip hebt „Neu verfügbar“ auf", (await chipNew()) === "Neu verfügbar (1)|false");
    await page.click("#provider-chips .chip:first-child");
    await sortBy(page, "list", "added");

    // Auswahl-Modus: Karte mit Badge auswählbar, Badge bleibt
    await menuClick(page, "list-more", "list-select");
    await page.evaluate(() => document.querySelector('#list-grid .card[data-key="movie:901"]').scrollIntoView({ block: "center" }));
    await page.click('#list-grid .card[data-key="movie:901"] .new-badge', { force: true });
    check("Neu: Auswahl-Modus – Antippen des Badges wählt die Karte aus",
      await page.evaluate(() => document.querySelector('#list-grid .card[data-key="movie:901"]').classList.contains("is-selected")));
    await page.click("#select-cancel");
    check("Neu: Auswahl beendet, Details nicht geöffnet, Badge noch da", !(await page.evaluate(() => document.getElementById("detail").open)) && (await badges()).length === 1);

    // Gleiche Sitzung neu laden: Badge ja, Hinweis nicht noch einmal
    await page.reload();
    await load();
    await page.waitForSelector("#list-grid .new-badge");
    await page.waitForTimeout(400);
    check("Neu: Hinweis nur einmal pro Sitzung (sessionStorage pro Konto)", (await newToasts().count()) === 0
      && (await page.evaluate(() => sessionStorage.getItem("watchlist.newToast.42"))) === "1");

    // ---------- 3. Meine Dienste ohne Netflix ----------
    await page.evaluate(async () => { const m = await import("./js/myProviders.js"); await m.saveMyProviders([9]); });
    check("Neu: Meine Dienste ohne Netflix → Badge und Chip sofort weg (keine rückwirkende Prime-Marke)",
      (await badges()).length === 0 && (await chipNew()) === null, JSON.stringify(await badges()));
    await page.reload();
    await load();
    await waitRun(4);
    check("Neu: nach Neuladen mit Meine Dienste = Prime weiter keine Marke sichtbar", (await badges()).length === 0 && (await chipNew()) === null);
    await page.evaluate(async () => { const m = await import("./js/myProviders.js"); await m.saveMyProviders([8]); });
    check("Neu: Netflix wieder gewählt → Marke (noch gültig) wieder sichtbar", JSON.stringify(await badges()) === '["movie:901=Neu bei Netflix"]');

    // ---------- 4. Abgelaufene Marke (vorbereiteter Snapshot) ----------
    await page.evaluate((k) => {
      const day = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
      const s = JSON.parse(localStorage.getItem(k));
      s.marks = { "movie:902": { ids: [8], since: day(10) }, "movie:901": { ids: [8], since: day(3) } };
      localStorage.setItem(k, JSON.stringify(s));
    }, SNAP);
    await page.reload();
    await load();
    await waitRun(4);
    check("Neu: Marke älter als 7 Tage ist weg, 3 Tage alte bleibt", JSON.stringify(await badges()) === '["movie:901=Neu bei Netflix"]', JSON.stringify(await badges()));
    check("Neu: abgelaufene Marke aus dem Snapshot entfernt", await page.evaluate((k) => JSON.stringify(Object.keys(JSON.parse(localStorage.getItem(k)).marks)) === '["movie:901"]', SNAP));

    // ---------- 5. Anbieter nicht geladen: alter Stand bleibt ----------
    fail500.add("movie:902");
    phase = "A"; // Alpha verliert Netflix wieder, Beta lädt nicht
    await page.reload();
    await load();
    await page.waitForSelector('#list-grid .card[data-key="movie:902"] .card-providers .status');
    await waitRun(4);
    const s5 = await snap();
    check("Neu: fehlgeschlagene Anbieter zählen nicht als „verschwunden“ (Beta behält Netflix im Snapshot)",
      JSON.stringify(s5.titles["movie:902"]?.p) === "[8]", JSON.stringify(s5.titles["movie:902"]));
    check("Neu: Netflix bei Alpha wieder weg → Marke weg", (await badges()).length === 0 && !s5.marks["movie:901"]);
    fail500.clear();

    // ---------- 6. Netflix kommt nach einem Tag Pause zurück: keine Marke ----------
    phase = "B";
    check("Neu: weggefallener Dienst im Snapshot gemerkt (gone)", await page.evaluate((k) => !!JSON.parse(localStorage.getItem(k)).titles["movie:901"].gone?.["8"], SNAP));
    await page.reload();
    await load();
    await waitRun(4);
    check("Neu: Netflix wieder da nach kurzem Wegfall → keine Marke", (await badges()).length === 0 && (await chipNew()) === null, JSON.stringify(await badges()));

    // ---------- 7. Löschen mit Marke ----------
    await page.evaluate((k) => {
      const s = JSON.parse(localStorage.getItem(k));
      s.titles["movie:901"] = { p: [9], seen: s.titles["movie:901"].seen }; // Netflix bei Alpha wirklich neu
      localStorage.setItem(k, JSON.stringify(s));
    }, SNAP);
    await page.reload();
    await load();
    await page.waitForSelector("#list-grid .new-badge");
    await page.click('#list-grid .card[data-key="movie:901"] .card-poster');
    await page.waitForSelector("#detail[open]");
    await page.waitForFunction(() => document.getElementById("detail-toggle").textContent === "Von der Liste entfernen");
    await page.click("#detail-toggle");
    await page.waitForFunction(() => !document.querySelector('#list-grid .card[data-key="movie:901"]'));
    check("Neu: markierte Karte im Detail entfernt – Karte und Chip weg", (await chipNew()) === null && (await badges()).length === 0);
    await page.locator(".toast", { hasText: "entfernt" }).locator(".toast-action").click();
    await page.waitForSelector('#list-grid .card[data-key="movie:901"] .new-badge');
    if (SHOT_DIR) await page.screenshot({ path: `${SHOT_DIR}/neu-390.png` });
    check("Neu: Rückgängig – Badge (gleich mit Dienstname) und Chip wieder da",
      (await chipNew()) === "Neu verfügbar (1)|false" && JSON.stringify(await badges()) === '["movie:901=Neu bei Netflix"]', JSON.stringify(await badges()));

    // ---------- 8. 360 px ----------
    await page.setViewportSize({ width: 360, height: 740 });
    await page.click("#provider-chips .chip-new");
    check("Neu: 360 px – kein horizontales Scrollen, Badge passt aufs Poster", await noHScroll() && await page.evaluate(() => {
      const b = document.querySelector("#list-grid .new-badge").getBoundingClientRect();
      const p = document.querySelector("#list-grid .new-badge").closest(".card-poster").getBoundingClientRect();
      return b.left >= p.left && b.right <= p.right + 0.5;
    }));
    if (SHOT_DIR) await page.screenshot({ path: `${SHOT_DIR}/neu-360.png` });
    await page.click("#provider-chips .chip-new");
    check("Neu: 360 px – auch ohne Filter kein horizontales Scrollen", await noHScroll());
    check("Neu: keine Konsolenfehler, keine ungemockten Anfragen", problems.length === 0, problems.join(" | "));
  } finally {
    await context.close();
  }
}
