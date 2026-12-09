// Verlauf von „Bewertungen nachholen“ (js/views/rate.js): jede Aktion (Speichern, Entfernen, Nochmal schauen,
// Überspringen) wird ein Schritt {type, entry, before, ui, sid, done}; Rückgängig (Knopf oben links, Strg/⌘+Z,
// Rücktaste, „Rückgängig“ im Hinweis) nimmt den letzten zurück, auch mehrfach hintereinander, immer nacheinander.
// Hier stehen der Verlauf, der Rückgängig-Knopf und die Server-Seite: „Nochmal schauen“ (aus Gesehen auf die
// Watchlist, alles oder nichts) und das Zurücknehmen je Typ. Die Karte legt rate.js wieder oben auf (restore).
import { state, onList } from "../state.js";
import { $, toast } from "../ui.js";
import { handleError, addToWatchlist, removeFromWatchlist } from "../actions.js";
import { removeSeen, restoreSeen } from "../seenRemove.js";
import { saveSeenEntry } from "../seenSave.js";

/** Verlauf einer Sitzung: push/pop wie ein Stapel; remove(step) → true, wenn der Schritt noch drin war. */
export function createRateHistory() {
  let steps = [];
  return {
    push(step) { steps.push(step); },
    pop: () => steps.pop() ?? null,
    last: () => steps[steps.length - 1] ?? null,
    size: () => steps.length,
    remove(step) {
      const n = steps.length;
      steps = steps.filter((s) => s !== step);
      return steps.length < n;
    },
    clear() { steps = []; },
  };
}

const DONE_TEXT = { save: "gespeichert", delete: "entfernt", rewatch: "wieder auf der Watchlist", skip: "übersprungen" };

/** „Rückgängig: „Dune“ gespeichert“ (aria-label des Knopfs); ohne Schritt nur „Rückgängig“. */
export const undoLabel = (step) => (step ? `Rückgängig: „${step.entry.title}“ ${DONE_TEXT[step.type]}` : "Rückgängig");

const sameSession = (sid) => (state.settings.sessionId ?? null) === sid;
const liveEntry = (key) => state.seen.find((s) => s.key === key) || null;
/** Nur die Titel-Felder (ohne Bewertung, Anzahl, Datum) für die Watchlist. */
const plainItem = ({ id, mediaType, title, year, date, poster, rating, overview }) =>
  ({ id, mediaType, title, year, date: date ?? null, poster, rating, overview });

/**
 * „Nochmal schauen“: sofort aus Gesehen (optimistisch) und parallel auf die Watchlist (stand er schon drauf, nur
 * aus Gesehen). Alles oder nichts: scheitert die Watchlist, kommt Gesehen zurück; scheitert Gesehen, wird die
 * Watchlist wieder zurückgenommen. → {snaps, wasOnList, done: Promise<{ok, aborted}>}; Fehler meldet die Funktion.
 */
export function rewatchEntry(entry) {
  const sid = state.settings.sessionId ?? null;
  const wasOnList = onList(entry);
  const removal = removeSeen([entry]);
  const adding = wasOnList ? Promise.resolve(null) : addToWatchlist(plainItem(entry)).then(() => null, (err) => err || new Error("Watchlist"));
  const done = Promise.all([removal, adding]).then(async ([res, addErr]) => {
    if (res.aborted || !sameSession(sid)) return { ok: false, aborted: true }; // abgemeldet: nichts mehr melden
    if (addErr?.status === 401) { handleError(addErr, "Auf die Watchlist setzen"); return { ok: false, aborted: true }; }
    if (res.failed.length) {
      handleError(res.error, "Aus Gesehen entfernen");
      if (!wasOnList && !addErr) { // Gesehen bleibt: Watchlist zurücknehmen
        const w = await removeFromWatchlist([entry]);
        if (!w.aborted && w.failed.length) handleError(w.error, "Von der Watchlist nehmen");
      }
      return { ok: false, aborted: false };
    }
    if (addErr) {
      handleError(addErr, "Auf die Watchlist setzen");
      const back = await restoreSeen(removal.snapshots);
      if (back.error && !back.aborted) handleError(back.error, "Wiederherstellen");
      else if (back.ok.length) toast(`„${entry.title}“ bleibt in Gesehen.`, "info");
      return { ok: false, aborted: !!back.aborted };
    }
    return { ok: true, aborted: false };
  });
  return { snaps: removal.snapshots, wasOnList, done };
}

/**
 * Server-Seite von Rückgängig für einen Schritt. Wartet auf die laufende Aktion (step.done). Die sid-Prüfung bleibt:
 * nach Abmelden oder Kontowechsel passiert nichts. → {ok, entry, failedBefore, aborted}; ok: Karte wieder oben
 * (entry: aktueller Eintrag), failedBefore: die Aktion war ohnehin gescheitert (nichts zurückzunehmen).
 */
