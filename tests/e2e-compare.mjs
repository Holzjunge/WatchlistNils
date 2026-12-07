// End-to-End-Checks des Freunde-Vergleichs im Rückblick-Look (v11): Kopf-Kachel, Duell „Kopf an Kopf“ mit Spielstand,
// Match mit Poster-Reihen, Karten Favorit/Streitfall/Gemeinsam gesehen, fremde Namen und Poster. Aufgerufen aus
// tests/e2e-friends.mjs (dessen Mock-Daten: Lena, Jonas, „Maxi“ mit HTML im Namen und fremdem Poster).

const TMDB = /^https:\/\/image\.tmdb\.org\/t\/p\/w342\//;

/** Während meine Seite noch rechnet: „wird berechnet …“ im Duell, kein Spielstand, kein Gewinner, keine Karten. */
export async function checkCalculating(page, check) {
  await page.waitForSelector("#duel");
  const s = await page.evaluate(() => ({
    duel: document.querySelector("#duel").textContent,
    score: !!document.querySelector("#duel-score"),
    win: document.querySelectorAll("#duel .win, #duel .lose").length,
    cards: !!document.querySelector("#compare-cards"),
    match: document.querySelector(".match-hero")?.textContent ?? "",
  }));
  check("Duell: meine Seite „wird berechnet …“, kein Spielstand, kein Gewinner", s.duel.includes("wird berechnet …") && !s.score && s.win === 0, JSON.stringify(s));
  check("Match lädt: keine Prozentzahl, keine Karten", s.match.includes("wird berechnet …") && !s.cards, JSON.stringify(s));
}

