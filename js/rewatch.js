// „Nochmal schauen“ (v14): Rewatch-Tipps aus den eigenen Bewertungen (kein DOM, kein fetch, kein state).
// Nur Titel ab 8 Sternen, die mindestens 1 Jahr nicht gesehen wurden. Daraus entstehen Themen-Reihen; jede Reihe
// braucht mindestens 3 Titel, hat höchstens 20 und nimmt keine Titel, die eine Reihe davor schon zeigt.

export const REWATCH = Object.freeze({
  MIN_RATING: 8, // eigene Bewertung ab 8 Sternen
  MIN_YEARS: 1, // vor weniger als 1 Jahr gesehen: kein Tipp
  NEUTRAL_YEARS: 3, // ohne Datum: so lange her, wie angenommen
  GAP_WEIGHT: 2, // „Lange nicht gesehen“: so viel stärker zählt der Abstand als die Bewertung
  FAV_RATING: 9, // „Deine Lieblinge“: 9er und 10er
  ROW_MIN: 3, // eine Reihe erscheint erst ab so vielen Titeln …
  ROW_MAX: 20, // … und zeigt höchstens so viele
});

const YEAR = 365.25 * 24 * 60 * 60 * 1000;

// TMDB-Genre-IDs (Filme und Serien, sprachunabhängig)
const G = { ADVENTURE: 12, COMEDY: 35, HORROR: 27, MYSTERY: 9648, FAMILY: 10751, ACTION_ADVENTURE: 10759 };
const XMAS_WORDS = /\b(christmas|x-?mas|santa claus|grinch|nikolaus|christkind|jingle|nutcracker|nussknacker|polar express|home alone)\b|weihnacht|kevin – allein/i;
const ENDED = new Set(["Ended", "Canceled"]);

