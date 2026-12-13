// End-to-End-Checks für die Vorschläge (v14): Filter für Bekanntheit und Alter, Geschmacksprofil (Discover-Filter,
// Grund-Zeilen), „Kein Interesse“ mit Rückgängig (Beschreibung der Details-Liste per PUT), „Genres ausblenden“ per
// Tastatur, „Mehr laden“ (aus dem Vorrat und mit Nachladen), Zurücksetzen, 360 px. Screenshots vorschlaege-390/1280
// und genres-390. Wird von tests/e2e.mjs aufgerufen (eigener Browser-Kontext, eigener TMDB-Mock, kein Netzwerk).
import path from "node:path";

const SETTINGS = { readToken: "READ_SG", accessToken: "acc_sg", sessionId: "sess_sg", accountId: 42, accountObjectId: "obj_sg", detailsListId: 50 };
const KRIMI = 80, DRAMA = 18, HORROR = 27, KOMOEDIE = 35, ACTION = 28;
const GENRES = {
  movie: [{ id: ACTION, name: "Action" }, { id: DRAMA, name: "Drama" }, { id: HORROR, name: "Horror" }, { id: KOMOEDIE, name: "Komödie" }, { id: KRIMI, name: "Krimi" }],
  tv: [{ id: DRAMA, name: "Drama" }, { id: KOMOEDIE, name: "Komödie" }, { id: KRIMI, name: "Krimi" }, { id: 10765, name: "Sci-Fi & Fantasy" }],
};
const ago = (months) => { const d = new Date(); d.setMonth(d.getMonth() - months); return d.toISOString().slice(0, 10); };

// Gesehen: Krimis mit 9–10 Sternen, Komödien mit 5. Genres kommen aus den Details (Laufzeit-Statistik).
const SEEN = [
  ...[1, 2, 3, 4, 5, 6].map((i) => ({ id: i, title: `Krimi ${i}`, rating: i % 2 ? 10 : 9, genres: i <= 3 ? [KRIMI, DRAMA] : [KRIMI] })),
  ...[7, 8, 9].map((i) => ({ id: i, title: `Komödie ${i}`, rating: 5, genres: [KOMOEDIE] })),
];
const movie = (id, title, o = {}) => ({ id, title, release_date: "2016-05-01", poster_path: `/p${id}.jpg`, vote_average: 7.4, vote_count: 1500, popularity: 30, genre_ids: [KRIMI], overview: "", ...o });
// Empfehlungen: je Krimi-Seed 12 Titel (6 Seeds × 12 = 72 im Vorrat), dazu Sonderfälle beim ersten Seed.
const SPECIAL = [
  movie(900, "Kaum bekannt", { vote_count: 40 }),
  movie(901, "Alt und unbekannt", { release_date: "1985-03-01", vote_count: 1200 }),
  movie(902, "Großer Klassiker", { release_date: "1994-09-23", vote_count: 26000, vote_average: 8.7 }),
  movie(903, "Gruselhit", { genre_ids: [HORROR], vote_average: 8.4, vote_count: 9000 }),
  movie(904, "Schlecht bewertet", { vote_average: 5.9 }),
  movie(555, "Anderes Gerät", { vote_average: 8.9, vote_count: 9000 }), // in der Beschreibung abgelehnt
];
const recsFor = (seed) => Array.from({ length: 12 }, (_, j) => {
  const id = 1000 + seed * 20 + j;
  return movie(id, `Fall ${id}`, { vote_average: 6.6 + ((seed * 7 + j * 3) % 20) / 10, genre_ids: j % 4 === 0 ? [KRIMI, KOMOEDIE] : [KRIMI, DRAMA] });
});
const DISCOVER_MOVIE = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => movie(3000 + i, `Neuer Krimi ${i}`, { release_date: ago(i * 2), vote_count: 300 + i, popularity: 200 - i }));
const DISCOVER_TV = [1, 2, 3, 4, 5, 6].map((i) => ({ id: 4000 + i, name: `Neue Serie ${i}`, first_air_date: ago(i * 3), poster_path: `/t${i}.jpg`, vote_average: 7.6, vote_count: 120, popularity: 150, genre_ids: [KRIMI], overview: "" }));
const TRENDING = [{ ...movie(5001, "Trend-Komödie", { release_date: ago(4), genre_ids: [KOMOEDIE], vote_count: 400 }), media_type: "movie" }, { id: 77, media_type: "person", name: "Person" }];

