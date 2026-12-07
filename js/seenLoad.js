// Daten der Gesehen-Seite laden: bewertete Titel und die Kommentare der privaten Details-Liste gleichzeitig.
// Kein DOM und kein state; views/seen.js entscheidet über Anzeige, Hinweise und 401.

/**
 * getRated() → bewertete Titel; ein Fehler wird geworfen (Gesehen konnte nicht geladen werden).
 * prefetchComments() (optional, nur bei bekannter Listen-ID) startet sofort neben getRated und legt nie eine Liste an.
 * getComments() (darf die Liste suchen/anlegen) läuft nur, wenn es Bewertungen gibt und nichts vorab geladen wurde
 * oder die gemerkte Liste weg ist (404).
 * Leere Bewertungen → keine Kommentare, kein Fehler. → {rated, comments, commentsError}
 */
export async function loadSeenData({ getRated, getComments, prefetchComments = null }) {
  const settle = (p) => p.then((value) => ({ value }), (error) => ({ error }));
  const early = prefetchComments ? settle(Promise.resolve().then(prefetchComments)) : null;
  const rated = await getRated();
  if (!rated.length) return { rated, comments: {}, commentsError: null };
  try {
    const pre = early && await early;
    if (pre && !pre.error) return { rated, comments: pre.value, commentsError: null };
    if (pre && pre.error?.status !== 404) throw pre.error;
    return { rated, comments: await getComments(), commentsError: null };
  } catch (err) {
    return { rated, comments: {}, commentsError: err };
  }
}
