// „Bewertungen nachholen“ ohne DOM: welche Titel im Stapel liegen, die Rewatch-Chips und der Stapel einer Sitzung
// (Speichern, Entfernen, Überspringen, Rückgängig). Die Szene steht in js/views/rate.js.

/** Bewertung, die der Import ohne eigene Sterne setzt (js/views/importSave.js); nur diese Titel kommen in den Stapel. */
export const QUEUE_RATING = 6;
export const MAX_COUNT = 99;
/** Ab diesem Chip („5×+“) gibt es den Zähler −/+. */
export const MORE_AT = 5;

const lastSeen = (e) => e.to || e.from || "";

/**
 * Offene Titel: Bewertung 6 und noch nicht bestätigt („r“ im Kommentar). Zuletzt gesehene zuerst (bis-, sonst
 * von-Datum), ohne Datum am Ende, danach nach Titel. → neue Liste (seen bleibt unverändert)
 */
export function rateQueue(seen) {
  return (seen || [])
    .filter((e) => e && e.userRating === QUEUE_RATING && !e.confirmed)
    .sort((a, b) => {
      const da = lastSeen(a);
      const db = lastSeen(b);
      if (da !== db) return da < db ? 1 : -1; // ISO-Daten: Textvergleich reicht; "" (ohne Datum) landet hinten
      return String(a.title ?? "").localeCompare(String(b.title ?? ""), "de");
    });
}

/** Anzahl der Sichtungen auf 1–99 (ganzzahlig, Unsinn → 1). */
export function clampCount(n) {
  const v = Math.round(Number(n));
  if (!Number.isFinite(v)) return 1;
  return Math.min(MAX_COUNT, Math.max(1, v));
}

/** Rewatch-Chips: 1× … 4× und „5×+“ (öffnet den Zähler). */
export function countChips() {
  return [1, 2, 3, 4, MORE_AT].map((value) => ({
    value, label: value === MORE_AT ? `${MORE_AT}×+` : `${value}×`, more: value === MORE_AT,
  }));
}

/** Chip, der zu count gehört (ab 5 ist es „5×+“). */
export const chipFor = (count) => Math.min(MORE_AT, clampCount(count));

/** Durchschnitt der eigenen Bewertungen (ohne Titel ohne Bewertung), sonst null. */
export function ratingAverage(seen) {
  const r = (seen || []).map((e) => e?.userRating).filter((v) => typeof v === "number" && v > 0);
  return r.length ? r.reduce((a, v) => a + v, 0) / r.length : null;
}

/** „7,1“ (eine Nachkommastelle, deutsch). */
export const formatAverage = (v) => v.toLocaleString("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/**
 * Stapel einer Sitzung über die Einträge (Objekte mit key). Oben liegt current(). Gespeicherte und entfernte Titel
 * verlassen den Stapel, übersprungene wandern nach hinten. finished(): leer oder nur noch übersprungene Titel.
 */
export function createRateStack(entries) {
  let order = [...entries];
  const skipped = new Set();
  const counts = { saved: 0, removed: 0 };
  const drop = (key) => { order = order.filter((e) => e.key !== key); };
  return {
    current: () => order[0] ?? null,
    next: () => order[1] ?? null,
    size: () => order.length,
    has: (key) => order.some((e) => e.key === key),
    finished: () => order.every((e) => skipped.has(e.key)),
    /** Gespeichert: raus aus dem Stapel. */
    saved(key) { if (this.has(key)) { drop(key); counts.saved++; } },
    /** Speichern scheiterte: zurück ans Ende (bleibt offen). */
    saveFailed(entry) {
      if (counts.saved > 0) counts.saved--;
      if (!this.has(entry.key)) order.push(entry);
    },
    removed(key) { if (this.has(key)) { drop(key); counts.removed++; } },
    /** Rückgängig nach dem Entfernen: wieder oben auf den Stapel. */
    restored(entry) {
      if (this.has(entry.key)) return;
      if (counts.removed > 0) counts.removed--;
      skipped.delete(entry.key);
      order.unshift(entry);
    },
    /** Überspringen: ans Ende, bleibt für das nächste Mal offen. */
    skip(key) {
      const e = order.find((x) => x.key === key);
      if (!e) return;
      drop(key);
      order.push(e);
      skipped.add(key);
    },
    /**
     * Gesehen hat sich anders geändert (Detail-Fenster, anderes Gerät): liveOf(entry) → aktueller Eintrag oder null
     * (nicht mehr offen); null fällt still heraus, sonst wird der Eintrag ersetzt.
     */
    sync(liveOf) {
      order = order.flatMap((e) => { const live = liveOf(e); return live ? [live] : []; });
    },
    stats: () => ({ saved: counts.saved, removed: counts.removed, skipped: order.filter((e) => skipped.has(e.key)).length }),
  };
}

/** Ab so viel Bewegung (px) löst ein Wischen aus; darunter ist es ein Tipp bzw. die Karte springt zurück. */
export const SWIPE_PX = 90;
export const TAP_PX = 12;

/** Richtung eines Wischens: "right" | "left" | "up" | "down" | null (zu kurz). Die stärkere Achse entscheidet. */
export function swipeDirection(dx, dy, min = SWIPE_PX) {
  if (Math.abs(dx) >= Math.abs(dy)) {
    if (dx >= min) return "right";
    if (dx <= -min) return "left";
    return null;
  }
  if (dy <= -min) return "up";
  if (dy >= min) return "down";
  return null;
}
