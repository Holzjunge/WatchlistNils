// End-to-End-Abschnitt für tests/e2e-import.mjs: einen Treffer in der Import-Vorschau selbst wählen
// („nicht gefunden“ + eigene Suche, „Anderer Treffer“), auch unter dem Filter „Nicht gefunden“.
const tv = (id, name, year, popularity = 20) => ({ id, media_type: "tv", name, original_name: name, first_air_date: `${year}-09-01`, poster_path: `/tv${id}.jpg`, vote_average: 8.1, popularity, overview: "" });
const mv = (id, title, year, popularity = 10) => ({ id, media_type: "movie", title, original_title: title, release_date: `${year}-05-01`, poster_path: `/movie${id}.jpg`, vote_average: 7.4, popularity, overview: "" });
const TED = tv(2020, "Ted", 2024);
const LASSO = tv(2023, "Lasso", 2019, 5);
const WEDNIGHT = tv(2030, "Wednesday Night Fights", 1999, 50);
const WEDMOVIE = mv(2031, "Wednesday", 2022);
const KLEO = tv(2003, "Kleo", 2022);

/** Zusätzliche Suchergebnisse für den TMDB-Mock (Schlüssel wie norm()). „tedd“ und „kleoo“ finden nichts. */
export const CHOOSE_SEARCH = {
  "ted lasso": [TED, LASSO], // automatisch (unsicher) „Ted“, nächste Alternative „Lasso“
  "ted": [TED, mv(2021, "Ted", 2012, 15)],
  "wednesday": [WEDNIGHT, WEDMOVIE], // falsch erkannt: Serie „Wednesday Night Fights“
};

// Netflix-Verlauf: „Ted Lasso“ (→ unsicher „Ted“), „Tedd“ und „Kleoo“ (nicht gefunden), „Wednesday“ (falsch erkannt)
const FILE = `Title,Date
"Ted Lasso: Staffel 1: Folge 2","20.11.26"
"Ted Lasso: Staffel 1: Folge 1","18.11.26"
"Tedd: Staffel 1: Folge 1","10.11.26"
"Kleoo: Staffel 2: Folge 1","05.11.26"
"Wednesday: Staffel 1: Folge 1","01.11.26"
`;