export async function runSuggestE2E({ browser, PAGE_URL, ORIGIN, SHOTS, check }) {
  const problems = [];
  const log = []; // {method, path, body, url}
  const list50 = { name: "Watchlist-App: Gesehen-Details", description: JSON.stringify({ friends: ["600"], providers: [8], dislikes: ["m555:35"] }) };
  const json = (route, status, body) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: "block" });
  await context.addInitScript((s) => { if (!localStorage.getItem("watchlist.settings")) localStorage.setItem("watchlist.settings", JSON.stringify(s)); }, SETTINGS);
  await context.route("**/*", async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const method = req.method();
    if (u.origin === ORIGIN) return route.continue();
    if (/fonts\.(googleapis|gstatic)\.com/.test(u.hostname)) return route.abort();
    if (u.hostname === "image.tmdb.org") {
      const hue = [...u.pathname].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
      return route.fulfill({ status: 200, contentType: "image/svg+xml", body: `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="30"><rect width="20" height="30" fill="hsl(${hue} 45% 38%)"/><circle cx="10" cy="11" r="5" fill="hsl(${(hue + 40) % 360} 60% 70%)" opacity=".7"/></svg>` });
    }
    if (u.hostname !== "api.themoviedb.org") { problems.push("Unerwartete Anfrage: " + u.href); return route.abort(); }
    const p = u.pathname;
    const body = JSON.parse(req.postData() || "{}");
    log.push({ method, path: p, body, url: u });
    let m;
    if (p.startsWith("/4/")) {
      if (p === "/4/list/50" && method === "GET") return json(route, 200, { ...list50, public: false, page: 1, total_pages: 1, comments: {}, results: [] });
      if (p === "/4/account/obj_sg/lists") return json(route, 200, { page: 1, total_pages: 1, results: [{ id: 50, name: list50.name }] });
      if (p === "/4/list/50" && method === "PUT") { list50.description = body.description; return json(route, 200, { success: true }); }
      problems.push(`Ungemockt: ${method} ${p}`);
      return json(route, 404, {});
    }
    const q = p.replace(/^\/3/, "");
    if (q === "/account") return json(route, 200, { id: 42 });
    if ((m = q.match(/^\/account\/42\/watchlist\/(movies|tv)$/))) return json(route, 200, { page: 1, total_pages: 1, results: m[1] === "movies" ? [movie(50, "Gemerkt")] : [] });
    if ((m = q.match(/^\/account\/42\/rated\/(movies|tv)$/))) {
      return json(route, 200, { page: 1, total_pages: 1, results: m[1] === "movies" ? SEEN.map((s) => ({ ...movie(s.id, s.title), rating: s.rating })) : [] });
    }
    if ((m = q.match(/^\/genre\/(movie|tv)\/list$/))) {
      if (u.searchParams.get("language") !== "de-DE") problems.push("Genre-Liste ohne language=de-DE");
      return json(route, 200, { genres: GENRES[m[1]] });
    }
    if ((m = q.match(/^\/movie\/(\d+)\/recommendations$/))) {
      const id = Number(m[1]);
      const page = Number(u.searchParams.get("page"));
      const seed = SEEN.find((s) => s.id === id);
      const res = page !== 1 || !seed || seed.rating < 7 ? [] : [...(id === 1 ? SPECIAL : []), ...recsFor(id)];
      return json(route, 200, { page, total_pages: 2, results: res });
    }
    if ((m = q.match(/^\/discover\/(movie|tv)$/))) {
      const page = Number(u.searchParams.get("page"));
      const list = m[1] === "movie" ? DISCOVER_MOVIE : DISCOVER_TV;
      return json(route, 200, { page, total_pages: 9, results: page === 1 ? list : page === 3 ? [movie(3100 + (m[1] === "tv" ? 1 : 0), `Nachgeladen ${m[1]}`, { release_date: "2015-01-01" })] : [] });
    }
    if (q === "/trending/all/week") return json(route, 200, { page: 1, total_pages: 1, results: TRENDING });
    if ((m = q.match(/^\/(movie|tv)\/(\d+)$/))) {
      const s = SEEN.find((x) => x.id === Number(m[2]) && m[1] === "movie");
      return json(route, 200, { id: Number(m[2]), runtime: 100, genres: (s?.genres || []).map((id) => ({ id, name: "x" })), number_of_seasons: 1, episode_run_time: [40], seasons: [],
        "watch/providers": { results: {} }, videos: { results: [] } });
    }
    problems.push(`Ungemockt: ${method} ${q}`);
    return json(route, 404, {});
  });

  const page = await context.newPage();
  page.on("pageerror", (e) => problems.push(`Seitenfehler: ${e.message}`));
  page.on("console", (msg) => {
    if (msg.type() === "error" && !/fonts\.(googleapis|gstatic)\.com/.test(msg.location().url || "")) problems.push(`Konsolenfehler: ${msg.text()}`);
  });
  const puts = () => log.filter((e) => e.method === "PUT" && e.path === "/4/list/50");
  const titles = (grid) => page.locator(`#${grid} .card .card-title`).allTextContents();
  const allTitles = async () => [...await titles("suggest-foryou-grid"), ...await titles("suggest-fresh-grid")];
  const noHScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
  const until = async (fn, ms = 4000) => { const t = Date.now(); while (!fn() && Date.now() - t < ms) await page.waitForTimeout(50); };
  const clearToasts = () => page.evaluate(() => document.querySelectorAll("#toasts .toast").forEach((t) => t.remove()));

  try {
    // ---------- 1. Laden: Profil steht (Laufzeiten mit Genres), dann Vorschläge ----------
    await page.goto(PAGE_URL);
    await page.waitForSelector("#app:not([hidden])");
    await page.click('#tabs [data-view="seen"]');
    await page.waitForFunction(async () => (await import("./js/state.js")).state.seenRuntime.size === 9);
    await page.click('#tabs [data-view="suggest"]');
    await page.waitForSelector("#suggest-foryou-grid .card");
    await page.waitForSelector("#suggest-fresh-grid .card");
    const first = await titles("suggest-foryou-grid");
    check("Vorschläge: „Für dich“ zeigt 24 Titel, „Mehr laden“ sichtbar", first.length === 24 && await page.isVisible("#suggest-load-more"), String(first.length));
    const disc = log.filter((e) => /\/discover\/(movie|tv)$/.test(e.path));
    const dm = disc.find((e) => e.path.endsWith("/movie"))?.url.searchParams;
    const dt = disc.find((e) => e.path.endsWith("/tv"))?.url.searchParams;
    check("Discover: je 2 Seiten, Lieblingsgenre Krimi zuerst, gemiedene Komödie ausgeschlossen, Stimmen und Datum",
      disc.length === 4 && dm.get("with_genres").split("|")[0] === String(KRIMI) && dm.get("vote_count.gte") === "200" && dt.get("vote_count.gte") === "100"
      && dm.get("sort_by") === "popularity.desc" && /^\d{4}-\d{2}-\d{2}$/.test(dm.get("primary_release_date.gte")) && /^\d{4}-\d{2}-\d{2}$/.test(dt.get("first_air_date.gte"))
      && dm.get("language") === "de-DE" && (dm.get("without_genres") || "").split(",").includes(String(KOMOEDIE)), disc.map((e) => e.url.search).join(" "));
    const recCount = log.filter((e) => /\/recommendations$/.test(e.path)).length;
    const total = log.filter((e) => e.method === "GET" && e.path.startsWith("/3/") && /recommendations|discover|trending|genre/.test(e.path)).length;
    check("Anfragen: Empfehlungen für Seeds und Watchlist (Top-Seeds auch Seite 2), insgesamt um 30", recCount >= 7 && total <= 34, `${recCount} / ${total}`);
    const fresh = await titles("suggest-fresh-grid");
    check("„Neu & beliebt für dich“: höchstens 12, nur neue Titel", fresh.length > 0 && fresh.length <= 12 && fresh.every((t) => /^Neue|^Neuer|^Trend/.test(t)), fresh.join("|"));
    const freshReason = await page.locator("#suggest-fresh-grid .card", { hasText: "Neuer Krimi 1" }).locator(".card-reason").textContent();
    check("Grund-Zeile „Neu · passt zu deinem Lieblingsgenre Krimi“", freshReason === "Neu · passt zu deinem Lieblingsgenre Krimi", freshReason);
    check("Grund-Zeile „Weil du … mochtest“ in „Für dich“", /^Weil du Krimi \d mochtest$/.test(await page.locator("#suggest-foryou-grid .card .card-reason").first().textContent()));

    // ---------- 2. Mehr laden: erst aus dem Vorrat, dann mit Nachladen ----------
    await page.click("#suggest-load-more");
    await page.waitForFunction(() => document.querySelectorAll("#suggest-foryou-grid .card").length > 24);
    const second = await titles("suggest-foryou-grid");
    check("„Mehr laden“ hängt Karten an (die ersten bleiben vorn)", second.length === 48 && first.every((t, i) => second[i] === t), String(second.length));
    for (let i = 0; i < 4 && await page.isVisible("#suggest-load-more"); i++) {
      await page.click("#suggest-load-more");
      await page.waitForFunction(() => !document.querySelector("#suggest-load-more").disabled);
    }
    check("Leerer Vorrat: „Mehr laden“ fragt die nächste Discover-Seite an", log.some((e) => e.path.endsWith("/discover/movie") && e.url.searchParams.get("page") === "3"));
    await page.waitForSelector("#suggest-foryou-grid .card-title >> text=Nachgeladen movie");
    const everything = await allTitles();
    check("Filter: wenig Stimmen, alt und unbekannt, schlecht bewertet fehlen; bekannter Klassiker bleibt",
      !["Kaum bekannt", "Alt und unbekannt", "Schlecht bewertet"].some((t) => everything.includes(t)) && everything.includes("Großer Klassiker"), everything.length + " Titel");
    check("Auf einem anderen Gerät abgelehnter Titel fehlt (Beschreibung)", !everything.includes("Anderes Gerät"));
    check("Bekannte Titel (Watchlist, Gesehen) fehlen", !everything.includes("Gemerkt") && !everything.some((t) => /^Krimi \d$|^Komödie \d$/.test(t)));
    await page.evaluate(() => window.scrollTo(0, 0));

    // ---------- 3. Kein Interesse ----------
    const card = page.locator("#suggest-foryou-grid .card").first();
    const name = await card.locator(".card-title").textContent();
    const key = await card.getAttribute("data-key");
    const btn = card.getByRole("button", { name: `Kein Interesse an „${name}“` });
    const geo = await btn.evaluate((b) => {
      const r = b.getBoundingClientRect();
      const p = b.closest(".card-art").querySelector(".card-poster").getBoundingClientRect();
      const hit = document.elementFromPoint(r.right + 3, r.top + r.height / 2);
      return { w: r.width, h: r.height, right: p.right - r.right, top: r.top - p.top, hit: hit === b, icon: !!b.querySelector("svg.icon-eye-off") };
    });
    check("Kein Interesse: runder 36-px-Knopf oben rechts, 44 px Trefferfläche, Icon eye-off", Math.round(geo.w) === 36 && Math.round(geo.h) === 36
      && geo.right < 12 && geo.top < 12 && geo.hit && geo.icon, JSON.stringify(geo));
    const before = puts().length;
    await btn.click();
    await page.waitForFunction((k) => !document.querySelector(`#suggest-foryou-grid .card[data-key="${k}"]`), key);
    const toastText = await page.locator("#toasts .toast-text").last().textContent();
    check("Kein Interesse: Karte weg, Hinweis „… ausgeblendet“", toastText === `„${name}“ ausgeblendet`, toastText);
    await until(() => puts().length > before);
    const desc1 = JSON.parse(list50.description);
    const short = key.replace("movie:", "m");
    check("Kein Interesse: PUT in die Beschreibung der Details-Liste, Freunde, Dienste und älterer Eintrag bleiben",
      puts().length > before && desc1.dislikes.some((d) => d.startsWith(short + ":") || d === short) && desc1.dislikes.includes("m555:35")
      && desc1.friends[0] === "600" && desc1.providers[0] === 8, list50.description);
    await page.locator("#toasts .toast-action", { hasText: "Rückgängig" }).last().click();
    await page.waitForSelector(`#suggest-foryou-grid .card[data-key="${key}"]`);
    await until(() => !JSON.parse(list50.description).dislikes.some((d) => d.startsWith(short + ":") || d === short));
    check("Rückgängig: Karte wieder da, Eintrag aus der Beschreibung entfernt", !JSON.parse(list50.description).dislikes.some((d) => d.startsWith(short + ":") || d === short)
      && (await page.locator("#suggest-foryou-grid .card").first().getAttribute("data-key")) === key, list50.description);

    // ---------- 4. Genres ausblenden per Tastatur ----------
    check("Vor dem Ausblenden ist der Gruselhit dabei", (await allTitles()).includes("Gruselhit"));
    await page.focus("#suggest-more");
    await page.keyboard.press("Enter");
    check("„…“-Menü: Einträge Genres ausblenden, Ausgeblendete Titel zurücksetzen", (await page.$$eval("#suggest-more-menu [role=menuitem]", (els) => els.map((e) => e.textContent))).join("|")
      === "Genres ausblenden …|Ausgeblendete Titel zurücksetzen");
    check("„…“-Menü: Fokus auf „Genres ausblenden …“", await page.evaluate(() => document.activeElement?.id === "suggest-genres"));
    await page.keyboard.press("Enter");
    await page.waitForSelector("#genres-dialog[open] .genre-chip");
    await page.waitForFunction(() => document.activeElement?.classList.contains("genre-chip"));
    const chips = await page.$$eval("#genres-options .genre-chip", (els) => els.map((e) => [e.textContent, e.getAttribute("aria-pressed")]));
    check("Genre-Dialog: Filme und Serien nach Namen zusammengeführt, alphabetisch, Umschalt-Chips mit aria-pressed",
      chips.map((c) => c[0]).join("|") === "Action|Drama|Horror|Komödie|Krimi|Sci-Fi & Fantasy" && chips.every((c) => c[1] === "false"), JSON.stringify(chips));
    for (let i = 0; i < 2; i++) await page.keyboard.press("Tab"); // Action → Drama → Horror
    check("Genre-Dialog: Tab erreicht „Horror“", (await page.evaluate(() => document.activeElement?.textContent)) === "Horror");
    await page.keyboard.press("Space");
    check("Genre-Dialog: Leertaste schaltet um (aria-pressed=true, Icon sichtbar)", await page.evaluate(() => {
      const b = document.activeElement;
      return b.getAttribute("aria-pressed") === "true" && getComputedStyle(b.querySelector("svg")).display !== "none";
    }));
    await page.evaluate(() => document.activeElement.blur());
    await page.waitForTimeout(350); // Einblende-Animation des Dialogs
    await page.screenshot({ path: path.join(SHOTS, "genres-390.png") });
    const putsBefore = puts().length;
    await page.focus("#genres-save");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => !document.querySelector("#genres-dialog").open);
    await until(() => JSON.parse(list50.description).hiddenGenres?.length);
    check("Genre-Dialog: Speichern per Enter schreibt hiddenGenres in die Beschreibung", puts().length > putsBefore && JSON.parse(list50.description).hiddenGenres.join() === String(HORROR), list50.description);
    check("Ausgeblendetes Genre fehlt in den Vorschlägen", !(await allTitles()).includes("Gruselhit"));
    check("Fokus nach dem Dialog wieder auf „…“", await page.evaluate(() => document.activeElement?.id === "suggest-more"));
    check("„…“ zeigt ausgeblendete Genres an", (await page.getAttribute("#suggest-more", "aria-label")) === "Weitere Aktionen, 1 Genre ausgeblendet");
    await page.click("#suggest-more");
    await page.click("#suggest-genres");
    await page.waitForSelector("#genres-dialog[open] .genre-chip");
    check("Genre-Dialog: gespeicherter Stand vorbelegt", (await page.getAttribute("#genres-options .genre-chip >> nth=2", "aria-pressed")) === "true");
    await page.keyboard.press("Escape");
    check("Genre-Dialog: Esc schließt ohne Speichern", !(await page.evaluate(() => document.querySelector("#genres-dialog").open)));

    // ---------- 5. Ausgeblendete Titel zurücksetzen ----------
    const n0 = puts().length;
    await page.locator("#suggest-foryou-grid .dislike-btn").first().click();
    await until(() => puts().length > n0);
    page.once("dialog", (d) => d.accept());
    await page.click("#suggest-more");
    const n1 = puts().length;
    await page.click("#suggest-reset");
    await until(() => puts().length > n1);
    await page.waitForTimeout(100);
    check("Zurücksetzen (mit Rückfrage): keine abgelehnten Titel mehr, Genres bleiben", JSON.parse(list50.description).dislikes.length === 0
      && JSON.parse(list50.description).hiddenGenres.join() === String(HORROR) && (await allTitles()).includes("Anderes Gerät"), list50.description);

    // ---------- 6. 360 px, Versalien, Touch-Ziele; Screenshots ----------
    await clearToasts();
    await page.setViewportSize({ width: 360, height: 740 });
    await page.waitForTimeout(150);
    check("360 px: Vorschläge ohne horizontales Scrollen", await noHScroll());
    const a11y = await page.evaluate(() => {
      const view = document.getElementById("suggest-view");
      const upper = [...view.querySelectorAll("*")].filter((e) => getComputedStyle(e).textTransform === "uppercase" && e.textContent.trim());
      const small = [...view.querySelectorAll("button")].filter((b) => b.offsetParent).map((b) => {
        const r = b.getBoundingClientRect();
        const before = getComputedStyle(b, "::before");
        const extra = before.content !== "none" && before.position === "absolute" ? -parseFloat(before.top) * 2 - 2 : 0; // ::before liegt in der Innenfläche (1 px Rand)
        return { id: b.id || b.className, w: r.width + extra, h: r.height + extra };
      }).filter((s) => s.w < 44 || s.h < 44);
      return { upper: upper.length, small };
    });
    check("360 px: keine Versalien, alle Knöpfe mindestens 44 px", a11y.upper === 0 && a11y.small.length === 0, JSON.stringify(a11y));
    // Screenshots: frisch geladen (24 Titel), „Mehr laden“ in der Mitte, darunter „Neu & beliebt für dich“
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await page.waitForSelector("#app:not([hidden])");
    await page.click('#tabs [data-view="suggest"]');
    await page.waitForSelector("#suggest-fresh-grid .card");
    const settle = async () => {
      await page.evaluate(() => { document.activeElement?.blur(); document.getElementById("suggest-load-more").scrollIntoView({ block: "center" }); });
      await page.waitForFunction(() => !document.querySelector("#suggest-sections .skeleton-logo") && [...document.querySelectorAll("#suggest-sections img")]
        .filter((i) => { const r = i.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; }).every((i) => i.complete));
      await clearToasts();
      await page.waitForTimeout(150);
    };
    await settle();
    await page.screenshot({ path: path.join(SHOTS, "vorschlaege-390.png") });
    await page.setViewportSize({ width: 1280, height: 800 });
    await settle();
    await page.screenshot({ path: path.join(SHOTS, "vorschlaege-1280.png") });
    await page.setViewportSize({ width: 390, height: 844 });

    check("Vorschläge: keine Konsolenfehler, keine ungemockten Anfragen", problems.length === 0, problems.join(" | "));
  } finally {
    await context.close();
  }
}
