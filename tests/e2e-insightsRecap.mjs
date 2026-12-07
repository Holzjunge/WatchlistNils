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

/** „Rückblick ansehen“: sichtbarer Tastatur-Fokus, Ereignis recap:play, Platzhalter-Verhalten ohne Story (Task C2). */
export async function playStubChecks(page, check, year) {
  await page.focus(".undated-toggle");
  await page.keyboard.press("Tab");
  const focus = await page.evaluate(() => ({ fid: document.activeElement?.dataset.fid, outline: getComputedStyle(document.activeElement).outlineStyle }));
  check("Start-Kachel: Tab erreicht „Rückblick ansehen“, Fokus sichtbar", focus.fid === "recap-play" && focus.outline !== "none", JSON.stringify(focus));
  // ohne Story: Ereignis kommt an, Kartenreihe wird fokussiert
  await page.evaluate(() => {
    window.__plays = [];
    document.addEventListener("recap:play", (e) => window.__plays.push({ year: e.detail.data.year, trigger: e.detail.trigger?.dataset.fid, hours: e.detail.data.s.minutes > 0 }));
  });
  await page.keyboard.press("Enter");
  await page.waitForTimeout(400);
  let r = await page.evaluate(() => ({ plays: window.__plays, focus: document.activeElement?.classList.contains("recap") }));
  check("Start-Kachel: „Rückblick ansehen“ löst recap:play aus (Jahr, Auslöser, Daten)", r.plays.length === 1 && r.plays[0].year === year
    && r.plays[0].trigger === "recap-play" && r.plays[0].hours, JSON.stringify(r));
  check("Start-Kachel: ohne Story fokussiert der Platzhalter die Kartenreihe", r.focus, JSON.stringify(r));
  // mit Story (preventDefault): kein Platzhalter-Verhalten
  await page.evaluate(() => document.addEventListener("recap:play", (e) => e.preventDefault(), { once: true }));
  await page.click(".recap-play");
  await page.waitForTimeout(100);
  r = await page.evaluate(() => ({ n: window.__plays.length, fid: document.activeElement?.dataset.fid }));
  check("Start-Kachel: preventDefault() übernimmt (Fokus bleibt am Button)", r.n === 2 && r.fid === "recap-play", JSON.stringify(r));
}
