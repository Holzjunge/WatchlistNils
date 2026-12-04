// Schlanker Laufzeit-Cache für die Gesehen-Statistik (localStorage): je Titel nur die Felder, die die
// Laufzeit-Berechnung braucht. So lädt ein Start mit vielen gesehenen Titeln nicht jedes Mal alle Details.
// Die Detailseite lädt weiterhin die vollständigen Details (fetchDetails).

export const RUNTIME_CACHE_KEY = "watchlist.runtimeCache";
const DAY = 24 * 60 * 60 * 1000;
export const MOVIE_TTL = 60 * DAY;
export const SHOW_TTL = 7 * DAY; // laufende Serien: neue Staffeln möglich
export const ENDED_TTL = 60 * DAY; // beendete/abgesetzte Serien ändern sich kaum

/** Nur die Felder, die computeRuntime (seasonNumbersToCount, episodeFallback, Staffelzahl) liest. */
export function slimDetails(mediaType, d) {
  if (mediaType === "movie") return { runtime: Number.isFinite(d?.runtime) ? d.runtime : null };
  return {
    number_of_seasons: Number.isInteger(d?.number_of_seasons) ? d.number_of_seasons : null,
    episode_run_time: Array.isArray(d?.episode_run_time) ? d.episode_run_time.slice(0, 1) : [],
    status: typeof d?.status === "string" ? d.status : null,
    seasons: (Array.isArray(d?.seasons) ? d.seasons : []).map((s) => ({
      season_number: s.season_number, air_date: s.air_date ?? null, episode_count: s.episode_count ?? null,
    })),
  };
}

export function ttlFor(mediaType, slim) {
  if (mediaType === "movie") return MOVIE_TTL;
  return slim.status === "Ended" || slim.status === "Canceled" ? ENDED_TTL : SHOW_TTL;
}

let mem = null; // key → {at, ttl, d}
let timer = null;

function load() {
  if (mem) return mem;
  try {
    const o = JSON.parse(localStorage.getItem(RUNTIME_CACHE_KEY));
    mem = o && typeof o === "object" && !Array.isArray(o) ? o : {};
  } catch {
    mem = {};
  }
  return mem;
}

const fresh = (e, now) => !!e && typeof e === "object" && e.d && now - e.at < e.ttl && now >= e.at;

/** Gecachte Kurzdaten oder null (fehlt/abgelaufen). */
export function getRuntimeInfo(key, now = Date.now()) {
  const e = load()[key];
  return fresh(e, now) ? e.d : null;
}

/** Speichert die Kurzdaten aus vollständigen Details und gibt sie zurück. */
export function putRuntimeInfo(key, mediaType, details, now = Date.now()) {
  const d = slimDetails(mediaType, details);
  load()[key] = { at: now, ttl: ttlFor(mediaType, d), d };
  if (!timer) timer = setTimeout(flushRuntimeCache, 500);
  return d;
}

/** Schreibt den Cache (abgelaufene fallen weg). Bei vollem Speicher werden die ältesten Einträge verworfen. */
export function flushRuntimeCache(now = Date.now()) {
  clearTimeout(timer);
  timer = null;
  const c = load();
  let entries = Object.entries(c).filter(([, e]) => fresh(e, now)).sort((a, b) => b[1].at - a[1].at); // neueste zuerst
  for (let tries = 0; tries < 8; tries++) {
    try {
      const next = Object.fromEntries(entries);
      localStorage.setItem(RUNTIME_CACHE_KEY, JSON.stringify(next));
      mem = next;
      return true;
    } catch (err) {
      const quota = err?.name === "QuotaExceededError" || err?.name === "NS_ERROR_DOM_QUOTA_REACHED" || err?.code === 22;
      if (!quota || !entries.length) return false; // Speicher gesperrt: Cache im Speicher behalten
      entries = entries.slice(0, Math.floor(entries.length / 2)); // älteste Hälfte verwerfen
    }
  }
  return false;
}

/** Nur für Tests. */
export function resetRuntimeCache() {
  clearTimeout(timer);
  timer = null;
  mem = null;
}

if (typeof window !== "undefined") window.addEventListener("pagehide", () => { if (timer) flushRuntimeCache(); });
