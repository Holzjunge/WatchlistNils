// Testaufbau für tests/e2e-rate.mjs („Bewertungen nachholen“): TMDB-Mock (Gesehen, Kommentare der Details-Liste,
// Watchlist mit absichtlichem Fehler), Seite mit Fehler-Sammler, Helfer (echte Pointer-Drags, Auswahl lesen) und der
// Block zur Wisch-Hilfe (Screenshot nachholen-hilfe-390.png, zweites Öffnen, reduced-motion).
import path from "node:path";

const SETTINGS = { readToken: "READ_RT", accessToken: "acc_rt", sessionId: "sess_rt", accountId: 42, accountObjectId: "obj_rt", detailsListId: 70 };
const DUNE_TEXT = "Paul Atreides verbündet sich mit den Fremen und sinnt auf Rache an den Verschwörern, die seine Familie "
  + "zerstört haben. Er muss sich zwischen der Liebe seines Lebens und dem Schicksal des bekannten Universums entscheiden.";
// Gesehen: drei 6er (einer schon bestätigt), ein 8er. Offen: Dune (mit Datum, zuerst, TMDB 8,2) und Dark (TMDB 6,2).
const START = () => ({
  rated: {
    movie: [
      { id: 701, title: "Dune: Part Two", release_date: "2024-02-27", poster_path: "/m701.jpg", vote_average: 8.2, overview: DUNE_TEXT, rating: 6 },
      { id: 702, title: "Arrival", release_date: "2016-11-10", poster_path: "/m702.jpg", vote_average: 7.6, overview: "", rating: 6 },
      { id: 703, title: "Heat", release_date: "1995-12-15", poster_path: "/m703.jpg", vote_average: 7.9, overview: "", rating: 8 },
    ],
    tv: [{ id: 801, name: "Dark", first_air_date: "2017-12-01", poster_path: "/t801.jpg", vote_average: 6.2, overview: "Ein Kind verschwindet, und vier Familien suchen nach Antworten.", rating: 6 }],
  },
  comments: { "movie:701": '{"a":"2024-03-10"}', "movie:702": '{"r":1}' },
  watch: { movie: [], tv: [] },
  failWatch: 0, // so viele Watchlist-POSTs scheitern (500)
});

