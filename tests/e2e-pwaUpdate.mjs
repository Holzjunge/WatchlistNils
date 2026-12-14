// PWA-Updates (von tests/e2e-pwa.mjs aufgerufen, Seite ist schon vom SW gesteuert):
// 1. Deploy mit kurzem Server-Fehler: neue app.js braucht einen neuen Export aus ui.js, ui.js liefert einmal 503 →
//    der neue SW installiert nicht, die App läuft unverändert aus dem alten Cache (kein Mischstand).
// 2. Zweiter Versuch klappt → neue Version wartet → Hinweis; beim nächsten Start wird sie sofort aktiv (ein Neuladen).
// 3. Neue Version während der Sitzung → „Neu laden“ → genau ein Neuladen, alter Shell-Cache weg.
import fs from "node:fs";
import path from "node:path";

const shellCaches = (page) => page.evaluate(async () => (await caches.keys()).filter((n) => n.startsWith("wl-shell-")));
const deployMark = (page) => page.evaluate(() => document.documentElement.dataset.deploy || null);

export async function runPwaUpdateE2E({ page, check, overrides, ROOT, problems }) {
  const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
  const core = read("sw-core.js");
  const withVersion = (v) => core.replace(/const VERSION = "[^"]*";/, `const VERSION = "${v}";`);
  const [startCache] = await shellCaches(page);
  const loads = [];
  page.on("load", () => loads.push(Date.now()));
  const update = () => page.evaluate(async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    try { await reg.update(); } catch { /* Installation fehlgeschlagen */ }
    // warten, bis keine Installation mehr läuft
    for (let i = 0; i < 50 && reg.installing; i++) await new Promise((r) => setTimeout(r, 100));
    return { waiting: !!reg.waiting };
  });
  const errorsBefore = problems.length;

  // ---------- 1. Deploy A, ui.js einmal 503 ----------
  overrides.set("js/app.js", read("js/app.js").replace('import { $, ', 'import { deployA, $, ') + "\ndocument.documentElement.dataset.deploy = String(deployA);\n");
  overrides.set("js/ui.js", { status: 503 });
  overrides.set("sw-core.js", withVersion("e2e00000000a"));
  const st1 = await update();
  check("PWA-Update: Shell-Datei mit 503 → neue Version installiert nicht", !st1.waiting && JSON.stringify(await shellCaches(page)).includes(startCache), JSON.stringify(st1));
  loads.length = 0;
  await page.reload();
  await page.waitForSelector("#list-grid .card-title");
  await page.waitForTimeout(500);
  // SW-Aufträge laufen nacheinander: dieses register() endet erst nach dem der App (deren Update-Versuch lädt die
  // ganze Shell). Sonst sähe die App auf langsamen Rechnern beim Start schon die Version aus Schritt 2 als wartend.
  await page.evaluate(() => navigator.serviceWorker.register("./sw.js", { scope: "./", updateViaCache: "none" }).then(() => {}, () => {}));
  check("PWA-Update: App läuft weiter komplett aus der alten Version (kein Mischstand, keine Fehler)",
    (await deployMark(page)) === null && problems.length === errorsBefore && loads.length === 1, problems.slice(errorsBefore).join(" | "));

  // ---------- 2. Server wieder in Ordnung → wartet → nächster Start aktiviert sofort ----------
  overrides.set("js/ui.js", read("js/ui.js") + "\nexport const deployA = 1;\n");
  const st2 = await update();
  const toast = page.locator("#toasts .toast", { hasText: "Neue Version verfügbar" });
  await toast.waitFor({ timeout: 10000 });
  check("PWA-Update: neue Version wartet, Hinweis „Neue Version verfügbar“ mit „Neu laden“", st2.waiting && (await toast.locator("button").textContent()) === "Neu laden");
  // Nächster Start: die wartende Version wird sofort aktiv. Entweder schickt die App skip-waiting und lädt einmal
  // neu (2 Ladevorgänge), oder Chromium aktiviert sie schon beim Neuladen selbst (1 Ladevorgang). Nie gemischt.
  loads.length = 0;
  await page.reload();
  for (let i = 0; i < 30 && (await deployMark(page).catch(() => null)) !== "1"; i++) await page.waitForTimeout(100);
  await page.waitForSelector("#list-grid .card-title");
  await page.waitForTimeout(800);
  check("PWA-Update: beim nächsten Start ist die neue Version aktiv (neue app.js + ui.js, höchstens ein zusätzliches Neuladen)",
    (await deployMark(page)) === "1" && loads.length >= 1 && loads.length <= 2 && problems.length === errorsBefore, `${loads.length} | ${problems.slice(errorsBefore).join(" | ")}`);
  check("PWA-Update: alter Shell-Cache aufgeräumt", JSON.stringify(await shellCaches(page)) === '["wl-shell-e2e00000000a"]', JSON.stringify(await shellCaches(page)));

  // ---------- 3. Während der Sitzung: „Neu laden“ ----------
  overrides.set("sw-core.js", withVersion("e2e00000000b"));
  await update();
  await toast.waitFor({ timeout: 10000 });
  loads.length = 0;
  await toast.locator("button").click();
  await page.waitForFunction(async () => JSON.stringify((await caches.keys()).filter((n) => n.startsWith("wl-shell-"))) === '["wl-shell-e2e00000000b"]', null, { timeout: 10000 });
  await page.waitForSelector("#list-grid .card-title");
  await page.waitForTimeout(800);
  check("PWA-Update: „Neu laden“ lädt genau einmal neu (auch kurz nach einem automatischen Neuladen)", loads.length === 1, String(loads.length));
  check("PWA-Update: kein weiterer Hinweis nach dem Neuladen", (await page.locator("#toasts .toast", { hasText: "Neue Version" }).count()) === 0);

  // ---------- 4. Zwei Tabs: der andere aktiviert die neue Version, „Neu laden“ hier lädt trotzdem sofort ----------
  const tab = await page.context().newPage();
  tab.on("pageerror", (e) => problems.push(`Seitenfehler (zweiter Tab): ${e.message}`));
  await tab.goto(page.url());
  await tab.waitForSelector("#list-grid .card-title");
  overrides.set("sw-core.js", withVersion("e2e00000000c"));
  await update();
  const tabToast = tab.locator("#toasts .toast", { hasText: "Neue Version verfügbar" });
  await toast.waitFor({ timeout: 10000 });
  await tabToast.waitFor({ timeout: 10000 });
  loads.length = 0;
  await tabToast.locator("button").click();
  await page.waitForFunction(async () => JSON.stringify((await caches.keys()).filter((n) => n.startsWith("wl-shell-"))) === '["wl-shell-e2e00000000c"]', null, { timeout: 10000 });
  await page.waitForFunction(async () => (await navigator.serviceWorker.getRegistration()).active?.scriptURL && !!navigator.serviceWorker.controller);
  check("PWA-Update: anderer Tab hat aktiviert – hier nur ein Hinweis, kein ungefragtes Neuladen",
    loads.length === 0 && (await toast.count()) === 1, `${loads.length} ${await toast.count()}`);
  loads.length = 0;
  await toast.locator("button").click(); // SW ist schon aktiv: skip-waiting wäre wirkungslos
  for (let i = 0; i < 50 && loads.length < 1; i++) await page.waitForTimeout(100);
  await page.waitForSelector("#list-grid .card-title");
  await page.waitForTimeout(500);
  check("PWA-Update: „Neu laden“ bei schon aktiver Version lädt sofort genau einmal neu", loads.length === 1, String(loads.length));
  await tab.close();
  return "wl-shell-e2e00000000c";
}
