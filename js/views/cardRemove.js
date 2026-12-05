// ✕ auf Watchlist- und Gesehen-Karten: sofort entfernen (optimistisch), danach Hinweis mit „Rückgängig“.
import { state, keyOf } from "../state.js";
import { $, toast } from "../ui.js";
import { handleError, removeFromWatchlist, restoreWatchlist } from "../actions.js";
import { removeSeen, restoreSeen } from "../seenRemove.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const UNDO_MS = 5000;

function crossIcon() {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("d", "M6 6l12 12M18 6 6 18");
  svg.append(path);
  return svg;
}

/** Runder ✕-Button oben rechts auf dem Poster; der Klick öffnet nicht die Details. */
export function removeButton(label, onRemove) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "card-remove";
  btn.setAttribute("aria-label", label);
  const dot = document.createElement("span");
  dot.className = "card-remove-dot";
  dot.append(crossIcon());
  btn.append(dot);
  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    e.preventDefault();
    if (e.detail > 1) return; // Doppelklick: die nachrückende Karte nicht gleich mitlöschen
    onRemove(btn);
  });
  return btn;
}

/** Heading of the view the grid lives in (focusable as a last resort). */
function headingOf(grid) {
  const h = grid.closest("section")?.querySelector("h2");
  if (h && !h.hasAttribute("tabindex")) h.setAttribute("tabindex", "-1");
  return h;
}

/**
 * Merkt sich vor dem Entfernen, wohin der Fokus danach soll: ✕ der nächsten Karte, sonst der vorherigen,
 * sonst das Raster bzw. die Überschrift. → () => void (nach dem Rendern aufrufen)
 */
function focusPlan(btn) {
  const card = btn.closest(".card");
  const grid = card?.parentElement;
  if (!grid) return () => {};
  const hadFocus = card.contains(document.activeElement);
  const all = [...grid.children].filter((c) => c.classList.contains("card"));
  const i = all.indexOf(card);
  const candidates = [all[i + 1], all[i - 1]].filter(Boolean);
  return () => {
    if (!hadFocus && document.activeElement && document.activeElement !== document.body) return;
    for (const c of candidates) {
      if (c.isConnected && grid.contains(c)) { c.querySelector(".card-remove")?.focus(); return; }
    }
    const anyCard = grid.querySelector(".card .card-remove");
    if (anyCard) { anyCard.focus(); return; }
    headingOf(grid)?.focus();
  };
}

/** Run ended after a 401, a logout or an account switch: show nothing any more. */
export const loggedOut = (res, sid) => res.aborted || state.settings.sessionId !== sid || $("app").hidden;

const returnTo = (gridId) => () => $(gridId).querySelector(".card .card-remove") || headingOf($(gridId));

export function removeWatchCard(item, btn) {
  const refocus = focusPlan(btn);
  const sid = state.settings.sessionId;
  const p = removeFromWatchlist([item]);
  refocus();
  const { items, positions } = p.snapshot;
  if (!items.length) return;
  const t = toast(`„${item.title}“ entfernt`, "info", {
    ms: UNDO_MS,
    returnFocus: returnTo("list-grid"),
    action: { label: "Rückgängig", onClick: () => undoWatch(items, positions) },
  });
  p.then((res) => {
    if (loggedOut(res, sid)) return; // abgemeldet/anderes Konto: keine Meldung mehr
    if (res.failed.length) {
      t.close();
      handleError(res.error, "Entfernen");
    }
  });
}

async function undoWatch(items, positions) {
  const res = await restoreWatchlist(items, positions);
  if (res.error && !res.aborted) handleError(res.error, "Wiederherstellen");
  else if (res.ok.length) focusCardOf("list-grid", res.ok[0]);
}

export function removeSeenCard(entry, btn) {
  const refocus = focusPlan(btn);
  const sid = state.settings.sessionId;
  const p = removeSeen([entry]);
  refocus();
  const snaps = p.snapshots;
  if (!snaps.length) return;
  const t = toast(`„${entry.title}“ aus Gesehen gelöscht · Bewertung gelöscht`, "info", {
    ms: UNDO_MS,
    returnFocus: returnTo("seen-grid"),
    action: { label: "Rückgängig", onClick: () => undoSeen(snaps) },
  });
  p.then((res) => {
    if (loggedOut(res, sid)) return; // abgemeldet/anderes Konto: keine Meldung mehr
    if (res.failed.length) {
      t.close();
      handleError(res.error, "Aus Gesehen entfernen");
    }
  });
}

async function undoSeen(snaps) {
  const res = await restoreSeen(snaps);
  if (res.error && !res.aborted) handleError(res.error, "Wiederherstellen");
  else if (res.ok.length) focusCardOf("seen-grid", res.ok[0]);
}

/** After undo: focus the restored card's ✕ (only if focus is not somewhere meaningful already). */
function focusCardOf(gridId, item) {
  const a = document.activeElement;
  if (a && a !== document.body && !a.matches?.("h2")) return;
  const card = $(gridId).querySelector(`.card[data-key="${CSS.escape(item.key ?? keyOf(item))}"]`);
  card?.querySelector(".card-remove")?.focus();
}
