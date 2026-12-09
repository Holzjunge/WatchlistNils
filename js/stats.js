// Reine Statistik-Logik (kein DOM, kein fetch).

const DEFAULT_EPISODE_MINUTES = 45;

/** Gültiges Kalenderdatum im Format JJJJ-MM-TT, sonst null. */
export function isoDate(s) {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split("-").map(Number);
  if (y < 1 || m < 1 || m > 12 || d < 1) return null;
  if (d > new Date(Date.UTC(y, m, 0)).getUTCDate()) return null;
  return s;
}

/** Zeitraum aufräumen: ungültig → null, nur Ende → Anfang, Ende < Anfang → getauscht, Ende = Anfang → null. */
function dateRange(a, b) {
  let from = isoDate(a);
  let to = isoDate(b);
  if (!from) [from, to] = [to, null];
  if (to && to < from) [from, to] = [to, from];
  if (to === from) to = null;
  return { from, to };
}

/**
 * Kommentar eines gesehenen Titels: JSON {"s":Staffeln,"n":Anzahl,"a":von,"b":bis,"r":1}. "r":1 = Bewertung bestätigt
 * („Bewertungen nachholen“: eine 6 bewusst behalten); nur dann steht confirmed: true im Ergebnis.
 */
export function parseSeenComment(str) {
  const out = { seasons: null, count: 1, from: null, to: null };
  let o;
  try {
    o = JSON.parse(str);
  } catch {
    return out;
  }
  if (!o || typeof o !== "object" || Array.isArray(o)) return out;
  if (Number.isInteger(o.s) && o.s >= 1) out.seasons = o.s;
  if (typeof o.n === "number" && Number.isFinite(o.n)) {
    out.count = Math.min(99, Math.max(1, Math.round(o.n)));
  }
  const res = { ...out, ...dateRange(o.a, o.b) };
  if (o.r === 1) res.confirmed = true;
  return res;
}

/** Gegenstück zu parseSeenComment; null, wenn nichts vom Standard abweicht. */
export function formatSeenComment({ seasons, count, from = null, to = null, confirmed = false }) {
  const o = {};
  if (seasons != null) o.s = seasons;
  if (count !== 1) o.n = count;
  const r = dateRange(from, to);
  if (r.from) o.a = r.from;
  if (r.to) o.b = r.to;
  if (confirmed) o.r = 1;
  return Object.keys(o).length ? JSON.stringify(o) : null;
}

const aired = (date, today) => !!date && date <= today;

export function seasonMinutes(season, today, fallback) {
  let minutes = 0;
  let episodes = 0;
  for (const ep of season?.episodes || []) {
    if (!aired(ep.air_date, today)) continue;
    episodes += 1;
    minutes += ep.runtime > 0 ? ep.runtime : fallback;
  }
  return { minutes, episodes };
}

export function seasonNumbersToCount(show, seasons, today) {
  return (show?.seasons || [])
    .filter(
      (s) =>
        s.season_number >= 1 &&
        (!s.air_date || aired(s.air_date, today)) &&
        (seasons == null || s.season_number <= seasons)
    )
    .map((s) => s.season_number);
}

export function episodeFallback(show) {
  const v = show?.episode_run_time?.[0];
  return v > 0 ? v : DEFAULT_EPISODE_MINUTES;
}

export function totals(entries) {
  const t = {
    minutes: 0, rewatchMinutes: 0, movieMinutes: 0, showMinutes: 0,
    movies: 0, shows: 0, episodes: 0,
  };
  for (const e of entries) {
    const total = e.minutes * e.count;
    t.minutes += total;
    t.rewatchMinutes += e.minutes * (e.count - 1);
    t.episodes += (e.episodes || 0) * e.count;
    if (e.mediaType === "movie") {
      t.movieMinutes += total;
      t.movies += 1;
    } else {
      t.showMinutes += total;
      t.shows += 1;
    }
  }
  return t;
}

/** Laufzeit-Eintrag (state.seenRuntime) passt zum gesehenen Titel: geladen, ohne Fehler, gleiche Staffelzahl. */
const isCurrent = (s, rt) => !!rt && !rt.failed && rt.forSeasons === s.seasons;

/** Gesehen-Statistik wie auf der Gesehen-Seite: Summen plus Ladezustand der Laufzeiten. */
export function seenTotals(seen, runtimes) {
  let pending = 0;
  let noRuntime = 0;
  let failedRuntimes = 0;
  const entries = seen.map((s) => {
    const rt = runtimes.get(s.key);
    const current = isCurrent(s, rt);
    if (!rt || (!rt.failed && !current)) pending++;
    if (rt?.failed) failedRuntimes++;
    if (current && rt.noRuntime) noRuntime++;
    return { mediaType: s.mediaType, count: s.count, minutes: current ? rt.minutes : 0, episodes: current ? rt.episodes : 0 };
  });
  return { t: totals(entries), pending, noRuntime, failedRuntimes };
}

/** key → {minutes, episodes} je Sichtung, nur für aktuelle Laufzeiten (Eingabe für insights.summarize). */
export function currentRuntimes(seen, runtimes) {
  const out = new Map();
  for (const s of seen) {
    const rt = runtimes.get(s.key);
    if (isCurrent(s, rt)) out.set(s.key, { minutes: rt.minutes, episodes: rt.episodes });
  }
  return out;
}

export function formatHours(minutes) {
  return `${Math.round(minutes / 60)} Std.`;
}

export function formatDays(minutes) {
  const d = (minutes / 1440).toFixed(1).replace(".", ",");
  return `≈ ${d} Tage`;
}
