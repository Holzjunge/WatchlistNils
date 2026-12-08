// End-to-End-Checks für „Was schaue ich heute?“: Kachel auf Meine Liste, Poster-Szene im Vollbild (Fokus, Esc, Klick
// neben die Bühne), Filter-Chips mit Menü (auch per Tastatur), jeder Filter, „Lädt noch Anbieter …“ mit Nachladen,
// „Noch einer“ ohne Wiederholung bis alle durch sind, Anbieter-Knopf, Poster öffnet die Details, leerer Zustand,
// gemerkte Filter, 360/390/1280 px und Screenshots heute-390/1280.png.
import { checkMenuKeys } from "./e2e-menus.mjs";
import { checkTilePad } from "./e2e-tiles.mjs";
// Wird von tests/e2e.mjs aufgerufen (eigener Browser-Kontext, eigener TMDB-Mock, fester Zufall, kein Netzwerk).
import path from "node:path";

const SETTINGS = { readToken: "READ_TN", accessToken: "acc_tn", sessionId: "sess_tn", accountId: 42, accountObjectId: "obj_tn", detailsListId: 70 };
const prov = (id, name) => ({ provider_id: id, provider_name: name, logo_path: `/p${id}.jpg`, display_priority: id });
const NETFLIX = prov(8, "Netflix");
const PRIME = prov(9, "Amazon Prime Video");
const ZDF = prov(537, "ZDF");
const mv = (id, title, year, vote, overview = "") => ({ id, title, release_date: `${year}-05-01`, poster_path: `/m${id}.jpg`, vote_average: vote, overview });
const MOVIES = [
  mv(501, "Kurzfilm", 2020, 7.0, "Ein kurzer Film für einen ruhigen Abend. ".repeat(8)),
  mv(502, "Langfilm", 2021, 8.0),
  mv(503, "Mittelfilm", 2019, 6.5),
  mv(504, "Spät", 2018, 7.5), // Details kommen verzögert
  mv(505, "Nur leihen", 2017, 6.0),
];
const SHOWS = [
  { id: 601, name: "Serie Eins", first_air_date: "2016-01-01", poster_path: "/t601.jpg", vote_average: 8.4, overview: "Eine Serie." },
  { id: 602, name: "Serie Zwei", first_air_date: "2022-01-01", poster_path: "/t602.jpg", vote_average: 7.0, overview: "" },
];
// Laufzeit (Filme) bzw. Folgenlänge (Serien) und Anbieter (DE). Meine Dienste = Netflix (8).
const DATA = {
  "movie:501": { rt: 95, flatrate: [NETFLIX] },
  "movie:502": { rt: 166, flatrate: [NETFLIX] },
  "movie:503": { rt: 115, flatrate: [PRIME] },
  "movie:504": { rt: 80, flatrate: [NETFLIX] },
  "movie:505": { rt: 95, rent: [PRIME] },
  "tv:601": { rt: 95, flatrate: [NETFLIX], free: [ZDF] },
  "tv:602": { rt: 140, flatrate: [NETFLIX] },
};
const ALL = Object.keys(DATA);
const MINE = ALL.filter((k) => DATA[k].flatrate?.some((p) => p.provider_id === 8));

