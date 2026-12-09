// End-to-End-Checks für „Bewertungen nachholen“ (v13): Gel-Kachel auf Gesehen (nur offene 6er, ohne bestätigte),
// Szene im Vollbild, Wischen mit echten Pointer-Drags (rechts speichert, links entfernt mit Rückgängig, hoch/runter
// überspringt), Sterne-Leiste (auch per Wischen darüber), Rewatch-Chips mit Zähler, Tipp öffnet die Details,
// Tastatur, Abschluss-Szene, Fokus zurück auf die Kachel, 360/390/1280 px und Screenshots nachholen-*.png.
// Wird von tests/e2e.mjs aufgerufen (eigener Browser-Kontext, eigener TMDB-Mock, kein Netzwerk).
import path from "node:path";
import { checkTilePad } from "./e2e-tiles.mjs";

const SETTINGS = { readToken: "READ_RT", accessToken: "acc_rt", sessionId: "sess_rt", accountId: 42, accountObjectId: "obj_rt", detailsListId: 70 };
const DUNE_TEXT = "Paul Atreides verbündet sich mit den Fremen und sinnt auf Rache an den Verschwörern, die seine Familie "
  + "zerstört haben. Er muss sich zwischen der Liebe seines Lebens und dem Schicksal des bekannten Universums entscheiden.";
// Gesehen: drei 6er (einer schon bestätigt), ein 8er. Offen: Dune (mit Datum, zuerst) und Dark.
const START = () => ({
  rated: {
    movie: [
      { id: 701, title: "Dune: Part Two", release_date: "2024-02-27", poster_path: "/m701.jpg", vote_average: 8.2, overview: DUNE_TEXT, rating: 6 },
      { id: 702, title: "Arrival", release_date: "2016-11-10", poster_path: "/m702.jpg", vote_average: 7.6, overview: "", rating: 6 },
      { id: 703, title: "Heat", release_date: "1995-12-15", poster_path: "/m703.jpg", vote_average: 7.9, overview: "", rating: 8 },
    ],
    tv: [{ id: 801, name: "Dark", first_air_date: "2017-12-01", poster_path: "/t801.jpg", vote_average: 8.4, overview: "Ein Kind verschwindet, und vier Familien suchen nach Antworten.", rating: 6 }],
  },
  comments: { "movie:701": '{"a":"2024-03-10"}', "movie:702": '{"r":1}' },
});

