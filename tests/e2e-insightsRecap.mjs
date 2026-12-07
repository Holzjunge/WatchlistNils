// Hilfen und Checks für die Start-Kachel und die Duoton-Karten der Statistik-Seite (von tests/e2e-insights.mjs genutzt).

/** Nur Bilder vom TMDB-Bildserver (mit Größenangabe). */
export const tmdbOnly = (urls) => urls.length > 0 && urls.every((u) => /^https:\/\/image\.tmdb\.org\/t\/p\/\w+\//.test(u));

export function recapHelpers(page) {
  // Start-Kachel: Titel, Poster der Collage, Button
  const tile = () => page.evaluate(() => ({
    title: document.querySelector(".recap-start .intro-title")?.textContent.trim() ?? "",
    posters: [...document.querySelectorAll(".recap-start .intro-poster img")].map((i) => i.getAttribute("src")),
    play: document.querySelector(".recap-start .recap-play")?.textContent.trim() ?? "",
    icon: !!document.querySelector(".recap-start .recap-play svg path"),
    first: document.querySelector("#insights-body")?.firstElementChild?.classList.contains("recap-start"),
  }));
  // Duoton-Karte (per Beschriftung gefunden): Bild (TMDB, graustufig) oder Gel-Fläche ohne Bild; Text auf dem Boden unter dem Bild
  const duo = (label) => page.$$eval(".recap-card", (cards, l) => {
    const c = cards.find((x) => x.querySelector(".recap-label")?.textContent.trim() === l);
    if (!c) return null;
    const img = c.querySelector(".scene-media img");
    const body = c.querySelector(".scene-body").getBoundingClientRect();
    const media = c.querySelector(".scene-media")?.getBoundingClientRect();
    const text = c.querySelector(".recap-label").getBoundingClientRect();
    return { cls: c.className, src: img?.getAttribute("src") ?? null, filter: img ? getComputedStyle(img).filter : "",
      floor: body.bottom >= c.getBoundingClientRect().bottom - 1 && (!media || text.top > media.top + 40) };
  }, label);
  return { tile, duo };
}

/** „Rückblick ansehen“: sichtbarer Tastatur-Fokus direkt nach den Jahr-Chips, Ereignis recap:play, Story übernimmt (Task C2). */
export async function playChecks(page, check, year) {
  // Karte mit Detail-Button, aber ohne TMDB-Poster: Button bleibt (leere Ebene), Beschriftung und data-fid wie mit Poster
  const bare = await page.evaluate(async () => {
    const { show } = await import("./js/views/recapScenes.js");
    const c = show({ s: { topShows: [{ key: "tv:200", title: "Ohne Poster", minutes: 90, poster: null }] } }, { size: "card", onOpen: () => {} });
    const b = c.querySelector(".recap-poster");
    return { cls: c.className, label: b?.getAttribute("aria-label"), fid: b?.dataset.fid, img: !!c.querySelector("img") };
  });
  check("Karte ohne Poster behält den Detail-Button", /no-media/.test(bare.cls) && bare.label === "Details zu Ohne Poster" && bare.fid === "card-show-tv:200" && !bare.img, JSON.stringify(bare));
  check("Statistik: Hinweis „Titel ohne Datum“ steht unter der Kartenreihe", await page.evaluate(() =>
    document.querySelector("#insights-body > .recap")?.nextElementSibling?.id === "insights-note"));
  await page.focus("#insights-years .chip:last-child");
  await page.keyboard.press("Tab");
  const focus = await page.evaluate(() => ({ fid: document.activeElement?.dataset.fid, outline: getComputedStyle(document.activeElement).outlineStyle }));
  check("Start-Kachel: Tab von den Jahr-Chips erreicht „Rückblick ansehen“, Fokus sichtbar", focus.fid === "recap-play" && focus.outline !== "none", JSON.stringify(focus));
  await page.evaluate(() => {
    window.__plays = [];
    document.addEventListener("recap:play", (e) => window.__plays.push({ year: e.detail.data.year, trigger: e.detail.trigger?.dataset.fid,
      hours: e.detail.data.s.minutes > 0, taken: e.defaultPrevented }), { once: true });
  });
  await page.keyboard.press("Enter");
  await page.waitForSelector("dialog.story[open]");
  const r = await page.evaluate(() => window.__plays);
  check("Start-Kachel: „Rückblick ansehen“ löst recap:play aus (Jahr, Auslöser, Daten), die Story übernimmt", r.length === 1 && r[0].year === year
    && r[0].trigger === "recap-play" && r[0].hours && r[0].taken, JSON.stringify(r));
  await page.keyboard.press("Escape");
  await page.waitForSelector("dialog.story", { state: "detached" });
  check("Start-Kachel: nach Esc Fokus wieder auf „Rückblick ansehen“", await page.evaluate(() => document.activeElement?.dataset.fid === "recap-play"));
}