export async function runTonightE2E({ browser, ORIGIN, PAGE_URL, SHOTS, check }) {
  const problems = [];
  let release;
  const gate = new Promise((r) => { release = r; });
  const json = (route, status, body) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) }).catch(() => {});

  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: "block" });
  await context.addInitScript((s) => {
    if (!localStorage.getItem("watchlist.settings")) localStorage.setItem("watchlist.settings", JSON.stringify(s));
    let a = 12345; // fester Zufall: gleiche Vorschläge, gleiche Screenshots
    Math.random = () => { a = (a * 1103515245 + 12345) % 2147483648; return a / 2147483648; };
  }, SETTINGS);
  await context.route("**/*", async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const method = req.method();
    if (u.origin === ORIGIN) return route.continue();
    if (/fonts\.(googleapis|gstatic)\.com/.test(u.hostname)) return route.abort();
    if (u.hostname === "image.tmdb.org") {
      const fill = u.pathname.includes("/p8") ? "#e50914" : u.pathname.includes("/p") ? "#1d9bf0" : "#5b4a86";
      return route.fulfill({ status: 200, contentType: "image/svg+xml", body: `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="30"><rect width="20" height="30" fill="${fill}"/></svg>` });
    }
    if (u.hostname !== "api.themoviedb.org") { problems.push("Unerwartete Anfrage: " + u.href); return route.abort(); }
    const p = u.pathname;
    let m;
    if (p.startsWith("/4/")) {
      if (p === "/4/list/70" && method === "GET") {
        return json(route, 200, { name: "Watchlist-App: Gesehen-Details", description: JSON.stringify({ friends: [], providers: [8] }), public: false, page: 1, total_pages: 1, comments: {}, results: [] });
      }
      if (p === "/4/account/obj_tn/lists") return json(route, 200, { page: 1, total_pages: 1, results: [{ id: 70, name: "Watchlist-App: Gesehen-Details" }] });
      problems.push(`Ungemockt: ${method} ${p}`);
      return json(route, 404, {});
    }
    const q = p.replace(/^\/3/, "");
    if (q === "/account") return json(route, 200, { id: 42, username: "nils" });
    if ((m = q.match(/^\/account\/42\/watchlist\/(movies|tv)$/))) return json(route, 200, { page: 1, total_pages: 1, results: m[1] === "movies" ? MOVIES : SHOWS });
    if (/^\/account\/42\/rated\/(movies|tv)$/.test(q)) return json(route, 200, { page: 1, total_pages: 1, results: [] });
    if (/^\/watch\/providers\/(movie|tv)$/.test(q)) return json(route, 200, { results: [] });
    if ((m = q.match(/^\/(movie|tv)\/(\d+)$/))) {
      const key = `${m[1]}:${m[2]}`;
      if (key === "movie:504") await gate;
      const d = DATA[key];
      const tv = m[1] === "tv";
      const de = { link: `https://www.justwatch.com/de/x/${m[2]}`, flatrate: d.flatrate, free: d.free, rent: d.rent };
      return json(route, 200, { id: Number(m[2]), overview: "", genres: [], runtime: tv ? undefined : d.rt,
        number_of_seasons: tv ? 2 : undefined, episode_run_time: tv ? [d.rt] : undefined, seasons: [],
        "watch/providers": { results: { DE: de } }, videos: { results: [] } });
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
  const shown = () => page.evaluate(() => document.querySelector("#tonight-result .tonight-card")?.dataset.key || null);
  const status = () => page.textContent("#tonight-status");
  const waitStatus = async (re) => {
    try { await page.waitForFunction((src) => new RegExp(src).test(document.getElementById("tonight-status").textContent), re.source, { timeout: 3000 }); } catch { /* unten geprüft */ }
    return re.test(await status());
  };
  // Zeit und Art: Chip öffnet ein Menü mit Radio-Einträgen; „Nur meine Dienste“ ist ein Umschalt-Chip.
  const setFilter = async (group, value) => { await page.click(`#${group}-btn`); await page.click(`#${group} [data-value="${value}"]`); };
  const mineOn = async () => (await page.getAttribute("#tonight-mine", "aria-pressed")) === "true";
  const setMine = async (on) => { if ((await mineOn()) !== on) await page.click("#tonight-mine"); };
  const checked = (group, value) => page.evaluate(([g, v]) => document.querySelector(`#${g} [data-value="${v}"]`).getAttribute("aria-checked") === "true"
    && [...document.querySelectorAll(`#${g} [role=menuitemradio]`)].filter((b) => b.getAttribute("aria-checked") === "true").length === 1, [group, String(value)]);
  const noHScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
  const fits = (sel) => page.evaluate((s) => [...document.querySelectorAll(s)].filter((n) => n.offsetParent || n.getClientRects().length).every((n) => {
    const r = n.getBoundingClientRect();
    return r.height >= 44 && r.left >= 0 && r.right <= document.documentElement.clientWidth + 0.5;
  }), sel);
  const watchHref = () => page.evaluate(() => { const a = document.getElementById("tonight-watch"); return a.hidden ? null : a.href; });

  try {
    await page.goto(PAGE_URL);
    await page.waitForSelector("#app:not([hidden])");
    await page.waitForSelector("#tonight-btn:not([hidden])");
    check("Heute: Button in der Kopfzeile der Watchlist", await page.evaluate(() =>
      !!document.querySelector("#list-view .list-head #tonight-btn") && document.getElementById("tonight-btn").textContent.includes("Was schaue ich heute?")));
    await page.waitForFunction(() => document.querySelectorAll("#tonight-fan .duo img").length > 0);
    await checkTilePad({ page, check, label: "Heute-Kachel", tile: "#tonight-btn", items: "#tonight-btn > *" });
    check("Heute: Gel-Kachel (ganze Kachel = Button) mit Fächer aus bis zu 3 Duoton-Postern und rundem Play-Knopf", await page.evaluate(() => {
      const b = document.getElementById("tonight-btn");
      const imgs = [...b.querySelectorAll("#tonight-fan .duo img")];
      const play = b.querySelector(".tonight-play").getBoundingClientRect();
      return b.tagName === "BUTTON" && b.classList.contains("has-media") && imgs.length >= 1 && imgs.length <= 3
        && imgs.every((i) => i.src.startsWith("https://image.tmdb.org/t/p/w185/")) && b.querySelector(".tonight-fan").getAttribute("aria-hidden") === "true"
        && !!b.querySelector(".tonight-play svg.icon-play") && Math.round(play.width) === Math.round(play.height) && play.width >= 44
        && b.textContent.trim() === "Was schaue ich heute?";
    }));
    // Meine Dienste aus der Listenbeschreibung abwarten
    await page.waitForFunction(() => document.getElementById("providers-btn").textContent.includes("(1)"));

    // ---------- 1. Öffnen: Standard-Filter, natives Modal, Laden mit Nachladen ----------
    await page.click("#tonight-btn");
    check("Heute: Szene modal offen, Fokus auf „Noch einer“ (mit Würfel-Icon)", await page.evaluate(() => {
      const d = document.getElementById("tonight-dialog");
      const next = document.getElementById("tonight-next");
      return d.open && d.matches(":modal") && document.activeElement?.id === "tonight-next" && next.textContent === "Noch einer" && !!next.querySelector("svg.icon-dice");
    }));
    check("Heute: Standard – Zeit egal, Art alle, „Nur meine Dienste“ an (Dienste gewählt)", await checked("tonight-time", 0) && await checked("tonight-type", "all")
      && await mineOn() && (await page.textContent("#tonight-mine")) === "Nur meine Dienste"
      && (await page.getAttribute("#tonight-time-btn", "aria-label")) === "Zeit: Jede Länge" && (await page.getAttribute("#tonight-type-btn", "aria-label")) === "Art: Filme und Serien"
      && (await page.textContent("#tonight-time-btn")) === "Länge" && (await page.textContent("#tonight-type-btn")) === "Art");
    await checkMenuKeys({ page, check, trigger: "tonight-time-btn", menu: "tonight-time", label: "Heute: Zeit-Menü" });
    check("Heute: Esc im Menü schließt nur das Menü, nicht die Szene", await page.evaluate(() => document.getElementById("tonight-dialog").open));
    check("Heute: Statuszeile aria-live polite", await page.evaluate(() => document.getElementById("tonight-status").getAttribute("aria-live") === "polite"));
    check("Heute: während Anbieter laden – „Vorschlag 1 von 4 · Lädt noch Anbieter …“", await waitStatus(/^Vorschlag 1 von 4 · Lädt noch Anbieter …$/), await status());
    check("Heute: Vorschlag ist ein passender Titel", MINE.includes(await shown()), String(await shown()));
    check("Heute: Zeit-Filter heißen „Jede Länge / bis 1,5 / 2 / 2,5 Std.“, Art „Filme und Serien / Filme / Serien“",
      (await page.$$eval("#tonight-time [role=menuitemradio]", (bs) => bs.map((b) => b.textContent))).join("|") === "Jede Länge|bis 1,5 Std.|bis 2 Std.|bis 2,5 Std."
      && (await page.$$eval("#tonight-type [role=menuitemradio]", (bs) => bs.map((b) => b.textContent))).join("|") === "Filme und Serien|Filme|Serien");

    // Nachgeladene Details anderer Titel: Karte bleibt dieselbe, Fokus bleibt, Statuszeile wird nicht neu gesetzt.
    await page.focus("#tonight-poster");
    const calm = await page.evaluate(async () => {
      const card = document.querySelector("#tonight-result .tonight-card");
      const link = document.activeElement;
      let changes = 0;
      const mo = new MutationObserver((list) => { changes += list.length; });
      mo.observe(document.getElementById("tonight-status"), { childList: true, characterData: true, subtree: true });
      const { hooks } = await import("./js/state.js");
      hooks.detailsLoaded();
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      hooks.detailsLoaded();
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      mo.disconnect();
      return { same: document.querySelector("#tonight-result .tonight-card") === card, focus: document.activeElement === link, changes };
    });
    check("Heute: Nachladen ohne Änderung baut die Karte nicht neu, Fokus und Statuszeile bleiben", calm.same && calm.focus && calm.changes === 0, JSON.stringify(calm));

    await setFilter("tonight-time", 90);
    await setFilter("tonight-type", "movie");
    check("Heute: nur der noch ladende Titel könnte passen → „Lädt noch Anbieter …“ statt leer", await page.evaluate(() =>
      document.getElementById("tonight-result").textContent.includes("Lädt noch Anbieter …")
      && !document.querySelector("#tonight-result .tonight-card") && document.getElementById("tonight-next").disabled
      && document.getElementById("tonight-watch").hidden));
    release();
    await page.waitForSelector('#tonight-result .tonight-card[data-key="movie:504"]', { timeout: 3000 }).catch(() => {});
    check("Heute: nach dem Nachladen erscheint der Titel von selbst", (await shown()) === "movie:504" && await waitStatus(/^Vorschlag 1 von 1$/), `${await shown()} / ${await status()}`);
    check("Heute: Szene mit Duoton-Poster (w780, Button „Details zu …“), Titel, Jahr, Laufzeit und TMDB-Bewertung auf dem Boden", await page.evaluate(() => {
      const c = document.querySelector("#tonight-result .tonight-card");
      const art = c.querySelector("button#tonight-poster");
      const img = art?.querySelector(".duo img");
      const info = c.querySelector(".tonight-info").getBoundingClientRect();
      return c.querySelector(".tonight-name").textContent === "Spät" && c.querySelector(".tonight-facts").textContent === "Film · 2018 · 1 Std. 20 Min."
        && c.querySelector(".tonight-rating").textContent === "★ 7,5 bei TMDB" && art.getAttribute("aria-label") === "Details zu Spät"
        && img?.src.startsWith("https://image.tmdb.org/t/p/w780/") && getComputedStyle(img).filter.includes("grayscale")
        && info.top >= art.getBoundingClientRect().top && !c.querySelector(".tonight-overview, .provider-link");
    }));
    check("Heute: Anbieter-Knopf „Bei Netflix ansehen“ mit Logo verlinkt die Suche beim eigenen Dienst (kodiert, neuer Tab)", await page.evaluate(() => {
      const a = document.getElementById("tonight-watch");
      return !a.hidden && a.getAttribute("href") === "https://www.netflix.com/search?q=Sp%C3%A4t" && a.target === "_blank"
        && a.rel === "noopener noreferrer" && a.getAttribute("aria-label") === "Bei Netflix ansehen"
        && a.querySelector("img.tonight-watch-logo")?.src.includes("/p8.jpg") && a.textContent.trim() === "Ansehen";
    }));
    check("Heute: nur ein Treffer → „Noch einer“ gesperrt", await page.isDisabled("#tonight-next"));

    // ---------- 2. Jeder Filter ----------
    const cases = [
      { time: 120, type: "movie", mine: true, want: ["movie:501", "movie:504"] },
      { time: 150, type: "tv", mine: true, want: ["tv:601", "tv:602"] },
      { time: 120, type: "tv", mine: true, want: ["tv:601"] },
      { time: 0, type: "movie", mine: true, want: ["movie:501", "movie:502", "movie:504"] },
      { time: 0, type: "all", mine: false, want: ALL },
      { time: 120, type: "all", mine: false, want: ["movie:501", "movie:503", "movie:504", "movie:505", "tv:601"] },
      { time: 0, type: "all", mine: true, want: MINE },
    ];
    for (const c of cases) {
      await setFilter("tonight-time", c.time);
      await setFilter("tonight-type", c.type);
      await setMine(c.mine);
      const ok = c.want.includes(await shown()) && await waitStatus(new RegExp(`^(Alle durch – es geht von vorn los\\. · )?Vorschlag \\d+ von ${c.want.length}$`));
      check(`Heute: Filter Zeit ${c.time || "egal"}, ${c.type}, ${c.mine ? "nur meine Dienste" : "alle"} → ${c.want.length} passend`, ok, `${await shown()} / ${await status()}`);
    }
    await setFilter("tonight-type", "tv");
    await setFilter("tonight-time", 120);
    check("Heute: Filter-Chips zeigen die Wahl („Zeit: bis 2 Std.“, „Art: Serien“)", (await page.getAttribute("#tonight-time-btn", "aria-label")) === "Zeit: bis 2 Std."
      && (await page.getAttribute("#tonight-type-btn", "aria-label")) === "Art: Serien" && (await page.textContent("#tonight-type-btn")) === "Serien");
    check("Heute: Serie zeigt die Folgenlänge („Folgen ca. 95 Min.“)", await page.textContent("#tonight-result .tonight-facts") === "Serie · 2016 · Folgen ca. 95 Min.");

    // ---------- 3. „Noch einer“: keine Wiederholung, bis alle durch sind ----------
    await setFilter("tonight-time", 0);
    await setFilter("tonight-type", "all");
    await setMine(false);
    // Gezogene Titel aus den Filterwechseln zählen mit: bis zum Rundenbeginn ziehen, dann eine volle Runde sammeln.
    let resetSeen = false;
    for (let i = 0; i < 20 && !resetSeen; i++) {
      await page.click("#tonight-next");
      resetSeen = (await status()).startsWith("Alle durch");
    }
    check("Heute: nach einer vollen Runde „Alle durch – es geht von vorn los.“", resetSeen, await status());
    const round = [await shown()];
    const rounds = [await status()];
    const links = { [round[0]]: await watchHref() };
    for (let i = 1; i < ALL.length; i++) {
      await page.click("#tonight-next");
      round.push(await shown());
      rounds.push(await status());
      links[await shown()] = await watchHref();
    }
    check("Heute: „Noch einer“ zeigt jeden der 7 Titel genau einmal", new Set(round).size === ALL.length && round.length === ALL.length, round.join());
    check("Heute: Statuszeile zählt „Vorschlag 1 … 7 von 7“", rounds.every((s, i) => s.endsWith(`Vorschlag ${i + 1} von 7`)), rounds.join(" | "));
    await page.click("#tonight-next");
    check("Heute: danach neue Runde, nicht derselbe Titel wie zuletzt", (await status()).startsWith("Alle durch") && (await shown()) !== round[round.length - 1]);
    check("Heute: Anbieter-Knopf fehlt ohne eigenen Dienst (Prime, nur Leihen) und zeigt sonst Netflix", ["movie:503", "movie:505"].every((k) => links[k] === null)
      && Object.entries(links).filter(([k]) => MINE.includes(k)).every(([, h]) => h?.startsWith("https://www.netflix.com/search?q=")), JSON.stringify(links));

    // Titel verschwinden, während „Noch einer“ den Fokus hat → Fokus auf den aktiven Zeit-Filter.
    await page.focus("#tonight-next");
    const lost = await page.evaluate(async () => {
      const { state, hooks } = await import("./js/state.js");
      const saved = state.items;
      state.items = [];
      hooks.watchlistChanged();
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const out = { empty: !!document.querySelector("#tonight-result .empty"), disabled: document.getElementById("tonight-next").disabled,
        focus: document.activeElement?.id === "tonight-time-btn" };
      state.items = saved;
      hooks.watchlistChanged();
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return out;
    });
    check("Heute: kein Treffer mehr beim Nachladen → Fokus von „Noch einer“ auf den Zeit-Chip", lost.empty && lost.disabled && lost.focus, JSON.stringify(lost));

    // ---------- 4. Leerer Zustand ----------
    await setMine(true);
    await setFilter("tonight-type", "tv");
    await setFilter("tonight-time", 90);
    check("Heute: leerer Zustand „Nichts passt – lockere die Filter.“", await page.evaluate(() =>
      document.querySelector("#tonight-result .empty h3")?.textContent === "Nichts passt – lockere die Filter."
      && document.getElementById("tonight-status").textContent === "Nichts passt – lockere die Filter."
      && document.getElementById("tonight-next").disabled && !document.getElementById("tonight-poster")
      && document.getElementById("tonight-watch").hidden));

    // ---------- 5. Gemerkte Filter, Esc, Hintergrund ----------
    check("Heute: Filter in localStorage watchlist.tonight", await page.evaluate(() =>
      localStorage.getItem("watchlist.tonight") === JSON.stringify({ time: 90, type: "tv", onlyMine: true })));
    await page.keyboard.press("Escape");
    check("Heute: Esc schließt den Dialog, Fokus zurück auf den Button", await page.evaluate(() =>
      !document.getElementById("tonight-dialog").open && document.activeElement?.id === "tonight-btn"));
    await page.reload();
    await page.waitForSelector("#tonight-btn:not([hidden])");
    await page.click("#tonight-btn");
    check("Heute: nach Neuladen dieselben Filter", await checked("tonight-time", 90) && await checked("tonight-type", "tv") && await mineOn());
    await page.keyboard.press("Escape");
    // Handy: die Szene füllt den Bildschirm; Desktop: Klick neben die 9:16-Bühne schließt.
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.click("#tonight-btn");
    await page.mouse.click(5, 450);
    check("Heute: Klick neben die Bühne schließt die Szene", !(await page.evaluate(() => document.getElementById("tonight-dialog").open)));
    await page.setViewportSize({ width: 390, height: 844 });

    // ---------- 6. Details ----------
    await page.click("#tonight-btn");
    await setFilter("tonight-type", "movie");
    await setFilter("tonight-time", 0);
    const pickKey = await shown();
    const pickTitle = await page.textContent("#tonight-result .tonight-name");
    await page.click("#tonight-poster");
    await page.waitForFunction(() => document.getElementById("detail").open);
    check("Heute: Tipp aufs Poster schließt die Szene und öffnet die Detailansicht des Titels", await page.evaluate((t) =>
      !document.getElementById("tonight-dialog").open && document.getElementById("detail").open
      && document.getElementById("detail-title").textContent === t, pickTitle), `${pickKey} ${pickTitle}`);
    await page.click("#detail-close");
    check("Heute: nach den Details Fokus auf dem Heute-Button", await page.evaluate(() => document.activeElement?.id === "tonight-btn"));

    // ---------- 7. Layout und Screenshots ----------
    await page.click("#tonight-btn");
    await setFilter("tonight-type", "all");
    await setFilter("tonight-time", 0);
    await setMine(true);
    await page.keyboard.press("Escape");
    for (const width of [360, 390, 1280]) {
      await page.setViewportSize({ width, height: width < 600 ? 800 : 900 });
      const listOk = await noHScroll() && await fits("#tonight-btn") && await fits("#list-more") && await fits("#list-sort");
      await page.click("#tonight-btn");
      await page.waitForSelector("#tonight-result .tonight-card");
      const dialogOk = await noHScroll() && await fits(".tonight-chip") && await fits(".tonight-actions > :not([hidden])")
        && await fits("#tonight-close") && await page.evaluate((w) => {
          const d = document.getElementById("tonight-dialog");
          const stage = d.querySelector(".tonight-stage").getBoundingClientRect();
          const clipped = [...d.querySelectorAll(".tonight-chip, .tonight-actions > *")].some((b) => b.scrollWidth > b.clientWidth + 1);
          const shape = w < 700 ? Math.round(stage.width) === innerWidth && Math.round(stage.height) === innerHeight
            : Math.abs(stage.width / stage.height - 9 / 16) < 0.01 && Math.round(stage.height) === innerHeight;
          const caps = [...d.querySelectorAll("*")].some((n) => getComputedStyle(n).textTransform === "uppercase");
          const inView = [".tonight-name", "#tonight-next", "#tonight-close", "#tonight-status"].every((q) => {
            const r = d.querySelector(q).getBoundingClientRect();
            return r.top >= stage.top && r.bottom <= stage.bottom + 0.5;
          });
          return d.scrollWidth <= d.clientWidth && d.scrollHeight <= d.clientHeight && !clipped && shape && !caps && inView;
        }, width);
      const clip = await page.evaluate(() => [...document.querySelectorAll(".tonight-chip, .tonight-actions > *")]
        .filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => `${b.textContent} ${b.scrollWidth}/${b.clientWidth}`).join(", "));
      check(`Heute: ${width} px Szene (Handy Vollbild, sonst 9:16) ohne Scrollen, ohne Versalien, Knöpfe 44 px und im Bild`, listOk && dialogOk, `Liste ${listOk}, Szene ${dialogOk} ${clip}`);
      if (width === 390 || width === 1280) {
        await page.evaluate(() => document.getAnimations().forEach((a) => a.finish()));
        await page.screenshot({ path: path.join(SHOTS, `heute-${width}.png`) });
      }
      await page.keyboard.press("Escape");
    }

    // Kleines Handy: alles ohne Scrollen sichtbar, „Schließen“ anklickbar.
    await page.setViewportSize({ width: 360, height: 640 });
    await page.click("#tonight-btn");
    await page.waitForSelector("#tonight-result .tonight-card");
    const small = await page.evaluate(() => {
      const d = document.getElementById("tonight-dialog");
      const hitOk = (id) => {
        const b = document.getElementById(id).getBoundingClientRect();
        return document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)?.closest(`#${id}`) != null && b.bottom <= innerHeight;
      };
      return { noScroll: d.scrollHeight <= d.clientHeight, close: hitOk("tonight-close"), next: hitOk("tonight-next"),
        poster: document.getElementById("tonight-poster").getBoundingClientRect().height >= 150 };
    });
    check("Heute: 360×640 – Szene ohne Scrollen, „Schließen“ und „Noch einer“ anklickbar, Poster groß", Object.values(small).every(Boolean), JSON.stringify(small));
    await page.click("#tonight-close");
    check("Heute: „Schließen“ schließt die Szene", !(await page.evaluate(() => document.getElementById("tonight-dialog").open)));

    check("Heute: keine Konsolenfehler, keine ungemockten Anfragen", problems.length === 0, problems.join(" | "));
  } finally {
    release();
    await context.close();
  }
}
