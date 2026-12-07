// Reine Logik der Statistik-Seite (kein DOM, kein fetch): Verteilung der Minuten auf Monate und
// Zusammenfassung je Jahr bzw. „Alle Zeiten“ mit Genres, Jahrzehnten, Ländern, Top-Listen und Personen.
import { isoDate } from "./stats.js";

const DAY = 24 * 60 * 60 * 1000;
const TOP_GENRES = 8;
const TOP_LIST = 10;
const MIN_PERSON_TITLES = 2;
export const OTHER_GENRES = "Sonstige";
const MONTHS = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
const MONTHS_SHORT = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];

const pad = (n) => String(n).padStart(2, "0");
const utc = (iso) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
const lookup = (m, k) => (m instanceof Map ? m.get(k) : m?.[k]) ?? null;
const byName = (a, b) => String(a.name).localeCompare(String(b.name), "de");

const MIN_DATE = "1900-01-01";
/** Gültiges Datum ab 1900, sonst null (frühere gelten als Tippfehler → „ohne Datum“). */
const date = (s) => (isoDate(s) && s >= MIN_DATE ? s : null);

/**
 * Zeitraum eines Eintrags {from, to} (to ≥ from) oder null ohne gültiges Datum.
 * Mit today (JJJJ-MM-TT) werden from und to auf heute begrenzt: keine Zukunftsmonate.
 */
function period(entry, today = null) {
  let from = date(entry?.from);
  let to = date(entry?.to);
  if (!from) [from, to] = [to, null];
  if (!from) return null;
  if (!to) to = from;
  if (to < from) [from, to] = [to, from];
  const max = date(today);
  if (max) {
    if (from > max) from = max;
    if (to > max) to = max;
  }
  return { from, to };
}

/** [["JJJJ-MM", Tage im Zeitraum], …] für alle Monate von from bis to. */
function monthDays({ from, to }) {
  const start = utc(from);
  const end = utc(to);
  const out = [];
  let y = Number(from.slice(0, 4));
  let m = Number(from.slice(5, 7));
  for (;;) {
    const a = Math.max(start, Date.UTC(y, m - 1, 1));
    if (a > end) break;
    const b = Math.min(end, Date.UTC(y, m, 0));
    out.push([`${String(y).padStart(4, "0")}-${pad(m)}`, Math.round((b - a) / DAY) + 1]);
    if (++m > 12) { m = 1; y++; }
  }
  return out;
}

/**
 * Verteilt die Minuten eines Eintrags (Laufzeit je Sichtung × count, Rewatches also inklusive) tagesgenau
 * über from…to auf Monate. Ganze Minuten (größter Rest), die Summe ist exakt minutes × count.
 * Ohne Datum (oder vor 1900): leere Map. Mit today endet der Zeitraum spätestens heute.
 */
export function allocate(entry, minutes, today = null) {
  const out = new Map();
  const p = period(entry, today);
  if (!p) return out;
  const total = Math.max(0, Math.round((Number(minutes) || 0) * (entry.count || 1)));
  const days = monthDays(p);
  const allDays = days.reduce((s, [, d]) => s + d, 0);
  const parts = days.map(([k, d], i) => {
    const exact = (total * d) / allDays;
    return { k, i, v: Math.floor(exact), rest: exact - Math.floor(exact) };
  });
  let left = total - parts.reduce((s, x) => s + x.v, 0);
  for (const x of [...parts].sort((a, b) => b.rest - a.rest || a.i - b.i)) {
    if (left <= 0) break;
    x.v++;
    left--;
  }
  for (const x of parts) out.set(x.k, x.v);
  return out;
}

/** Jahre (absteigend), in die mindestens ein datierter Titel fällt (mit today: höchstens das aktuelle Jahr). */
export function yearsWithData(entries, today = null) {
  const years = new Set();
  for (const e of entries || []) {
    const p = period(e, today);
    if (!p) continue;
    for (let y = Number(p.from.slice(0, 4)); y <= Number(p.to.slice(0, 4)); y++) years.add(y);
  }
  return [...years].sort((a, b) => b - a);
}

/**
 * Gesehen-Einträge ohne gültiges Datum (dieselbe Regel wie summarize().undated): Sie zählen nur unter
 * „Alle Zeiten“ und fehlen in jedem Jahr. Neue Liste, nach Titel sortiert (deutsche Sortierung).
 */
export function undatedEntries(entries) {
  return (entries || []).filter((e) => !period(e))
    .sort((a, b) => String(a?.title ?? "").localeCompare(String(b?.title ?? ""), "de"));
}

// Historische Codes, die TMDB noch nutzt: eigener Name, keine Flagge.
const HISTORIC = {
  SU: "Sowjetunion", XC: "Tschechoslowakei", XG: "DDR", YU: "Jugoslawien",
  CS: "Serbien und Montenegro", AN: "Niederländische Antillen",
};

