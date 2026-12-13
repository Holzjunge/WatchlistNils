// Einen Gesehen-Eintrag speichern (Gesehen-Dialog und „Bewertungen nachholen“): Bewertung bei TMDB, dann Staffeln,
// Anzahl, Datum und die Bestätigung („r“) als Kommentar in der privaten Details-Liste, danach der lokale Zustand.
// createSeenSaver bekommt alle Abhängigkeiten (Tests geben Fakes); saveSeenEntry ist mit der App verdrahtet.
import { formatSeenComment, parseSeenComment } from "./stats.js";
import { state, keyOf, onList } from "./state.js";
import { toast } from "./ui.js";
import { handleError, withDetailsList, dropFromWatchlistLocal } from "./actions.js";
import { seenUpdated } from "./views/seen.js";
import { forgetPending } from "./views/importSave.js";
import { syncDetailToggle } from "./views/detail.js";

export const CONFIRM_FAILED = "Bestätigen geht gerade nicht, die Gesehen-Details konnten nicht geladen werden.";
export const DETAILS_FAILED = "Bewertung gespeichert, aber Staffeln, Anzahl und Datum konnten nicht gespeichert werden.";
export const REWATCH_FAILED = "Speichern geht gerade nicht, die Gesehen-Details konnten nicht geladen werden.";

/**
 * deps: { state, keyOf, onList, forgetPending, withDetailsList, handleError, toast, dropFromWatchlistLocal,
 *         updated(entry) }  // nach dem Speichern: Gesehen neu zeichnen, Suche und Detail-Knöpfe auffrischen
 */