const COLORS = [["#3b2f5c", "#c06c84"], ["#1f4e5f", "#79c2a8"], ["#5c3d2e", "#e0a458"], ["#2b2d42", "#8d99ae"], ["#4a1c40", "#ee6f57"]];
function img(p) {
  let h = 0;
  for (const c of p) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const [a, b] = COLORS[h % COLORS.length];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="450"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="300" height="450" fill="url(#g)"/><circle cx="${80 + (h % 140)}" cy="160" r="70" fill="#fff" opacity=".18"/><rect x="40" y="300" width="${120 + (h % 100)}" height="22" rx="4" fill="#fff" opacity=".12"/></svg>`;
}

/** Kontext, Mock und Seite; data ist der Zustand des Mocks (reset() setzt ihn auf START zurück). */
export async function rateKit({ browser, ORIGIN }) {
  const problems = [];
  const log = []; // schreibende Anfragen
  const data = START();
  const reset = () => { for (const k of Object.keys(data)) delete data[k]; Object.assign(data, START()); };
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
    if ((m = q.match(/^\/account\/42\/watchlist\/(movies|tv)$/))) return json(route, 200, { page: 1, total_pages: 1, results: data.watch[m[1] === "movies" ? "movie" : "tv"] });
    if (q === "/account/42/watchlist" && method === "POST") {
      if (data.failWatch > 0) { data.failWatch--; return json(route, 500, { status_message: "Serverfehler" }); }
      const list = data.watch[body.media_type];
      const all = [...data.rated.movie, ...data.rated.tv, ...Object.values(data.removed || {})];
      const hit = all.find((x) => x?.id === body.media_id);
      data.watch[body.media_type] = list.filter((x) => x.id !== body.media_id).concat(body.watchlist && hit ? [hit] : []);
      return json(route, 200, { success: true, status_code: 1 });
    }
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
    if (/^\/genre\/(movie|tv)\/list$/.test(q)) return json(route, 200, { genres: [] }); // Vorschläge: Genre-Listen
    if (/^\/(movie|tv)\/(\d+)\/recommendations$/.test(q) || q === "/trending/all/week" || /^\/discover\/(movie|tv)$/.test(q)) return json(route, 200, { page: 1, total_pages: 1, results: [] });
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
  let console500 = 0; // absichtlich gescheiterter Watchlist-POST (im Test gezählt)
  page.on("console", (msg) => {
    if (msg.type() !== "error" || /fonts\.(googleapis|gstatic)\.com/.test(msg.location()?.url || "")) return;
    if (/status of 500/.test(msg.text()) && /\/3\/account\/42\/watchlist/.test(msg.location()?.url || "")) { console500++; return; }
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
  const isWatchPost = (id, on) => (e) => e.method === "POST" && e.path === "/3/account/42/watchlist" && e.body.media_id === id && e.body.watchlist === on;
  const undoLabel = () => page.getAttribute("#rate-undo", "aria-label");
  const undoOff = () => page.isDisabled("#rate-undo");
  const topIs = (key) => page.waitForFunction((k) => document.querySelector("#rate-deck .rate-card.is-top:not(.is-gone)")?.dataset.key === k, key, { timeout: 3000 }).then(() => true, () => false);
  const toastWith = (text) => page.locator("#rate-dialog .toast.has-action", { has: page.locator(".toast-text", { hasText: text }) });
  /** Echter Pointer-Drag auf der obersten Karte (Maus: pointerdown/move/up). */
  let held = null; // laufender Drag (release: false), dragTo setzt ihn fort
  async function drag(dx, dy, { from = "card", release = true } = {}) {
    const box = await page.locator(from === "card" ? "#rate-deck .rate-card.is-top" : from).boundingBox();
    const x = box.x + box.width / 2;
    const y = box.y + box.height * (from === "card" ? 0.4 : 0.5);
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(x + (dx * i) / 8, y + (dy * i) / 8);
    if (!release) { held = { x, y }; return; }
    await page.mouse.up();
    await settle();
  }
  async function dragTo(dx, dy) {
    for (let i = 1; i <= 4; i++) await page.mouse.move(held.x + (dx * i) / 4, held.y + (dy * i) / 4);
    held = null;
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
  return {
    context, page, problems, log, data, reset, console500: () => console500, since, waitFor, top, progress, checkedStar, checkedChip,
    live, isRatePost, commentPut, settle, isWatchPost, undoLabel, undoOff, topIs, toastWith, drag, dragTo, openTile, reload,
  };
}

/** Wisch-Hilfe: nach Löschen des Merkers wieder da (Screenshot mitten in der Linksbewegung), nur einmal, reduced-motion nur Text. */
export async function checkRateHint({ page, top, openTile, reload }, { SHOTS, check }) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => localStorage.removeItem("watchlist.rateHint"));
  await reload();
  await page.waitForSelector("#rate-btn:not([hidden])");
  await openTile();
  await page.waitForFunction(() => document.querySelector(".rate-card.is-top .rate-facts")?.textContent.includes("Std."));
  await page.waitForFunction(() => document.querySelectorAll(".rate-card.is-top .duo img").length && [...document.querySelectorAll(".rate-card.is-top .duo img")].every((i) => i.complete));
  await page.evaluate(() => { // Mitte der Linksbewegung: Stempel „Nochmal schauen“ voll sichtbar
    for (const a of document.querySelector(".rate-card.is-top").getAnimations({ subtree: true })) {
      if (a instanceof CSSAnimation) { a.finish(); continue; }
      a.pause();
      a.currentTime = 600 + 0.2 * 2600;
    }
    for (const a of document.querySelectorAll(".rate-card.is-back")) a.getAnimations().forEach((x) => x.finish());
  });
  check("Nachholen: Wisch-Hilfe nach Löschen des Merkers wieder da (Karte links, Stempel „Nochmal schauen“ sichtbar)", await page.evaluate(() => {
    const st = document.querySelector('.rate-card.is-top .rate-stamp[data-dir="left"]');
    return !document.getElementById("rate-hint").hidden && Number(getComputedStyle(st).opacity) > 0.9
      && new DOMMatrixReadOnly(getComputedStyle(document.querySelector(".rate-card.is-top")).transform).m41 < -60;
  }));
  await page.screenshot({ path: path.join(SHOTS, "nachholen-hilfe-390.png") });
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.documentElement.classList.contains("story-lock"));
  await openTile();
  check("Nachholen: beim zweiten Öffnen keine Wisch-Hilfe", await page.isHidden("#rate-hint")
    && await page.evaluate(() => !document.querySelector(".rate-card.is-top").getAnimations().some((a) => !(a instanceof CSSAnimation))));
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.documentElement.classList.contains("story-lock"));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.evaluate(() => localStorage.removeItem("watchlist.rateHint"));
  await reload();
  await page.waitForSelector("#rate-btn:not([hidden])");
  await openTile();
  await page.waitForTimeout(700);
  check("Nachholen: reduced-motion: nur der Hinweistext (ohne Bewegung), weg nach der ersten Aktion", await page.evaluate(() =>
    document.getElementById("rate-hint").textContent === "Rechts wischen: speichern. Links: nochmal schauen. Hoch oder runter: überspringen."
    && !document.getElementById("rate-hint").hidden && document.querySelector(".rate-card.is-top").getAnimations({ subtree: true }).length === 0));
  await page.keyboard.press("ArrowDown");
  check("Nachholen: reduced-motion: Hinweis nach Überspringen weg", await page.isHidden("#rate-hint") && (await top()) === "tv:801");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.documentElement.classList.contains("story-lock"));
  await page.emulateMedia({ reducedMotion: null });
}
