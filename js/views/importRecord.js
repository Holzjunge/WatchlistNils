// Import speichern: was je Titel nach Gesehen und in den Kommentar geht (Staffel, Anzahl, Datum). Kein fetch.
import { normalizeResult } from "../logic.js";
import { parseSeenComment } from "../stats.js";
import { getRuntimeInfo } from "../runtimeCache.js";
import { state, keyOf, seenEntry } from "../state.js";

/** Staffel für Gesehen: aus der Datei; bestehende Einträge behalten ihre Staffel, außer die neue ist größer. */
function seasonsFor(s, prev) {
  if (s.mediaType !== "tv") return null;
  const total = state.details.get(`tv:${s.item.id}`)?.number_of_seasons ?? getRuntimeInfo(`tv:${s.item.id}`)?.number_of_seasons;
  const fromFile = Number.isInteger(s.maxSeason) && s.maxSeason >= 1 ? s.maxSeason : null;
  const capped = fromFile != null && total && fromFile >= total ? null : fromFile; // alle Staffeln = null
  if (!prev) return capped;
  if (fromFile == null || prev.seasons == null || fromFile <= prev.seasons) return prev.seasons;
  return capped;
}

/** Gesehen-Eintrag für einen gespeicherten Titel; pending = Kommentar muss geschrieben werden. */
export function record(s, stars) {
  const n = normalizeResult(s.item);
  const key = keyOf(n);
  const prev = seenEntry(n);
  const count = prev?.count ?? 1;
  // Details-Liste nicht ladbar: Staffeln/Anzahl auf dem Server nicht anfassen (wie im Gesehen-Dialog).
  const seasons = state.seenCommentsFailed ? (prev ? prev.seasons : null) : seasonsFor(s, prev);
  // Ein vorhandenes Datum bleibt erhalten (Kommentar wird mit allen Feldern neu geschrieben), sonst das aus der Datei.
  const keep = state.seenCommentsFailed || !!prev?.from;
  const from = keep ? prev?.from ?? null : s.from ?? null;
  const to = keep ? prev?.to ?? null : s.to ?? null;
  const entry = { ...n, key, userRating: stars, seasons, count, from, to, confirmed: !!prev?.confirmed }; // „r“ bleibt im Kommentar
  const write = !state.seenCommentsFailed && (prev
    ? seasons !== prev.seasons || from !== (prev.from ?? null) || to !== (prev.to ?? null)
    : seasons != null || from != null);
  const pending = write
    ? { key, mediaType: n.mediaType, id: n.id, seasons, count, from, to, base: state.seenComments[key] ?? null, at: Date.now() }
    : null;
  return { entry, prev, pending };
}

/**
 * „Datum nachtragen“ für einen schon gesehenen Titel ohne Datum: nur der Kommentar, s/n bleiben wie in
 * state.seenComments. Keine Bewertung, keine Watchlist. old: offener Kommentar für diesen Titel (oder undefined).
 * → {entry, prev, pending} oder null (nichts zu tun).
 */
export function dated(d, old) {
  if (state.seenCommentsFailed || !d.from) return null;
  const n = normalizeResult(d.item);
  const key = keyOf(n);
  const prev = seenEntry(n);
  const base = state.seenComments[key] ?? null;
  const c = parseSeenComment(base);
  if (!prev || prev.from || c.from) return null; // nicht (mehr) gesehen oder schon mit Datum: nicht anfassen
  const keepOld = !!old && old.base === base; // noch offener Kommentar: dessen Stand übernehmen
  const seasons = keepOld ? old.seasons : c.seasons;
  const count = keepOld ? old.count : c.count;
  const tv = n.mediaType === "tv";
  const from = keepOld && old.from ? old.from : d.from;
  const to = keepOld && old.from ? old.to ?? null : tv ? d.to ?? null : null;
  return {
    entry: { ...prev, seasons: tv ? seasons : null, count, from, to },
    prev,
    pending: { key, mediaType: n.mediaType, id: n.id, seasons, count, from, to, base, at: Date.now() },
  };
}
