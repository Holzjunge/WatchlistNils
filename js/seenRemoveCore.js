// Gesehen-Einträge löschen und wiederherstellen (einzeln oder viele), ohne DOM: alle Abhängigkeiten werden
// übergeben (js/seenRemove.js verdrahtet sie, Tests geben Fakes). Pro Titel laufen Löschen und Rückgängig
// nacheinander; Rückgängig während des Löschens wartet also, bis das Löschen fertig ist.
import { formatSeenComment } from "./stats.js";
import { reinsertAt, createKeyChain } from "./logic.js";

const keyOf = (it) => it.key ?? `${it.mediaType}:${it.id}`;
const seenKey = (s) => s.key;
const ref = (e) => ({ media_type: e.mediaType, media_id: e.id });

export const LIST_REMOVE_FAILED = "Bewertung entfernt, aber der Listeneintrag mit Staffeln, Anzahl und Datum konnte nicht gelöscht werden.";
export const COMMENT_RESTORE_FAILED = "Bewertung wiederhergestellt, aber Staffeln, Anzahl und Datum konnten nicht wiederhergestellt werden.";

/** Kommentar, der beim Rückgängig geschrieben wird (aus dem gemerkten Eintrag). */
export const snapshotComment = (s) => formatSeenComment({
  seasons: s.entry.mediaType === "tv" ? s.entry.seasons ?? null : null,
  count: s.entry.count ?? 1, from: s.entry.from ?? null, to: s.entry.mediaType === "tv" ? s.entry.to ?? null : null,
  confirmed: !!s.entry.confirmed,
});

/**
 * deps: {
 *   state,                       // {seen, seenComments, seenCommentsFailed, client}
 *   pooled(fn), withDetailsList(fn), forgetPending(key), handleError(err, context), toast(msg, kind),
 *   render(),                    // nach dem lokalen Entfernen (ohne seenChanged)
 *   removed(),                   // einmal am Ende des Löschens: Rendern + seenChanged
 *   restored(entries),           // einmal am Ende von Rückgängig: Rendern + Laufzeiten + seenChanged
 * }
 */
