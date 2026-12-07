// „Was schaue ich heute?“: reine Auswahl-Logik (kein DOM). Filter nach Zeit, Art und Diensten, gewichteter Zufall
// (leicht nach TMDB-Bewertung) und keine Wiederholung, bis jeder passende Titel einmal dran war.

/** Zeit-Grenzen in Minuten („bis 1,5 Std.“ = höchstens 90 Min., die Grenze zählt mit); null = egal.
 *  Bei Serien zählt die Folgenlänge (runtimeOf liefert sie). */
export const TIME_LIMITS = [null, 90, 120, 150];
export const PICK_TYPES = ["all", "movie", "tv"];

const keyOf = (it) => `${it.mediaType}:${it.id}`;
const positive = (v) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);

/** Streaming-Dienste ohne Zusatzkosten (Abo + kostenlos), wie die Logos auf den Karten. */
function streamIds(item) {
  const p = item?.providers;
  if (!p) return null; // noch nicht geladen
  return [...(p.flatrate || []), ...(p.free || [])].map((x) => x.id);
}

/**
 * Passt der Titel zu den Filtern? → true | false | "unknown" (es fehlen noch Daten: Laufzeit oder Anbieter).
 * filters: {maxMinutes, type, onlyMine, mine}; mine = Set eigener Provider-IDs oder null (= alle Streaming-Dienste).
 */
export function matches(item, { maxMinutes = null, type = "all", onlyMine = false, mine = null } = {}, { runtimeOf } = {}) {
  if (type !== "all" && item.mediaType !== type) return false;
  let unknown = false;
  if (positive(maxMinutes) != null) {
    const rt = positive(runtimeOf ? runtimeOf(item) : item.runtime);
    if (rt == null) unknown = true;
    else if (rt > maxMinutes) return false;
  }
  if (onlyMine) {
    const ids = streamIds(item);
    if (ids == null) unknown = true;
    else if (!ids.some((id) => (mine ? mine.has(id) : true))) return false;
  }
  return unknown ? "unknown" : true;
}

/** Passende Titel (nur sicher passende; „unknown“ zählt nicht). */
export function candidates(items, filters, opts = {}) {
  return (items || []).filter((it) => matches(it, filters, opts) === true);
}

/** Gewicht: 0,5 (★ 0) … 1,5 (★ 10); ohne Bewertung 1. Leicht, damit auch schwächer bewertete drankommen. */
export function weightOf(item) {
  const r = positive(item?.rating ?? item?.vote_average);
  return r == null ? 1 : 0.5 + Math.min(r, 10) / 10;
}

function weighted(list, random) {
  const total = list.reduce((s, it) => s + weightOf(it), 0);
  let x = random() * total;
  for (const it of list) {
    x -= weightOf(it);
    if (x < 0) return it;
  }
  return list[list.length - 1];
}

/**
 * Zieht einen Titel. items: Watchlist; filters wie bei matches; opts:
 *  - seen: Set schon gezogener Schlüssel ("movie:1") – wird nicht verändert, die neue Menge kommt zurück
 *  - random: () => [0, 1) (Tests: fester Zufall)
 *  - runtimeOf(item) → Minuten|null (Standard item.runtime)
 *  - last: Schlüssel des gerade gezeigten Titels; nach einem Neustart nicht sofort wieder (wenn es Alternativen gibt)
 * → {item, key, remaining, total, round, reset, seen} oder null (nichts passt).
 *   total = passende Titel, round = Nummer dieses Vorschlags in der Runde (1 … total), remaining = noch nicht gezogen,
 *   reset = alle waren schon dran, die Runde beginnt von vorn.
 */
export function pick(items, filters = {}, { seen = new Set(), random = Math.random, runtimeOf, last = null } = {}) {
  const pool = candidates(items, filters, { runtimeOf });
  if (!pool.length) return null;
  const poolKeys = new Set(pool.map(keyOf));
  // Gezogene Titel, die nicht mehr passen (Filter geändert, entfernt), zählen für diese Runde nicht.
  let done = new Set([...seen].filter((k) => poolKeys.has(k)));
  let open = pool.filter((it) => !done.has(keyOf(it)));
  let reset = false;
  if (!open.length) {
    reset = true;
    done = new Set();
    open = pool.length > 1 && last != null ? pool.filter((it) => keyOf(it) !== last) : pool;
  }
  const item = weighted(open, random);
  const key = keyOf(item);
  const nextSeen = new Set(reset ? [] : seen);
  nextSeen.add(key);
  done.add(key);
  return { item, key, remaining: pool.length - done.size, total: pool.length, round: done.size, reset, seen: nextSeen };
}
