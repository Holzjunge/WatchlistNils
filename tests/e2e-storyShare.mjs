// End-to-End-Checks für „Als Bild teilen“ (js/views/storyShare.js) auf der Eintrittskarte der Story:
// Button sichtbar, Busy-Zustand und Pause, Download ohne navigator.share (Dateiname, PNG 1080×1920 laut IHDR),
// navigator.share mit genau einer PNG-Datei, Abbrechen ist kein Fehler, Poster ohne CORS-Header → Bild ohne Poster.
// Läuft nach tests/e2e-story.mjs auf derselben Seite (Mock-Daten von tests/e2e-insights.mjs, Jahr 2026).
// Das erzeugte Bild (mit Postern) liegt danach in tests/screenshots/share-ticket.png.
import fs from "node:fs";
import path from "node:path";

/** Breite und Höhe aus dem IHDR-Block eines PNG (Bytes 16–23), sonst null. */
export function pngSize(buf) {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (buf.length < 24 || sig.some((b, i) => buf[i] !== b) || buf.toString("ascii", 12, 16) !== "IHDR") return null;
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}

// Poster-Attrappe mit CORS-Header (eigene Farben je Pfad, voller Tonwertumfang für das Duoton)
function poster(p) {
  let h = 0;
  for (const c of p) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const hue = h % 360;
  const x = 70 + (h % 160);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="342" height="513"><defs><linearGradient id="g" x2="0" y2="1">`
    + `<stop stop-color="hsl(${hue},60%,72%)"/><stop offset=".65" stop-color="hsl(${(hue + 40) % 360},45%,30%)"/><stop offset="1" stop-color="#000"/></linearGradient></defs>`
    + `<rect width="342" height="513" fill="url(#g)"/><circle cx="${x}" cy="140" r="${50 + (h % 30)}" fill="#fff" opacity=".9"/>`
    + `<path d="M0 300 Q${x} ${190 + (h % 50)} 342 320 V513 H0Z" fill="#0a0a0a"/><ellipse cx="${342 - x}" cy="280" rx="30" ry="38" fill="#111"/>`
    + `<rect x="${312 - x}" y="312" width="60" height="130" rx="22" fill="#111"/><rect x="46" y="440" width="250" height="24" fill="#fff" opacity=".9"/>`
    + `<rect x="96" y="474" width="150" height="9" fill="#fff" opacity=".6"/></svg>`;
}

export async function runStoryShareE2E({ page, check, SHOTS }) {
  const posterHits = [];
  const withCors = async (route) => {
    const u = new URL(route.request().url());
    posterHits.push(u.pathname);
    await new Promise((r) => setTimeout(r, 400)); // etwas Ladezeit: Busy-Zustand prüfbar
    return route.fulfill({ status: 200, contentType: "image/svg+xml", headers: { "access-control-allow-origin": "*" }, body: poster(u.pathname) });
  };
  const btn = ".story .scene-ticket .ticket-share";
  const toastText = () => page.evaluate(() => [...document.querySelectorAll(".story .story-toasts .toast")].map((t) => t.textContent).join(" | "));
  const idle = () => page.waitForFunction((q) => { const b = document.querySelector(q); return b && !b.disabled && b.textContent === "Als Bild teilen"; }, btn, { timeout: 15000 });
  /** Dekodiert ein PNG (Base64) im Browser: Größe und Streuung der Helligkeit im Poster-Bereich oben. */
  const analyse = (b64) => page.evaluate(async (data) => {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    const bmp = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const c = new OffscreenCanvas(bmp.width, bmp.height);
    const x = c.getContext("2d");
    x.drawImage(bmp, 0, 0);
    const px = x.getImageData(380, 110, 320, 140).data; // über der Karte (ohne Poster steht sie mittig, ab ca. y 260)
    let sum = 0, sq = 0, n = 0;
    for (let i = 0; i < px.length; i += 16) { const l = (px[i] + px[i + 1] + px[i + 2]) / 3; sum += l; sq += l * l; n++; }
    const mean = sum / n;
    return { w: bmp.width, h: bmp.height, sd: Math.sqrt(sq / n - mean * mean) };
  }, b64);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => {
    window.__storyTiming = { scene: 60000, leader: 0 };
    delete Navigator.prototype.share; // Headless-Chromium: kein Teilen-Dialog → Download
    delete Navigator.prototype.canShare;
  });
  await page.click(".recap-play");
  await page.waitForSelector("dialog.story[open]");
  for (let i = 0; i < 12 && !(await page.isVisible(btn)); i++) await page.keyboard.press("ArrowRight");
  const b = await page.evaluate((q) => {
    const el = document.querySelector(q);
    const r = el.getBoundingClientRect();
    return { text: el.textContent, h: r.height, inView: r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth,
      scene: document.querySelector(".story-scenes > .is-current")?.dataset.scene };
  }, btn);
  check("Teilen: „Als Bild teilen“ sichtbar auf der Eintrittskarte (≥ 44 px, im Bild)", b.scene === "ticket" && b.text === "Als Bild teilen" && b.h >= 44 && b.inView, JSON.stringify(b));

  // ---------- 1. Poster ohne passende CORS-Freigabe: Bild entsteht trotzdem, ohne Poster ----------
  // Zuerst: danach lägen CORS-fähige Poster im Bild-Speicher des Dokuments. Playwright ergänzt bei route.fulfill
  // ohne Access-Control-Allow-Origin selbst eine Freigabe; deshalb hier eine fremde Herkunft, die CORS scheitern lässt.
  const noCors = (route) => route.fulfill({ status: 200, contentType: "image/svg+xml", headers: { "access-control-allow-origin": "https://example.invalid" },
    body: poster(new URL(route.request().url()).pathname) });
  await page.route("https://image.tmdb.org/**", noCors);
  page.expectPosterCorsErrors = true; // die CORS-Fehler landen in der Konsole (tests/e2e-insights.mjs ignoriert sie dann)
  const dl2 = page.waitForEvent("download", { timeout: 15000 });
  await page.click(btn);
  const buf2 = fs.readFileSync(await (await dl2).path());
  await page.unroute("https://image.tmdb.org/**", noCors);
  await page.waitForTimeout(100);
  page.expectPosterCorsErrors = false;
  const noPosters = await analyse(buf2.toString("base64"));
  check("Teilen: Poster ohne CORS-Header → Bild trotzdem (1080×1920), ohne Poster", noPosters.w === 1080 && noPosters.h === 1920 && noPosters.sd < 6, JSON.stringify(noPosters));
  await idle();

  // ---------- 2. Ohne navigator.share: Download, Poster per CORS ----------
  await page.route("https://image.tmdb.org/**", withCors);
  const dl = page.waitForEvent("download", { timeout: 15000 });
  await page.click(btn);
  const busy = await page.evaluate((q) => {
    const el = document.querySelector(q);
    return { text: el.textContent, aria: el.getAttribute("aria-busy"), disabled: el.disabled, paused: document.querySelector("dialog.story").classList.contains("is-paused") };
  }, btn);
  check("Teilen: Busy-Zustand („Bild wird erstellt …“, aria-busy, disabled), Story pausiert", busy.text === "Bild wird erstellt …" && busy.aria === "true" && busy.disabled && busy.paused, JSON.stringify(busy));
  const download = await dl;
  const file = await download.path();
  const buf = fs.readFileSync(file);
  const size = pngSize(buf);
  check("Teilen: Download „watchlist-rueckblick-2026.png“, PNG 1080×1920 (IHDR)", download.suggestedFilename() === "watchlist-rueckblick-2026.png"
    && size?.w === 1080 && size?.h === 1920, `${download.suggestedFilename()} ${JSON.stringify(size)}`);
  check("Teilen: Poster nur von image.tmdb.org in w342 geladen", posterHits.length > 0 && posterHits.every((p) => p.startsWith("/t/p/w342/")), posterHits.join());
  const withPosters = await analyse(buf.toString("base64"));
  check("Teilen: Bild mit Duoton-Postern oben (Helligkeit streut)", withPosters.sd > 12, JSON.stringify(withPosters));
  fs.writeFileSync(path.join(SHOTS, "share-ticket.png"), buf);
  await idle();
  const after = await page.evaluate((q) => ({ aria: document.querySelector(q).hasAttribute("aria-busy"), paused: document.querySelector("dialog.story").classList.contains("is-paused") }), btn);
  check("Teilen: danach wieder bereit, Story läuft weiter", !after.aria && !after.paused, JSON.stringify(after));
  check("Teilen: Hinweis „Bild gespeichert“ im Dialog sichtbar", (await toastText()).includes("Bild gespeichert")
    && await page.isVisible(".story .story-toasts .toast"), await toastText());
  await page.unroute("https://image.tmdb.org/**", withCors);

  // ---------- 3. navigator.share vorhanden: genau eine PNG-Datei ----------
  await page.evaluate(() => {
    window.__shared = [];
    window.__shareMode = "ok";
    Navigator.prototype.canShare = function (d) { return Array.isArray(d?.files) && d.files.length > 0; };
    Navigator.prototype.share = async function (d) {
      window.__shared.push({ n: d.files.length, type: d.files[0]?.type, name: d.files[0]?.name, file: d.files[0] instanceof File, size: d.files[0]?.size, title: d.title });
      if (window.__shareMode === "abort") throw new DOMException("abgebrochen", "AbortError");
    };
  });
  let downloads = 0;
  const countDl = () => { downloads++; };
  page.on("download", countDl);
  await page.click(btn);
  await page.waitForFunction(() => window.__shared.length === 1, null, { timeout: 15000 });
  await idle();
  const shared = (await page.evaluate(() => window.__shared))[0];
  check("Teilen: navigator.share bekommt genau eine File vom Typ image/png", shared.n === 1 && shared.file && shared.type === "image/png"
    && shared.name === "watchlist-rueckblick-2026.png" && shared.size > 10000 && shared.title === "Mein Watchlist-Rückblick", JSON.stringify(shared));
  check("Teilen: Hinweis „Bild geteilt“, kein Download", (await toastText()).includes("Bild geteilt") && downloads === 0, `${await toastText()} / ${downloads}`);

  // ---------- 4. Abbrechen im Teilen-Dialog ist kein Fehler ----------
  await page.evaluate(() => { window.__shareMode = "abort"; document.querySelectorAll(".story .story-toasts .toast").forEach((t) => t.remove()); });
  await page.click(btn);
  await page.waitForFunction(() => window.__shared.length === 2, null, { timeout: 15000 });
  await idle();
  check("Teilen: Abbrechen (AbortError) → kein Fehler-Hinweis, kein Download", !(await page.$(".story .toast.error")) && downloads === 0, `${await toastText()} / ${downloads}`);
  page.off("download", countDl);

  await page.evaluate(() => { delete Navigator.prototype.share; delete Navigator.prototype.canShare; delete window.__storyTiming; });
  await page.keyboard.press("Escape");
  await page.waitForSelector("dialog.story", { state: "detached" });
  await page.setViewportSize({ width: 360, height: 780 });
}