export function createSeenSaver(deps) {
  const st = deps.state;

  /**
   * item: Titel (normalisiert). opts: {rating, count, seasons, from, to, date, confirm, confirmed, detailsOnly, prev,
   * beforeUpdate}. date: zuletzt gesehen („Gerade geschaut“), bei Filmen „von“ (from), bei Serien „bis“ (to).
   * detailsOnly: nur Anzahl/Datum ändern, die Bewertung wird bei gleichem Wert nicht neu gesendet.
   * Fehlende Felder bleiben wie im bisherigen Eintrag (prev; ohne Angabe der aktuelle Eintrag aus state.seen).
   * confirm: Bewertung bestätigen („r“:1); ist die Bewertung unverändert, wird nur der Kommentar geschrieben.
   * confirmed (true/false): setzt die Bestätigung genau so, false entfernt also ein „r“ (Rückgängig in
   * „Bewertungen nachholen“); auch hier wird eine unveränderte Bewertung nicht neu gesendet.
   * beforeUpdate(): direkt vor dem Auffrischen der Ansichten (der Dialog schließt sich dort).
   * Fehler meldet die Funktion selbst (handleError bzw. Hinweis).
   * → {ok: true, entry, prev, detailsSaved} | {ok: false, aborted} (aborted: 401, es folgt die Abmeldung)
   */
  async function saveSeenEntry(item, opts = {}) {
    const key = deps.keyOf(item);
    const prev = "prev" in opts ? opts.prev : st.seen.find((s) => s.key === key) || null;
    const tv = item.mediaType === "tv";
    const pick = (name, fallback) => (opts[name] !== undefined ? opts[name] : prev?.[name] ?? fallback);
    const rating = opts.rating;
    const count = pick("count", 1);
    const seasons = tv ? pick("seasons", null) : null;
    const dated = typeof opts.date === "string" ? opts.date : null;
    const from = dated && !tv ? dated : pick("from", null);
    const to = tv ? (dated || pick("to", null)) : null;
    const exact = typeof opts.confirmed === "boolean";
    // eine Bestätigung geht beim Bearbeiten nicht verloren, nur ein ausdrückliches confirmed:false nimmt sie zurück
    const confirmed = exact ? opts.confirmed : !!opts.confirm || !!prev?.confirmed;
    const detailsOnly = !!opts.detailsOnly;
    const keepRating = (!!opts.confirm || exact || detailsOnly) && !!prev && rating === prev.userRating;
    if (keepRating && st.seenCommentsFailed) { // nur der Kommentar hielte die Änderung fest: nichts vortäuschen
      deps.toast(detailsOnly ? REWATCH_FAILED : CONFIRM_FAILED, "error");
      return { ok: false, aborted: false };
    }

    if (!keepRating) {
      try {
        await st.client.rate(item.mediaType, item.id, rating);
      } catch (err) {
        deps.handleError(err, "Bewertung speichern");
        return { ok: false, aborted: err?.status === 401 };
      }
    }

    // Staffeln/Anzahl/Datum in der privaten Liste; die Sterne bleiben auch, wenn das scheitert.
    const comment = formatSeenComment({ seasons, count, from, to, confirmed });
    const dates = parseSeenComment(comment); // aufgeräumt (getauscht, bis = von entfällt)
    const kept = { seasons: prev?.seasons ?? null, count: prev?.count ?? 1, from: prev?.from ?? null, to: prev?.to ?? null, confirmed: !!prev?.confirmed };
    deps.forgetPending(key); // ein offener Import-Kommentar darf diese Eingabe nicht überschreiben
    let saved = { seasons, count, from: dates.from, to: dates.to, confirmed };
    let detailsSaved = true;
    try {
      // Konnten die Details nicht geladen werden, bleiben Staffeln/Anzahl/Datum auf dem Server unangetastet.
      if (st.seenCommentsFailed) { saved = kept; detailsSaved = false; }
      else if (comment) await deps.withDetailsList((id) => st.client.setListItem(id, item.mediaType, item.id, comment));
      else if (st.seenComments[key]) await deps.withDetailsList((id) => st.client.removeListItem(id, item.mediaType, item.id));
      if (!st.seenCommentsFailed) {
        if (comment) st.seenComments[key] = comment;
        else delete st.seenComments[key];
      }
    } catch (err) {
      if (err?.status === 401) { deps.handleError(err, "Gesehen speichern"); return { ok: false, aborted: true }; }
      if (keepRating) { // nichts gespeichert
        deps.handleError(err, detailsOnly ? "Gesehen speichern" : confirmed ? "Bewertung bestätigen" : "Rückgängig");
        return { ok: false, aborted: false };
      }
      console.warn("Gesehen-Details", err);
      saved = kept;
      detailsSaved = false;
      deps.toast(DETAILS_FAILED, "error");
    }

    if (deps.onList(item)) {
      try {
        await st.client.setWatchlist(st.settings.accountId, item.mediaType, item.id, false);
        deps.dropFromWatchlistLocal(item);
      } catch (err) {
        deps.handleError(err, "Von Liste entfernen");
        if (err?.status === 401) return { ok: false, aborted: true };
      }
    }

    const base = prev || {
      id: item.id, mediaType: item.mediaType, title: item.title, year: item.year, date: item.date ?? null,
      poster: item.poster, rating: item.rating, overview: item.overview, key,
    };
    const entry = {
      ...base, userRating: rating, seasons: tv ? saved.seasons : null, count: saved.count,
      from: saved.from, to: tv ? saved.to : null, confirmed: saved.confirmed,
    };
    if (prev) st.seen = st.seen.map((s) => (s.key === key ? entry : s));
    else st.seen.unshift(entry);
    opts.beforeUpdate?.();
    deps.updated(entry);
    return { ok: true, entry, prev, detailsSaved };
  }

  return { saveSeenEntry };
}

export const { saveSeenEntry } = createSeenSaver({
  state, keyOf, onList, forgetPending, withDetailsList, handleError, toast, dropFromWatchlistLocal,
  updated(entry) {
    seenUpdated(entry);
    state.searchSyncs.forEach((fn) => fn());
    syncDetailToggle();
  },
});
