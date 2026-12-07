// „Neu verfügbar“: reine Vergleichslogik (kein DOM, kein Speicher). Pro Konto wird gemerkt, bei welchen
// Streaming-Diensten (Abo + kostenlos, wie die Logos auf den Karten) jeder Watchlist-Titel zuletzt war. Kommt bei
// einem schon bekannten Titel ein eigener Dienst dazu, bekommt er eine Marke, die 7 Tage hält.
//
// Snapshot: {v: 1, baseline: true, titles: {key: {p: [ids], seen: "YYYY-MM-DD", gone?: {id: day}}}, marks: {key: {ids, since}}}
// - titles.gone: Dienste, die beim Titel kürzlich weggefallen sind (Tag des Wegfalls, GONE_DAYS lang gemerkt).
//   Kommt so ein Dienst zurück, ist er nicht „neu“ (TMDB/JustWatch lassen Dienste gern für einen Tag fallen).
// - titles.seen: letzter Tag mit geladenen Anbietern. Älter als STALE_DAYS → der Eintrag zählt nur als Grundlinie.
// - titles.p: ALLE Streaming-Dienste des Titels (nicht nur die eigenen). So erzeugt ein späteres Ändern von
//   „Meine Dienste“ nie Marken aus alten Daten: ein Dienst, der schon im Snapshot steht, ist nicht „neu“.
// - marks.ids: nur die Dienste, die beim Entstehen der Marke eigene waren (mine = null: alle Streaming-Dienste).
//   Angezeigt wird die Schnittmenge mit den aktuellen eigenen Diensten (activeMarks).

export const SNAP_VERSION = 1;
export const MARK_DAYS = 7; // Marke sichtbar am Tag des Entstehens und den 6 folgenden Tagen
export const MAX_TITLES = 2000;
export const MAX_IDS = 40;
export const GONE_DAYS = 30; // so lange zählt ein weggefallener Dienst bei Rückkehr nicht als neu
export const STALE_DAYS = 30; // ältere Einträge (seen) werden nicht verglichen, nur neu aufgenommen

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const isObj = (o) => !!o && typeof o === "object" && !Array.isArray(o);
const KEY_RE = /^(movie|tv):\d{1,12}$/;

/** Date → "YYYY-MM-DD" in lokaler Zeit. */
export function localDay(date = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

/** Ganze Tage von a bis b ("YYYY-MM-DD"); ungültig → null. */
export function dayDiff(a, b) {
  if (!DAY_RE.test(a || "") || !DAY_RE.test(b || "")) return null;
  const t = (s) => Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));
  const d = Math.round((t(b) - t(a)) / 86400000);
  return Number.isFinite(d) ? d : null;
}

function cleanIds(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const v of list) {
    if (Number.isInteger(v) && v > 0 && v < 1e7 && !out.includes(v)) out.push(v);
    if (out.length >= MAX_IDS) break;
  }
  return out;
}

/** {id: day} → gültige Einträge (höchstens MAX_IDS, optional nur jünger als GONE_DAYS) oder null. */
function cleanGone(o, today = null) {
  if (!isObj(o)) return null;
  const out = {};
  let n = 0;
  for (const [id, day] of Object.entries(o)) {
    if (n >= MAX_IDS) break;
    if (!/^\d{1,7}$/.test(id) || Number(id) <= 0 || !DAY_RE.test(day || "")) continue;
    if (today) {
      const age = dayDiff(day, today);
      if (age == null || age >= GONE_DAYS || age < -1) continue;
    }
    out[id] = day;
    n++;
  }
  return n ? out : null;
}

/** Gespeicherter Wert (String oder Objekt) → gültiger Snapshot oder null (fehlt, kaputt, andere Version). */
export function parseSnapshot(raw) {
  let o = raw;
  if (typeof raw === "string") {
    try { o = JSON.parse(raw); } catch { return null; }
  }
  if (!isObj(o) || o.v !== SNAP_VERSION || !isObj(o.titles)) return null;
  const titles = {};
  for (const [key, t] of Object.entries(o.titles)) {
    if (!KEY_RE.test(key) || !isObj(t)) continue;
    const entry = { p: cleanIds(t.p), seen: DAY_RE.test(t.seen || "") ? t.seen : null };
    const gone = cleanGone(t.gone);
    if (gone) entry.gone = gone;
    titles[key] = entry;
  }
  const marks = {};
  for (const [key, m] of Object.entries(isObj(o.marks) ? o.marks : {})) {
    if (!KEY_RE.test(key) || !isObj(m) || !DAY_RE.test(m.since || "")) continue;
    const ids = cleanIds(m.ids);
    if (ids.length) marks[key] = { ids, since: m.since };
  }
  return { v: SNAP_VERSION, baseline: true, titles, marks };
}

const expired = (since, today) => {
  const age = dayDiff(since, today);
  return age == null || age >= MARK_DAYS || age < -1; // weit in der Zukunft (Uhr verstellt) zählt als kaputt
};
const visible = (ids, mine) => (mine ? ids.filter((id) => mine.has(id)) : ids);

