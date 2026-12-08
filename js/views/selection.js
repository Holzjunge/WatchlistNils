// Auswahl-Modus für Watchlist und Gesehen („Auswählen“ im „…“-Menü): Karten antippen markiert sie. Die Kopfzeile wird
// zur Auswahl-Leiste (Abbrechen, „2 ausgewählt“, Alle, Papierkorb), die Reiterleiste unten bleibt frei.
import { state, keyOf } from "../state.js";
import { $, el, toast } from "../ui.js";
import { handleError, removeFromWatchlist, restoreWatchlist } from "../actions.js";
import { loggedOut } from "./cardRemove.js";
import { removeSeen, restoreSeen } from "../seenRemove.js";
import { icon } from "../icons.js";

const UNDO_MS = 8000;

const VIEWS = {
  list: {
    grid: "list-grid", button: "list-select", more: "list-more", context: "Entfernen",
    itemsFor: (keys) => state.items.filter((it) => keys.has(keyOf(it))),
    remove: (items, onProgress) => removeFromWatchlist(items, { onProgress }),
    undo: (res) => restoreWatchlist(res.items, res.positions),
  },
  seen: {
    grid: "seen-grid", button: "seen-select", more: "seen-more", context: "Aus Gesehen entfernen",
    itemsFor: (keys) => state.seen.filter((s) => keys.has(s.key)),
    remove: (items, onProgress) => removeSeen(items, { onProgress }),
    undo: (res) => restoreSeen(res.snapshots),
  },
};

let active = null; // {view, selected: Set<key>, busy}
let running = false; // ein Mehrfach-Löschen läuft (auch wenn der Modus schon verlassen wurde)

const plural = (n) => (n === 1 ? "1 Titel" : `${n} Titel`);
const gridCards = (view) => [...$(VIEWS[view].grid).children].filter((c) => c.classList.contains("card") && c.dataset.key);

export const selectionActive = (view) => !!active && (!view || active.view === view);

function setCard(card, on, selected) {
  const poster = card.querySelector(".card-poster");
  if (!poster) return;
  if (on) {
    if (poster.dataset.label == null) poster.dataset.label = poster.getAttribute("aria-label") || "";
    poster.setAttribute("aria-label", `${card.querySelector(".card-title")?.textContent || ""} auswählen`);
    poster.setAttribute("aria-pressed", String(selected));
    card.classList.toggle("is-selected", selected);
    if (!poster.querySelector(".select-mark")) poster.append(el("span", { class: "select-mark", "aria-hidden": "true" }, icon("check")));
  } else if (poster.dataset.label != null) {
    poster.setAttribute("aria-label", poster.dataset.label);
    delete poster.dataset.label;
    poster.removeAttribute("aria-pressed");
    card.classList.remove("is-selected");
    poster.querySelector(".select-mark")?.remove();
  }
}

/** Nach jedem Rendern einer Ansicht: Karten markieren (oder Markierungen entfernen), Leiste aktualisieren. */
export function decorateSelection(view) {
  const on = selectionActive(view);
  const cards = gridCards(view);
  if (on && !active.busy) {
    const present = new Set(cards.map((c) => c.dataset.key));
    for (const k of [...active.selected]) if (!present.has(k)) active.selected.delete(k);
    if (!cards.length) { leaveSelection({ focus: false }); return; } // Rendern im Hintergrund: Fokus nicht verschieben
  }
  $(VIEWS[view].grid).classList.toggle("selecting", on);
  for (const c of cards) setCard(c, on, on && active.selected.has(c.dataset.key));
  if (on) syncBar();
}

function syncBar() {
  if (!active || active.busy) return;
  const n = active.selected.size;
  $("select-count").textContent = `${n} ausgewählt`;
  $("select-delete").disabled = n === 0;
  $("select-delete").setAttribute("aria-label", `${plural(n)} löschen`);
  const cards = gridCards(active.view);
  const all = cards.length > 0 && cards.every((c) => active.selected.has(c.dataset.key));
  $("select-all").setAttribute("aria-pressed", String(all)); // gedrückt = alle markiert, erneut tippen hebt auf
  $("select-all").disabled = false;
  $("select-cancel").disabled = false;
}

/** „…“-Knopf der Ansicht (dort steht „Auswählen“), wenn sichtbar; sonst die Überschrift (fokussierbar gemacht). */
function focusTarget(view) {
  const btn = $(VIEWS[view].more);
  if (!btn.hidden && !btn.closest("[hidden]")) return btn;
  const h = $(VIEWS[view].grid).closest("section")?.querySelector("h2");
  if (h && !h.hasAttribute("tabindex")) h.setAttribute("tabindex", "-1");
  return h;
}