/** Flaggen-Emoji aus einem ISO-3166-Code, sonst "" (auch für historische Codes). */
export function flagEmoji(iso) {
  if (typeof iso !== "string" || !/^[A-Za-z]{2}$/.test(iso) || HISTORIC[iso.toUpperCase()]) return "";
  return String.fromCodePoint(...[...iso.toUpperCase()].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}

let regionNames;
/** Deutscher Ländername (Intl.DisplayNames), sonst der ISO-Code. */
export function countryName(iso) {
  if (typeof iso !== "string" || !iso) return "";
  if (HISTORIC[iso.toUpperCase()]) return HISTORIC[iso.toUpperCase()];
  try {
    regionNames ??= new Intl.DisplayNames(["de"], { type: "region", fallback: "code" });
    return regionNames.of(iso.toUpperCase()) || iso;
  } catch {
    return iso;
  }
}

// ---------- Zusammenfassung ----------

function item(r) {
  const e = r.e;
  return {
    key: e.key, id: e.id, mediaType: e.mediaType, title: e.title, poster: e.poster ?? null, year: e.year ?? null,
    minutes: r.minutes, episodes: Math.round(r.episodes), count: r.count,
  };
}

const MAX_POSTERS = 6;
const byMinutes = (a, b) => b.minutes - a.minutes || String(a.e.title).localeCompare(String(b.e.title), "de");
/** Bis zu 6 Poster-URLs (ohne Doppelte) der Zeilen, nach Minuten absteigend. Gefiltert auf TMDB wird beim Rendern. */
function postersOf(rows) {
  const out = [];
  for (const r of [...rows].sort(byMinutes)) {
    const u = r.e.poster;
    if (typeof u === "string" && u && !out.includes(u)) out.push(u);
    if (out.length === MAX_POSTERS) break;
  }
  return out;
}

/**
 * Genres eines Typs: {hours, titles}, je Top 8 + „Sonstige“; Minuten werden auf die Genres eines Titels geteilt.
 * withPosters: Einträge von hours bekommen posters (bis zu 6, nach Minuten; Rückblick-Mosaik).
 */
/** Genres eines Titels mit Namen (Genres ohne Namen werden übersprungen, statt die ID zu zeigen). */
function genresOf(r, info) {
  const raw = lookup(info, r.e.key)?.genres;
  return (Array.isArray(raw) ? raw : []).filter((g) => typeof g?.name === "string" && g.name.trim());
}

function genreLists(rows, info, withPosters = false) {
  const map = new Map(); // name → {id, name, minutes, keys, rows}
  let knownMinutes = 0;
  let knownTitles = 0;
  for (const r of rows) {
    const genres = genresOf(r, info);
    if (!genres.length) continue;
    knownMinutes += r.minutes;
    knownTitles++;
    for (const g of genres) {
      const name = g.name.trim();
      if (!map.has(name)) map.set(name, { id: g.id ?? null, name, minutes: 0, keys: new Set(), rows: [] });
      const x = map.get(name);
      x.minutes += r.minutes / genres.length;
      x.keys.add(r.e.key);
      x.rows.push(r);
    }
  }
  const all = [...map.values()];
  const list = (value, total, posters) => {
    const sorted = [...all].sort((a, b) => value(b) - value(a) || byName(a, b));
    const extra = (g) => (posters ? { posters: postersOf(g.rows) } : {});
    const top = sorted.slice(0, TOP_GENRES).map((g) => ({ id: g.id, name: g.name, value: value(g), ...extra(g) }));
    const rest = sorted.slice(TOP_GENRES);
    if (rest.length) {
      const keys = new Set(rest.flatMap((g) => [...g.keys]));
      const restRows = [...new Set(rest.flatMap((g) => g.rows))];
      const other = { minutes: rest.reduce((s, g) => s + g.minutes, 0), keys, rows: restRows };
      top.push({ id: null, name: OTHER_GENRES, value: value(other), ...extra(other) });
    }
    return top.map((g) => ({ ...g, share: total > 0 ? g.value / total : 0 }));
  };
  return { hours: list((g) => g.minutes, knownMinutes, withPosters), titles: list((g) => g.keys.size, knownTitles, false) };
}

const yearOf = (r) => Number.parseInt(r.e.year, 10);

const isMovie = (r) => r.e.mediaType === "movie";

/**
 * Jahrzehnte mit Daten (aufsteigend) mit minutes, titles, posters (bis zu 6, nach Minuten) und je Art
 * movieMinutes/tvMinutes sowie movies/shows (Titelanzahl).
 */
function decades(rows) {
  const map = new Map();
  for (const r of rows) {
    const y = yearOf(r);
    if (!Number.isFinite(y)) continue;
    const d = Math.floor(y / 10) * 10;
    if (!map.has(d)) map.set(d, { decade: d, label: `${d}er`, minutes: 0, titles: 0, movieMinutes: 0, tvMinutes: 0, movies: 0, shows: 0, rows: [] });
    const x = map.get(d);
    x.minutes += r.minutes;
    x.titles++;
    if (isMovie(r)) { x.movieMinutes += r.minutes; x.movies++; } else { x.tvMinutes += r.minutes; x.shows++; }
    x.rows.push(r);
  }
  return [...map.values()].sort((a, b) => a.decade - b.decade)
    .map(({ rows: list, ...d }) => ({ ...d, posters: postersOf(list) }));
}

/** Titel mit dem kleinsten Erscheinungsjahr (bei Gleichstand: mehr Minuten, dann Titel) oder null. */
function oldest(rows) {
  const best = rows.filter((r) => Number.isFinite(yearOf(r)))
    .sort((a, b) => yearOf(a) - yearOf(b) || byMinutes(a, b))[0];
  return best ? { title: best.e.title, year: yearOf(best), poster: best.e.poster ?? null } : null;
}

function countries(rows, info) {
  const map = new Map();
  for (const r of rows) {
    const list = [...new Set(lookup(info, r.e.key)?.countries || [])];
    for (const iso of list) {
      if (!map.has(iso)) map.set(iso, { iso, name: countryName(iso), flag: flagEmoji(iso), minutes: 0, titles: 0, movies: 0, shows: 0 });
      const x = map.get(iso);
      x.minutes += r.minutes / list.length;
      x.titles++;
      if (isMovie(r)) x.movies++; else x.shows++;
    }
  }
  return [...map.values()].sort((a, b) => b.minutes - a.minutes || b.titles - a.titles || a.iso.localeCompare(b.iso));
}

/**
 * Lieblingsfilm: Film im Zeitraum mit der höchsten eigenen Bewertung (userRating > 0); bei Gleichstand mehr Sichtungen,
 * dann das jüngere Ende-Datum (ohne Datum zuletzt), dann Titel. item() mit rating oder null.
 */
function favoriteMovie(rows) {
  const rating = (r) => Number(r.e.userRating) || 0;
  const end = (r) => period(r.e)?.to ?? "";
  const best = rows.filter((r) => isMovie(r) && rating(r) > 0)
    .sort((a, b) => rating(b) - rating(a) || b.count - a.count || end(b).localeCompare(end(a))
      || String(a.e.title).localeCompare(String(b.e.title), "de"))[0];
  return best ? { ...item(best), rating: rating(best) } : null;
}

/** Personen ab 2 Titeln, sortiert nach Titelanzahl, dann Minuten. people(row) liefert [{id, name, profile_path}]. */
function persons(rows, people) {
  const map = new Map();
  for (const r of rows) {
    const seen = new Set();
    for (const p of people(r) || []) {
      if (!p || !Number.isInteger(p.id) || seen.has(p.id)) continue;
      seen.add(p.id);
      if (!map.has(p.id)) map.set(p.id, { id: p.id, name: p.name ?? "", profile_path: p.profile_path ?? null, titles: 0, minutes: 0 });
      const x = map.get(p.id);
      if (!x.profile_path && p.profile_path) x.profile_path = p.profile_path;
      x.titles++;
      x.minutes += r.minutes;
    }
  }
  return [...map.values()]
    .filter((p) => p.titles >= MIN_PERSON_TITLES)
    .sort((a, b) => b.titles - a.titles || b.minutes - a.minutes || byName(a, b))
    .slice(0, TOP_LIST);
}

/**
 * Statistik für ein Jahr (nur die Anteile aus diesem Jahr; ein Titel zählt, wenn sein Zeitraum ins Jahr fällt)
 * oder für „Alle Zeiten“ (year null; Titel ohne Datum zählen mit, monthly enthält dann Jahreswerte).
 * minutesByKey: key → {minutes, episodes} je Sichtung (stats.currentRuntimes); fehlend = 0 Minuten.
 * info: key → {genres, countries, created_by} (Laufzeit-Cache). credits: key → {cast, directors}.
 * Maps oder einfache Objekte. today (JJJJ-MM-TT, z. B. actions.today()) begrenzt alle Zeiträume auf heute.
 */
export function summarize({ entries = [], minutesByKey = new Map(), info = new Map(), credits = new Map(), year = null, today = null }) {
  const yp = year != null ? `${String(year).padStart(4, "0")}-` : null; // Präfix der Monatsschlüssel
  const rows = [];
  const months = new Map(); // "JJJJ-MM" → Minuten
  let undated = 0;
  for (const e of entries) {
    const rt = lookup(minutesByKey, e.key);
    const runtime = rt?.minutes > 0 ? rt.minutes : 0;
    const count = e.count || 1;
    const p = period(e, today);
    if (!p) undated++;
    let minutes = runtime * count;
    let frac = 1;
    if (year != null) {
      if (!p) continue;
      const days = monthDays(p);
      const all = days.reduce((s, [, d]) => s + d, 0);
      const inYear = days.reduce((s, [k, d]) => s + (k.startsWith(yp) ? d : 0), 0);
      if (!inYear) continue;
      frac = inYear / all;
      minutes = 0;
    }
    if (p) {
      for (const [k, v] of allocate(e, runtime, today)) {
        if (year != null && !k.startsWith(yp)) continue;
        months.set(k, (months.get(k) || 0) + v);
        if (year != null) minutes += v;
      }
    }
    rows.push({ e, minutes, count, runtime, episodes: (rt?.episodes || 0) * count * frac });
  }

  const sum = (list, f) => list.reduce((s, r) => s + f(r), 0);
  const minutes = sum(rows, (r) => r.minutes);
  const movieRows = rows.filter(isMovie);
  const tvRows = rows.filter((r) => !isMovie(r));

  let monthly;
  if (year != null) {
    monthly = MONTHS_SHORT.map((label, i) => {
      const key = `${yp}${pad(i + 1)}`;
      return { key, label, minutes: months.get(key) || 0 };
    });
  } else {
    const byYear = new Map();
    for (const [k, v] of months) byYear.set(Number(k.slice(0, 4)), (byYear.get(Number(k.slice(0, 4))) || 0) + v);
    const ys = [...byYear.keys()];
    monthly = [];
    for (let y = Math.min(...ys); ys.length && y <= Math.max(...ys); y++) {
      monthly.push({ key: String(y).padStart(4, "0"), label: String(y), minutes: byYear.get(y) || 0 });
    }
  }

  let topMonth = null;
  for (const [k, v] of [...months].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (v > 0 && (!topMonth || v > topMonth.minutes)) {
      const name = MONTHS[Number(k.slice(5, 7)) - 1];
      topMonth = { key: k, label: year != null ? name : `${name} ${k.slice(0, 4)}`, minutes: v };
    }
  }

  const people = (r) => lookup(credits, r.e.key);
  return {
    minutes,
    days: minutes / 1440,
    movies: movieRows.length,
    shows: tvRows.length,
    episodes: Math.round(sum(rows, (r) => r.episodes)),
    rewatchMinutes: Math.round(sum(rows, (r) => (r.minutes * (r.count - 1)) / r.count)),
    undated,
    topMonth,
    monthly,
    // Rückblick: Poster je Genre auch je Art (Szenen „Lieblingsgenre bei Filmen/Serien“); die Diagramme nutzen sie nicht
    genres: { movie: genreLists(movieRows, info, true), tv: genreLists(tvRows, info, true), all: genreLists(rows, info, true) },
    // Titel mit Genre je Art: Schwelle (≥ 2) der Genre-Szenen je Art
    genreKnown: { movie: movieRows.filter((r) => genresOf(r, info).length).length, tv: tvRows.filter((r) => genresOf(r, info).length).length },
    minutesByType: { movie: sum(movieRows, (r) => r.minutes), tv: sum(tvRows, (r) => r.minutes) },
    favoriteMovie: favoriteMovie(rows),
    decades: decades(rows),
    oldest: oldest(rows),
    countries: countries(rows, info),
    topShows: tvRows.filter((r) => r.minutes > 0).sort((a, b) => b.minutes - a.minutes || String(a.e.title).localeCompare(String(b.e.title), "de"))
      .slice(0, TOP_LIST).map(item),
    // Filme und Serien gemeinsam nach Stunden im Zeitraum (Start-Kachel, Story-Hintergrund)
    topTitles: rows.filter((r) => r.minutes > 0).sort((a, b) => b.minutes - a.minutes || String(a.e.title).localeCompare(String(b.e.title), "de"))
      .slice(0, TOP_LIST).map(item),
    rewatchChamps: rows.filter((r) => r.count > 1).sort((a, b) => b.count - a.count || b.minutes - a.minutes)
      .slice(0, TOP_LIST).map(item),
    longestMovies: movieRows.filter((r) => r.runtime > 0).sort((a, b) => b.runtime - a.runtime)
      .slice(0, TOP_LIST).map((r) => ({ ...item(r), runtime: r.runtime })),
    actors: persons(rows, (r) => people(r)?.cast),
    directors: persons(rows, (r) => (r.e.mediaType === "movie" ? people(r)?.directors : lookup(info, r.e.key)?.created_by)),
  };
}
