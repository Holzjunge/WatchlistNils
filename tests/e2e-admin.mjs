// End-to-End-Checks der Nutzer-Übersicht (v15): Tages-Meldung an den Worker, Konto-Menü „Nutzer“ nur für den Admin,
// Admin-Schlüssel (falsch/richtig/entfernen), Kachel und Liste, Löschen mit Rückfrage, leere USAGE_URL, 360 px.
// Wird von tests/e2e.mjs aufgerufen: eigene Browser-Kontexte, js/config.js per Route mit Test-URL, Worker und TMDB
// gemockt (kein Netzwerk).
import fs from "node:fs";
import path from "node:path";

const WORKER = "https://usage.e2e.example";
const ADMIN_KEY = "e2e-admin-schluessel-0123456789abcdef";
const BASE_SETTINGS = { readToken: "READ_AD", accessToken: "acc_ad", sessionId: "sess_ad", accountId: 42, accountObjectId: "obj_ad", detailsListId: 61 };

/** Worker-Daten relativ zu heute (Ortszeit), damit „heute/gestern“ an jedem Tag stimmt. */
function workerUsers() {
  const now = new Date();
  const at = (days, h = 12) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - days, h).toISOString();
  const minsAgo = (m) => new Date(now.getTime() - m * 60000).toISOString();
  return [
    { id: "5", name: "max", device: "other", first: at(500), last: at(12) },
    { id: "7", name: "<b>Anna</b>", device: "iphone", first: at(300), last: at(1) },
    { id: "42", name: "nils.bholz", device: "computer", first: at(400), last: minsAgo(2) },
    { id: "9", name: "lena", device: "android", first: minsAgo(1), last: minsAgo(1) },
  ];
}

/**
 * Kontext mit Mock. username: was TMDB /account liefert; settings: Start-Anmeldung; url: USAGE_URL in config.js
 * (null = echte Datei mit leerer URL).
 */
