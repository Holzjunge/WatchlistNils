// Einzelnen Titel entfernen (aus dem Detail-Fenster): sofort aus der Ansicht (optimistisch), danach Hinweis mit
// „Rückgängig“. Karten haben kein ✕ mehr; mehrere Titel auf einmal löscht der Auswahl-Modus (selection.js).
import { state, keyOf } from "../state.js";
import { $, toast } from "../ui.js";
import { handleError, removeFromWatchlist, restoreWatchlist } from "../actions.js";
import { removeSeen, restoreSeen } from "../seenRemove.js";

const UNDO_MS = 5000;

/** Heading of the view the grid lives in (focusable as a last resort). */
function headingOf(grid) {
  const h = grid.closest("section")?.querySelector("h2");
  if (h && !h.hasAttribute("tabindex")) h.setAttribute("tabindex", "-1");
  return h;
}

const posterOf = (card) => card?.querySelector(".card-poster");

/**
 * Merkt sich vor dem Entfernen, wohin der Fokus danach soll: Poster der nächsten Karte, sonst der vorherigen, sonst
 * die Überschrift. Nur wenn die Karte im sichtbaren Raster steht (aus der Suche geöffnet: Fokus bleibt, wo er ist).
 * → () => void (nach dem Rendern aufrufen)
 */
function focusPlan(gridId, key) {
  const grid = $(gridId);
  const card = grid.closest("[hidden]") ? null : grid.querySelector(`.card[data-key="${CSS.escape(key)}"]`);
  if (!card) return () => {};
  const all = [...grid.children].filter((c) => c.classList.contains("card"));
  const i = all.indexOf(card);
  const candidates = [all[i + 1], all[i - 1]].filter(Boolean);
  return () => {
    for (const c of candidates) {
      if (c.isConnected && grid.contains(c)) { posterOf(c)?.focus(); return; }
    }
    (posterOf(grid.querySelector(".card[data-key]")) || headingOf(grid))?.focus();
  };
}

/** Run ended after a 401, a logout or an account switch: show nothing any more. */
export const loggedOut = (res, sid) => res.aborted || state.settings.sessionId !== sid || $("app").hidden;

const returnTo = (gridId) => () => posterOf($(gridId).querySelector(".card[data-key]")) || headingOf($(gridId));

/** „Von der Liste entfernen“: sofort weg, Hinweis mit „Rückgängig“. */
export function removeWatchItem(item) {
  const refocus = focusPlan("list-grid", keyOf(item));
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

/** „Aus Gesehen entfernen“: Bewertung und Details weg, Hinweis mit „Rückgängig“. */
export function removeSeenItem(entry) {
  const refocus = focusPlan("seen-grid", entry.key ?? keyOf(entry));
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

/** After undo: focus the restored card's poster (only if focus is not somewhere meaningful already). */
function focusCardOf(gridId, item) {
  const a = document.activeElement;
  if (a && a !== document.body && !a.matches?.("h2")) return;
  posterOf($(gridId).querySelector(`.card[data-key="${CSS.escape(item.key ?? keyOf(item))}"]`))?.focus();
}
