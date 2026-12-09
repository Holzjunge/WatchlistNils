// End-to-End-Checks für „Bewertungen nachholen“ (v13.1): Gel-Kachel auf Gesehen (nur offene 6er, ohne bestätigte),
// Szene im Vollbild, Wischen mit echten Pointer-Drags (rechts speichert, links „Nochmal schauen“ = aus Gesehen auf die
// Watchlist, hoch/runter überspringt), Papierkorb, Rückgängig-Knopf (mehrere Schritte, auch aus dem Abschluss),
// TMDB-Vorauswahl, Gesehen-Datum, Wisch-Hilfe beim ersten Öffnen (auch reduced-motion), Sterne-Leiste (auch per
// Wischen darüber), Rewatch-Chips mit Zähler, Tipp öffnet die Details, Tastatur, Abschluss-Szene, Fokus zurück auf
// die Kachel, 360/390/1280 px und Screenshots nachholen-*.png.
// Wird von tests/e2e.mjs aufgerufen (eigener Browser-Kontext, eigener TMDB-Mock, kein Netzwerk; Aufbau in tests/e2e-rateKit.mjs).
import path from "node:path";
import { checkTilePad } from "./e2e-tiles.mjs";
import { rateKit, checkRateHint } from "./e2e-rateKit.mjs";