/**
 * Marken, die heute gelten und zu den eigenen Diensten passen. keys (optional): nur diese Titel (z. B. die Watchlist).
 * → [{key, providerIds, since}] (neueste zuerst, dann nach Schlüssel)
 */
export function activeMarks(snap, mine, today, keys = null) {
  const only = keys ? new Set(keys) : null;
  const out = [];
  for (const [key, m] of Object.entries(snap?.marks || {})) {
    if (only && !only.has(key)) continue;
    if (expired(m.since, today)) continue;
    const providerIds = visible(m.ids, mine);
    if (providerIds.length) out.push({ key, providerIds, since: m.since });
  }
  return out.sort((a, b) => (a.since < b.since ? 1 : a.since > b.since ? -1 : a.key.localeCompare(b.key)));
}

/**
 * Vergleicht den gespeicherten Snapshot mit den aktuell geladenen Anbietern.
 *  prevSnap: Snapshot (oder Rohwert) bzw. null beim allerersten Lauf
 *  current: Map oder Objekt key → [Streaming-Provider-IDs] | null (null = noch nicht geladen oder fehlgeschlagen)
 *           Enthält genau die Titel der Watchlist; alle anderen werden entfernt.
 *  mine: Set eigener Provider-IDs oder null (= alle Streaming-Dienste zählen)
 *  today: "YYYY-MM-DD"
 * Regeln:
 *  - Kein (gültiger) Snapshot: nur Grundlinie, keine Marken.
 *  - Titel neu auf der Watchlist (nicht im Snapshot): nur Grundlinie.
 *  - Ein eigener Dienst, der beim bekannten Titel vorher fehlte → Marke {ids, since: today}; eine bestehende Marke
 *    bekommt die neuen Dienste dazu und beginnt neu.
 *  - Nicht geladene Titel: alter Eintrag und Marke bleiben (kein „Dienst verschwunden“).
 *  - Dienst verschwindet wieder: fällt aus der Marke (ohne Dienste → Marke weg) und steht GONE_DAYS lang in gone;
 *    kommt er in dieser Zeit zurück, gibt es keine Marke.
 *  - Eintrag älter als STALE_DAYS (seen) oder ohne seen: nur Grundlinie, keine Marke.
 *  - Marken laufen nach MARK_DAYS ab; höchstens MAX_TITLES Titel, je MAX_IDS Dienste.
 * → {snap, newly: activeMarks(snap, mine, today)} – alle heute gültigen, sichtbaren Marken (nicht nur neue).
 */
export function diffSnapshot(prevSnap, current, mine, today) {
  const prev = parseSnapshot(prevSnap);
  const entries = current instanceof Map ? [...current.entries()] : Object.entries(current || {});
  const titles = {};
  const marks = {};
  for (const [key, raw] of entries.slice(0, MAX_TITLES)) {
    const old = prev?.titles[key] || null;
    const oldMark = prev?.marks[key] || null;
    if (raw == null) { // nicht geladen: alten Stand behalten
      if (old) titles[key] = old;
      if (oldMark && !expired(oldMark.since, today)) marks[key] = oldMark;
      continue;
    }
    const ids = cleanIds(raw);
    const age = old ? dayDiff(old.seen, today) : null;
    const known = old && age != null && age <= STALE_DAYS && age >= -1; // vergleichbar (nicht veraltet)
    const gone = { ...(known ? cleanGone(old.gone, today) || {} : {}) };
    if (known) for (const id of old.p) if (!ids.includes(id)) gone[id] = today; // weggefallen
    const added = known ? ids.filter((id) => !old.p.includes(id) && !gone[id] && (mine ? mine.has(id) : true)) : [];
    for (const id of ids) delete gone[id]; // zurück: nicht mehr „weg“
    const entry = { p: ids, seen: today };
    const keptGone = cleanGone(gone);
    if (keptGone) entry.gone = keptGone;
    titles[key] = entry;
    let mark = oldMark && !expired(oldMark.since, today) ? { ...oldMark, ids: oldMark.ids.filter((id) => ids.includes(id)) } : null;
    if (added.length) mark = { ids: cleanIds([...added, ...(mark?.ids || [])]), since: today };
    if (mark?.ids.length) marks[key] = mark;
  }
  const snap = { v: SNAP_VERSION, baseline: true, titles, marks };
  return { snap, newly: activeMarks(snap, mine, today) };
}

/** Bei vollem Speicher: Titel ohne Marke zur Hälfte verwerfen (die verlieren nur die Erkennung, nie falsche Marken). */
export function shrinkSnapshot(snap) {
  const keys = Object.keys(snap.titles);
  const plain = keys.filter((k) => !snap.marks[k]);
  const drop = new Set(plain.slice(Math.floor(plain.length / 2))); // die hintere Hälfte (aufgerundet)
  if (!drop.size) return null;
  const titles = Object.fromEntries(keys.filter((k) => !drop.has(k)).map((k) => [k, snap.titles[k]]));
  return { ...snap, titles };
}