/** Datum (JJJJ-MM-TT) → Zeitstempel (UTC), sonst null. */
function stamp(d) {
  if (typeof d !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
  const t = Date.parse(`${d}T00:00:00Z`);
  return Number.isFinite(t) ? t : null;
}

/** Zuletzt gesehen: bei Serien das Ende (to), sonst der Anfang (from). → Datum oder null */
export const lastSeen = (e) => (stamp(e.to) != null ? e.to : stamp(e.from) != null ? e.from : null);

/** Ganze Jahre seit dem letzten Sehen; null ohne Datum. */
export function yearsSince(e, now) {
  const t = stamp(lastSeen(e));
  return t == null ? null : Math.max(0, (now - t) / YEAR);
}

/**
 * Rewatch-Punkte: (Bewertung − 7) + log2(1 + Jahre seit dem letzten Sehen); ohne Datum neutral 3 Jahre.
 * null, wenn der Titel nicht in Frage kommt (unter 8 Sternen oder vor weniger als 1 Jahr gesehen).
 */
export function rewatchScore(e, now) {
  const r = e?.userRating;
  if (!(typeof r === "number" && r >= REWATCH.MIN_RATING)) return null;
  const y = yearsSince(e, now);
  if (y != null && y < REWATCH.MIN_YEARS) return null;
  return (r - 7) + Math.log2(1 + (y ?? REWATCH.NEUTRAL_YEARS));
}

/** Genre-IDs eines Eintrags: aus der Bewertungsliste (genreIds) und den Kurzdaten (info.genres). */
function genresOf(e, info) {
  const ids = new Set(Array.isArray(e.genreIds) ? e.genreIds : []);
  const names = [];
  for (const g of info?.genres || []) {
    if (Number.isInteger(g?.id)) ids.add(g.id);
    if (typeof g?.name === "string") names.push(g.name);
  }
  return { ids, names };
}

const releaseMonth = (e) => (typeof e.date === "string" && /^\d{4}-\d{2}/.test(e.date) ? Number(e.date.slice(5, 7)) : null);

/**
 * Jahreszeit-Reihe für den Monat (1–12): Titel und Prüfung, sonst null (keine Reihe in diesem Monat).
 * Dezember: Weihnachten (Genre-Name, Stichwort im Titel oder Familienfilm mit Dezember-Start), Oktober: Horror und
 * Mystery, Sommer (Juni bis August): Abenteuer und Komödie.
 */
export function seasonTheme(month) {
  if (month === 12) {
    return {
      id: "season", title: "Passt zur Jahreszeit",
      match: (e, g) => g.names.some((n) => /weihnacht/i.test(n)) || XMAS_WORDS.test(e.title || "")
        || (g.ids.has(G.FAMILY) && releaseMonth(e) === 12),
    };
  }
  if (month === 10) return { id: "season", title: "Passt zur Jahreszeit", match: (e, g) => g.ids.has(G.HORROR) || g.ids.has(G.MYSTERY) };
  if (month >= 6 && month <= 8) {
    return { id: "season", title: "Passt zur Jahreszeit", match: (e, g) => g.ids.has(G.ADVENTURE) || g.ids.has(G.ACTION_ADVENTURE) || g.ids.has(G.COMEDY) };
  }
  return null;
}

/**
 * Themen-Reihen in dieser Reihenfolge, ohne Dopplungen: „Deine Lieblinge“ (9er und 10er, am häufigsten gesehen,
 * dann am längsten her), „Passt zur Jahreszeit“, „Lange nicht gesehen“ (Filme mit Datum, Abstand dominiert),
 * „Serien für einen neuen Durchlauf“ (abgeschlossen, falls bekannt). Eine Reihe mit weniger als 3 Titeln entfällt (ihre Titel bleiben frei).
 * seen: Gesehen-Einträge. info: key → {genres: [{id, name}], status} oder null. now: Zeitstempel.
 * → [{id, title, items: [{entry, score, years}]}]
 */
export function rewatchRows(seen, { info = () => null, now = Date.now() } = {}) {
  const pool = [];
  for (const e of seen || []) {
    const score = rewatchScore(e, now);
    if (score == null) continue;
    const i = info(e.key) || null;
    pool.push({ entry: e, score, years: yearsSince(e, now), genres: genresOf(e, i), status: i?.status ?? null });
  }
  const gap = (c) => Math.log2(1 + (c.years ?? REWATCH.NEUTRAL_YEARS));
  const byScore = (a, b) => b.score - a.score || cmpTitle(a, b);
  const season = seasonTheme(new Date(now).getUTCMonth() + 1);
  const themes = [
    { id: "favs", title: "Deine Lieblinge", match: (c) => c.entry.userRating >= REWATCH.FAV_RATING,
      order: (a, b) => (b.entry.count || 1) - (a.entry.count || 1) || gap(b) - gap(a) || byScore(a, b) },
    season && { id: season.id, title: season.title, match: (c) => season.match(c.entry, c.genres), order: byScore },
    // nur mit Datum, damit der Name stimmt (ohne Datum bleibt „Deine Lieblinge“)
    { id: "long", title: "Lange nicht gesehen", match: (c) => c.entry.mediaType === "movie" && c.years != null,
      order: (a, b) => REWATCH.GAP_WEIGHT * (gap(b) - gap(a)) + (b.entry.userRating - a.entry.userRating) || cmpTitle(a, b) },
    { id: "series", title: "Serien für einen neuen Durchlauf", match: (c) => c.entry.mediaType === "tv" && (c.status == null || ENDED.has(c.status)),
      order: byScore },
  ].filter(Boolean);

  const used = new Set();
  const rows = [];
  for (const t of themes) {
    const items = pool.filter((c) => !used.has(c.entry.key) && t.match(c)).sort(t.order).slice(0, REWATCH.ROW_MAX);
    if (items.length < REWATCH.ROW_MIN) continue;
    for (const c of items) used.add(c.entry.key);
    rows.push({ id: t.id, title: t.title, items: items.map(({ entry, score, years }) => ({ entry, score, years })) });
  }
  return rows;
}

function cmpTitle(a, b) {
  return (a.entry.title || "").localeCompare(b.entry.title || "", "de") || String(a.entry.key).localeCompare(String(b.entry.key));
}

/** Grund-Zeile: „Vor 6 Jahren gesehen · ★ 9“ bzw. „Gesehen: unbekannt · ★ 9“. */
export function rewatchReason(e, now) {
  const y = yearsSince(e, now);
  const stars = `★ ${Number(e.userRating).toLocaleString("de-DE")}`;
  if (y == null) return `Gesehen: unbekannt · ${stars}`;
  const n = Math.max(1, Math.floor(y));
  return `Vor ${n} ${n === 1 ? "Jahr" : "Jahren"} gesehen · ${stars}`;
}