export async function runChooseE2E({ page, check, upload, openImport, row, rowTitles, draft }) {
  const lastToast = () => page.$$eval("#toasts .toast", (t) => t.map((x) => x.textContent).at(-1) || "");
  const byId = (id) => page.locator(`.import-row[data-id="${id}"]`);
  const titleOf = (id) => byId(id).locator(".import-title > span:first-child").textContent();
  const srcOf = (id) => byId(id).locator(".import-src").textContent();
  const missingId = (name) => page.locator(".import-row.missing", { has: page.locator(".import-title > span:first-child", { hasText: new RegExp(`^${name}$`) }) }).getAttribute("data-id");
  async function searchAndPick(id, query, title, type) {
    const li = byId(id);
    await li.locator(".import-alt input").fill(query);
    await li.locator(".import-alt button[type=submit]").click();
    const btn = li.locator(".match-row", { has: page.locator(".match-title", { hasText: new RegExp(`^${title}$`) }) })
      .filter({ has: page.locator(".match-stars", { hasText: new RegExp(`^${type}`) }) });
    await btn.waitFor();
    await btn.click();
  }

  await page.reload();
  await page.waitForSelector("#app:not([hidden])");
  await openImport();
  await upload("NetflixViewingHistory.csv", FILE);
  await page.click("text=Titel erkennen");
  await page.waitForSelector(".import-list");
  await page.waitForFunction(() => !document.querySelector(".import-go").disabled);
  const before = await rowTitles();
  check("Wählen: Ausgangslage (Ted unsicher aus „Ted Lasso“, Tedd und Kleoo nicht gefunden)",
    JSON.stringify(before) === JSON.stringify(["Ted", "Wednesday Night Fights", "Tedd", "Kleoo"])
    && (await row("Ted").locator(".import-src").textContent()).startsWith("aus Datei: Ted Lasso")
    && (await row("Ted").textContent()).includes("unsicher"), JSON.stringify(before));

  // ---------- a) Filter „Alle“: „Tedd“ → eigene Suche „ted“ → „Ted (Serie)“; „Ted Lasso“ hat denselben Treffer ----------
  const tedd = await missingId("Tedd");
  await searchAndPick(tedd, "ted", "Ted", "Serie");
  await page.waitForTimeout(100);
  const toasts = await page.$$eval("#toasts .toast", (t) => t.map((x) => x.textContent)); // vor den Prüfungen (Toasts verschwinden)
  const tTitle = await byId(tedd).count() ? await titleOf(tedd) : "(Zeile weg)";
  const tSrc = await byId(tedd).count() ? await srcOf(tedd) : "(Zeile weg)";
  check("Wählen (Alle): die Zeile „Tedd“ zeigt jetzt „Ted“ mit Poster", tTitle === "Ted" && (await byId(tedd).locator("img.import-poster").count()) === 1, `${tTitle} | ${tSrc}`);
  check("Wählen (Alle): Herkunft bleibt „aus Datei: Tedd“ (nicht in „Ted Lasso“ zusammengeführt)", tSrc.startsWith("aus Datei: Tedd ·"), tSrc);
  check("Wählen (Alle): „Ted“ bestätigt (kein „unsicher“)", (await byId(tedd).count()) === 1 && !(await byId(tedd).textContent()).includes("unsicher"));
  const lasso = row("Lasso");
  check("Wählen (Alle): „Ted Lasso“ verliert „Ted“ und fällt auf die nächste Alternative „Lasso“ zurück",
    (await lasso.count()) === 1 && (await lasso.locator(".import-src").textContent()).startsWith("aus Datei: Ted Lasso"), JSON.stringify(await rowTitles()));
  check("Wählen (Alle): Toast „„Ted“ übernommen“ und Hinweis zu „Ted Lasso“",
    toasts.includes("„Ted“ übernommen.") && toasts.some((t) => t.startsWith("„Ted Lasso“") && t.includes("zeigt jetzt „Lasso“")), JSON.stringify(toasts));
  check("Wählen (Alle): Fokus auf „Anderer Treffer“ der gewählten Zeile (nicht auf Stern 1)",
    await page.evaluate((id) => !!document.activeElement?.matches(`.import-row[data-id="${id}"] .import-other`), tedd));

  // ---------- b) Filter „Nicht gefunden“: „Kleoo“ → „kleo“ → „Kleo“ (kein anderer Eintrag hat Kleo) ----------
  await page.click('.import-chips .chip:has-text("Nicht gefunden")');
  const kleoo = await missingId("Kleoo");
  // Neuaufbau, während die eigene Suche läuft: Ergebnisse landen in der lebenden Zeile (nicht im alten Panel)
  let release;
  const gate = new Promise((r) => { release = r; });
  const held = async (route) => { await gate; await route.fallback(); };
  await page.route(/\/search\/multi\?.*query=kleo(&|$)/, held);
  await byId(kleoo).locator(".import-alt input").fill("kleo");
  const asked = page.waitForRequest(/\/search\/multi\?.*query=kleo(&|$)/);
  await byId(kleoo).locator(".import-alt button[type=submit]").click();
  await asked;
  await page.evaluate(async () => (await import("./js/views/importReview.js")).refreshReview());
  release();
  await byId(kleoo).locator(".match-row").first().waitFor({ timeout: 5000 }).catch(() => {});
  const liveTitles = await byId(kleoo).locator(".match-title").allTextContents();
  check("Suche während Neuaufbau: Ergebnisse in der lebenden Zeile, Suchtext bleibt",
    liveTitles.includes("Kleo") && (await byId(kleoo).locator(".import-alt input").inputValue()) === "kleo", JSON.stringify(liveTitles));
  await page.unroute(/\/search\/multi\?.*query=kleo(&|$)/, held);
  await searchAndPick(kleoo, "kleo", "Kleo", "Serie");
  await page.waitForTimeout(100);
  const kToast = await lastToast();
  const kVisible = (await byId(kleoo).count()) === 1;
  const kTitle = kVisible ? await titleOf(kleoo) : "(Zeile weg)";
  check("Wählen (Nicht gefunden): Zeile bleibt sichtbar und zeigt „Kleo“",
    kTitle === "Kleo" && (await srcOf(kleoo)).startsWith("aus Datei: Kleoo"), kTitle);
  check("Wählen (Nicht gefunden): Fokus in der gewählten Zeile", await page.evaluate((id) => !!document.activeElement?.closest(`.import-row[data-id="${id}"]`), kleoo));
  check("Wählen (Nicht gefunden): Toast „„Kleo“ übernommen“", kToast === "„Kleo“ übernommen.", kToast);
  await page.click('.import-chips .chip:has-text("Alle")');
  await page.click('.import-chips .chip:has-text("Nicht gefunden")');
  check("Filter gewechselt: „Kleo“ nicht mehr unter „Nicht gefunden“", (await byId(kleoo).count()) === 0);
  await page.click('.import-chips .chip:has-text("Alle")');

  // ---------- c) „Anderer Treffer“ bei einer falsch erkannten Zeile ----------
  const wedId = await row("Wednesday Night Fights").getAttribute("data-id");
  await byId(wedId).locator(".import-other").click();
  await byId(wedId).locator(".match-row", { has: page.locator(".match-title", { hasText: /^Wednesday$/ }) }).click();
  await page.waitForTimeout(100);
  const wToast = await lastToast();
  check("Anderer Treffer: Zeile zeigt „Wednesday“ (Film), bestätigt",
    (await titleOf(wedId)) === "Wednesday" && (await byId(wedId).locator(".type-badge").textContent()) === "Film" && !(await byId(wedId).textContent()).includes("unsicher"),
    await titleOf(wedId));
  check("Anderer Treffer: Toast „„Wednesday“ übernommen“", wToast === "„Wednesday“ übernommen.", wToast);

  // ---------- d) Entwurf behält die Wahl ----------
  await page.waitForTimeout(600);
  const d = await draft();
  const got = Object.fromEntries((d?.entries || []).map((e) => [e.g.name, `${e.item ? `${e.item.media_type}:${e.item.id}` : "-"}:${e.c}`]));
  check("Entwurf: Tedd → Ted (bestätigt), Ted Lasso → Lasso (unsicher), Kleoo → Kleo, Wednesday → Film",
    JSON.stringify(got) === JSON.stringify({ "Ted Lasso": "tv:2023:0", "Tedd": "tv:2020:1", "Kleoo": "tv:2003:1", "Wednesday": "movie:2031:1" }), JSON.stringify(got));
  await page.reload();
  await page.waitForSelector("#app:not([hidden])");
  await openImport();
  await page.click('.import-resume button:has-text("Fortsetzen")');
  await page.waitForSelector(".import-list");
  check("Nach Neuladen: „Ted“ aus „Tedd“, „Lasso“ aus „Ted Lasso“",
    (await row("Ted").locator(".import-src").textContent()).startsWith("aus Datei: Tedd ·") && (await row("Lasso").count()) === 1, JSON.stringify(await rowTitles()));
  await page.click('.import-review-head button:has-text("Neu beginnen")');
}
