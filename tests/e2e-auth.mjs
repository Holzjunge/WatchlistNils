// End-to-End-Checks für 401: Ein Nebenpfad (/account/…/rated/tv) antwortet 401, /account aber 200 → angemeldet
// bleiben, Hinweis mit Kontext. Danach auch /account 401 → Einrichtung mit „Technische Info“; neue Anmeldung löscht sie.
// Nebenbei: die Schrift kommt lokal aus ./fonts/ (keine Anfrage an Google Fonts).
// Wird von tests/e2e.mjs aufgerufen (eigener Browser-Kontext, eigener TMDB-Mock, kein Netzwerk).

const SETTINGS = { readToken: "READ_AU", accessToken: "acc_au", sessionId: "sess_au", accountId: 42, accountObjectId: "obj_au", detailsListId: 61, username: "nils" };
const DENIED = { status_code: 3, status_message: "Authentication failed: You do not have permissions to access the service." };

export async function runAuthE2E({ browser, ORIGIN, PAGE_URL, check }) {
  const problems = [];
  let accountFails = false;
  let ratedTvFails = true;
  let accountCalls = 0;
  const json = (route, status, body) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) }).catch(() => {});

  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: "block" });
  await context.addInitScript((s) => { if (!localStorage.getItem("watchlist.settings")) localStorage.setItem("watchlist.settings", JSON.stringify(s)); }, SETTINGS);
  await context.route("**/*", async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const method = req.method();
    if (u.origin === ORIGIN) return route.continue();
    if (/fonts\.(googleapis|gstatic)\.com/.test(u.hostname)) return route.abort();
    if (u.hostname === "image.tmdb.org") return route.fulfill({ status: 200, contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="15"/>' });
    if (u.hostname === "www.themoviedb.org" && u.pathname === "/auth/access") return route.fulfill({ status: 302, headers: { location: PAGE_URL } });
    if (u.hostname !== "api.themoviedb.org") { problems.push("Unerwartete Anfrage: " + u.href); return route.abort(); }
    const p = u.pathname;
    if (p === "/4/auth/request_token" && method === "POST") return json(route, 200, { success: true, request_token: "tok_au" });
    if (p === "/4/auth/access_token" && method === "POST") return json(route, 200, { success: true, access_token: "acc_au", account_id: "obj_au" });
    if (p === "/3/authentication/session/convert/4" && method === "POST") return json(route, 200, { success: true, session_id: "sess_au" });
    if (p.startsWith("/4/")) {
      if (p === "/4/list/61" && method === "GET") return json(route, 200, { name: "Watchlist-App: Gesehen-Details", description: "", page: 1, total_pages: 1, comments: {}, results: [] });
      if (p === "/4/account/obj_au/lists") return json(route, 200, { page: 1, total_pages: 1, results: [{ id: 61, name: "Watchlist-App: Gesehen-Details" }] });
      problems.push(`Ungemockt: ${method} ${p}`);
      return json(route, 404, {});
    }
    const q = p.replace(/^\/3/, "");
    if (q === "/account") { accountCalls++; return accountFails ? json(route, 401, DENIED) : json(route, 200, { id: 42, username: "nils" }); }
    if (q === "/account/42/rated/tv" && ratedTvFails) return json(route, 401, DENIED);
    if (/^\/account\/42\/(watchlist|rated)\/(movies|tv)$/.test(q)) return json(route, 200, { page: 1, total_pages: 1, results: [] });
    if (/^\/watch\/providers\/(movie|tv)$/.test(q)) return json(route, 200, { results: [] });
    problems.push(`Ungemockt: ${method} ${q}`);
    return json(route, 404, {});
  });

  const page = await context.newPage();
  const fontHosts = []; // Anfragen an Google Fonts (dürfen seit der lokalen Schrift nicht mehr vorkommen)
  const fontFiles = []; // geladene lokale Schriftdateien
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (/fonts\.(googleapis|gstatic)\.com/.test(u.hostname)) fontHosts.push(u.href);
    if (u.origin === ORIGIN && u.pathname.endsWith(".woff2")) fontFiles.push(u.pathname);
  });
  page.on("pageerror", (e) => problems.push(`Seitenfehler: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() !== "error" || /401/.test(m.text()) || /fonts\.(googleapis|gstatic)\.com/.test(m.location().url || "")) return;
    problems.push(`Konsolenfehler: ${m.text()}`);
  });
  const settings = () => page.evaluate(() => JSON.parse(localStorage.getItem("watchlist.settings")));
  try {
    // 1. Nebenpfad 401, /account 200: angemeldet bleiben, Hinweis nennt Kontext und TMDB-Text
    await page.goto(PAGE_URL);
    await page.waitForSelector("#app:not([hidden])");
    const toast = page.locator("#toasts .toast.error", { hasText: "Gesehen laden: TMDB verweigert den Zugriff" });
    await toast.waitFor();
    check("401 auf Nebenpfad: Hinweis mit Kontext und TMDB-Text",
      (await toast.textContent()) === "Gesehen laden: TMDB verweigert den Zugriff (Authentication failed: You do not have permissions to access the service).",
      await toast.textContent());
    await page.waitForTimeout(400);
    // Schrift lokal: Bricolage Grotesque (800, wie Überschriften) geladen, kein Abruf bei Google Fonts
    await page.evaluate(() => document.fonts.ready);
    const font = await page.evaluate(() => ({
      check: document.fonts.check('800 20px "Bricolage Grotesque"'),
      loaded: [...document.fonts].some((f) => f.family.replace(/"/g, "") === "Bricolage Grotesque" && f.status === "loaded"),
    }));
    check("Schrift lokal: Bricolage Grotesque geladen, aus ./fonts/, keine Anfrage an Google Fonts",
      font.check && font.loaded && fontFiles.some((f) => f.includes("/fonts/bricolage-")) && fontHosts.length === 0,
      JSON.stringify({ font, fontFiles, fontHosts }));
    const st = await settings();
    check("401 auf Nebenpfad: weiter angemeldet, keine Einrichtung", st.sessionId === "sess_au" && st.accessToken === "acc_au"
      && await page.isVisible("#app") && await page.isHidden("#setup"), JSON.stringify(st));
    check("401 auf Nebenpfad: genau eine Gegenprobe /account", accountCalls === 1, String(accountCalls));
    check("401 auf Nebenpfad: keine Technische Info gemerkt", await page.evaluate(() => localStorage.getItem("watchlist.lastAuthError") === null));

    // 2. Auch /account 401: echte Abmeldung mit Technischer Info (Pfad ohne Konto-ID, ohne Session)
    accountFails = true;
    await page.reload();
    await page.waitForSelector("#setup:not([hidden])");
    check("Gegenprobe 401: Einrichtung mit Meldung", (await page.textContent("#setup-message")).includes("abgelaufen"));
    const tech = await page.textContent("#setup-tech");
    check("Gegenprobe 401: Technische Info mit Kontext, Pfad und Code", tech === "Technische Info: Gesehen laden – /3/account/…/rated/tv – Code 3"
      && await page.isVisible("#setup-tech"), tech);
    const stored = await page.evaluate(() => localStorage.getItem("watchlist.lastAuthError"));
    check("Technische Info ohne Token, Session oder Konto-ID", !/sess_au|acc_au|READ_AU|\/42\//.test(stored), stored);
    const after = await settings();
    check("Gegenprobe 401: Session gelöscht", after.sessionId === null && after.accessToken === null && after.readToken === "READ_AU");

    // 3. Neu anmelden (alles wieder ok): Technische Info verschwindet
    accountFails = false;
    ratedTvFails = false;
    await page.click("#login-btn");
    await page.waitForSelector("#app:not([hidden])");
    check("Nach neuer Anmeldung: Technische Info gelöscht", await page.evaluate(() => localStorage.getItem("watchlist.lastAuthError") === null)
      && (await page.textContent("#setup-tech")) === "" && await page.isHidden("#setup-tech"));
    check("401-Checks: keine Konsolenfehler, keine unerwarteten Anfragen", problems.length === 0, problems.join(" | "));
  } finally {
    await context.close();
  }
}