async function setup({ browser, ORIGIN, PAGE_URL, username, settings, url, viewport = { width: 390, height: 844 } }) {
  const log = { pings: [], gets: [], deletes: [], account: 0, problems: [] };
  let users = workerUsers();
  const json = (route, status, body) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) }).catch(() => {});
  const cors = { "Access-Control-Allow-Origin": ORIGIN, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS" };
  const context = await browser.newContext({ viewport, deviceScaleFactor: 2, serviceWorkers: "block" });
  await context.addInitScript((s) => { if (!localStorage.getItem("watchlist.settings")) localStorage.setItem("watchlist.settings", JSON.stringify(s)); }, settings);
  const realConfig = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), "..", "js", "config.js"), "utf8");
  await context.route("**/*", async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const method = req.method();
    if (u.origin === ORIGIN) {
      if (url != null && u.pathname.endsWith("/js/config.js")) {
        return route.fulfill({ status: 200, contentType: "text/javascript; charset=utf-8", body: realConfig.replace(/export const USAGE_URL = "[^"]*";/, `export const USAGE_URL = ${JSON.stringify(url)};`) });
      }
      return route.continue();
    }
    if (/fonts\.(googleapis|gstatic)\.com/.test(u.hostname)) return route.abort();
    if (u.origin === WORKER) {
      if (url == null) log.problems.push(`Anfrage an den Worker trotz leerer URL: ${method} ${u.pathname}`);
      if (method === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
      if (u.pathname === "/ping" && method === "POST") {
        log.pings.push({ body: JSON.parse(req.postData() || "{}"), type: req.headers()["content-type"] });
        return route.fulfill({ status: 204, headers: cors });
      }
      const auth = req.headers()["authorization"];
      const ok = auth === `Bearer ${ADMIN_KEY}`;
      if (u.pathname === "/users" && method === "GET") {
        log.gets.push(auth);
        return ok ? route.fulfill({ status: 200, contentType: "application/json", headers: cors, body: JSON.stringify({ users }) })
          : route.fulfill({ status: 401, contentType: "application/json", headers: cors, body: '{"error":"unauthorized"}' });
      }
      const m = /^\/users\/([0-9a-f]+)$/.exec(u.pathname);
      if (m && method === "DELETE") {
        log.deletes.push(m[1]);
        if (!ok) return route.fulfill({ status: 401, headers: cors });
        users = users.filter((x) => x.id !== m[1]);
        return route.fulfill({ status: 204, headers: cors });
      }
      log.problems.push(`Worker ungemockt: ${method} ${u.pathname}`);
      return route.fulfill({ status: 404, headers: cors });
    }
    if (u.hostname === "image.tmdb.org") return route.fulfill({ status: 200, contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="15"/>' });
    if (u.hostname !== "api.themoviedb.org") { log.problems.push("Unerwartete Anfrage: " + u.href); return route.abort(); }
    const p = u.pathname;
    if (p.startsWith("/4/")) {
      if (p === "/4/list/61" && method === "GET") return json(route, 200, { name: "Watchlist-App: Gesehen-Details", description: "", page: 1, total_pages: 1, comments: {}, results: [] });
      if (p === "/4/account/obj_ad/lists") return json(route, 200, { page: 1, total_pages: 1, results: [{ id: 61, name: "Watchlist-App: Gesehen-Details" }] });
      log.problems.push(`Ungemockt: ${method} ${p}`);
      return json(route, 404, {});
    }
    const q = p.replace(/^\/3/, "");
    if (q === "/account") { log.account++; return json(route, 200, { id: 42, username }); }
    if (/^\/account\/42\/(watchlist|rated)\/(movies|tv)$/.test(q)) return json(route, 200, { page: 1, total_pages: 1, results: [] });
    if (/^\/watch\/providers\/(movie|tv)$/.test(q)) return json(route, 200, { results: [] });
    log.problems.push(`Ungemockt: ${method} ${q}`);
    return json(route, 404, {});
  });
  const page = await context.newPage();
  page.on("pageerror", (e) => log.problems.push(`Seitenfehler: ${e.message}`));
  page.on("console", (m) => {
    const where = m.location().url || "";
    // 401 der Admin-Abfrage mit falschem Schlüssel ist gewollt (der Browser meldet ihn als Konsolenfehler)
    if (m.type() !== "error" || /fonts\.(googleapis|gstatic)\.com/.test(where) || /401/.test(m.text())) return;
    log.problems.push(`Konsolenfehler: ${m.text()}`);
  });
  return { context, page, log };
}

const store = (page, key) => page.evaluate((k) => localStorage.getItem(k), key);

/** Sichtbare Texte, Versalien, Touch-Ziele und horizontales Scrollen im Nutzer-Dialog. */
function layoutReport(page) {
  return page.evaluate(() => {
    const d = document.getElementById("users-dialog");
    const all = [...d.querySelectorAll("*")].filter((e) => e.getClientRects().length);
    const caps = all.filter((e) => getComputedStyle(e).textTransform === "uppercase"
      || [...e.childNodes].some((n) => n.nodeType === 3 && /[A-ZÄÖÜ]{4,}/.test(n.textContent) && n.textContent === n.textContent.toUpperCase()));
    const small = [...d.querySelectorAll("button, input, [role=menuitem]")].filter((e) => e.getClientRects().length)
      .map((e) => { const r = e.getBoundingClientRect(); return { t: e.id || e.className || e.textContent, w: r.width, h: r.height }; })
      .filter((r) => r.w < 44 || r.h < 44);
    const dr = d.getBoundingClientRect();
    return {
      caps: caps.map((e) => e.className || e.tagName), small,
      scroll: document.documentElement.scrollWidth > document.documentElement.clientWidth || d.scrollWidth > d.clientWidth,
      inView: dr.left >= 0 && dr.right <= innerWidth,
      arrows: /→/.test(d.textContent),
    };
  });
}

export async function runAdminE2E({ browser, ORIGIN, PAGE_URL, SHOTS, check }) {
  // ---------- 1. Admin mit eingerichteter URL: Meldung, Menü, Schlüssel, Kachel, Liste, Löschen ----------
  let { context, page, log } = await setup({ browser, ORIGIN, PAGE_URL, username: "nils.bholz", settings: BASE_SETTINGS, url: `${WORKER}/` });
  try {
    await page.goto(PAGE_URL);
    await page.waitForSelector("#app:not([hidden])");
    await page.waitForFunction(() => !document.getElementById("account-users").hidden);
    await page.waitForTimeout(300);
    check("Nutzer: ältere Session holt den Benutzernamen einmal und merkt ihn", log.account === 1
      && JSON.parse(await store(page, "watchlist.settings")).username === "nils.bholz", String(log.account));
    check("Nutzer: genau eine Meldung mit korrektem Body (id, name, Gerät)", log.pings.length === 1
      && JSON.stringify(log.pings[0].body) === JSON.stringify({ id: "42", name: "nils.bholz", device: "computer" })
      && /^text\/plain/.test(log.pings[0].type), JSON.stringify(log.pings));
    const today = await page.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; });
    check("Nutzer: Tag der Meldung gemerkt", await store(page, "watchlist.usagePing") === JSON.stringify({ id: "42", day: today }));
    await page.reload();
    await page.waitForSelector("#app:not([hidden])");
    await page.waitForTimeout(400);
    check("Nutzer: zweiter Start am selben Tag meldet nicht erneut, kein weiteres /account", log.pings.length === 1 && log.account === 1, `${log.pings.length}/${log.account}`);
    await page.evaluate(() => localStorage.setItem("watchlist.usagePing", JSON.stringify({ id: "42", day: "2000-01-01" })));
    await page.reload();
    await page.waitForSelector("#app:not([hidden])");
    await page.waitForTimeout(400);
    check("Nutzer: an einem neuen Tag wird wieder gemeldet", log.pings.length === 2, String(log.pings.length));

    // Menüeintrag
    await page.click("#account-btn");
    const item = await page.evaluate(() => {
      const b = document.getElementById("account-users");
      const r = b.getBoundingClientRect();
      return { text: b.textContent, icon: !!b.querySelector("svg.icon-users"), h: r.height };
    });
    check("Nutzer: Admin sieht „Nutzer“ mit Icon im Konto-Menü", item.text === "Nutzer" && item.icon && item.h >= 44, JSON.stringify(item));
    await page.click("#account-users");
    await page.waitForSelector("#users-dialog[open] #users-key");
    check("Nutzer: ohne Schlüssel Eingabefeld „Admin-Schlüssel“ und „Speichern“, kein „…“", await page.isVisible("label[for=users-key]")
      && (await page.textContent("label[for=users-key]")) === "Admin-Schlüssel" && (await page.textContent("#users-key-save")) === "Speichern"
      && await page.isHidden("#users-more-wrap") && (await page.evaluate(() => document.activeElement?.id)) === "users-key");

    // Falscher Schlüssel
    await page.fill("#users-key", "falsch");
    await page.press("#users-key", "Enter");
    await page.waitForSelector("#users-key-msg.error");
    check("Nutzer: falscher Schlüssel → „Schlüssel stimmt nicht“, nichts gespeichert", (await page.textContent("#users-key-msg")) === "Schlüssel stimmt nicht"
      && (await store(page, "watchlist.adminKey")) === null && log.gets.at(-1) === "Bearer falsch");

    // Richtiger Schlüssel
    await page.fill("#users-key", ADMIN_KEY);
    await page.click("#users-key-save");
    await page.waitForSelector(".users-list .users-row");
    check("Nutzer: richtiger Schlüssel wird gespeichert, „…“ der Seite sichtbar", (await store(page, "watchlist.adminKey")) === ADMIN_KEY && await page.isVisible("#users-more"));
    const tile = await page.evaluate(() => ({
      num: document.querySelector(".users-num")?.textContent, label: document.querySelector(".users-num-label")?.textContent,
      sub: document.querySelector(".users-sub")?.textContent,
    }));
    check("Nutzer: Kachel „4 Konten verbunden“, „3 in den letzten 7 Tagen aktiv · 1 neu diesen Monat“", tile.num === "4" && tile.label === "Konten verbunden"
      && tile.sub === "3 in den letzten 7 Tagen aktiv · 1 neu diesen Monat", JSON.stringify(tile));
    const rows = await page.$$eval(".users-row", (els) => els.map((r) => ({
      id: r.dataset.id, name: r.querySelector(".users-name").textContent, meta: r.querySelector(".users-meta").textContent,
      icon: r.querySelector(".users-device svg")?.getAttribute("class"), device: r.querySelector(".users-device .visually-hidden").textContent,
      bold: !!r.querySelector(".users-name b"),
    })));
    check("Nutzer: Liste nach „zuletzt aktiv“ sortiert", rows.map((r) => r.id).join(",") === "9,42,7,5", rows.map((r) => r.id).join(","));
    check("Nutzer: eigenes Konto mit „(du)“, nur dort", rows[1].name === "nils.bholz (du)" && rows.filter((r) => r.name.includes("(du)")).length === 1, rows.map((r) => r.name).join("|"));
    check("Nutzer: Namen nur als Text (kein <b>)", rows[2].name === "<b>Anna</b>" && !rows.some((r) => r.bold));
    check("Nutzer: relative Angaben heute, gestern, vor 12 Tagen und „seit“", /^seit \d\d\.\d\d\.\d{4} · zuletzt heute$/.test(rows[0].meta)
      && rows[2].meta.endsWith("· zuletzt gestern") && rows[3].meta.endsWith("· zuletzt vor 12 Tagen"), rows.map((r) => r.meta).join("|"));
    check("Nutzer: Geräte-Icons Handy/Laptop mit Text für Screenreader", rows[0].icon.includes("icon-phone") && rows[1].icon.includes("icon-laptop")
      && rows[2].icon.includes("icon-phone") && rows[3].icon.includes("icon-laptop")
      && rows.map((r) => r.device).join("|") === "Android|Computer|iPhone|Unbekanntes Gerät", JSON.stringify(rows.map((r) => [r.icon, r.device])));

    await page.evaluate(() => document.activeElement?.blur());
    await page.waitForTimeout(250);
    await page.evaluate(() => document.querySelectorAll("#toasts .toast").forEach((t) => t.remove()));
    await page.screenshot({ path: path.join(SHOTS, "nutzer-390.png") });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(SHOTS, "nutzer-1280.png") });

    // 360 px: kein Scrollen, keine Versalien, Touch-Ziele
    await page.setViewportSize({ width: 360, height: 740 });
    await page.waitForTimeout(150);
    let rep = await layoutReport(page);
    check("Nutzer bei 360 px: kein horizontales Scrollen, Dialog im Bild", !rep.scroll && rep.inView, JSON.stringify(rep));
    check("Nutzer: keine Versalien, kein „→“", rep.caps.length === 0 && !rep.arrows, JSON.stringify(rep.caps));
    check("Nutzer: Touch-Ziele mindestens 44 px", rep.small.length === 0, JSON.stringify(rep.small));

    // Löschen mit Rückfrage: Abbrechen löscht nichts, OK löscht
    const anna = page.locator('.users-row[data-id="7"]');
    await anna.locator(".users-row-more").click();
    const menuItem = anna.locator('[role=menuitem]');
    check("Nutzer: „…“ der Zeile mit „Eintrag löschen“", (await menuItem.textContent()) === "Eintrag löschen" && await menuItem.isVisible());
    let asked = "";
    page.once("dialog", (d) => { asked = d.message(); d.dismiss(); });
    await menuItem.click();
    await page.waitForTimeout(200);
    check("Nutzer: Rückfrage nennt den Namen, Abbrechen löscht nichts", asked.includes("„<b>Anna</b>“") && log.deletes.length === 0
      && (await page.locator(".users-row").count()) === 4, asked);
    page.once("dialog", (d) => d.accept());
    await anna.locator(".users-row-more").click();
    await menuItem.click();
    await page.waitForFunction(() => document.querySelectorAll(".users-row").length === 3);
    check("Nutzer: Löschen schickt DELETE mit Schlüssel, Zeile weg, Kachel 3", log.deletes.join() === "7" && (await page.textContent(".users-num")) === "3"
      && (await page.textContent(".users-num-label")) === "Konten verbunden");
    rep = await layoutReport(page);
    check("Nutzer: Zeilen-Menü 44 px hoch (Löschen-Eintrag)", rep.small.length === 0, JSON.stringify(rep.small));

    // „…“ der Seite: Aktualisieren, Admin-Schlüssel entfernen
    const getsBefore = log.gets.length;
    await page.click("#users-more");
    check("Nutzer: „…“ der Seite mit Aktualisieren und Admin-Schlüssel entfernen", (await page.$$eval("#users-menu [role=menuitem]", (els) => els.map((e) => e.textContent))).join("|")
      === "Aktualisieren|Admin-Schlüssel entfernen");
    await page.click("#users-refresh");
    await page.waitForSelector(".users-list .users-row");
    check("Nutzer: Aktualisieren lädt neu", log.gets.length === getsBefore + 1, `${log.gets.length}`);
    await page.click("#users-more");
    page.once("dialog", (d) => d.accept());
    await page.click("#users-forget");
    await page.waitForSelector("#users-key");
    check("Nutzer: Admin-Schlüssel entfernen → Eingabefeld, nichts mehr gespeichert", (await store(page, "watchlist.adminKey")) === null && await page.isHidden("#users-more-wrap"));

    // Gespeicherter, inzwischen falscher Schlüssel
    await page.evaluate(() => localStorage.setItem("watchlist.adminKey", "alter-schluessel"));
    await page.click("#users-close");
    check("Nutzer: Schließen schließt den Dialog", !(await page.evaluate(() => document.getElementById("users-dialog").open)));
    await page.click("#account-btn");
    await page.click("#account-users");
    await page.waitForSelector("#users-key-msg.error");
    check("Nutzer: gespeicherter falscher Schlüssel → Meldung und Schlüssel vergessen", (await page.textContent("#users-key-msg")) === "Schlüssel stimmt nicht"
      && (await store(page, "watchlist.adminKey")) === null);
    await page.keyboard.press("Escape");

    // Abmelden: Eintrag weg, Benutzername vergessen
    await page.setViewportSize({ width: 390, height: 844 });
    await page.click("#account-btn");
    await page.click("#logout-btn");
    await page.waitForSelector("#setup:not([hidden])");
    check("Nutzer: Abmelden blendet den Eintrag aus und vergisst den Benutzernamen", await page.evaluate(() => document.getElementById("account-users").hidden
      && JSON.parse(localStorage.getItem("watchlist.settings")).username === null));
    check("Nutzer (Admin): keine Konsolenfehler, keine unerwarteten Anfragen", log.problems.length === 0, log.problems.join(" | "));
  } finally {
    await context.close();
  }

  // ---------- 2. Kein Admin: Meldung ja, Eintrag nein ----------
  ({ context, page, log } = await setup({ browser, ORIGIN, PAGE_URL, username: "anna", settings: BASE_SETTINGS, url: WORKER }));
  try {
    await page.goto(PAGE_URL);
    await page.waitForSelector("#app:not([hidden])");
    await page.waitForFunction(() => JSON.parse(localStorage.getItem("watchlist.settings")).username === "anna");
    await page.waitForTimeout(300);
    await page.click("#account-btn");
    check("Nutzer: Nicht-Admin sieht keinen Eintrag „Nutzer“", await page.isHidden("#account-users")
      && !(await page.$$eval("#account-menu [role=menuitem]", (els) => els.filter((e) => e.getClientRects().length).map((e) => e.textContent))).includes("Nutzer"));
    check("Nutzer: Nicht-Admin meldet trotzdem einmal (Name anna)", log.pings.length === 1 && log.pings[0].body.name === "anna", JSON.stringify(log.pings));
    check("Nutzer (Nicht-Admin): keine Konsolenfehler, keine unerwarteten Anfragen", log.problems.length === 0, log.problems.join(" | "));
  } finally {
    await context.close();
  }

  // ---------- 3. Leere USAGE_URL (echte js/config.js): keine Meldung, Hinweis „Noch nicht eingerichtet“ ----------
  ({ context, page, log } = await setup({ browser, ORIGIN, PAGE_URL, username: "nils.bholz", settings: { ...BASE_SETTINGS, username: "nils.bholz" }, url: null, viewport: { width: 360, height: 740 } }));
  try {
    await page.goto(PAGE_URL);
    await page.waitForSelector("#app:not([hidden])");
    await page.waitForTimeout(500);
    check("Nutzer: leere URL sendet keine Meldung, gespeicherter Name ohne /account", log.pings.length === 0 && log.account === 0
      && (await store(page, "watchlist.usagePing")) === null, `${log.pings.length}/${log.account}`);
    await page.click("#account-btn");
    await page.click("#account-users");
    await page.waitForSelector("#users-dialog[open] .users-note");
    check("Nutzer: leere URL zeigt „Noch nicht eingerichtet“ ohne Eingabefeld", (await page.textContent(".users-note")) === "Noch nicht eingerichtet: siehe Anleitung in docs/nutzer-einrichten.md"
      && (await page.locator("#users-key").count()) === 0 && await page.isHidden("#users-more-wrap"));
    const rep = await layoutReport(page);
    check("Nutzer-Hinweis bei 360 px: kein Scrollen, Ziele ≥ 44 px", !rep.scroll && rep.small.length === 0, JSON.stringify(rep));
    await page.keyboard.press("Escape");
    check("Nutzer: Esc schließt den Dialog", !(await page.evaluate(() => document.getElementById("users-dialog").open)));
    check("Nutzer (leere URL): keine Konsolenfehler, keine Anfrage an den Worker", log.problems.length === 0 && log.gets.length === 0, log.problems.join(" | "));
  } finally {
    await context.close();
  }
}
