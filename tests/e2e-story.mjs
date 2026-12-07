// End-to-End-Checks für die Story im Vollbild (js/views/story.js): Öffnen über „Rückblick ansehen“, Segmente je Szene,
// Tippen rechts/links, Pfeiltasten, Leertaste, Auto-Weiter, Halten pausiert, Wischen nach unten und Esc schließen
// (Fokus zurück), Vorfilm, Hochzählen, reduced-motion, Live-Region, Tab im Hintergrund, 360 px, Desktop-Bühne, Screenshots.
// Läuft auf der Seite von tests/e2e-insights.mjs (deren Mock-Daten; Statistik offen, Jahr 2026, 360 px).
// Zeiten: window.__storyTiming = { scene, leader } (nur für Tests) bzw. --story-ms auf dem Dialog.
import path from "node:path";

// 2026 laut Mock-Rechnung in tests/e2e-insights.mjs: zwölf Szenen, Genre je Art statt Gesamt-Genre (v10),
// Lieblingsfilm Oppenheimer (Rewatch: Oppenheimer 2×, Schuh des Manitu 3×)
const ORDER_2026 = ["intro", "hours", "genreMovie", "genreTv", "movie", "show", "month", "actor", "decade", "country", "rewatch", "ticket"];
const N = ORDER_2026.length;
const HOURS_SAY = "53 Stunden geschaut, davon 16 Std. Filme und 37 Std. Serien";

// Zusätzliche Ansichten (Vorfilm, Desktop) nur zur Durchsicht: STORY_REVIEW_DIR=/pfad node tests/e2e.mjs
const REVIEW = process.env.STORY_REVIEW_DIR;