/** Lena (Mock: 80 % Match, 5 gemeinsam, Lena gewinnt 4:2). expDuel: [[Label, mine, theirs, Gewinner]]. */
export async function checkLena(page, check, expDuel) {
  const head = await page.evaluate(() => ({
    title: document.querySelector(".compare-start #compare-title")?.textContent,
    sub: document.querySelector("#compare-sub")?.textContent,
    posters: [...document.querySelectorAll(".compare-start .intro-poster img")].map((i) => i.getAttribute("src")),
  }));
  check("Kopf-Kachel: „Du vs. Lena“, „80 % Match · 5 gemeinsam“, Collage aus 5 gemeinsamen TMDB-Postern",
    head.title === "Du vs. Lena" && head.sub === "80 % Match · 5 gemeinsam" && head.posters.length === 5 && head.posters.every((u) => /^https:\/\/image\.tmdb\.org\/t\/p\/w342\//.test(u)),
    JSON.stringify(head));

  const rows = await page.$$eval("#duel .tape-row", (list) => list.map((r) => {
    const side = (s) => r.querySelector(`[data-side="${s}"]`);
    const size = (s) => parseFloat(getComputedStyle(side(s).querySelector(".duel-num")).fontSize);
    return [r.dataset.label, side("mine").querySelector(".duel-num").textContent, side("theirs").querySelector(".duel-num").textContent,
      r.querySelector(".tape-side.win")?.dataset.side || "tie", size("mine"), size("theirs"), r.querySelector(".tape-label").textContent];
  }));
  check("Duell: Zahlen und Gewinner aus dem Mock", JSON.stringify(rows.map((r) => r.slice(0, 4))) === JSON.stringify(expDuel), JSON.stringify(rows));
  check("Duell: Gewinnerzahl größer als die Verliererzahl, Kategorie in der Mitte",
    rows.every(([l, , , w, a, b, mid]) => mid === l && (w === "mine" ? a > b : b > a)), JSON.stringify(rows));
  check("Duell: alle Zahlen innerhalb der Karte (390 und 360 px)", await tapeFits(page) && await at360(page, () => tapeFits(page)));
  check("Duell: Spielstand „Lena gewinnt 4:2“", (await page.textContent("#duel-score")) === "Lena gewinnt 4:2", await page.textContent("#duel-score"));
  const days = await page.$$eval("#duel .tape-row:first-child .tape-days", (n) => n.map((x) => x.textContent));
  check("Duell: unter Stunden „≈ 3,2 Tage“ und „≈ 4,2 Tage“", days.join("|") === "≈ 3,2 Tage|≈ 4,2 Tage", days.join("|"));

  const pairs = await page.evaluate(() => ({
    agree: [...document.querySelectorAll("#match-agree .pair")].map((b) => [b.querySelector(".pair-title").textContent, b.querySelector(".pair-stars").textContent]),
    disagree: [...document.querySelectorAll("#match-disagree .pair-title")].map((n) => n.textContent),
    imgs: [...document.querySelectorAll("#match-agree .pair-poster img")].map((i) => i.getAttribute("src")),
  }));
  check("Match: Poster-Reihe „einig“ (Unterschied ≤ 1) mit beiden Sternen, Duoton-Poster von TMDB",
    pairs.agree[0]?.[0] === "Im Westen nichts Neues" && pairs.agree[0][1] === "Du ★ 9 · Lena ★ 9"
    && pairs.agree.map((p) => p[0]).join("|") === "Im Westen nichts Neues|Das Lehrerzimmer"
    && pairs.imgs.length === 2 && pairs.imgs.every((u) => TMDB.test(u)), JSON.stringify(pairs));
  check("Match: „einig“ und „auseinander“ ohne gemeinsamen Titel", pairs.agree.every(([t]) => !pairs.disagree.includes(t)), JSON.stringify(pairs));
  check("Match: Poster-Reihe „auseinander“ (Unterschied ab 2, größter zuerst)", pairs.disagree[0] === "How to Sell Drugs Online (Fast)"
    && [...pairs.disagree].sort().join("|") === "Dark|How to Sell Drugs Online (Fast)|Oppenheimer", pairs.disagree.join("|"));
  const rowScroll = await page.$eval("#match-agree", (r) => getComputedStyle(r).overflowX === "auto" && getComputedStyle(r).scrollSnapType.startsWith("x"));
  check("Match: Reihe scrollt seitlich mit scroll-snap", rowScroll);
  await openAndClose(page, check, "#match-disagree .pair >> nth=0", "How to Sell Drugs Online (Fast)", "Poster-Paar öffnet die Details");

  const cards = await page.evaluate(() => {
    const t = (q) => document.querySelector(q)?.textContent ?? null;
    return {
      fav: [t("#compare-fav .recap-label"), t("#compare-fav .recap-name"), t("#compare-fav .fav-stars")],
      fight: [t("#compare-fight .recap-label"), t("#compare-fight .recap-name"), ...[...document.querySelectorAll("#compare-fight .fight-side")].map((n) => n.textContent)],
      shared: [t("#compare-shared .recap-label"), t("#compare-shared .recap-figure"), t("#compare-shared .recap-sub"), document.querySelectorAll("#compare-shared .mosaic-tile").length],
      order: [...document.querySelectorAll("#compare-cards > li")].map((n) => n.id),
    };
  });
  check("Karte „Euer gemeinsamer Favorit“: Im Westen nichts Neues, Du ★ 9 · Lena ★ 9",
    JSON.stringify(cards.fav) === JSON.stringify(["Euer gemeinsamer Favorit", "Im Westen nichts Neues", "Du ★ 9 · Lena ★ 9"]), JSON.stringify(cards.fav));
  check("Karte „Größter Streitfall“: How to Sell…, ★ 7 vs. ★ 3",
    JSON.stringify(cards.fight) === JSON.stringify(["Größter Streitfall", "How to Sell Drugs Online (Fast)", "Du★ 7", "Lena★ 3"]), JSON.stringify(cards.fight));
  check("Karte „Gemeinsam gesehen“: 5 Titel, Poster-Wand mit 5 Postern",
    JSON.stringify(cards.shared) === JSON.stringify(["Gemeinsam gesehen", "5", "Titel habt ihr beide gesehen", 5]), JSON.stringify(cards.shared));
  check("Kartenreihe: Favorit, Streitfall, Gemeinsam", cards.order.join() === "compare-fav,compare-fight,compare-shared", cards.order.join());
  await openAndClose(page, check, "#compare-fav .recap-poster", "Im Westen nichts Neues", "Favorit-Karte öffnet die Details");
  const tipsHead = await page.$eval("#tips-title", (n) => [n.textContent, n.className]);
  check("Tipps: Überschrift im neuen Stil", tipsHead[0] === "Tipps von Lena" && tipsHead[1] === "compare-h", JSON.stringify(tipsHead));
}

/** Liegt jede Zahl, Kategorie und „≈ … Tage“ im Inhaltsbereich der Duell-Karte (nichts ragt über den Rand)? */
const tapeFits = (page) => page.evaluate(() => {
  const body = document.querySelector(".compare-duel .scene-body");
  const cs = getComputedStyle(body);
  const b = body.getBoundingClientRect();
  const [l, r] = [b.left + parseFloat(cs.paddingLeft) - 0.5, b.right - parseFloat(cs.paddingRight) + 0.5];
  return [...body.querySelectorAll(".duel-num, .tape-days, .tape-label, .tape-who, .tape-score")]
    .every((n) => { const x = n.getBoundingClientRect(); return x.left >= l && x.right <= r; });
});
async function at360(page, fn) {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.waitForTimeout(50);
  try { return await fn(); } finally { await page.setViewportSize({ width: 390, height: 844 }); }
}

async function openAndClose(page, check, selector, title, name) {
  await page.locator(selector).click();
  await page.waitForSelector("#detail[open]");
  await page.waitForFunction((t) => document.querySelector("#detail-title")?.textContent === t, title, { timeout: 5000 }).catch(() => {});
  check(name, (await page.textContent("#detail-title")) === title, await page.textContent("#detail-title"));
  await page.evaluate(() => document.querySelector("#detail").close());
  await page.waitForFunction(() => !document.querySelector("#detail").open);
}

/** Jonas: alle Unterschiede unter 3 → kein Streitfall, Favorit und Gemeinsam bleiben; Jonas verliert. */
export async function checkJonas(page, check) {
  await page.waitForSelector("#compare-cards");
  const s = await page.evaluate(() => ({
    order: [...document.querySelectorAll("#compare-cards > li")].map((n) => n.id),
    fav: document.querySelector("#compare-fav .recap-name")?.textContent,
    percent: document.querySelector("#match-percent")?.textContent,
  }));
  check("Jonas: ohne Unterschied ab 3 entfällt „Größter Streitfall“", s.order.join() === "compare-fav,compare-shared" && s.fav === "Im Westen nichts Neues" && s.percent === "89 %", JSON.stringify(s));
}

/** Freund mit HTML im Namen und fremder Poster-URL: alles bleibt Text, fremde Poster laden nie, nichts läuft über. */
export async function checkForeign(page, check, name, noHScroll) {
  await page.waitForFunction((n) => document.querySelector("#compare-title")?.textContent === `Du vs. ${n}`, name, { timeout: 10000 });
  await page.waitForSelector("#duel-score");
  const s = await page.evaluate((n) => ({
    tags: document.querySelectorAll("#compare b, #compare img[src='x']").length,
    who: document.querySelector(".tape-who.tape-theirs").textContent,
    score: document.querySelector("#duel-score").textContent,
    tips: document.querySelector("#tips-title").textContent === `Tipps von ${n}`,
    collage: [...document.querySelectorAll(".compare-start .intro-poster img")].map((i) => i.getAttribute("src")),
    duelFits: (() => { const d = document.querySelector(".compare-duel"); return d.scrollWidth <= d.clientWidth; })(),
  }), name);
  s.tapeFits = await tapeFits(page) && await at360(page, () => tapeFits(page));
  check("Fremder Name mit HTML bleibt Text (Titel, Duell, Spielstand, Tipps)", s.tags === 0 && s.who === name && s.score === `${name} gewinnt 5:1` && s.tips, JSON.stringify(s));
  check("Fremde Poster-URL lädt nie: Collage nur mit TMDB-Postern", s.collage.length === 1 && s.collage.every((u) => TMDB.test(u) && !u.includes("evil")), JSON.stringify(s.collage));
  check("Langer Name sprengt das Duell nicht (auch bei 360 px)", s.duelFits && s.tapeFits, JSON.stringify(s));
  check("Ohne gemeinsame Titel: keine Kartenreihe, „Zu wenig gemeinsame Titel“",
    !(await page.$("#compare-cards")) && (await page.textContent("#match-percent")) === "Zu wenig gemeinsame Titel");
  await page.setViewportSize({ width: 360, height: 740 });
  check("360 px: Vergleich mit langem Namen ohne horizontales Scrollen", await noHScroll());
  await page.setViewportSize({ width: 390, height: 844 });
}
