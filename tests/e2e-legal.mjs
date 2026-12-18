// End-to-End-Checks für „Impressum & Datenschutz“ (v15.2, js/views/legal.js): öffnet vom Einrichtungsbildschirm
// (ohne Anmeldung) und aus dem Konto-Menü (angemeldet), Datenschutzteil sichtbar, ohne Impressum bei leerer Config,
// Esc mit Fokus-Rückkehr, kein horizontales Scrollen bei 360 px, Variante mit ausgefülltem IMPRESSUM.
// Wird von tests/e2e.mjs aufgerufen: eigene Browser-Kontexte, TMDB gemockt, js/config.js bei Bedarf per Route.
import fs from "node:fs";
import path from "node:path";

const SETTINGS = { readToken: "READ_LG", accessToken: "acc_lg", sessionId: "sess_lg", accountId: 42, accountObjectId: "obj_lg", detailsListId: 61, username: "max" };
const FILLED = { name: "Max Muster", street: "Beispielweg 1", city: "12345 Musterstadt", email: "max@example.org" };
const WORKER = "https://usage.e2e.example";

/** Kontext mit TMDB-Mock. settings: Anmeldung (null = Einrichtung); config: {impressum, usageUrl} oder null (Server-Datei). */
async function setup({ browser, ORIGIN, settings, config, viewport = { width: 390, height: 844 } }) {
  const problems = [];
  const json = (route, status, body) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) }).catch(() => {});
  const context = await browser.newContext({ viewport, deviceScaleFactor: 2, serviceWorkers: "block" });
  if (settings) await context.addInitScript((s) => { if (!localStorage.getItem("watchlist.settings")) localStorage.setItem("watchlist.settings", JSON.stringify(s)); }, settings);
  const realConfig = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), "..", "js", "config.js"), "utf8");
  await context.route("**/*", async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    if (u.origin === ORIGIN) {
      if (config && u.pathname.endsWith("/js/config.js")) {
        const body = realConfig
          .replace(/export const USAGE_URL = "[^"]*";/, `export const USAGE_URL = ${JSON.stringify(config.usageUrl || "")};`)
          .replace(/export const IMPRESSUM = \{[^}]*\};/, `export const IMPRESSUM = ${JSON.stringify(config.impressum)};`);
        return route.fulfill({ status: 200, contentType: "text/javascript; charset=utf-8", body });
      }
      return route.continue();
    }
    if (u.hostname === "image.tmdb.org") return route.fulfill({ status: 200, contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="15"/>' });
    if (u.hostname !== "api.themoviedb.org") { problems.push("Unerwartete Anfrage: " + u.href); return route.abort(); }
    const p = u.pathname;
    if (p.startsWith("/4/")) {
      if (p === "/4/list/61") return json(route, 200, { name: "Watchlist-App: Gesehen-Details", description: "", page: 1, total_pages: 1, comments: {}, results: [] });
      if (p === "/4/account/obj_lg/lists") return json(route, 200, { page: 1, total_pages: 1, results: [{ id: 61, name: "Watchlist-App: Gesehen-Details" }] });
      problems.push(`Ungemockt: ${req.method()} ${p}`);
      return json(route, 404, {});
    }
    const q = p.replace(/^\/3/, "");
    if (q === "/account") return json(route, 200, { id: 42, username: "max" });
    if (/^\/account\/42\/(watchlist|rated)\/(movies|tv)$/.test(q)) return json(route, 200, { page: 1, total_pages: 1, results: [] });
    if (/^\/watch\/providers\/(movie|tv)$/.test(q)) return json(route, 200, { results: [] });
    problems.push(`Ungemockt: ${req.method()} ${q}`);
    return json(route, 404, {});
  });
  const page = await context.newPage();
  page.on("pageerror", (e) => problems.push(`Seitenfehler: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error") problems.push(`Konsolenfehler: ${m.text()}`); });
  return { context, page, problems };
}

const focusedId = (page) => page.evaluate(() => document.activeElement?.id || "");
const isOpen = (page) => page.evaluate(() => document.getElementById("legal-dialog").open);

/** Inhalt, Links, Versalien, Touch-Ziele, Lesebreite und horizontales Scrollen des Dialogs. */
function report(page) {
  return page.evaluate(() => {
    const d = document.getElementById("legal-dialog");
    const c = document.getElementById("legal-content");
    const vis = [...d.querySelectorAll("*")].filter((e) => e.getClientRects().length);
    const caps = vis.filter((e) => getComputedStyle(e).textTransform === "uppercase").map((e) => e.className || e.tagName);
    const small = [...d.querySelectorAll("button, a")].filter((e) => e.getClientRects().length)
      .map((e) => { const r = e.getBoundingClientRect(); return { t: e.id || e.textContent, w: r.width, h: r.height }; })
      .filter((r) => r.h < 44 || (r.w < 44 && r.t !== ""));
    const dr = d.getBoundingClientRect();
    const outside = vis.filter((e) => { const r = e.getBoundingClientRect(); return r.right > dr.right + 0.5 || r.left < dr.left - 0.5; }).map((e) => e.tagName);
    const p = c.querySelector("p");
    const probe = document.createElement("span"); // Breite von 65ch in der Schrift des Fließtexts
    probe.style.cssText = "position:absolute;visibility:hidden;width:65ch";
    p.append(probe);
    const maxText = probe.getBoundingClientRect().width;
    probe.remove();
    const cs = getComputedStyle(p);
    return {
      h3: [...c.querySelectorAll("h3")].map((h) => h.textContent),
      h4: [...c.querySelectorAll("h4")].map((h) => h.textContent),
      parts: [...c.querySelectorAll("[data-part]")].map((b) => b.dataset.part),
      text: c.textContent,
      links: [...c.querySelectorAll("a")].map((a) => ({ href: a.getAttribute("href"), target: a.getAttribute("target"), rel: a.getAttribute("rel"), text: a.textContent })),
      address: [...c.querySelectorAll(".legal-address p")].map((x) => x.textContent),
      headFont: getComputedStyle(document.getElementById("legal-title")).fontFamily,
      headWeight: getComputedStyle(document.getElementById("legal-title")).fontWeight,
      lineHeight: parseFloat(cs.lineHeight) / parseFloat(cs.fontSize),
      contentWidth: c.getBoundingClientRect().width,
      maxText,
      caps, small, outside,
      scroll: document.documentElement.scrollWidth > document.documentElement.clientWidth || d.scrollWidth > d.clientWidth,
      inView: dr.left >= 0 && dr.right <= innerWidth,
      arrows: /→/.test(d.textContent),
      closeLabel: document.getElementById("legal-close").getAttribute("aria-label"),
    };
  });
}

export async function runLegalE2E({ browser, ORIGIN, PAGE_URL, SHOTS, check }) {
  // ---------- 1. Einrichtung (nicht angemeldet), Config aus dem Server (IMPRESSUM leer, USAGE_URL leer) ----------
  let { context, page, problems } = await setup({ browser, ORIGIN, settings: null, config: null });
  try {
    await page.goto(PAGE_URL);
    await page.waitForSelector("#setup:not([hidden])");
    const btn = await page.evaluate(() => {
      const b = document.getElementById("setup-legal");
      const r = b.getBoundingClientRect();
      const form = document.getElementById("setup-form").getBoundingClientRect();
      return { text: b.textContent, h: r.height, below: r.top >= form.bottom, color: getComputedStyle(b).color };
    });
    check("Rechtliches: Einrichtung zeigt unten „Impressum & Datenschutz“ (44 px, unter dem Formular)", btn.text === "Impressum & Datenschutz" && btn.h >= 44 && btn.below, JSON.stringify(btn));
    await page.click("#setup-legal");
    await page.waitForFunction(() => document.getElementById("legal-dialog").open);
    let r = await report(page);
    check("Rechtliches: Dialog öffnet ohne Anmeldung, Fokus auf dem Titel", (await focusedId(page)) === "legal-title" && r.closeLabel === "Schließen");
    check("Rechtliches: leere Config → kein Impressum, nur Datenschutz", r.h3.join("|") === "Datenschutz" && !r.text.includes("§ 5 DDG") && r.address.length === 0, r.h3.join("|"));
    check("Rechtliches: Datenschutz-Abschnitte ohne Nutzungsübersicht (USAGE_URL leer)",
      r.parts.join("|") === "verantwortlich|hosting|tmdb|geraet|tracking|rechte" && !r.text.includes("Cloudflare"), r.parts.join("|"));
    check("Rechtliches: Verantwortlich ist „der Betreiber dieser App“", r.text.includes("ist der Betreiber dieser App."));
    check("Rechtliches: externe Links mit target=_blank und rel=noopener noreferrer",
      r.links.length === 2 && r.links.every((l) => l.href.startsWith("https://") && l.target === "_blank" && l.rel === "noopener noreferrer")
      && r.links[0].href.includes("docs.github.com/de/") && r.links[1].href === "https://www.themoviedb.org/privacy-policy", JSON.stringify(r.links));
    check("Rechtliches: Überschrift in Bricolage 800, Fließtext Zeilenhöhe ~1.55", /Bricolage/.test(r.headFont) && r.headWeight === "800" && Math.abs(r.lineHeight - 1.55) < 0.02, `${r.headFont} ${r.headWeight} ${r.lineHeight}`);
    check("Rechtliches: keine Versalien, keine Pfeile, Touch-Ziele ≥ 44 px", !r.caps.length && !r.arrows && !r.small.length, JSON.stringify({ caps: r.caps, small: r.small }));
    check("Rechtliches: kein horizontales Scrollen bei 390 px, Dialog im Bild", !r.scroll && r.inView && !r.outside.length, JSON.stringify(r.outside));
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(SHOTS, "legal-390.png") });
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.getElementById("legal-dialog").open);
    check("Rechtliches: Esc schließt, Fokus zurück auf „Impressum & Datenschutz“", !(await isOpen(page)) && (await focusedId(page)) === "setup-legal", await focusedId(page));
    await page.click("#setup-legal");
    await page.waitForFunction(() => document.getElementById("legal-dialog").open);
    await page.click("#legal-close");
    check("Rechtliches: Schließen-Knopf schließt", !(await isOpen(page)) && (await focusedId(page)) === "setup-legal");
    // Hintergrund: Klick daneben schließt; Text markieren und auf dem Hintergrund loslassen schließt nicht
    await page.click("#setup-legal");
    await page.waitForFunction(() => document.getElementById("legal-dialog").open);
    const pBox = await page.locator("#legal-content p").first().boundingBox();
    await page.mouse.move(pBox.x + 4, pBox.y + pBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(4, pBox.y + pBox.height / 2, { steps: 4 });
    await page.mouse.up();
    const afterDrag = await isOpen(page);
    await page.mouse.click(4, 400);
    await page.waitForFunction(() => !document.getElementById("legal-dialog").open);
    check("Rechtliches: Klick auf den Hintergrund schließt, Markieren bis daneben nicht",
      afterDrag && !(await isOpen(page)) && (await focusedId(page)) === "setup-legal", `drag offen: ${afterDrag}, Fokus: ${await focusedId(page)}`);
    check("Rechtliches (Einrichtung): keine Fehler, keine fremden Anfragen", problems.length === 0, problems.join(" | "));
  } finally {
    await context.close();
  }

  // ---------- 2. Angemeldet: aus dem Konto-Menü, dann 360 px ----------
  ({ context, page, problems } = await setup({ browser, ORIGIN, settings: SETTINGS, config: null, viewport: { width: 360, height: 740 } }));
  try {
    await page.goto(PAGE_URL);
    await page.waitForSelector("#app:not([hidden])");
    await page.click("#account-btn");
    const items = await page.$$eval("#account-menu [role=menuitem]", (els) => els.filter((e) => !e.hidden).map((e) => e.id));
    check("Rechtliches: Konto-Menü hat „Impressum & Datenschutz“ nach dem Import", items.indexOf("account-legal") === items.indexOf("account-import") + 1, items.join("|"));
    await page.click("#account-legal");
    await page.waitForFunction(() => document.getElementById("legal-dialog").open);
    check("Rechtliches: aus dem Konto-Menü geöffnet, Menü zu", await page.evaluate(() => document.getElementById("account-menu").hidden));
    const r = await report(page);
    check("Rechtliches: Datenschutz sichtbar (angemeldet)", r.h3.includes("Datenschutz") && r.h4.includes("Deine Rechte") && await page.isVisible("#legal-content h3"));
    check("Rechtliches: kein horizontales Scrollen bei 360 px (scrollWidth ≤ clientWidth)", !r.scroll && r.inView && !r.outside.length, JSON.stringify(r.outside));
    check("Rechtliches: Fließtext höchstens ~65 Zeichen breit", r.contentWidth <= r.maxText + 1, `${r.contentWidth}/${r.maxText}`);
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.getElementById("legal-dialog").open);
    check("Rechtliches: Esc schließt, Fokus zurück auf dem Konto-Knopf", (await focusedId(page)) === "account-btn", await focusedId(page));
    check("Rechtliches (angemeldet): keine Fehler, keine fremden Anfragen", problems.length === 0, problems.join(" | "));
  } finally {
    await context.close();
  }

  // ---------- 3. Ausgefülltes IMPRESSUM und USAGE_URL (per Route), Einrichtung ----------
  ({ context, page, problems } = await setup({ browser, ORIGIN, settings: null, config: { impressum: FILLED, usageUrl: WORKER } }));
  try {
    await page.goto(PAGE_URL);
    await page.waitForSelector("#setup:not([hidden])");
    await page.click("#setup-legal");
    await page.waitForFunction(() => document.getElementById("legal-dialog").open);
    const r = await report(page);
    check("Rechtliches: Impressum vor dem Datenschutz, „Angaben gemäß § 5 DDG“", r.h3.join("|") === "Impressum|Datenschutz" && r.h4[0] === "Angaben gemäß § 5 DDG", r.h3.join("|"));
    check("Rechtliches: Anschrift als Zeilen", r.address.join("|") === "Max Muster|Beispielweg 1|12345 Musterstadt", r.address.join("|"));
    const mail = r.links.find((l) => l.href.startsWith("mailto:"));
    check("Rechtliches: E-Mail als mailto-Link", mail?.href === "mailto:max@example.org" && mail.text === "max@example.org", JSON.stringify(mail));
    check("Rechtliches: Verantwortlich mit Namen, Nutzungsübersicht mit Feldern und Löschen per E-Mail",
      r.text.includes("ist Max Muster.") && r.parts.includes("nutzung") && r.text.includes("TMDB-Konto-ID") && r.text.includes("per E-Mail an max@example.org"));
    check("Rechtliches (ausgefüllt): kein horizontales Scrollen, Touch-Ziele ≥ 44 px", !r.scroll && r.inView && !r.small.length && !r.outside.length, JSON.stringify({ small: r.small, out: r.outside }));
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(SHOTS, "legal-filled-390.png") });
    check("Rechtliches (ausgefüllt): keine Fehler, keine Anfrage an den Worker ohne Anmeldung", problems.length === 0, problems.join(" | "));
  } finally {
    await context.close();
  }
  check("Rechtliches: Screenshots gespeichert", ["legal-390.png", "legal-filled-390.png"].every((f) => fs.statSync(path.join(SHOTS, f)).size > 2000));
}
