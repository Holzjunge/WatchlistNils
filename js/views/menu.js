// Gemeinsames Menü hinter einem Knopf (Konto, Sortieren, „…“): <button aria-haspopup="menu" aria-expanded> plus
// <div role="menu" hidden> mit Einträgen role="menuitem" / "menuitemradio" / "menuitemcheckbox".
// Tastatur: Enter/Leertaste/Pfeil öffnet, Pfeile/Home/End bewegen (mit Umlauf), Esc schließt, der Fokus geht zurück
// zum Knopf. Ein Klick auf einen Eintrag schließt das Menü zuerst (Fokus auf den Knopf), dann läuft seine Aktion –
// so kehrt der Fokus nach einem Dialog an eine sichtbare Stelle zurück. Das Tastatur-Modell liegt in js/menuKeys.js.
import { menuTarget, openTarget } from "../menuKeys.js";

let current = null; // offenes Menü: {trigger, menu, close}
let outsideBound = false;

/** Klick außerhalb schließt das offene Menü (ohne den Fokus zu verschieben); einmal beim ersten Menü verdrahtet. */
function bindOutside() {
  if (outsideBound) return;
  outsideBound = true;
  document.addEventListener("pointerdown", (e) => {
    if (!current) return;
    if (current.menu.contains(e.target) || current.trigger.contains(e.target)) return;
    current.close();
  }, true);
}

const itemsOf = (menu) => [...menu.querySelectorAll('[role^="menuitem"]')];
const usable = (items) => items.map((it) => !it.hidden && !it.disabled && !it.closest("[hidden]:not([role=menu])"));

/** Schließt das offene Menü (falls eins offen ist). focus: zurück zum Knopf. */
export function closeMenus({ focus = false } = {}) {
  current?.close({ focus });
}

/**
 * Verdrahtet trigger und menu. onOpen(): vor dem Öffnen (z. B. Häkchen setzen). → {open, close}
 */
export function bindMenu(trigger, menu, { onOpen } = {}) {
  bindOutside();
  trigger.setAttribute("aria-haspopup", "menu");
  trigger.setAttribute("aria-expanded", "false");
  if (menu.id) trigger.setAttribute("aria-controls", menu.id);
  menu.hidden = true;

  const focusAt = (i) => { if (i != null) itemsOf(menu)[i]?.focus(); };

  function close({ focus = false } = {}) {
    if (menu.hidden) return;
    menu.hidden = true;
    menu.classList.remove("menu-up");
    trigger.setAttribute("aria-expanded", "false");
    if (current?.menu === menu) current = null;
    if (focus) trigger.focus();
  }

  function open(key = "click") {
    if (current && current.menu !== menu) current.close();
    onOpen?.();
    for (const it of itemsOf(menu)) it.tabIndex = -1;
    menu.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    current = { trigger, menu, close };
    // Unten zu wenig Platz (Leiste der Reiter): nach oben aufklappen.
    const r = menu.getBoundingClientRect();
    if (r.bottom > window.innerHeight - 72 && trigger.getBoundingClientRect().top > r.height + 16) menu.classList.add("menu-up");
    const items = itemsOf(menu);
    focusAt(openTarget(usable(items), key, items.findIndex((it) => it.getAttribute("aria-checked") === "true")));
  }

  trigger.addEventListener("click", () => (menu.hidden ? open() : close({ focus: true })));
  trigger.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    open(e.key);
  });
  menu.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation(); // nicht zusätzlich den Auswahl-Modus o. Ä. beenden
      close({ focus: true });
      return;
    }
    if (e.key === "Tab") { close(); return; }
    const items = itemsOf(menu);
    const i = menuTarget(usable(items), items.indexOf(document.activeElement), e.key);
    if (i == null) return;
    e.preventDefault();
    focusAt(i);
  });
  // Erst schließen (Capture), dann läuft der Klick-Handler des Eintrags.
  menu.addEventListener("click", (e) => {
    const item = e.target.closest?.('[role^="menuitem"]');
    if (item && !item.disabled) close({ focus: true });
  }, true);
  menu.addEventListener("focusout", (e) => {
    const to = e.relatedTarget;
    if (to && !menu.contains(to) && to !== trigger) close();
  });
  return { open, close };
}

