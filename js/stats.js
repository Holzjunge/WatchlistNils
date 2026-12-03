// Reine Statistik-Logik (kein DOM, kein fetch).

const DEFAULT_EPISODE_MINUTES = 45;

/** Kommentar eines gesehenen Titels: JSON {"s":Staffeln,"n":Anzahl}. */
export function parseSeenComment(str) {
  const out = { seasons: null, count: 1 };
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
  return out;
}

export function formatSeenComment({ seasons, count }) {
  const o = {};
  if (seasons != null) o.s = seasons;
  if (count !== 1) o.n = count;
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

export function formatHours(minutes) {
  return `${Math.round(minutes / 60)} Std.`;
}

export function formatDays(minutes) {
  const d = (minutes / 1440).toFixed(1).replace(".", ",");
  return `≈ ${d} Tage`;
}
