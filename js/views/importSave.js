// Import speichern: Bewertungen (max. 3 gleichzeitig), Staffel-Kommentare als Batch, Watchlist bereinigen,
// Gesehen einmal aktualisieren. Fortschritt, Abbrechen, Fehlerliste mit „Erneut versuchen“, Zusammenfassung.
import { normalizeResult } from "../logic.js";
import { formatSeenComment } from "../stats.js";
import { state, keyOf, onList, seenEntry } from "../state.js";
import { $, el, toast } from "../ui.js";
import { handleError, withDetailsList, dropFromWatchlistLocal } from "../actions.js";
import { seenAddedMany } from "./seen.js";

const CONCURRENCY = 3;
const DEFAULT_STARS = 6;
let run = null; // laufender Speichervorgang: {cancelled, aborted}

const num = (n) => n.toLocaleString("de-DE");
const titleOf = (s) => normalizeResult(s.item).title || s.name;

/** Abmelden/Konto gewechselt: laufendes Speichern beenden, ohne danach noch etwas anzuzeigen. */
export function cancelSave() {
  if (run) { run.cancelled = true; run.aborted = true; run = null; }
}

export const isSaving = () => !!run;

/** Staffel für Gesehen: aus der Datei; bestehende Einträge behalten ihre Staffel, außer die neue ist größer. */
function seasonsFor(s, prev) {
  if (s.mediaType !== "tv") return null;
  const total = state.details.get(`tv:${s.item.id}`)?.number_of_seasons;
  const fromFile = Number.isInteger(s.maxSeason) && s.maxSeason >= 1 ? s.maxSeason : null;
  const capped = fromFile != null && total && fromFile >= total ? null : fromFile; // alle Staffeln = null
  if (!prev) return capped;
  if (fromFile == null || prev.seasons == null || fromFile <= prev.seasons) return prev.seasons;
  return capped;
}

/**
 * Speichert die Auswahl. api: {root (Container), drop(ids), finish(), lock(on)}.
 * ask=false bei „Erneut versuchen“ (keine zweite Rückfrage).
 */
export async function runImport(selection, api, { ask = true } = {}) {
  if (run || !selection.length) return;
  const unrated = selection.filter((s) => !s.rating).length;
  if (ask) {
    const q = `${num(selection.length)} Titel als gesehen speichern?` +
      (unrated ? ` ${num(unrated)} davon ohne Sterne werden mit ${DEFAULT_STARS} gespeichert.` : "");
    if (!confirm(q)) return;
  }
  const me = { cancelled: false, aborted: false };
  run = me;
  const root = api.root;
  root.querySelector(".import-run")?.remove();
  const text = el("p", { class: "import-run-text", text: "" });
  const stop = el("button", { type: "button", class: "btn btn-ghost btn-small", text: "Abbrechen" });
  stop.addEventListener("click", () => { me.cancelled = true; stop.disabled = true; stop.textContent = "Wird abgebrochen …"; });
  const card = el("div", { class: "import-card import-run", role: "status", "aria-live": "polite" }, text, stop);
  root.prepend(card);
  api.lock(true);
  window.scrollTo({ top: 0 });

  const saved = []; // {s, prev, userRating}
  const failed = [];
  let authErr = null;
  let watchFailed = 0;
  let done = 0;
  const progress = () => { text.textContent = `Speichere ${num(done)} / ${num(selection.length)} …`; };
  progress();

  let next = 0;
  async function worker() {
    while (!me.cancelled && next < selection.length) {
      const s = selection[next++];
      const item = normalizeResult(s.item);
      const stars = s.rating || DEFAULT_STARS;
      try {
        await state.client.rate(s.mediaType, s.item.id, stars);
      } catch (err) {
        if (err?.status === 401) { authErr = authErr || err; me.cancelled = true; return; }
        console.warn("Import speichern", keyOf(item), err);
        failed.push(s);
        done++;
        if (!me.aborted) progress();
        continue;
      }
      if (me.aborted) return;
      saved.push({ s, prev: seenEntry(item), userRating: stars });
      if (onList(item)) {
        try {
          await state.client.setWatchlist(state.settings.accountId, item.mediaType, item.id, false);
          if (!me.aborted) dropFromWatchlistLocal(item);
        } catch (err) {
          if (err?.status === 401) { authErr = authErr || err; me.cancelled = true; }
          else { console.warn("Import: von Liste entfernen", err); watchFailed++; }
        }
      }
      if (me.aborted) return;
      api.drop([s.entryId]);
      done++;
      progress();
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, selection.length) }, worker));
  if (me.aborted) return; // abgemeldet: nichts mehr anzeigen
  run = null;
  if (authErr) { handleError(authErr, "Import"); return; }

  if (!(await applySaved(saved))) return;
  if (watchFailed) toast(`${num(watchFailed)} Titel konnten nicht von der Watchlist entfernt werden.`, "error");

  const cancelled = me.cancelled;
  const complete = !cancelled && !failed.length;
  if (complete) api.finish();
  else api.lock(false);
  showSummary(root, { count: saved.length, failed, cancelled, complete, retry: () => runImport(failed, api, { ask: false }) });
}