export async function undoRemote(step) {
  const res = await step.done;
  if (!sameSession(step.sid)) return { ok: false, aborted: true };
  const live = liveEntry(step.entry.key);
  if (step.type === "skip") return live ? { ok: true, entry: live } : { ok: false }; // inzwischen anderswo gelöscht
  if (!res?.ok) return live ? { ok: true, entry: live, failedBefore: true } : { ok: false, aborted: !!res?.aborted };

  if (step.type === "save") {
    if (!live) return { ok: false }; // inzwischen anderswo gelöscht
    const { userRating, count, confirmed } = step.before;
    const r = await saveSeenEntry(live, { rating: userRating, count, confirmed });
    return r.ok ? { ok: true, entry: r.entry } : { ok: false, aborted: r.aborted };
  }

  // delete / rewatch: Gesehen wiederherstellen, bei rewatch danach von der Watchlist (nur wenn er vorher nicht drauf stand)
  const back = await restoreSeen(step.snaps);
  if (back.aborted) return { ok: false, aborted: true };
  if (back.error) { handleError(back.error, "Wiederherstellen"); return { ok: false }; }
  const entry = back.ok[0] || liveEntry(step.entry.key);
  if (!entry) return { ok: false };
  if (step.type === "rewatch" && !step.wasOnList && onList(step.entry)) {
    const w = await removeFromWatchlist([step.entry]);
    if (!w.aborted && w.failed.length) handleError(w.error, "Von der Watchlist nehmen");
  }
  return { ok: true, entry };
}

// ---------- Verlauf der Szene und Rückgängig-Knopf ----------

const UNDO_MS = 6000;
const KIND = { save: "saved", delete: "removed", rewatch: "rewatch", skip: "skipped" };
const history = createRateHistory();
let chain = Promise.resolve();
let gen = 0; // verworfener Verlauf (Schließen, Abmelden): laufendes Rückgängig legt keine Karte mehr zurück
let hooks = { restore() {}, returnFocus: () => null, before() {} };

/**
 * h: {restore(step, entry, kind) – Karte wieder oben (kind für den Stapel-Zähler), returnFocus() für den Hinweis,
 * before() – vor jedem Rückgängig (Wisch-Hilfe weg)}.
 */
export function bindRateHistory(h) {
  hooks = h;
  $("rate-undo").addEventListener("click", undoLast);
}

export function syncUndo() {
  const last = history.last();
  const b = $("rate-undo");
  b.disabled = !last;
  b.setAttribute("aria-label", undoLabel(last));
}

/** Schritt merken: alte Werte (before), Leiste und Chips wie gewählt (ui), Anmeldung (sid). */
export function recordStep(type, entry, ui, extra = {}) {
  const step = {
    type, entry, sid: state.settings.sessionId ?? null, ui: { key: entry.key, ...ui },
    before: { userRating: entry.userRating, count: entry.count ?? 1, confirmed: !!entry.confirmed },
    done: Promise.resolve({ ok: true }), ...extra,
  };
  history.push(step);
  syncUndo();
  return step;
}

/** Aktion gescheitert: Schritt raus. → false, wenn Rückgängig ihn schon genommen hat (das legt die Karte zurück). */
export function dropStep(step) {
  const had = history.remove(step);
  syncUndo();
  return had;
}

/** Schließen oder Abmelden: Verlauf verwerfen. */
export function clearHistory() {
  history.clear();
  gen++;
  syncUndo();
}

/** Hinweis mit „Rückgängig“ (nimmt genau diesen Schritt zurück, solange er noch im Verlauf steht). */
export function undoToast(step, text) {
  step.toast = toast(text, "info", {
    ms: UNDO_MS, returnFocus: () => hooks.returnFocus(),
    action: { label: "Rückgängig", onClick: () => { if (history.remove(step)) runUndo(step); } },
  });
}

/** Rückgängig-Knopf, Strg/⌘+Z, Rücktaste: den letzten Schritt. */
export function undoLast() {
  const step = history.pop();
  if (step) runUndo(step);
}

function runUndo(step) {
  step.toast?.close();
  syncUndo();
  hooks.before();
  const mine = gen;
  chain = chain.then(async () => {
    const res = await undoRemote(step);
    if (mine !== gen || !res.ok) return;
    hooks.restore(step, res.entry, KIND[step.type]); // auch nach gescheiterter Aktion: der Stapel zählt sie noch
  }).catch((err) => console.warn("Rückgängig", err));
}