export async function runStoryE2E({ page, check, SHOTS }) {
  const review = async (name) => { if (REVIEW) await page.screenshot({ path: path.join(REVIEW, name) }); };
  const state = () => page.evaluate(() => {
    const d = document.querySelector("dialog.story");
    if (!d) return null;
    const cur = d.querySelector(".story-scenes > .is-current");
    return {
      open: d.open, label: d.getAttribute("aria-label"), scene: cur?.dataset.scene, live: d.querySelector("[aria-live]")?.textContent,
      bars: d.querySelectorAll(".story-bar").length, scenes: [...d.querySelectorAll(".story-scenes > .scene")].map((s) => s.dataset.scene),
      paused: d.classList.contains("is-paused"), holding: d.classList.contains("is-holding"), pauseLabel: d.querySelector(".story-pause")?.getAttribute("aria-label"),
      leader: !!d.querySelector(".story-leader"), figure: cur?.querySelector("[data-count]")?.textContent, focusIn: d.contains(document.activeElement),
    };
  });
  const scene = async () => (await state())?.scene;
  const waitScene = (name, timeout = 4000) => page.waitForFunction((n) => document.querySelector(".story-scenes > .is-current")?.dataset.scene === n, name, { timeout });
  const open = async (timing = { scene: 60000, leader: 0 }) => {
    await page.evaluate((t) => { window.__storyTiming = t; }, timing);
    await page.click(".recap-play");
    await page.waitForSelector("dialog.story[open]");
  };
  const closeEsc = async () => { await page.keyboard.press("Escape"); await page.waitForSelector("dialog.story", { state: "detached" }); };
  const stage = () => page.evaluate(() => { const r = document.querySelector(".story-scenes").getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
  const tap = async (fx, fy = 0.55) => { const r = await stage(); await page.mouse.click(r.x + r.w * fx, r.y + r.h * fy); };
  const imgsReady = () => page.waitForFunction(() => [...document.querySelectorAll(".story .is-current img")].every((i) => i.complete), null, { timeout: 5000 });
  const go = async (name) => { for (let i = 0; i < 16 && (await scene()) !== name; i++) await page.keyboard.press("ArrowRight"); };
  const home = async () => { for (let i = 0; i < 16 && (await scene()) !== "intro"; i++) await page.keyboard.press("ArrowLeft"); };

  // ---------- 1. Öffnen, Aufbau, Live-Region ----------
  await page.setViewportSize({ width: 390, height: 844 });
  await open();
  let s = await state();
  check("Story: „Rückblick ansehen“ öffnet den Dialog „Jahresrückblick“, Fokus im Dialog", s.open && s.label === "Jahresrückblick" && s.focusIn, JSON.stringify(s));
  check(`Story: Szenen in STORY_ORDER, ein Segment je Szene (2026: ${N})`, s.scenes.join() === ORDER_2026.join() && s.bars === N, `${s.scenes.join()} / ${s.bars}`);
  check("Story: Body gesperrt (kein Scrollen dahinter)", await page.evaluate(() => getComputedStyle(document.body).overflow === "hidden"));
  check("Story: Pause und Schließen je 44 px mit Beschriftung und Icon", await page.evaluate(() => [".story-pause", ".story-close"].every((q) => {
    const b = document.querySelector(q); const r = b.getBoundingClientRect();
    return r.width >= 44 && r.height >= 44 && b.getAttribute("aria-label") && b.querySelector("svg path");
  })));
  check("Story: Eintrittskarte hat den Button „Als Bild teilen“ (Details: tests/e2e-storyShare.mjs)", await page.evaluate(() =>
    document.querySelectorAll(".story .ticket-share").length === 1 && document.querySelector(".story .scene-ticket .ticket-share")?.textContent === "Als Bild teilen"));
  await page.waitForFunction((n) => (document.querySelector(".story [aria-live]")?.textContent || "").startsWith(`Szene 1 von ${n}`), N);
  check(`Story: Live-Region „Szene 1 von ${N}: Dein Jahr 2026“`, (await state()).live === `Szene 1 von ${N}: Dein Jahr 2026`, (await state()).live);
  await imgsReady();
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(SHOTS, "story-intro-390.png") });

  // ---------- 2. Pfeiltasten, Hochzählen, Tippen ----------
  await page.keyboard.press("ArrowRight");
  s = await state();
  check("Story: → zeigt die Stunden, Zahl zählt hoch (beginnt unter 53)", s.scene === "hours" && Number(s.figure) < 53, JSON.stringify(s));
  check("Story: Live-Region Stunden mit Filmen und Serien (aus den Daten)", s.live === `Szene 2 von ${N}: ${HOURS_SAY}`, s.live);
  await page.waitForTimeout(1400);
  check("Story: Stundenzahl steht nach ca. 1,2 s auf 53", (await state()).figure === "53", (await state()).figure);
  await imgsReady();
  await page.screenshot({ path: path.join(SHOTS, "story-390.png") });
  await tap(0.85);
  check("Story: Tippen rechts → weiter (Genre Filme)", (await scene()) === "genreMovie", await scene());
  check("Story: Live-Region Genre Filme mit Platz 2", (await state()).live === `Szene 3 von ${N}: Lieblingsgenre bei Filmen: Drama, 37 % deiner Film-Stunden; danach Historie, 19 %`, (await state()).live);
  await tap(0.15);
  check("Story: Tippen links → zurück (Stunden), kein erneutes Hochzählen", (await scene()) === "hours" && (await state()).figure === "53", await scene());
  await page.keyboard.press("ArrowLeft");
  check("Story: ← zurück (Vorspann)", (await scene()) === "intro");
  await page.keyboard.press("ArrowLeft");
  check("Story: ← auf der ersten Szene bleibt dort", (await scene()) === "intro");

  // ---------- 3. Leertaste, Tab im Hintergrund ----------
  await page.keyboard.press(" ");
  s = await state();
  check("Story: Leertaste pausiert (Button heißt „Fortsetzen“)", s.paused && s.pauseLabel === "Fortsetzen", JSON.stringify(s));
  await page.keyboard.press(" ");
  s = await state();
  check("Story: Leertaste setzt fort", !s.paused && s.pauseLabel === "Pausieren", JSON.stringify(s));
  await page.evaluate(() => { Object.defineProperty(document, "hidden", { configurable: true, get: () => true }); document.dispatchEvent(new Event("visibilitychange")); });
  check("Story: Tab im Hintergrund pausiert", (await state()).paused);
  await page.evaluate(() => { delete document.hidden; document.dispatchEvent(new Event("visibilitychange")); });
  check("Story: zurück im Vordergrund läuft sie weiter", !(await state()).paused);

  // ---------- 4. Auto-Weiter, Halten pausiert ----------
  await page.evaluate(() => document.querySelector("dialog.story").style.setProperty("--story-ms", "400ms"));
  await page.keyboard.press("ArrowRight"); // Füll-Animation der Stunden startet neu, jetzt 400 ms
  await waitScene("genreMovie");
  await waitScene("genreTv");
  check("Story: Auto-Weiter nach Ablauf des Segments (Stunden → Genre Filme → Genre Serien)", true);
  await page.evaluate(() => document.querySelector("dialog.story").style.setProperty("--story-ms", "700ms"));
  await page.keyboard.press("ArrowRight");
  const at = await scene();
  const r = await stage();
  await page.mouse.move(r.x + r.w / 2, r.y + r.h / 2);
  await page.mouse.down();
  await page.waitForTimeout(1100);
  s = await state();
  check("Story: Gedrückt halten pausiert (kein Weiter nach Ablauf)", s.scene === at && s.holding && s.paused, JSON.stringify(s));
  await page.mouse.up();
  s = await state();
  check("Story: Loslassen zählt nicht als Tippen", s.scene === at && !s.holding && !s.paused, JSON.stringify(s));
  await page.waitForFunction((a) => document.querySelector(".story-scenes > .is-current")?.dataset.scene !== a, at, { timeout: 3000 });
  check("Story: nach dem Loslassen läuft sie weiter", true);
  await page.evaluate(() => document.querySelector("dialog.story").style.setProperty("--story-ms", "60000ms"));

  // ---------- 4b. Weiterschalten während eines kurzen Tippens: kein doppelter Sprung ----------
  await home();
  await go("genreMovie");
  const r2 = await stage();
  await page.mouse.move(r2.x + r2.w * 0.85, r2.y + r2.h * 0.55);
  await page.mouse.down();
  await page.keyboard.press("ArrowRight"); // steht für das automatische Weiter mitten im Tippen
  await page.mouse.up();
  check("Story: Auto-Weiter während des Tippens → Loslassen springt nicht noch eine Szene (Genre Filme → Genre Serien, nicht Lieblingsfilm)", (await scene()) === "genreTv", await scene());

  // ---------- 5. 360 px: kein horizontales Scrollen, kein Text über den Rand ----------
  await page.setViewportSize({ width: 360, height: 740 });
  await home(); // alle Szenen prüfen
  const overflow = [];
  const seen = [];
  for (let i = 0; i < 16; i++) {
    const o = await page.evaluate(() => {
      const cur = document.querySelector(".story-scenes > .is-current");
      const out = [...cur.querySelectorAll(".scene-body *, .ticket *")].filter((e) => {
        const r = e.getBoundingClientRect();
        return r.width > 0 && (r.right > innerWidth + 0.5 || r.left < -0.5 || e.scrollWidth > e.clientWidth + 1);
      }).map((e) => e.className || e.tagName);
      return { name: cur.dataset.scene, out, h: document.documentElement.scrollWidth > document.documentElement.clientWidth };
    });
    seen.push(o.name);
    await page.waitForTimeout(REVIEW ? 350 : 0); // Überblenden abwarten (nur für die Durchsicht)
    await review(`story-360-${o.name}.png`);
    if (o.out.length || o.h) overflow.push(`${o.name}: ${o.out.join(",")}${o.h ? " (H-Scroll)" : ""}`);
    if ((await scene()) === "ticket") break;
    await page.keyboard.press("ArrowRight");
  }
  check("Story: 360 px ohne horizontales Scrollen, alle Szenen im Bild", overflow.length === 0 && seen.length === N, `${overflow.join(" | ")} / ${seen.join()}`);

  // ---------- 6. Letzte Szene bleibt stehen ----------
  await page.evaluate(() => document.querySelector("dialog.story").style.setProperty("--story-ms", "300ms"));
  await go("ticket");
  await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(700);
  s = await state();
  check("Story: nach der Eintrittskarte kein Auto-Schließen, → bleibt dort", s && s.open && s.scene === "ticket", JSON.stringify(s));
  check("Story: Live-Region Eintrittskarte", s.live === `Szene ${N} von ${N}: Eintrittskarte 2026: 53 Stunden, 5 Filme, 3 Serien, 42 Folgen`, s.live);
  check("Story: „Weiter“ auf der letzten Szene aria-disabled", (await page.getAttribute(".story-next", "aria-disabled")) === "true");

  // ---------- 7. Tastatur: Zurück/Weiter-Buttons erscheinen beim Fokus ----------
  await page.focus("dialog.story");
  for (let i = 0; i < 4; i++) await page.keyboard.press("Tab"); // „Als Bild teilen“, Pause, Schließen, Zurück
  const prevBtn = await page.evaluate(() => ({ fid: document.activeElement?.dataset.fid, op: getComputedStyle(document.activeElement).opacity }));
  check("Story: Tab erreicht „Zurück“, auf dem Handy erst mit Fokus sichtbar", prevBtn.fid === "story-prev" && prevBtn.op === "1"
    && (await page.evaluate(() => getComputedStyle(document.querySelector(".story-next")).opacity)) === "0", JSON.stringify(prevBtn));
  await page.keyboard.press("Enter");
  check("Story: „Zurück“ per Enter (Rewatch)", (await scene()) === "rewatch", await scene());
  for (let i = 0; i < 4; i++) await page.keyboard.press("Tab");
  check("Story: Fokus bleibt im Dialog", (await state()).focusIn);

  // ---------- 8. Esc schließt, Fokus zurück; Wischen nach unten schließt ----------
  await closeEsc();
  check("Story: Esc schließt, Fokus zurück auf „Rückblick ansehen“, Body frei", await page.evaluate(() => document.activeElement?.dataset.fid === "recap-play"
    && getComputedStyle(document.body).overflow !== "hidden"));
  await page.setViewportSize({ width: 390, height: 844 });
  await open();
  const st = await stage();
  await page.mouse.move(st.x + st.w / 2, st.y + 300);
  await page.mouse.down();
  await page.mouse.move(st.x + st.w / 2, st.y + 420, { steps: 4 });
  await page.mouse.move(st.x + st.w / 2, st.y + 520, { steps: 4 });
  await page.mouse.up();
  await page.waitForSelector("dialog.story", { state: "detached", timeout: 2000 });
  check("Story: nach unten wischen schließt", true);
  await open();
  const st2 = await stage();
  await page.mouse.move(st2.x + st2.w / 2, st2.y + 300);
  await page.mouse.down();
  await page.waitForTimeout(400);
  check("Story: gedrückt gehalten (vor dem Wischen)", (await state()).holding);
  await page.mouse.move(st2.x + st2.w / 2, st2.y + 420, { steps: 4 });
  await page.mouse.move(st2.x + st2.w / 2, st2.y + 520, { steps: 4 });
  await page.mouse.up();
  await page.waitForSelector("dialog.story", { state: "detached", timeout: 2000 });
  check("Story: erst halten, dann nach unten wischen schließt auch", true);

  // ---------- 8b. Hochzählen erst, wenn die Story läuft ----------
  await open();
  await page.keyboard.press(" ");
  await page.keyboard.press("ArrowRight");
  s = await state();
  check("Story: pausiert auf die Stunden → Zahl steht (kein unsichtbares Hochzählen)", s.scene === "hours" && s.paused && s.figure === "53", JSON.stringify(s));
  await page.keyboard.press(" ");
  check("Story: Fortsetzen startet das Hochzählen", Number((await state()).figure) < 53, (await state()).figure);
  await page.waitForTimeout(1400);
  check("Story: danach 53", (await state()).figure === "53", (await state()).figure);
  await page.evaluate(() => window.dispatchEvent(new PopStateEvent("popstate")));
  await page.waitForSelector("dialog.story", { state: "detached", timeout: 2000 });
  check("Story: Zurück-Geste (popstate) schließt die Story", true);

  // ---------- 9. Vorfilm (Standardzeiten) ----------
  await open({});
  s = await state();
  check("Story: Vorfilm-Countdown 3-2-1 läuft zuerst, Segment pausiert", s.leader && s.paused && s.scene === "intro"
    && (await page.$$eval(".leader-num", (n) => n.map((x) => x.textContent).join())) === "3,2,1", JSON.stringify(s));
  check("Story: Vorfilm verdeckt Pause und Schließen nicht", await page.evaluate(() => [".story-pause", ".story-close"].every((q) => {
    const b = document.querySelector(q); const r = b.getBoundingClientRect();
    return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest("button") === b;
  })));
  await page.waitForTimeout(700);
  await review("story-leader-390.png");
  await page.waitForSelector(".story-leader", { state: "detached", timeout: 2000 });
  s = await state();
  check("Story: nach ca. 1,5 s „Dein Jahr 2026“, Segment läuft, angesagt", !s.paused && s.live === `Szene 1 von ${N}: Dein Jahr 2026`, JSON.stringify(s));
  await closeEsc();
  await open({});
  await page.keyboard.press("ArrowRight");
  s = await state();
  check("Story: → im Vorfilm beendet nur den Countdown (Vorspann wird nicht übersprungen)", !s.leader && !s.paused && s.scene === "intro", JSON.stringify(s));
  await closeEsc();
  await open({});
  await tap(0.85);
  s = await state();
  check("Story: Tippen auf den Vorfilm beendet ihn, Vorspann bleibt", !s.leader && s.scene === "intro", JSON.stringify(s));
  await closeEsc();

  // ---------- 10. Desktop: 9:16-Bühne, Zurück/Weiter daneben ----------
  await page.setViewportSize({ width: 1280, height: 800 });
  await open();
  const desk = await page.evaluate(() => {
    const r = document.querySelector(".story-stage").getBoundingClientRect();
    const n = document.querySelector(".story-next").getBoundingClientRect();
    return { w: Math.round(r.width), h: Math.round(r.height), center: Math.abs(r.left + r.width / 2 - innerWidth / 2) < 2, nextOutside: n.left >= r.right,
      op: getComputedStyle(document.querySelector(".story-next")).opacity };
  });
  check("Story 1280: zentrierte 9:16-Bühne, „Weiter“ sichtbar daneben", desk.h === 800 && desk.w === 450 && desk.center && desk.nextOutside && desk.op === "1", JSON.stringify(desk));
  await page.click(".story-next");
  check("Story 1280: Klick auf „Weiter“", (await scene()) === "hours");
  await page.waitForTimeout(1400);
  await review("story-1280.png");
  await closeEsc();

  // ---------- 11. reduced-motion: kein Vorfilm, kein Hochzählen, kein Auto-Weiter ----------
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open({ scene: 300 });
  s = await state();
  check("Story reduced-motion: kein Vorfilm, Vorspann sofort", !s.leader && s.scene === "intro", JSON.stringify(s));
  check("Story reduced-motion: kein Pause-Button (kein Auto-Weiter)", await page.evaluate(() => getComputedStyle(document.querySelector(".story-pause")).display === "none"));
  await page.keyboard.press("ArrowRight");
  check("Story reduced-motion: Stundenzahl sofort 53 (kein Hochzählen)", (await state()).figure === "53", (await state()).figure);
  await page.waitForTimeout(900);
  check("Story reduced-motion: kein Auto-Weiter", (await scene()) === "hours", await scene());
  check("Story reduced-motion: Segmente statisch (aktuelles voll, ohne Animation)", await page.evaluate(() => {
    const i = document.querySelector(".story-bar.now i");
    return getComputedStyle(i).animationName === "none" && getComputedStyle(i).transform === "none";
  }));
  await page.keyboard.press("ArrowRight");
  check("Story reduced-motion: kein Überblenden (vorige Szene sofort weg)", await page.evaluate(() =>
    document.querySelectorAll(".story-scenes > .scene:not([hidden])").length === 1));
  await go("country");
  check("Story reduced-motion: Stempel ohne Animation", await page.evaluate(() =>
    [...document.querySelectorAll(".story .is-current .stamp")].every((x) => getComputedStyle(x).animationName === "none")));
  await closeEsc();
  await page.emulateMedia({ reducedMotion: "no-preference" });

  // ---------- 11b. Genre je Art, Lieblingsfilm, Jahrzehnt, Land: Vorladen, Stempel nacheinander, Screenshots ----------
  await open();
  check("Story: Bilder der Genre-Szene Filme (3. Szene) schon beim Vorspann auf eager", await page.evaluate(() => {
    const imgs = [...document.querySelectorAll('.story [data-scene="genreMovie"] .mosaic img')];
    return imgs.length === 3 && imgs.every((i) => i.loading === "eager" && /^https:\/\/image\.tmdb\.org\/t\/p\/w500\//.test(i.src));
  }));
  const SHOT = { genreMovie: "story-genre-390.png", genreTv: "story-genre-tv-390.png", movie: "story-movie-390.png",
    decade: "story-decade-390.png", country: "story-country-390.png" };
  for (const [name, file] of Object.entries(SHOT)) {
    await go(name);
    await imgsReady();
    await page.waitForTimeout(name === "country" ? 1600 : 400); // Stempel und Überblenden abwarten
    await page.screenshot({ path: path.join(SHOTS, file) });
  }
  check("Story: Lieblingsfilm mit Poster (w780), „★ 9/10“, Jahr und „2× gesehen“", await page.evaluate(() => {
    const n = document.querySelector('.story [data-scene="movie"]');
    return /\/w780\/movie1\.jpg$/.test(n.querySelector(".scene-media img")?.src || "") && n.querySelector(".movie-meta").textContent === "★ 9/10" + "2023 · 2× gesehen";
  }));
  const stamps = await page.evaluate(() => [...document.querySelectorAll(".story .is-current .stamp")].map((x) => ({
    anim: getComputedStyle(x).animationName, delay: parseFloat(getComputedStyle(x).animationDelay), text: x.textContent })));
  check("Story: drei Pass-Stempel drücken sich nacheinander auf (stamp-in, steigende Verzögerung)", stamps.length === 3 && stamps.every((x) => x.anim === "stamp-in")
    && stamps[0].delay < stamps[1].delay && stamps[1].delay < stamps[2].delay, JSON.stringify(stamps));
  check("Story: Land-Szene „+ 2 weitere Länder“ auf dem Boden", (await page.textContent(".story .is-current .recap-sub")) === "+ 2 weitere Länder",
    await page.textContent(".story .is-current .recap-sub"));
  await closeEsc();

  // ---------- 12. 2025: Szenen ohne Daten entfallen ----------
  await page.click('#insights-years .chip:has-text("2025")');
  await page.waitForTimeout(100);
  await open();
  s = await state();
  check("Story 2025: ohne Rewatch 11 Szenen und 11 Segmente (Genre je Art, Lieblingsfilm)", s.bars === 11 && !s.scenes.includes("rewatch") && s.scenes.length === 11
    && s.scenes.slice(2, 5).join() === "genreMovie,genreTv,movie", s.scenes.join());
  await closeEsc();
  await page.click('#insights-years .chip:has-text("2026")');
  await page.setViewportSize({ width: 360, height: 780 });
  await page.evaluate(() => { delete window.__storyTiming; });
}
