// End-to-End-Checks für die Menüs (js/views/menu.js): Konto-Menü im Kopf per Tastatur und Maus, Einträge
// „Meine Dienste“ und „Seh-Verlauf importieren“, Abmelden rot und abgesetzt, 360 px. Läuft auf der Seite des
// Haupttests (tests/e2e.mjs) und hinterlässt sie wie vorgefunden (Meine Liste, alle Menüs zu).

const focusedId = (page) => page.evaluate(() => document.activeElement?.id || "");
const menuOpen = (page, id) => page.evaluate((m) => !document.getElementById(m).hidden, id);

/** Gemeinsame Tastatur-Prüfung für ein Menü: Öffnen, Pfeile mit Umlauf, Home/End, Esc mit Fokus-Rückkehr. */
export async function checkMenuKeys({ page, check, trigger, menu, label }) {
  const items = await page.$$eval(`#${menu} [role^="menuitem"]`, (els) => els.filter((e) => !e.hidden && !e.disabled).map((e) => e.id || e.dataset.value));
  const idOf = () => page.evaluate(() => document.activeElement?.id || document.activeElement?.dataset?.value || "");
  await page.focus(`#${trigger}`);
  await page.keyboard.press("Enter");
  check(`${label}: Enter öffnet, aria-expanded=true`, await menuOpen(page, menu) && (await page.getAttribute(`#${trigger}`, "aria-expanded")) === "true");
  const first = await idOf();
  check(`${label}: Fokus auf dem ersten (bzw. markierten) Eintrag`, items.includes(first), first);
  await page.keyboard.press("End");
  check(`${label}: End → letzter Eintrag`, (await idOf()) === items.at(-1), await idOf());
  await page.keyboard.press("ArrowDown");
  check(`${label}: Pfeil runter am Ende springt zum ersten`, (await idOf()) === items[0], await idOf());
  await page.keyboard.press("ArrowUp");
  check(`${label}: Pfeil hoch am Anfang springt zum letzten`, (await idOf()) === items.at(-1), await idOf());
  await page.keyboard.press("Home");
  check(`${label}: Home → erster Eintrag`, (await idOf()) === items[0], await idOf());
  if (items.length > 1) {
    await page.keyboard.press("ArrowDown");
    check(`${label}: Pfeil runter → zweiter Eintrag`, (await idOf()) === items[1], await idOf());
  }
  await page.keyboard.press("Escape");
  check(`${label}: Esc schließt, Fokus zurück auf dem Knopf`, !(await menuOpen(page, menu)) && (await focusedId(page)) === trigger
    && (await page.getAttribute(`#${trigger}`, "aria-expanded")) === "false");
  await page.keyboard.press("ArrowUp");
  check(`${label}: Pfeil hoch auf dem Knopf öffnet beim letzten Eintrag`, await menuOpen(page, menu) && (await idOf()) === items.at(-1), await idOf());
  await page.keyboard.press("Escape");
}

export async function runAccountMenuE2E({ page, check }) {
  check("Konto: kein „Abmelden“-Text im Kopf, runder Knopf mit Icon und Namen „Konto“", await page.evaluate(() => {
    const b = document.getElementById("account-btn");
    const r = b.getBoundingClientRect();
    return b.getAttribute("aria-label") === "Konto" && b.getAttribute("aria-haspopup") === "menu" && !!b.querySelector("svg.icon-user")
      && r.width >= 44 && r.height >= 44 && document.getElementById("logout-btn").closest("[hidden]") !== null;
  }));
  await checkMenuKeys({ page, check, trigger: "account-btn", menu: "account-menu", label: "Konto-Menü" });

  await page.click("#account-btn");
  check("Konto-Menü: Einträge Meine Dienste, Seh-Verlauf importieren, Impressum & Datenschutz, Abmelden (kein „Nutzer“ ohne Admin)", (await page.$$eval("#account-menu [role=menuitem]", (els) => els.filter((e) => !e.hidden).map((e) => e.textContent)))
    .join("|") === "Meine Dienste|Seh-Verlauf importieren|Impressum & Datenschutz|Abmelden");
  const look = await page.evaluate(() => {
    const out = document.getElementById("logout-btn");
    const sep = out.previousElementSibling;
    const m = document.getElementById("account-menu").getBoundingClientRect();
    return { red: getComputedStyle(out).color, sep: sep?.getAttribute("role"), inView: m.left >= 0 && m.right <= innerWidth };
  });
  check("Konto-Menü: Abmelden rot und durch eine Linie abgesetzt", look.red === "rgb(255, 138, 122)" && look.sep === "separator", JSON.stringify(look));
  check("Konto-Menü: liegt ganz im Bild", look.inView);
  if (process.env.SHOT_DIR) { await page.waitForTimeout(300); await page.screenshot({ path: `${process.env.SHOT_DIR}/menu-konto-390.png` }); } // nur zur Durchsicht
  await page.mouse.click(5, 400);
  check("Konto-Menü: Klick daneben schließt", !(await menuOpen(page, "account-menu")));

  await page.click("#account-btn");
  await page.click("#account-providers");
  await page.waitForSelector("#providers-dialog[open]");
  check("Konto-Menü: „Meine Dienste“ öffnet den Dialog, Menü zu", !(await menuOpen(page, "account-menu")));
  await page.click("#providers-cancel");
  check("Konto-Menü: nach dem Dialog Fokus wieder auf dem Konto-Knopf", (await focusedId(page)) === "account-btn", await focusedId(page));

  await page.click("#account-btn");
  await page.click("#account-import");
  await page.waitForSelector("#import-view:not([hidden])");
  check("Konto-Menü: „Seh-Verlauf importieren“ öffnet Gesehen mit dem Import", await page.isVisible("#seen-view")
    && (await page.getAttribute('#tabs [data-view="seen"]', "aria-current")) === "page");
  await page.click("#import-back");
  await page.click('#tabs [data-view="list"]');

  await page.setViewportSize({ width: 360, height: 740 });
  await page.click("#account-btn");
  check("Konto-Menü: 360 px im Bild, kein horizontales Scrollen", await page.evaluate(() => {
    const r = document.getElementById("account-menu").getBoundingClientRect();
    return r.left >= 0 && r.right <= innerWidth && document.documentElement.scrollWidth <= document.documentElement.clientWidth;
  }));
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => document.activeElement?.blur()); // kein Fokusring in den Screenshots
}

/** Abmelden über das Konto-Menü (ersetzt den früheren Knopf im Kopf). */
export async function logout(page) {
  await page.click("#account-btn");
  await page.click("#logout-btn");
}

/** Eintrag eines Menüs wählen: Knopf öffnen, dann klicken (ersetzt den früher sichtbaren Knopf). */
export async function menuClick(page, trigger, item) {
  await page.click(`#${trigger}`);
  await page.click(`#${item}`);
}

/** Sortierung über das Sortier-Menü wählen (ersetzt selectOption auf dem früheren <select>). */
export async function sortBy(page, tab, key) {
  await page.click(`#${tab}-sort`);
  await page.click(`#${tab}-sort-menu [data-value="${key}"]`);
}

/** Gewählte Sortierung (data-value des Knopfs, ersetzt inputValue des <select>). */
export const sortValue = (page, tab) => page.getAttribute(`#${tab}-sort`, "data-value");