const COLORS = [["#3b2f5c", "#c06c84"], ["#1f4e5f", "#79c2a8"], ["#5c3d2e", "#e0a458"], ["#2b2d42", "#8d99ae"], ["#4a1c40", "#ee6f57"]];
function img(p) {
  let h = 0;
  for (const c of p) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const [a, b] = COLORS[h % COLORS.length];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="450"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="300" height="450" fill="url(#g)"/><circle cx="${80 + (h % 140)}" cy="160" r="70" fill="#fff" opacity=".18"/><rect x="40" y="300" width="${120 + (h % 100)}" height="22" rx="4" fill="#fff" opacity=".12"/></svg>`;
}

export async function runRateE2E({ browser, ORIGIN, PAGE_URL, SHOTS, check }) {
  const problems = [];
  const log = []; // schreibende Anfragen
  let data = START();
  const json = (route, status, body) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) }).catch(() => {});

  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: "block" });
  await context.addInitScript((s) => { if (!localStorage.getItem("watchlist.settings")) localStorage.setItem("watchlist.settings", JSON.stringify(s)); }, SETTINGS);
  await context.route("**/*", async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const method = req.method();
    if (u.origin === ORIGIN) return route.continue();
    if (/fonts\.(googleapis|gstatic)\.com/.test(u.hostname)) return route.abort();
    if (u.hostname === "image.tmdb.org") return route.fulfill({ status: 200, contentType: "image/svg+xml", body: img(u.pathname.replace(/^\/t\/p\/\w+/, "")) });
    if (u.hostname !== "api.themoviedb.org") { problems.push("Unerwartete Anfrage: " + u.href); return route.abort(); }
    const p = u.pathname;
    const body = JSON.parse(req.postData() || "{}");
    if (method !== "GET") log.push({ method, path: p, body });
    let m;
    if (p.startsWith("/4/")) {
      if (p === "/4/list/70" && method === "GET") {
        return json(route, 200, { name: "Watchlist-App: Gesehen-Details", description: JSON.stringify({ friends: [] }), public: false, page: 1, total_pages: 1, comments: { ...data.comments }, results: [] });
      }
      if (p === "/4/list/70/items") {
        const results = (body.items || []).map((it) => {
          const k = `${it.media_type}:${it.media_id}`;
          if (method === "PUT") data.comments[k] = it.comment;
          if (method === "DELETE") delete data.comments[k];
          return { media_type: it.media_type, media_id: it.media_id, success: true };
        });
        return json(route, 200, { success: true, results });
      }
      if (p === "/4/account/obj_rt/lists") return json(route, 200, { page: 1, total_pages: 1, results: [{ id: 70, name: "Watchlist-App: Gesehen-Details" }] });
      problems.push(`Ungemockt: ${method} ${p}`);
      return json(route, 404, {});
    }
    const q = p.replace(/^\/3/, "");
    if (q === "/account") return json(route, 200, { id: 42, username: "nils" });
    if (/^\/account\/42\/watchlist\/(movies|tv)$/.test(q)) return json(route, 200, { page: 1, total_pages: 1, results: [] });
    if ((m = q.match(/^\/account\/42\/rated\/(movies|tv)$/))) return json(route, 200, { page: 1, total_pages: 1, results: data.rated[m[1] === "movies" ? "movie" : "tv"] });
    if ((m = q.match(/^\/(movie|tv)\/(\d+)\/rating$/))) {
      const list = data.rated[m[1]];
      const id = Number(m[2]);
      if (method === "POST") {
        const hit = list.find((x) => x.id === id);
        if (hit) hit.rating = body.value; else list.push({ ...(data.removed?.[`${m[1]}:${id}`] || { id }), rating: body.value });
      }
      if (method === "DELETE") {
        const hit = list.find((x) => x.id === id);
        data.removed = { ...data.removed, [`${m[1]}:${id}`]: hit };
        data.rated[m[1]] = list.filter((x) => x.id !== id);
      }
      return json(route, 200, { success: true, status_code: 1 });
    }
    if (/^\/watch\/providers\/(movie|tv)$/.test(q)) return json(route, 200, { results: [] });
    if ((m = q.match(/^\/tv\/(\d+)\/season\/(\d+)$/))) {
      return json(route, 200, { season_number: Number(m[2]), episodes: Array.from({ length: 8 }, (_, i) => ({ episode_number: i + 1, air_date: "2019-01-01", runtime: 55 })) });
    }
    if (/^\/(movie|tv)\/(\d+)\/recommendations$/.test(q) || q === "/trending/all/week") return json(route, 200, { page: 1, total_pages: 1, results: [] });
    if ((m = q.match(/^\/(movie|tv)\/(\d+)$/))) {
      const tv = m[1] === "tv";
      const id = Number(m[2]);
      return json(route, 200, { id, overview: id === 701 ? DUNE_TEXT : "", genres: [{ id: 18, name: "Drama" }], runtime: tv ? undefined : 166,
        number_of_seasons: tv ? 3 : undefined, episode_run_time: tv ? [55] : undefined,
        seasons: tv ? [1, 2, 3].map((n) => ({ season_number: n, air_date: "2019-01-01", episode_count: 8 })) : undefined,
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

  const since = (n, pred) => log.slice(n).filter(pred);
  const waitFor = async (pred, ms = 3000) => { for (let i = 0; i < ms / 50 && !pred(); i++) await page.waitForTimeout(50); return pred(); };
  const top = () => page.evaluate(() => document.querySelector("#rate-deck .rate-card.is-top:not(.is-gone)")?.dataset.key || null);
  const progress = () => page.textContent("#rate-progress-text");
  const checkedStar = () => page.evaluate(() => [...document.querySelectorAll("#rate-stars [role=radio]")].filter((b) => b.getAttribute("aria-checked") === "true").map((b) => b.dataset.value).join());
  const checkedChip = () => page.evaluate(() => [...document.querySelectorAll("#rate-chips [role=radio]")].filter((b) => b.getAttribute("aria-checked") === "true").map((b) => b.textContent).join());
  const live = () => page.textContent("#rate-live");
  const isRatePost = (type, id) => (e) => e.method === "POST" && e.path === `/3/${type}/${id}/rating`;
  const commentPut = (key) => (e) => e.method === "PUT" && e.path === "/4/list/70/items" && e.body.items?.some((it) => `${it.media_type}:${it.media_id}` === key);
  const settle = () => page.evaluate(() => new Promise((r) => setTimeout(r, 420))); // Flug-Animation
  /** Echter Pointer-Drag auf der obersten Karte (Maus: pointerdown/move/up). */
  async function drag(dx, dy, { from = "card" } = {}) {
    const box = await page.locator(from === "card" ? "#rate-deck .rate-card.is-top" : from).boundingBox();
    const x = box.x + box.width / 2;
    const y = box.y + box.height * (from === "card" ? 0.4 : 0.5);
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(x + (dx * i) / 8, y + (dy * i) / 8);
    await page.mouse.up();
    await settle();
  }
  const openTile = async () => {
    await page.click("#rate-btn");
    await page.waitForSelector("#rate-dialog[open]");
  };
  const reload = async () => {
    await page.reload();
    await page.waitForSelector("#app:not([hidden])");
    await page.click('#tabs [data-view="seen"]');
    await page.waitForFunction(() => document.getElementById("seen-count").textContent !== "");
  };

  try {
    await page.goto(PAGE_URL);
    await page.waitForSelector("#app:not([hidden])");
    await page.click('#tabs [data-view="seen"]');
    await page.waitForSelector("#rate-btn:not([hidden])");
    await page.waitForFunction(() => document.querySelectorAll("#rate-fan .duo img").length === 2);

    // ---------- 1. Kachel ----------
    check("Nachholen: Kachel „2 Titel warten auf deine Bewertung“ (bestätigte 6 und 8er fehlen), unter der Gesehen-Kachel", await page.evaluate(() => {
      const b = document.getElementById("rate-btn");
      const stats = document.getElementById("seen-stats").getBoundingClientRect();
      const imgs = [...b.querySelectorAll("#rate-fan .duo img")];
      return b.tagName === "BUTTON" && b.textContent.trim() === "2 Titel warten auf deine Bewertung" && b.getBoundingClientRect().top >= stats.bottom
        && b.closest("#seen-main") && imgs.every((i) => i.src.startsWith("https://image.tmdb.org/t/p/w185/")) && !!b.querySelector(".tonight-play svg.icon-play")
        && b.getAttribute("aria-haspopup") === "dialog";
    }));
    await checkTilePad({ page, check, label: "Nachholen-Kachel", tile: "#rate-btn", items: "#rate-btn > *" });
    if (process.env.SHOT_DIR) { // Kachel auf Gesehen nur auf Wunsch (wie e2e-new)
      for (const width of [390, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        await page.screenshot({ path: path.join(process.env.SHOT_DIR, `nachholen-kachel-${width}.png`) });
      }
      await page.setViewportSize({ width: 390, height: 844 });
    }

    // ---------- 2. Szene öffnen ----------
    await openTile();
    await page.waitForFunction(() => document.querySelector("#rate-deck .rate-card.is-top .rate-facts")?.textContent.includes("Std."));
    check("Nachholen: Szene modal, Fokus auf „Speichern“, „1 von 2“, Dune (zuletzt gesehen) oben", await page.evaluate(() => {
      const d = document.getElementById("rate-dialog");
      return d.open && d.matches(":modal") && document.activeElement?.id === "rate-save" && document.documentElement.classList.contains("story-lock");
    }) && (await progress()) === "1 von 2" && (await top()) === "movie:701");
    check("Nachholen: Karte mit Duoton-Poster (w780), „Film · 2024 · 2 Std. 46 Min.“, „★ 8,2 bei TMDB“, Beschreibung in 2 Zeilen", await page.evaluate(() => {
      const c = document.querySelector("#rate-deck .rate-card.is-top");
      const img = c.querySelector(".rate-art .duo img");
      const o = c.querySelector(".rate-overview");
      const lh = parseFloat(getComputedStyle(o).lineHeight);
      return c.querySelector(".rate-name").textContent === "Dune: Part Two" && c.querySelector(".rate-facts").textContent === "Film · 2024 · 2 Std. 46 Min."
        && c.querySelector(".rate-tmdb").textContent === "★ 8,2 bei TMDB" && img?.src.startsWith("https://image.tmdb.org/t/p/w780/")
        && c.querySelector(".rate-art").getAttribute("aria-label") === "Details zu Dune: Part Two"
        && o.getBoundingClientRect().height <= lh * 2 + 1 && o.scrollHeight > o.clientHeight;
    }));
    check("Nachholen: nächste Karte liegt schon darunter (inert, aria-hidden)", await page.evaluate(() => {
      const b = document.querySelector("#rate-deck .rate-card.is-back");
      return b?.dataset.key === "tv:801" && b.inert && b.getAttribute("aria-hidden") === "true";
    }));
    check("Nachholen: Sterne-Leiste als Radio-Gruppe 1–10, Vorauswahl 6, große 6 auf der Karte; Chips 1× bis 5×+, Vorauswahl 1×", await page.evaluate(() => {
      const g = document.getElementById("rate-stars");
      const radios = [...g.querySelectorAll("[role=radio]")];
      const chips = [...document.querySelectorAll("#rate-chips [role=radio]")].map((b) => b.textContent).join("|");
      return g.getAttribute("role") === "radiogroup" && radios.length === 10 && radios.every((r) => r.getBoundingClientRect().height >= 44)
        && document.querySelector(".rate-card.is-top .rate-big-num").textContent === "6" && chips === "1×|2×|3×|4×|5×+"
        && document.getElementById("rate-chips").getAttribute("role") === "radiogroup";
    }) && (await checkedStar()) === "6" && (await checkedChip()) === "1×");

    // Wischen über die Sterne-Leiste wählt, ohne die Karte zu bewegen
    const bar = await page.locator("#rate-stars").boundingBox();
    await page.mouse.move(bar.x + bar.width * 0.15, bar.y + bar.height / 2);
    await page.mouse.down();
    for (let i = 1; i <= 6; i++) await page.mouse.move(bar.x + bar.width * (0.15 + (0.7 * i) / 6), bar.y + bar.height / 2);
    await page.mouse.up();
    check("Nachholen: Wischen über die Sterne-Leiste wählt 9, kein Swipe der Karte", (await checkedStar()) === "9" && (await top()) === "movie:701"
      && (await page.textContent(".rate-card.is-top .rate-big-num")) === "9");

    // Zu kurzer Drag: Karte springt zurück
    let n0 = log.length;
    await drag(60, 10);
    check("Nachholen: Drag unter 90 px löst nichts aus", (await top()) === "movie:701" && log.length === n0
      && await page.evaluate(() => document.querySelector(".rate-card.is-top").style.transform === ""));

    // Chips: 5×+ blendet den Zähler ein (5–99), dann 3×
    await page.click('#rate-chips [data-value="5"]');
    check("Nachholen: „5×+“ zeigt den Zähler −/+ mit 5×", await page.isVisible("#rate-stepper") && (await page.textContent("#rate-count-value")) === "5×"
      && await page.isDisabled("#rate-minus") && (await checkedChip()) === "5×+");
    await page.click("#rate-plus");
    await page.click("#rate-plus");
    check("Nachholen: „+“ zählt hoch (7×)", (await page.textContent("#rate-count-value")) === "7×");
    await page.click('#rate-chips [data-value="3"]');
    check("Nachholen: „3×“ gewählt, Zähler wieder aus", (await checkedChip()) === "3×" && !(await page.isVisible("#rate-stepper")));

    // Tipp aufs Poster: Details öffnen sich über der Szene
    await page.locator("#rate-deck .rate-card.is-top .rate-art").click({ position: { x: 120, y: 120 } });
    await page.waitForSelector("#detail[open]");
    check("Nachholen: Tipp auf die Karte öffnet die Details (Szene bleibt offen)", (await page.textContent("#detail-title")) === "Dune: Part Two"
      && await page.evaluate(() => document.getElementById("rate-dialog").open));
    await page.click("#detail-close");

    // ---------- 3. Rechts mit 9 Sternen und 3× ----------
    n0 = log.length;
    await drag(170, 20);
    await waitFor(() => since(n0, commentPut("movie:701")).length === 1);
    const post = since(n0, isRatePost("movie", 701));
    const put = since(n0, commentPut("movie:701"))[0];
    check("Nachholen: Rechts-Swipe speichert 9 Sterne (POST rating) und „3×“ im Kommentar mit r:1", post.length === 1 && post[0].body.value === 9
      && put?.body.items[0].comment === '{"n":3,"a":"2024-03-10","r":1}', JSON.stringify(put?.body));
    check("Nachholen: danach Dark oben, „2 von 2“, Vorauswahl wieder 6 und 1×, Ansage „Gespeichert: 9 Sterne“", (await top()) === "tv:801"
      && (await progress()) === "2 von 2" && (await checkedStar()) === "6" && (await checkedChip()) === "1×" && (await live()) === "Gespeichert: 9 Sterne");
    check("Nachholen: Dark mit „Serie · 2017 · 3 Staffeln“", await page.waitForFunction(() =>
      document.querySelector(".rate-card.is-top .rate-facts")?.textContent === "Serie · 2017 · 3 Staffeln", null, { timeout: 3000 }).then(() => true, () => false));

    // ---------- 4. Rechts mit 6: nur bestätigen ----------
    n0 = log.length;
    await drag(160, -10);
    await waitFor(() => since(n0, commentPut("tv:801")).length === 1);
    check("Nachholen: Rechts mit 6 → kein POST rating, Kommentar {\"r\":1}", since(n0, isRatePost("tv", 801)).length === 0
      && since(n0, commentPut("tv:801"))[0]?.body.items[0].comment === '{"r":1}');
    await page.waitForSelector("#rate-end:not([hidden])");
    await page.waitForFunction(() => document.querySelectorAll("#rate-end-fan .duo img").length === 2);
    check("Nachholen: Abschluss-Szene „2 Titel neu bewertet“, „Dein Schnitt jetzt: 7,3“, Fokus auf „Fertig“", await page.evaluate(() =>
      document.getElementById("rate-end-figure").textContent === "2" && document.querySelector(".rate-end-label").textContent === "Titel neu bewertet"
      && document.getElementById("rate-end-avg").textContent === "Dein Schnitt jetzt: 7,3" && document.getElementById("rate-end-more").hidden
      && document.activeElement?.id === "rate-done" && document.getElementById("rate-controls").hidden && document.getElementById("rate-end").classList.contains("gel-plum")));
    await page.evaluate(() => document.getAnimations().forEach((a) => a.finish()));
    await page.screenshot({ path: path.join(SHOTS, "nachholen-ende-390.png") });
    await page.click("#rate-done");
    await page.waitForFunction(() => !document.documentElement.classList.contains("story-lock"));
    check("Nachholen: „Fertig“ schließt; keine offenen Titel → Kachel weg, Fokus auf der Überschrift", await page.evaluate(() =>
      !document.getElementById("rate-dialog").open && document.getElementById("rate-btn").hidden && document.activeElement?.id === "seen-heading"
      && !document.documentElement.classList.contains("story-lock")), await page.evaluate(() => JSON.stringify({ open: document.getElementById("rate-dialog").open,
      hidden: document.getElementById("rate-btn").hidden, active: document.activeElement?.id || document.activeElement?.tagName, lock: document.documentElement.className })));
    await reload();
    check("Nachholen: nach dem Neuladen keine Kachel (beide bewertet bzw. bestätigt)", await page.evaluate(() => document.getElementById("rate-btn").hidden)
      && await page.locator('#seen-grid .card[data-key="tv:801"]').count() === 1);

    // ---------- 5. Links: entfernen mit Rückgängig ----------
    data = START();
    await reload();
    await page.waitForSelector("#rate-btn:not([hidden])");
    await openTile();
    n0 = log.length;
    await drag(-170, 0);
    await waitFor(() => since(n0, (e) => e.method === "DELETE" && e.path === "/3/movie/701/rating").length === 1);
    const undo = page.locator("#rate-dialog .toast.has-action", { has: page.locator(".toast-text", { hasText: "„Dune: Part Two“ aus Gesehen entfernt" }) });
    check("Nachholen: Links-Swipe entfernt (DELETE rating), Hinweis mit Rückgängig im Dialog sichtbar, Dark oben",
      await undo.isVisible() && (await top()) === "tv:801" && (await live()) === "Entfernt: Dune: Part Two" && (await progress()) === "2 von 2"
      && await page.evaluate(() => !document.querySelector('#seen-grid .card[data-key="movie:701"]')));
    n0 = log.length;
    await undo.locator(".toast-action").click();
    await page.waitForFunction(() => document.querySelector("#rate-deck .rate-card.is-top")?.dataset.key === "movie:701", null, { timeout: 3000 }).catch(() => {});
    check("Nachholen: Rückgängig stellt Bewertung und Kommentar wieder her und legt Dune wieder oben auf", since(n0, isRatePost("movie", 701))[0]?.body.value === 6
      && (await top()) === "movie:701" && (await progress()) === "1 von 2" && data.comments["movie:701"] === '{"a":"2024-03-10"}'
      && await page.evaluate(() => !!document.querySelector('#seen-grid .card[data-key="movie:701"]')));

    // ---------- 6. Tastatur ----------
    await page.focus("#rate-save");
    await page.keyboard.press("8");
    const eight = (await checkedStar()) === "8" && (await page.textContent(".rate-card.is-top .rate-big-num")) === "8";
    await page.keyboard.press("0");
    const ten = (await checkedStar()) === "10";
    await page.focus('#rate-stars [aria-checked="true"]');
    await page.keyboard.press("ArrowLeft");
    const arrowInGroup = (await checkedStar()) === "9" && (await top()) === "movie:701";
    check("Nachholen: Tasten 8 und 0 setzen die Sterne; Pfeile in der Leiste ändern nur die Sterne", eight && ten && arrowInGroup);
    await page.focus("#rate-save");
    n0 = log.length;
    await page.keyboard.press("ArrowDown");
    await settle();
    check("Nachholen: Pfeil runter überspringt (nichts gespeichert), Dark oben", (await top()) === "tv:801" && log.length === n0 && (await live()) === "Übersprungen: Dune: Part Two");

    // ---------- 7. Hoch: überspringen → Abschluss ----------
    await drag(10, -200);
    await page.waitForSelector("#rate-end:not([hidden])");
    check("Nachholen: Hoch-Swipe überspringt; nur Übersprungene übrig → Abschluss „0 Titel neu bewertet · 2 übersprungen“", await page.evaluate(() =>
      document.getElementById("rate-end-figure").textContent === "0" && document.getElementById("rate-end-more").textContent === "2 übersprungen")
      && log.length === n0);
    await page.keyboard.press("Enter"); // Fokus steht auf „Fertig“
    await page.waitForFunction(() => !document.documentElement.classList.contains("story-lock"));
    check("Nachholen: Fertig per Tastatur, Fokus zurück auf die Kachel (Titel bleiben offen)", await page.evaluate(() =>
      !document.getElementById("rate-dialog").open && document.activeElement?.id === "rate-btn"
      && document.getElementById("rate-btn").textContent.trim() === "2 Titel warten auf deine Bewertung"));

    // Nur per Tastatur: öffnen, → speichert die 6, Esc schließt
    await page.keyboard.press("Enter");
    await page.waitForSelector("#rate-dialog[open]");
    n0 = log.length;
    await page.keyboard.press("ArrowRight");
    await waitFor(() => since(n0, commentPut("movie:701")).length === 1);
    check("Nachholen: → speichert per Tastatur (6 bestätigt, ohne POST rating)", since(n0, isRatePost("movie", 701)).length === 0
      && since(n0, commentPut("movie:701"))[0]?.body.items[0].comment === '{"a":"2024-03-10","r":1}' && (await top()) === "tv:801");
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.documentElement.classList.contains("story-lock"));
    check("Nachholen: Esc schließt, Fokus auf der Kachel, jetzt „1 Titel wartet auf deine Bewertung“", await page.evaluate(() =>
      !document.getElementById("rate-dialog").open && document.activeElement?.id === "rate-btn"
      && document.getElementById("rate-btn").textContent.trim() === "1 Titel wartet auf deine Bewertung"));

    // ---------- 8. Layout und Screenshots ----------
    data = START();
    await reload();
    await page.waitForSelector("#rate-btn:not([hidden])");
    for (const [width, height] of [[360, 640], [390, 844], [1280, 900]]) {
      await page.setViewportSize({ width, height });
      const pageOk = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
      await openTile();
      await page.waitForFunction(() => document.querySelector(".rate-card.is-top .rate-facts")?.textContent.includes("Std."));
      if (width !== 360) await page.click('#rate-stars [data-value="8"]');
      const r = await page.evaluate((w) => {
        const d = document.getElementById("rate-dialog");
        const stage = d.querySelector(".rate-stage").getBoundingClientRect();
        const caps = [...d.querySelectorAll("*")].some((n) => getComputedStyle(n).textTransform === "uppercase");
        const small = [...d.querySelectorAll("#rate-close, #rate-chips button, .rate-actions button")].filter((b) => b.getClientRects().length)
          .filter((b) => { const x = b.getBoundingClientRect(); return !(x.height >= 44 && x.width >= 44 && x.left >= stage.left - 0.5 && x.right <= stage.right + 0.5); })
          .map((b) => { const x = b.getBoundingClientRect(); return `${b.id || b.textContent} ${Math.round(x.width)}×${Math.round(x.height)} @${Math.round(x.left)}`; });
        const targets = small.length ? small.join(", ") : true;
        const inView = ["#rate-close", "#rate-progress-text", ".rate-card.is-top .rate-name", ".rate-card.is-top .rate-tmdb", "#rate-stars", "#rate-chips", "#rate-save", "#rate-remove", "#rate-skip"]
          .every((q) => { const x = d.querySelector(q).getBoundingClientRect(); return x.top >= stage.top - 0.5 && x.bottom <= stage.bottom + 0.5 && x.height > 0; });
        const shape = w < 700 ? Math.round(stage.width) === innerWidth && Math.round(stage.height) === innerHeight
          : Math.abs(stage.width / stage.height - 9 / 16) < 0.01;
        const poster = document.querySelector(".rate-card.is-top").getBoundingClientRect().height;
        return { noScroll: d.scrollWidth <= d.clientWidth && d.scrollHeight <= d.clientHeight && document.documentElement.scrollWidth <= innerWidth,
          caps: !caps, targets, inView, shape, poster: poster >= 200 };
      }, width);
      check(`Nachholen: ${width} px ohne seitliches Scrollen, ohne Versalien, Ziele ≥ 44 px, alles im Bild`, pageOk && Object.values(r).every((v) => v === true), JSON.stringify(r));
      if (width !== 360) {
        await page.evaluate(() => document.getAnimations().forEach((a) => a.finish()));
        await page.screenshot({ path: path.join(SHOTS, `nachholen-${width}.png`) });
      }
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => !document.documentElement.classList.contains("story-lock"));
    }

    // ---------- 9. Ohne offene Titel keine Kachel ----------
    data = START();
    for (const x of data.rated.movie) x.rating = 7;
    data.rated.tv[0].rating = 6;
    data.comments["tv:801"] = '{"n":2,"r":1}';
    await reload();
    check("Nachholen: ohne offene Titel keine Kachel", await page.evaluate(() => document.getElementById("rate-btn").hidden));

    check("Nachholen: keine Konsolenfehler, keine ungemockten Anfragen", problems.length === 0, problems.join(" | "));
  } finally {
    await context.close();
  }
}