export function enterSelection(view) {
  if (running) return; // erst das laufende Löschen abwarten
  if (active) leaveSelection({ focus: false });
  active = { view, selected: new Set(), busy: false };
  document.body.classList.add("select-mode");
  $("select-bar").hidden = false;
  $(VIEWS[view].button).setAttribute("aria-checked", "true");
  decorateSelection(view);
  // Fokus bleibt auf „…“ (das Menü schließt vor dem Klick); „Auswählen“ ist dort angehakt, die Leiste steht oben.
}

/** Beendet den Modus und setzt die Auswahl zurück. focus: zurück auf „…“ (sonst bleibt er, wo er ist). */
export function leaveSelection({ focus = true } = {}) {
  if (!active) return;
  const { view } = active;
  active = null;
  document.body.classList.remove("select-mode");
  $("select-bar").hidden = true;
  const btn = $(VIEWS[view].button);
  btn.setAttribute("aria-checked", "false");
  decorateSelection(view);
  if (focus) focusTarget(view)?.focus();
}

function toggleCard(card) {
  if (!active || active.busy) return;
  const key = card.dataset.key;
  if (active.selected.has(key)) active.selected.delete(key);
  else active.selected.add(key);
  setCard(card, true, active.selected.has(key));
  syncBar();
}

function toggleAll() {
  if (!active || active.busy) return;
  const cards = gridCards(active.view);
  const all = cards.every((c) => active.selected.has(c.dataset.key));
  for (const c of cards) {
    if (all) active.selected.delete(c.dataset.key);
    else active.selected.add(c.dataset.key);
    setCard(c, true, !all);
  }
  syncBar();
}

function setBusy(text) {
  $("select-count").textContent = text;
  for (const id of ["select-all", "select-delete", "select-cancel"]) $(id).disabled = true;
}

async function deleteSelected() {
  if (running || !active || active.busy || !active.selected.size) return;
  const session = active;
  const sid = state.settings.sessionId;
  const { view } = session;
  const cfg = VIEWS[view];
  const items = cfg.itemsFor(session.selected);
  if (!items.length) return;
  const total = items.length;
  setBusy(`Lösche 0 / ${total} …`);
  session.busy = true;
  running = true;
  syncSelectButtons();
  let res;
  try {
    res = await cfg.remove(items, (done, n) => { if (active === session) $("select-count").textContent = `Lösche ${done} / ${n} …`; });
  } finally {
    running = false;
    session.busy = false;
    syncSelectButtons();
  }
  if (loggedOut(res, sid)) return; // 401, Abmelden oder Kontowechsel: kein Toast, kein Rückgängig
  if (active === session) leaveSelection(); // nur die eigene Sitzung beenden
  const okCount = res.ok.length;
  if (okCount) {
    toast(`${plural(okCount)} entfernt`, "info", {
      ms: UNDO_MS,
      returnFocus: () => focusTarget(view),
      action: { label: "Rückgängig", onClick: () => undoMany(cfg, res) },
    });
  }
  if (res.failed.length) {
    const k = res.failed.length;
    console.warn(cfg.context, res.error);
    toast(`${k} ${k === 1 ? "konnte" : "konnten"} nicht gelöscht werden`, "error");
  }
}

async function undoMany(cfg, removed) {
  const res = await cfg.undo(removed);
  if (res.aborted) return;
  if (res.error) handleError(res.error, "Wiederherstellen");
  else if (res.ok.length) toast(`${plural(res.ok.length)} wiederhergestellt`);
}

/** Während eines Mehrfach-Löschens sind die Auswählen-Buttons gesperrt. */
function syncSelectButtons() {
  for (const cfg of Object.values(VIEWS)) $(cfg.button).disabled = running;
}

export function bindSelection() {
  for (const [view, cfg] of Object.entries(VIEWS)) {
    const btn = $(cfg.button);
    btn.setAttribute("aria-checked", "false");
    btn.addEventListener("click", () => {
      if (selectionActive(view)) { if (!active.busy) leaveSelection(); } else enterSelection(view);
    });
    // Im Modus fängt das Raster Klicks ab (Capture): markieren statt Details öffnen.
    $(cfg.grid).addEventListener("click", (e) => {
      if (!selectionActive(view)) return;
      const card = e.target.closest?.(".card[data-key]");
      if (!card) return;
      e.preventDefault();
      e.stopPropagation();
      toggleCard(card);
    }, true);
  }
  // Statistik verdeckt das Raster (insights.js bleibt unverändert): Modus beenden.
  $("insights-open")?.addEventListener("click", () => leaveSelection({ focus: false }), true);
  $("select-all").addEventListener("click", toggleAll);
  $("select-delete").addEventListener("click", deleteSelected);
  $("select-cancel").addEventListener("click", () => { if (active && !active.busy) leaveSelection(); });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !active || active.busy) return;
    if (document.querySelector("dialog[open]")) return;
    e.preventDefault();
    leaveSelection();
  });
}