export async function runRateE2E({ browser, ORIGIN, PAGE_URL, SHOTS, check }) {
  const kit = await rateKit({ browser, ORIGIN });
  const {
    context, page, problems, log, data, reset, since, waitFor, top, progress, checkedStar, checkedChip, live, isRatePost, commentPut,
    settle, isWatchPost, undoLabel, undoOff, topIs, toastWith, drag, dragTo, openTile, reload,
  } = kit;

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
    check("Nachholen: Rückgängig oben links gesperrt, solange nichts passiert ist", await undoOff() && (await undoLabel()) === "Rückgängig"
      && await page.evaluate(() => document.querySelector("#rate-undo svg.icon")?.getAttribute("aria-hidden") === "true"));
    check("Nachholen: Wisch-Hilfe beim ersten Öffnen (Hinweis, Karte bewegt sich, Merker im Speicher)", await page.evaluate(() => {
      const h = document.getElementById("rate-hint");
      const card = document.querySelector("#rate-deck .rate-card.is-top");
      return !h.hidden && h.textContent === "Hoch oder runter: überspringen" && localStorage.getItem("watchlist.rateHint") === "1"
        && card.getAnimations().some((a) => a.effect?.getKeyframes().some((k) => /translateX\(-70px\)/.test(k.transform || "")));
    }));
    check("Nachholen: Karte mit Duoton-Poster (w780), „Film · 2024 · 2 Std. 46 Min.“, „Gesehen im März 2024“, „★ 8,2 bei TMDB“, Beschreibung in 2 Zeilen", await page.evaluate(() => {
      const c = document.querySelector("#rate-deck .rate-card.is-top");
      const img = c.querySelector(".rate-art .duo img");
      const o = c.querySelector(".rate-overview");
      const lh = parseFloat(getComputedStyle(o).lineHeight);
      return c.querySelector(".rate-name").textContent === "Dune: Part Two" && c.querySelector(".rate-facts").textContent === "Film · 2024 · 2 Std. 46 Min."
        && c.querySelector(".rate-when")?.textContent === "Gesehen im März 2024"
        && c.querySelector(".rate-tmdb").textContent === "★ 8,2 bei TMDB" && img?.src.startsWith("https://image.tmdb.org/t/p/w780/")
        && c.querySelector(".rate-art").getAttribute("aria-label") === "Details zu Dune: Part Two"
        && o.getBoundingClientRect().height <= lh * 2 + 1 && o.scrollHeight > o.clientHeight;
    }));
    check("Nachholen: nächste Karte liegt schon darunter (inert, aria-hidden)", await page.evaluate(() => {
      const b = document.querySelector("#rate-deck .rate-card.is-back");
      return b?.dataset.key === "tv:801" && b.inert && b.getAttribute("aria-hidden") === "true";
    }));
    check("Nachholen: Sterne-Leiste als Radio-Gruppe 1–10, Vorauswahl 8 (TMDB 8,2 gerundet), große 8 auf der Karte, „Vorschlag nach TMDB: 8“; Chips 1× bis 5×+, Vorauswahl 1×", await page.evaluate(() => {
      const g = document.getElementById("rate-stars");
      const radios = [...g.querySelectorAll("[role=radio]")];
      const chips = [...document.querySelectorAll("#rate-chips [role=radio]")].map((b) => b.textContent).join("|");
      return g.getAttribute("role") === "radiogroup" && radios.length === 10 && radios.every((r) => r.getBoundingClientRect().height >= 44)
        && document.querySelector(".rate-card.is-top .rate-big-num").textContent === "8" && chips === "1×|2×|3×|4×|5×+"
        && document.getElementById("rate-chips").getAttribute("role") === "radiogroup"
        && document.getElementById("rate-suggest").textContent === "Vorschlag nach TMDB: 8" && !document.getElementById("rate-suggest").hidden;
    }) && (await checkedStar()) === "8" && (await checkedChip()) === "1×");
    check("Nachholen: leere Sterne-Felder mit sichtbarem Rand (mind. 3:1), gefüllte in Bernstein", await page.evaluate(() => {
      const [one, nine] = [document.querySelector('#rate-stars [data-value="1"]'), document.querySelector('#rate-stars [data-value="9"]')];
      const cs = (b) => getComputedStyle(b);
      return cs(nine).borderTopWidth === "1px" && cs(nine).borderTopColor === "rgba(241, 235, 223, 0.45)" && one.classList.contains("is-filled")
        && !nine.classList.contains("is-filled") && cs(one).backgroundColor !== cs(nine).backgroundColor;
    }));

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
    check("Nachholen: Drag unter 90 px löst nichts aus (die Wisch-Hilfe hält an, der Hinweis bleibt bis zur ersten Aktion)", (await top()) === "movie:701" && log.length === n0
      && await page.evaluate(() => document.querySelector(".rate-card.is-top").style.transform === ""
        && !document.querySelector(".rate-card.is-top").getAnimations().some((a) => a.effect?.getKeyframes().some((k) => /translateX/.test(k.transform || "")))
        && !document.getElementById("rate-hint").hidden));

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
    check("Nachholen: danach Dark oben, „2 von 2“, Vorauswahl 6 (TMDB 6,2) und 1×, Ansage „Gespeichert: 9 Sterne“, Wisch-Hilfe weg", (await top()) === "tv:801"
      && (await progress()) === "2 von 2" && (await checkedStar()) === "6" && (await checkedChip()) === "1×" && (await live()) === "Gespeichert: 9 Sterne"
      && await page.isHidden("#rate-hint"));
    check("Nachholen: Dark ohne Datum: keine Gesehen-Zeile", await page.evaluate(() => !document.querySelector(".rate-card.is-top .rate-when")));
    check("Nachholen: Rückgängig jetzt frei: „Rückgängig: „Dune: Part Two“ gespeichert“", !(await undoOff())
      && (await undoLabel()) === "Rückgängig: „Dune: Part Two“ gespeichert");

    // Rückgängig nach dem Speichern: alte 6 zurück (POST rating 6), Kommentar ohne r, Karte oben mit 9 und 3×
    n0 = log.length;
    await page.click("#rate-undo");
    await waitFor(() => since(n0, commentPut("movie:701")).length === 1);
    check("Nachholen: Rückgängig nach Speichern → POST rating 6 und Kommentar ohne „r“", since(n0, isRatePost("movie", 701))[0]?.body.value === 6
      && since(n0, commentPut("movie:701"))[0]?.body.items[0].comment === '{"a":"2024-03-10"}' && data.comments["movie:701"] === '{"a":"2024-03-10"}');
    check("Nachholen: Dune wieder oben mit 9 und 3× ausgewählt, „1 von 2“, Rückgängig wieder gesperrt", await topIs("movie:701")
      && (await checkedStar()) === "9" && (await checkedChip()) === "3×" && (await page.textContent(".rate-card.is-top .rate-big-num")) === "9"
      && (await progress()) === "1 von 2" && await undoOff() && (await live()) === "Rückgängig: Dune: Part Two");
    await page.focus("#rate-save");
    n0 = log.length;
    await drag(170, 20);
    await waitFor(() => since(n0, commentPut("movie:701")).length === 1);
    check("Nachholen: erneut gespeichert (9, 3×, r:1)", since(n0, isRatePost("movie", 701))[0]?.body.value === 9
      && since(n0, commentPut("movie:701"))[0]?.body.items[0].comment === '{"n":3,"a":"2024-03-10","r":1}' && (await top()) === "tv:801");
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
    // Rückgängig aus dem Abschluss: zurück zur Karte (Bestätigung wieder weg), dann erneut speichern
    n0 = log.length;
    await page.click("#rate-undo");
    await page.waitForSelector("#rate-end", { state: "hidden" });
    await waitFor(() => since(n0, (e) => e.method === "DELETE" && e.path === "/4/list/70/items").length === 1);
    check("Nachholen: Rückgängig im Abschluss führt zurück zu Dark (Kommentar mit r wieder gelöscht, kein POST rating)", await topIs("tv:801")
      && since(n0, isRatePost("tv", 801)).length === 0 && !("tv:801" in data.comments) && await page.isVisible("#rate-controls")
      && (await progress()) === "2 von 2" && (await checkedStar()) === "6");
    await page.focus("#rate-save");
    await page.keyboard.press("ArrowRight");
    await page.waitForSelector("#rate-end:not([hidden])");
    await waitFor(() => data.comments["tv:801"] === '{"r":1}');
    await page.waitForFunction(() => document.querySelectorAll("#rate-end-fan .duo img").length === 2);
    check("Nachholen: wieder im Abschluss, Fokus auf „Fertig“, Rückgängig bleibt oben links", await page.evaluate(() =>
      document.activeElement?.id === "rate-done" && document.getElementById("rate-end-figure").textContent === "2" && !document.getElementById("rate-undo").disabled)
      && data.comments["tv:801"] === '{"r":1}');
    await page.mouse.move(195, 420); // kein Hover-Rand auf Rückgängig im Bild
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

    // ---------- 5. Links: „Nochmal schauen“ (aus Gesehen auf die Watchlist) mit Rückgängig ----------
    reset();
    await reload();
    await page.waitForSelector("#rate-btn:not([hidden])");
    await openTile();
    check("Nachholen: Wisch-Hilfe nur beim ersten Öffnen", await page.isHidden("#rate-hint"));
    n0 = log.length;
    await drag(-60, 0, { release: false });
    check("Nachholen: beim Ziehen nach links Stempel „Nochmal schauen“ (Petrol, Lesezeichen)", await page.evaluate(() => {
      const st = document.querySelector('.rate-card.is-top .rate-stamp[data-dir="left"]');
      return st.textContent === "Nochmal schauen" && Number(st.style.opacity) > 0.5 && !!st.querySelector("svg.icon-list")
        && getComputedStyle(st).color === "rgb(125, 211, 202)";
    }));
    await dragTo(-170, 0);
    await waitFor(() => since(n0, isWatchPost(701, true)).length === 1 && since(n0, (e) => e.method === "DELETE" && e.path === "/3/movie/701/rating").length === 1);
    const rewatchToast = toastWith("„Dune: Part Two“ ist wieder auf deiner Watchlist");
    check("Nachholen: Links-Swipe → DELETE rating und POST watchlist true, Hinweis mit Rückgängig, Dark oben",
      await rewatchToast.isVisible() && (await top()) === "tv:801" && (await live()) === "Nochmal schauen: Dune: Part Two" && (await progress()) === "2 von 2"
      && data.watch.movie.some((x) => x.id === 701) && await page.evaluate(() => !document.querySelector('#seen-grid .card[data-key="movie:701"]'))
      && (await undoLabel()) === "Rückgängig: „Dune: Part Two“ wieder auf der Watchlist");
    n0 = log.length;
    await rewatchToast.locator(".toast-action").click();
    await waitFor(() => since(n0, isWatchPost(701, false)).length === 1);
    check("Nachholen: Rückgängig (Hinweis) stellt Gesehen wieder her und nimmt Dune von der Watchlist, Dune oben",
      since(n0, isRatePost("movie", 701))[0]?.body.value === 6 && data.comments["movie:701"] === '{"a":"2024-03-10"}' && !data.watch.movie.length
      && await topIs("movie:701") && (await progress()) === "1 von 2" && await undoOff()
      && await page.evaluate(() => !!document.querySelector('#seen-grid .card[data-key="movie:701"]')));

    // Papierkorb: nur entfernen, keine Watchlist; Rückgängig per Knopf
    await page.waitForFunction(() => document.querySelector(".rate-card.is-top .rate-facts")?.textContent.includes("Std."));
    n0 = log.length;
    await page.click("#rate-remove");
    await waitFor(() => since(n0, (e) => e.method === "DELETE" && e.path === "/3/movie/701/rating").length === 1);
    const delToast = toastWith("„Dune: Part Two“ aus Gesehen entfernt");
    check("Nachholen: Papierkorb entfernt nur (DELETE rating, kein Watchlist-POST), Hinweis mit Rückgängig, Dark oben",
      await delToast.isVisible() && (await top()) === "tv:801" && (await live()) === "Entfernt: Dune: Part Two"
      && since(n0, (e) => e.path === "/3/account/42/watchlist").length === 0 && (await undoLabel()) === "Rückgängig: „Dune: Part Two“ entfernt");
    n0 = log.length;
    await page.click("#rate-undo");
    await waitFor(() => since(n0, isRatePost("movie", 701)).length === 1);
    check("Nachholen: Rückgängig-Knopf stellt wieder her, Hinweis zu (doppeltes Rückgängig unmöglich), Dune oben", await topIs("movie:701")
      && since(n0, isRatePost("movie", 701))[0].body.value === 6 && data.comments["movie:701"] === '{"a":"2024-03-10"}' && !(await delToast.count())
      && since(n0, (e) => e.path === "/3/account/42/watchlist").length === 0);

    // Watchlist scheitert: alles oder nichts, Dune bleibt in Gesehen und kommt wieder oben
    data.failWatch = 1;
    n0 = log.length;
    await page.focus("#rate-save");
    await page.keyboard.press("ArrowLeft");
    await waitFor(() => since(n0, isRatePost("movie", 701)).length === 1);
    check("Nachholen: Watchlist scheitert → Gesehen wiederhergestellt, Fehlerhinweis, Dune wieder oben, nichts im Verlauf", await topIs("movie:701")
      && since(n0, isRatePost("movie", 701))[0].body.value === 6 && data.comments["movie:701"] === '{"a":"2024-03-10"}' && !data.watch.movie.length
      && await page.locator("#rate-dialog .toast.error", { hasText: "Auf die Watchlist setzen" }).count() === 1 && await undoOff()
      && (await progress()) === "1 von 2" && kit.console500() === 1);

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
    await page.keyboard.press("Control+z");
    check("Nachholen: Strg+Z holt die übersprungene Karte zurück (mit 9 Sternen von eben)", await topIs("movie:701") && log.length === n0
      && (await checkedStar()) === "9" && await undoOff());
    await page.keyboard.press("ArrowDown");
    await settle();

    // ---------- 7. Hoch: überspringen → Abschluss; zweimal Rückgängig = zwei Schritte ----------
    await drag(10, -200);
    await page.waitForSelector("#rate-end:not([hidden])");
    await page.click("#rate-undo");
    check("Nachholen: Rückgängig im Abschluss holt Dark zurück", await topIs("tv:801") && await page.isHidden("#rate-end"));
    await page.click("#rate-undo");
    check("Nachholen: zweimal Rückgängig geht zwei Schritte zurück: Dune oben, „1 von 2“, Rückgängig gesperrt", await topIs("movie:701")
      && (await top()) === "movie:701" && (await progress()) === "1 von 2" && await undoOff()
      && await page.evaluate(() => document.querySelector("#rate-deck .rate-card.is-back")?.dataset.key === "tv:801" && document.activeElement?.id === "rate-save"));
    await page.keyboard.press("ArrowDown");
    await settle();
    await page.keyboard.press("ArrowUp");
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
    check("Nachholen: → speichert per Tastatur die Vorauswahl (8 nach TMDB, POST rating, r:1)", since(n0, isRatePost("movie", 701))[0]?.body.value === 8
      && since(n0, commentPut("movie:701"))[0]?.body.items[0].comment === '{"a":"2024-03-10","r":1}' && (await top()) === "tv:801");
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.documentElement.classList.contains("story-lock"));
    check("Nachholen: Esc schließt, Fokus auf der Kachel, jetzt „1 Titel wartet auf deine Bewertung“", await page.evaluate(() =>
      !document.getElementById("rate-dialog").open && document.activeElement?.id === "rate-btn"
      && document.getElementById("rate-btn").textContent.trim() === "1 Titel wartet auf deine Bewertung"));

    // ---------- 8. Layout und Screenshots ----------
    reset();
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
        const small = [...d.querySelectorAll("#rate-close, #rate-undo, #rate-chips button, .rate-actions button")].filter((b) => b.getClientRects().length)
          .filter((b) => { const x = b.getBoundingClientRect(); return !(x.height >= 44 && x.width >= 44 && x.left >= stage.left - 0.5 && x.right <= stage.right + 0.5); })
          .map((b) => { const x = b.getBoundingClientRect(); return `${b.id || b.textContent} ${Math.round(x.width)}×${Math.round(x.height)} @${Math.round(x.left)}`; });
        const targets = small.length ? small.join(", ") : true;
        const inView = ["#rate-close", "#rate-undo", "#rate-progress-text", ".rate-card.is-top .rate-name", ".rate-card.is-top .rate-when", ".rate-card.is-top .rate-tmdb", "#rate-stars", "#rate-chips", "#rate-save", "#rate-remove", "#rate-rewatch", "#rate-skip"]
          .every((q) => { const x = d.querySelector(q).getBoundingClientRect(); return x.top >= stage.top - 0.5 && x.bottom <= stage.bottom + 0.5 && x.height > 0; });
        const shape = w < 700 ? Math.round(stage.width) === innerWidth && Math.round(stage.height) === innerHeight
          : Math.abs(stage.width / stage.height - 9 / 16) < 0.01;
        const poster = document.querySelector(".rate-card.is-top").getBoundingClientRect().height;
        const btns = [...d.querySelectorAll(".rate-actions > button")].map((b) => b.getBoundingClientRect());
        const row = btns.length === 4 && btns.every((x) => Math.abs((x.top + x.bottom) / 2 - (btns[0].top + btns[0].bottom) / 2) < 1)
          && btns.every((x, i) => !i || x.left >= btns[i - 1].right) && [...d.querySelectorAll(".rate-actions > button")].every((b) => b.scrollWidth <= b.clientWidth + 1);
        const order = [...d.querySelectorAll(".rate-actions > button")].map((b) => b.id).join() === "rate-remove,rate-rewatch,rate-skip,rate-save";
        const u = d.querySelector("#rate-undo").getBoundingClientRect();
        const c = d.querySelector("#rate-close").getBoundingClientRect();
        const t = d.querySelector("#rate-progress-text").getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(d.querySelector("#rate-progress-text"));
        const tx = range.getBoundingClientRect();
        const balanced = Math.abs(u.width - c.width) < 0.5 && Math.abs(u.top - c.top) < 0.5 && Math.abs(u.left - stage.left - (stage.right - c.right)) < 0.5
          && Math.abs((tx.left + tx.right) / 2 - (stage.left + stage.right) / 2) < 1.5 && t.left > u.right && t.right < c.left;
        return { noScroll: d.scrollWidth <= d.clientWidth && d.scrollHeight <= d.clientHeight && document.documentElement.scrollWidth <= innerWidth,
          caps: !caps, targets, inView, shape, poster: poster >= 200, row, order, balanced };
      }, width);
      check(`Nachholen: ${width} px ohne seitliches Scrollen, ohne Versalien, Ziele ≥ 44 px, alles im Bild, vier Knöpfe in einer Reihe, Fortschritt mittig zwischen Rückgängig und Schließen`,
        pageOk && Object.values(r).every((v) => v === true), JSON.stringify(r));
      if (width !== 360 || process.env.SHOT_DIR) { // 360 px nur auf Wunsch (wie die Kachel)
        await page.evaluate(() => document.getAnimations().forEach((a) => a.finish()));
        await page.screenshot({ path: path.join(width === 360 ? process.env.SHOT_DIR : SHOTS, `nachholen-${width}.png`) });
      }
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => !document.documentElement.classList.contains("story-lock"));
    }

    await checkRateHint(kit, { SHOTS, check });

    // ---------- 9. Ohne offene Titel keine Kachel ----------
    reset();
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