/** Staffel-Kommentare als Batch, dann state.seen einmal ergänzen. false = abgemeldet (401). */
async function applySaved(saved) {
  if (!saved.length) return true;
  const entries = saved.map(({ s, prev, userRating }) => {
    const n = normalizeResult(s.item);
    const key = keyOf(n);
    return { entry: { ...n, key, userRating, seasons: seasonsFor(s, prev), count: prev?.count ?? 1 }, prev };
  });

  // Nur Einträge, deren Kommentar sich ändert; nicht, wenn die Details-Liste nicht geladen werden konnte.
  const changes = state.seenCommentsFailed ? [] : entries
    .filter(({ entry, prev }) => (prev ? entry.seasons !== prev.seasons : entry.seasons != null))
    .map(({ entry }) => ({ entry, comment: formatSeenComment(entry) }));
  if (changes.length) {
    const ref = ({ entry }) => ({ media_type: entry.mediaType, media_id: entry.id });
    const add = changes.filter((c) => c.comment && !(c.entry.key in state.seenComments));
    const put = changes.filter((c) => c.comment);
    const del = changes.filter((c) => !c.comment && c.entry.key in state.seenComments);
    try {
      await withDetailsList(async (id) => {
        if (add.length) {
          try { await state.client.addListItems(id, add.map(ref)); } catch (err) {
            if (err?.status !== 422) throw err; // schon in der Liste (ohne Kommentar) ist in Ordnung
          }
        }
        if (put.length) await state.client.updateListItems(id, put.map((c) => ({ ...ref(c), comment: c.comment })));
        if (del.length) await state.client.removeListItems(id, del.map(ref));
      });
      for (const c of changes) {
        if (c.comment) state.seenComments[c.entry.key] = c.comment;
        else delete state.seenComments[c.entry.key];
      }
    } catch (err) {
      if (err?.status === 401) { handleError(err, "Import"); return false; }
      console.warn("Import: Staffeln", err);
      for (const c of changes) {
        const prev = entries.find((x) => x.entry === c.entry).prev;
        c.entry.seasons = prev ? prev.seasons : null;
      }
      toast("Bewertungen gespeichert, aber Staffeln konnten nicht gespeichert werden.", "error");
    }
  }

  const replaced = new Map(entries.filter((x) => x.prev).map((x) => [x.entry.key, x.entry]));
  const fresh = entries.filter((x) => !x.prev).map((x) => x.entry);
  state.seen = [...fresh, ...state.seen.map((s) => replaced.get(s.key) || s)];
  seenAddedMany(entries.map((x) => x.entry));
  state.searchSyncs.forEach((fn) => fn());
  return true;
}

function goSeen() {
  $("import-view").hidden = true;
  $("seen-main").hidden = false;
  window.scrollTo({ top: 0 });
}

function showSummary(root, { count, failed, cancelled, complete, retry }) {
  root.querySelector(".import-run")?.remove();
  const head = [`${num(count)} Titel importiert`];
  if (failed.length) head.push(`${num(failed.length)} fehlgeschlagen`);
  const parts = [el("p", { class: "import-run-text", text: head.join(" · ") })];
  if (cancelled) parts.push(el("p", { class: "hint", text: "Abgebrochen. Die übrigen Titel bleiben in der Vorschau." }));
  if (failed.length) {
    parts.push(el("p", { class: "import-failed-head", text: "Nicht gespeichert:" }),
      el("ul", { class: "import-failed" }, ...failed.map((s) => el("li", { text: titleOf(s) }))));
  }
  const buttons = el("div", { class: "import-buttons" });
  if (failed.length) buttons.append(el("button", { type: "button", class: "btn btn-primary", text: "Erneut versuchen", onclick: retry }));
  buttons.append(el("button", { type: "button", class: failed.length ? "btn btn-ghost" : "btn btn-primary", text: "Zu Gesehen", onclick: goSeen }));
  parts.push(buttons);
  const card = el("div", { class: "import-card import-run import-done", role: "status", "aria-live": "polite" }, ...parts);
  if (complete) root.replaceChildren(card);
  else root.prepend(card);
  card.querySelector("button")?.focus();
}
