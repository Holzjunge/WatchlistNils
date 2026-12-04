// Schlanker Laufzeit-Cache für die Gesehen-Statistik (localStorage): je Titel nur die Felder, die die
// Laufzeit-Berechnung und die Statistik-Seite brauchen. So lädt ein Start mit vielen gesehenen Titeln nicht
// jedes Mal alle Details. Die Detailseite lädt weiterhin die vollständigen Details (fetchDetails).

export const RUNTIME_CACHE_KEY = "watchlist.runtimeCache";
export const RUNTIME_CACHE_VERSION = 2; // 2: Genres, Länder, created_by
const DAY = 24 * 60 * 60 * 1000;
export const MOVIE_TTL = 60 * DAY;
export const SHOW_TTL = 7 * DAY; // laufende Serien: neue Staffeln möglich
export const ENDED_TTL = 60 * DAY; // beendete/abgesetzte Serien ändern sich kaum

const ids = (list, fn) => (Array.isArray(list) ? list : []).filter((x) => x && Number.isInteger(x.id)).map(fn);
const genresOf = (d) => ids(d?.genres, (g) => ({ id: g.id, name: typeof g.name === "string" ? g.name : "" }));
const isoList = (list) => (Array.isArray(list) ? list : []).filter((c) => typeof c === "string" && /^[A-Z]{2}$/.test(c));

/**
 * Nur die Felder, die computeRuntime (seasonNumbersToCount, episodeFallback, Staffelzahl) und die Statistik lesen:
 * genres [{id, name}], countries (ISO; Filme production_countries, Serien origin_country), bei Serien created_by.
 */
export function slimDetails(mediaType, d) {
  if (mediaType === "movie") {
    return {
      runtime: Number.isFinite(d?.runtime) ? d.runtime : null,
      genres: genresOf(d),
      countries: isoList((Array.isArray(d?.production_countries) ? d.production_countries : []).map((c) => c?.iso_3166_1)),
    };
  }
  return {
    number_of_seasons: Number.isInteger(d?.number_of_seasons) ? d.number_of_seasons : null,
    episode_run_time: Array.isArray(d?.episode_run_time) ? d.episode_run_time.slice(0, 1) : [],
    status: typeof d?.status === "string" ? d.status : null,
    seasons: (Array.isArray(d?.seasons) ? d.seasons : []).map((s) => ({
      season_number: s.season_number, air_date: s.air_date ?? null, episode_count: s.episode_count ?? null,
    })),
    genres: genresOf(d),
    countries: isoList(d?.origin_country),
    created_by: ids(d?.created_by, (p) => ({ id: p.id, name: p.name ?? "", profile_path: p.profile_path ?? null })),
  };
}

export function ttlFor(mediaType, slim) {
  if (mediaType === "movie") return MOVIE_TTL;
  return slim.status === "Ended" || slim.status === "Canceled" ? ENDED_TTL : SHOW_TTL;
}

const isQuota = (err) => err?.name === "QuotaExceededError" || err?.name === "NS_ERROR_DOM_QUOTA_REACHED" || err?.code === 22;

/**
 * Kleiner localStorage-Cache: {v: Version, e: {key: {at, ttl, d}}}. Andere Version oder Altformat → leer.
 * Geschrieben wird verzögert (flush); bei vollem Speicher (nur QuotaExceeded) werden die ältesten verworfen.
 */
export function createLsCache(storageKey, version) {
  let mem = null; // key → {at, ttl, d}
  let timer = null;

  function load() {
    if (mem) return mem;
    try {
      const o = JSON.parse(localStorage.getItem(storageKey));
      const ok = o && typeof o === "object" && o.v === version && o.e && typeof o.e === "object" && !Array.isArray(o.e);
      mem = ok ? o.e : {};
    } catch {
      mem = {};
    }
    return mem;
  }

  const fresh = (e, now) => !!e && typeof e === "object" && e.d && now - e.at < e.ttl && now >= e.at;

  function get(key, now = Date.now()) {
    const e = load()[key];
    return fresh(e, now) ? e.d : null;
  }

  function put(key, d, ttl, now = Date.now()) {
    load()[key] = { at: now, ttl, d };
    if (!timer) timer = setTimeout(flush, 500);
    return d;
  }

  function flush(now = Date.now()) {
    clearTimeout(timer);
    timer = null;
    const c = load();
    let entries = Object.entries(c).filter(([, e]) => fresh(e, now)).sort((a, b) => b[1].at - a[1].at); // neueste zuerst
    for (let tries = 0; tries < 8; tries++) {
      try {
        const next = Object.fromEntries(entries);
        localStorage.setItem(storageKey, JSON.stringify({ v: version, e: next }));
        mem = next;
        return true;
      } catch (err) {
        if (!isQuota(err) || !entries.length) return false; // Speicher gesperrt: Cache im Speicher behalten
        entries = entries.slice(0, Math.floor(entries.length / 2)); // älteste Hälfte verwerfen
      }
    }
    return false;
  }

  function reset() {
    clearTimeout(timer);
    timer = null;
    mem = null;
  }

  if (typeof window !== "undefined") window.addEventListener("pagehide", () => { if (timer) flush(); });
  return { get, put, flush, reset };
}

const cache = createLsCache(RUNTIME_CACHE_KEY, RUNTIME_CACHE_VERSION);

/** Gecachte Kurzdaten oder null (fehlt/abgelaufen). */
export function getRuntimeInfo(key, now = Date.now()) {
  return cache.get(key, now);
}

/** Speichert die Kurzdaten aus vollständigen Details und gibt sie zurück. */
export function putRuntimeInfo(key, mediaType, details, now = Date.now()) {
  const d = slimDetails(mediaType, details);
  return cache.put(key, d, ttlFor(mediaType, d), now);
}

/** Schreibt den Cache (abgelaufene fallen weg). Bei vollem Speicher werden die ältesten Einträge verworfen. */
export function flushRuntimeCache(now = Date.now()) {
  return cache.flush(now);
}

/** Nur für Tests. */
export function resetRuntimeCache() {
  cache.reset();
}
