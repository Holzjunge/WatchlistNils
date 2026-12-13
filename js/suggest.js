// Kandidaten der Vorschläge zusammenführen und auf die Abschnitte verteilen (kein DOM, kein fetch).
// Bewertung, Filter und Gewichte liegen in js/taste.js.
import { TASTE, isNew } from "./taste.js";

const keyOf = (it) => `${it.mediaType}:${it.id}`;

/**
 * Führt alle Quellen zu einer Kandidatenliste zusammen (jeder Titel einmal).
 * seeds: [{key, weight}]; recLists: seedKey → [Titel]; discover/trending: [Titel].
 * → [{…Titel, seedSum, because (Key des stärksten Seeds oder null), trend, discover}]
 */
export function gatherCandidates({ seeds = [], recLists = {}, discover = [], trending = [] } = {}) {
  const cands = new Map();
  const get = (item) => {
    const k = keyOf(item);
    let c = cands.get(k);
    if (!c) {
      c = { ...item, seedSum: 0, because: null, trend: false, discover: false, _top: -Infinity };
      cands.set(k, c);
    }
    return c;
  };
  for (const seed of seeds) {
    if (!(seed.weight > 0)) continue;
    const once = new Set(); // Seite 1 und 2 desselben Seeds zählen einen Titel nur einmal
    for (const item of recLists[seed.key] || []) {
      if (once.has(keyOf(item))) continue;
      once.add(keyOf(item));
      const c = get(item);
      c.seedSum += seed.weight;
      if (seed.weight > c._top) { c._top = seed.weight; c.because = seed.key; }
    }
  }
  for (const item of discover) get(item).discover = true;
  for (const item of trending) get(item).trend = true;
  return [...cands.values()].map(({ _top, ...c }) => c);
}

const pad = (n) => String(n).padStart(2, "0");
const isoDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/**
 * Filter für /discover/{type}: with_genres = die drei besten Profil-Genres dieses Typs (ODER, „|“),
 * without_genres = ausgeblendete und stark gemiedene, Mindeststimmen, erschienen ab heute − 2 Jahre, nach Beliebtheit.
 * typeGenres: IDs der Genres dieses Typs (TMDB-Genre-Liste); leer → ohne Genre-Filter.
 */
export function discoverParams(type, profile, { typeGenres = [], hidden = [], now = Date.now() } = {}) {
  const ids = [...new Set(typeGenres)].filter(Number.isInteger);
  const w = (g) => profile?.weights?.get(g) ?? 0;
  const hid = new Set([...(profile?.hidden || []), ...hidden]);
  const best = ids.filter((g) => !hid.has(g) && w(g) > 0).sort((a, b) => w(b) - w(a) || a - b).slice(0, TASTE.DISCOVER_GENRES);
  const avoid = ids.filter((g) => hid.has(g) || w(g) <= TASTE.AVOID_STRONG).sort((a, b) => a - b);
  const since = new Date(now);
  since.setFullYear(since.getFullYear() - TASTE.DISCOVER_YEARS);
  const params = {
    sort_by: "popularity.desc",
    "vote_count.gte": TASTE.DISCOVER_VOTES[type === "tv" ? "tv" : "movie"],
    [type === "tv" ? "first_air_date.gte" : "primary_release_date.gte"]: isoDay(since),
  };
  if (best.length) params.with_genres = best.join("|");
  if (avoid.length) params.without_genres = avoid.join(",");
  return params;
}

/**
 * Verteilt bewertete Kandidaten (scoreCandidates, beste zuerst): „Neu & beliebt für dich“ = die besten neuen Titel
 * aus Discover/Trend (höchstens newCount), „Für dich“ = alle übrigen in Reihenfolge. → {fresh, forYou}
 */
export function buildSections(scored, { now = Date.now(), newCount = TASTE.NEW_COUNT } = {}) {
  const fresh = [];
  const forYou = [];
  for (const c of scored) {
    if (fresh.length < newCount && (c.discover || c.trend) && isNew(c, now)) fresh.push(c);
    else forYou.push(c);
  }
  return { fresh, forYou };
}