export function createSeenRemover(deps) {
  const chain = createKeyChain();
  const st = deps.state;
  const present = (key) => st.seen.some((s) => s.key === key);

  /**
   * Löscht die Titel sofort lokal (optimistic=false: erst nach Erfolg, wie im Dialog), dann Bewertungen
   * über den Pool und die Kommentare in einem Batch.
   * → Promise<{ok, failed, snapshots, error, aborted}>; ok/failed: Einträge, snapshots: nur die gelöschten.
   * Das Promise trägt .snapshots sofort (alle gemerkten), damit Rückgängig schon während des Löschens geht.
   * Snapshot: {key, index, order, entry, commentKnown, sid}; order = Schlüssel der Liste davor (Anker für Rückgängig).
   * 401 mitten im Löschen: bereits gelöschte Bewertungen bleiben gelöscht, ihre Listeneinträge (Kommentare) bleiben
   * bei TMDB liegen (beim nächsten Laden ohne Bewertung unsichtbar); es folgt ohnehin die Abmeldung.
   */
  function removeSeen(items, { onProgress, optimistic = true } = {}) {
    const keys = [...new Set(items.map(keyOf))];
    const order = st.seen.map(seenKey);
    const sid = st.settings?.sessionId ?? null; // Rückgängig nur in derselben Anmeldung
    const snaps = [];
    for (const key of keys) {
      const index = order.indexOf(key);
      if (index < 0) continue;
      snaps.push({ key, index, order, entry: st.seen[index], commentKnown: !st.seenCommentsFailed, sid });
    }
    snaps.sort((a, b) => a.index - b.index);
    const gone = new Set(snaps.map((s) => s.key));
    if (optimistic && gone.size) {
      st.seen = st.seen.filter((s) => !gone.has(s.key));
      deps.render();
    }
    const p = chain(keys, () => runRemove(snaps, onProgress, optimistic, sid));
    p.snapshots = snaps;
    return p;
  }

  /** Still the session the action started in (no logout or account switch since)? */
  const sameSession = (sid) => (st.settings?.sessionId ?? null) === sid;

  async function runRemove(snaps, onProgress, optimistic, sid) {
    if (!snaps.length) return { ok: [], failed: [], snapshots: [], error: null, aborted: false };
    let auth = null;
    let error = null;
    let done = 0;
    const deleted = new Set();
    await Promise.all(snaps.map((s) => deps.pooled(async () => {
      if (!auth && sameSession(sid)) {
        try {
          await st.client.deleteRating(s.entry.mediaType, s.entry.id);
          deleted.add(s);
          deps.forgetPending(s.key); // keine alte Import-Änderung darf den Titel zurückbringen
        } catch (err) {
          if (err?.status === 401) auth ??= err;
          else error ??= err;
        }
      }
      onProgress?.(++done, snaps.length);
    })));
    const ok = snaps.filter((s) => deleted.has(s));
    const failed = snaps.filter((s) => !deleted.has(s));
    if (!sameSession(sid)) { // abgemeldet/Konto gewechselt: keine Liste, keine Hooks, keine Meldung
      return { ok: ok.map((s) => s.entry), failed: failed.map((s) => s.entry), snapshots: ok, error: null, aborted: true };
    }

    // Details-Liste: immer versuchen (auch wenn die Kommentare nicht geladen wurden).
    // Abgelehnt = „nicht in der Liste“ (422/404) ist in Ordnung, ebenso alles in einer neu angelegten Liste.
    if (ok.length && !auth) {
      let res = null;
      let attempt = 0;
      let fresh = false;
      try {
        res = await deps.withDetailsList((id) => {
          fresh = attempt++ > 0; // alte Liste war weg (404): die neue enthält nichts
          return st.client.removeListItemsEach(id, ok.map((s) => ref(s.entry)));
        });
      } catch (err) {
        if (err?.status === 401) auth = err;
        else console.warn("Gesehen-Details entfernen", err);
      }
      let listFailed = 0;
      ok.forEach((s, i) => {
        const hadComment = s.key in st.seenComments;
        if (res?.[i] || fresh || !hadComment) delete st.seenComments[s.key];
        else listFailed++; // Kommentar liegt noch in der Liste: lokal behalten, damit späteres Speichern ihn ersetzt
      });
      if (listFailed && !auth) deps.toast(LIST_REMOVE_FAILED, "error");
    }

    if (!optimistic) {
      const okKeys = new Set(ok.map((s) => s.key));
      st.seen = st.seen.filter((s) => !okKeys.has(s.key));
    }
    const back = optimistic ? failed.filter((s) => !present(s.key)) : [];
    if (back.length) st.seen = reinsertAt(st.seen, back.map((s) => ({ index: s.index, order: s.order, item: s.entry })), seenKey);
    deps.removed();
    if (auth) deps.handleError(auth, "Aus Gesehen entfernen");
    return { ok: ok.map((s) => s.entry), failed: failed.map((s) => s.entry), snapshots: ok, error: auth ?? error, aborted: !!auth };
  }

  /**
   * Stellt gelöschte Einträge wieder her: Bewertung (auch halbe Sterne) über den Pool, Kommentar per Batch.
   * Wartet auf ein noch laufendes Löschen derselben Titel. Titel, die (wieder) in Gesehen stehen, bleiben unberührt.
   * Position: nach dem nächsten früheren Nachbarn von damals (sonst vor dem nächsten späteren, sonst Index).
   * Ohne Anmeldung oder mit anderer Session als beim Löschen passiert nichts (aborted: true).
   * 401 mittendrin: schon gesetzte Bewertungen bleiben; ihre Kommentare gelten als nicht wiederhergestellt
   * (commentFailed, lokal nur Bewertung).
   * → Promise<{ok, failed, commentFailed, error, aborted}> (Einträge).
   */
  function restoreSeen(snapshots, { onProgress } = {}) {
    return chain(snapshots.map((s) => s.key), () => runRestore(snapshots, onProgress));
  }

  async function runRestore(snapshots, onProgress) {
    // Abgemeldet oder anderes Konto seit dem Löschen: nichts schreiben (auch keine Liste anlegen).
    const cur = st.settings?.sessionId;
    if (!cur || snapshots.some((s) => "sid" in s && s.sid !== cur)) {
      return { ok: [], failed: [], commentFailed: [], error: null, aborted: true };
    }
    const todo = snapshots.filter((s) => !present(s.key));
    if (!todo.length) return { ok: [], failed: [], commentFailed: [], error: null, aborted: false };
    let auth = null;
    let error = null;
    let done = 0;
    const rated = new Set();
    await Promise.all(todo.map((s) => deps.pooled(async () => {
      if (!auth && sameSession(cur)) {
        try {
          await st.client.rate(s.entry.mediaType, s.entry.id, s.entry.userRating);
          rated.add(s);
        } catch (err) {
          if (err?.status === 401) auth ??= err;
          else error ??= err;
        }
      }
      onProgress?.(++done, todo.length);
    })));
    const ok = todo.filter((s) => rated.has(s));
    const failed = todo.filter((s) => !rated.has(s));
    if (!sameSession(cur)) return { ok: [], failed: failed.map((s) => s.entry), commentFailed: [], error: null, aborted: true };

    const commentFailed = new Set();
    const withC = ok.filter((s) => s.commentKnown && snapshotComment(s));
    if (withC.length && auth) withC.forEach((s) => commentFailed.add(s)); // 401 bei den Bewertungen: kein Kommentar mehr
    else if (withC.length) {
      try {
        const upOk = await deps.withDetailsList(async (id) => {
          // Hinzufügen (schon vorhanden = abgelehnt, egal), dann den Kommentar setzen.
          await st.client.addListItemsEach(id, withC.map((s) => ref(s.entry)));
          return st.client.updateListItemsEach(id, withC.map((s) => ({ ...ref(s.entry), comment: snapshotComment(s) })));
        });
        withC.forEach((s, i) => {
          if (upOk[i]) st.seenComments[s.key] = snapshotComment(s);
          else commentFailed.add(s);
        });
      } catch (err) {
        if (err?.status === 401) auth = err;
        else console.warn("Gesehen-Details wiederherstellen", err);
        withC.forEach((s) => commentFailed.add(s));
      }
    }

    // Lokal so, wie es jetzt bei TMDB steht: ohne Kommentar nur die Bewertung.
    const plain = ({ confirmed, ...e }) => ({ ...e, seasons: null, count: 1, from: null, to: null }); // ohne "r": wieder offen
    const back = ok.filter((s) => !present(s.key))
      .map((s) => ({ index: s.index, order: s.order, item: commentFailed.has(s) ? plain(s.entry) : s.entry }));
    if (back.length) {
      st.seen = reinsertAt(st.seen, back, seenKey);
      deps.restored(back.map((b) => b.item));
    }
    if (commentFailed.size && !auth) deps.toast(COMMENT_RESTORE_FAILED, "error");
    if (auth) deps.handleError(auth, "Wiederherstellen");
    return {
      ok: back.map((b) => b.item), failed: failed.map((s) => s.entry), commentFailed: [...commentFailed].map((s) => s.entry),
      error: auth ?? error, aborted: !!auth,
    };
  }

  return { removeSeen, restoreSeen };
}
