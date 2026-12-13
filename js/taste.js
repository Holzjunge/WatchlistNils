// Geschmacksprofil und Bewertung der Vorschläge (kein DOM, kein fetch, kein state).
// Alle Stellschrauben stehen gebündelt in TASTE: Gewichte, Schwellen und Filter lassen sich hier nachjustieren.

export const TASTE = Object.freeze({
  // ---------- Profil (tasteProfile) ----------
  BAYES_K: 5, // Dämpfung: so viele Bewertungen in Höhe des eigenen Schnitts kommen je Genre dazu
  STARS_PER_UNIT: 1.5, // so viele Sterne über dem eigenen Schnitt ergeben Gewicht 1
  FREQ_WEIGHT: 0.35, // wie stark die Häufigkeit eines Genres zählt (oft geschaut = mag man eher)
  FREQ_NEUTRAL: 0.08, // Anteil der Titel, der weder Bonus noch Malus gibt
  FREQ_FULL: 0.3, // ab diesem Anteil gibt es den vollen Häufigkeits-Bonus
  AVOID_MIN_TITLES: 30, // erst ab so vielen Titeln mit bekannten Genres zählt Häufigkeit voll, „nie“ = gemieden
  AVOID_WEIGHT: -0.25, // Gewicht eines Genres, das bei so vielen Titeln nie vorkommt
  DISLIKE_STEP: 0.15, // jedes „Kein Interesse“ zieht die Genres des Titels so weit nach unten …
  DISLIKE_CAP: 0.6, // … insgesamt höchstens so weit
  FAV_GENRE_MIN: 0.15, // ab diesem Gewicht gilt ein Genre als Lieblingsgenre (Grund-Zeile)
  FAV_GENRE_TOP: 5, // höchstens so viele Lieblingsgenres

  // ---------- Seeds (pickSeeds) ----------
  SEED_MIN_RATING: 7, // eigene Bewertung ab 7 Sternen
  SEED_BASE: 6, // Gewicht (Bewertung − 6)²: 7 → 1, 8 → 4, 9 → 9, 10 → 16
  SEED_COUNT: 16, // gezogene Seeds aus Gesehen
  WATCHLIST_SEEDS: 4, // dazu zufällige Watchlist-Titel …
  WATCHLIST_WEIGHT: 1, // … mit diesem Gewicht
  PAGE2_SEEDS: 6, // für die ersten so vielen Seeds auch Seite 2 der Empfehlungen
  MORE_SEEDS: 8, // „Mehr laden“ bei leerem Vorrat: so viele weitere Seeds
  RECENT_YEARS: 2, RECENT_FACTOR: 1.5, // in den letzten 2 Jahren gesehen: × 1,5
  MID_YEARS: 5, MID_FACTOR: 1.2, // bis zu 5 Jahre: × 1,2, sonst × 1

  // ---------- Filter (passesFilters) ----------
  MIN_VOTES: { movie: 500, tv: 200 }, // Mindeststimmen bei TMDB
  FRESH_MONTHS: 18, // Titel der letzten 18 Monate …
  FRESH_VOTES: { movie: 100, tv: 50 }, // … brauchen nur so viele Stimmen
  MIN_RATING: 6.5, // TMDB-Wertung mindestens
  CLASSIC_BEFORE: 2000, // Titel vor 2000 …
  CLASSIC_VOTES: 5000, // … brauchen sehr viele Stimmen

  // ---------- Punkte (scoreCandidates) ----------
  W_SEED: 1, // × log(1 + Summe der Seed-Gewichte)
  W_GENRE: 1.5, // × Mittel der Profilgewichte der Genres (−1 … +1)
  W_QUALITY: 0.5, // × (TMDB-Wertung − 6,5)
  NEW_3Y: 0.4, // erschienen in den letzten 3 Jahren
  NEW_10Y: 0.2, // erschienen vor 3 bis 10 Jahren
  W_POPULAR: 0.25, // × Beliebtheit (log, 0 … 1)
  TREND_BONUS: 0.2, // diese Woche im Trend

  // ---------- Quellen ----------
  DISCOVER_GENRES: 3, // with_genres: die besten Profil-Genres (ODER)
  DISCOVER_VOTES: { movie: 200, tv: 100 }, // vote_count.gte
  DISCOVER_YEARS: 2, // erschienen ab heute − 2 Jahre
  AVOID_STRONG: -0.5, // without_genres: so stark gemiedene Genres (dazu die ausgeblendeten)
  NEW_POOL_YEARS: 3, // „Neu & beliebt“: höchstens so alt
  FOR_YOU_PAGE: 24, // „Für dich“: Titel je Seite („Mehr laden“)
  NEW_COUNT: 12, // „Neu & beliebt für dich“
});

const YEAR = 365.25 * 24 * 60 * 60 * 1000;
const MONTH = YEAR / 12;

// TMDB-Serien fassen Genres zusammen, die bei Filmen getrennt sind. Für das Profil zählen sie gegenseitig mit.
const ALIASES = new Map([
  [10759, [28, 12]], [10765, [878, 14]], [10768, [10752]], // Serien: Action & Adventure, Sci-Fi & Fantasy, War & Politics
  [28, [10759]], [12, [10759]], [878, [10765]], [14, [10765]], [10752, [10768]],
]);

/** Genre-IDs plus ihre Gegenstücke (Film ↔ Serie). */
export function expandGenres(ids) {
  const out = new Set();
  for (const g of ids || []) {
    if (!Number.isInteger(g)) continue;
    out.add(g);
    for (const a of ALIASES.get(g) || []) out.add(a);
  }
  return out;
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const normName = (s) => String(s).trim().toLocaleLowerCase("de");

/** name → id aus den TMDB-Genre-Listen ([{id, name}], Filme und Serien). */
export function genreNameMap(...lists) {
  const map = new Map();
  for (const list of lists) for (const g of list || []) if (Number.isInteger(g?.id) && typeof g.name === "string") map.set(normName(g.name), g.id);
  return map;
}

/**
 * Genre-IDs eines gesehenen Titels aus den Laufzeit-Kurzdaten (info.genres: [{id, name}] oder Namen).
 * Ohne ID hilft der Name (names: genreNameMap); unbekannte Namen und fehlende Kurzdaten liefern [].
 */
export function genreIdsOf(info, names = null) {
  const out = [];
  for (const g of Array.isArray(info?.genres) ? info.genres : []) {
    const id = Number.isInteger(g?.id) ? g.id : names?.get(normName(typeof g === "string" ? g : g?.name ?? ""));
    if (Number.isInteger(id) && !out.includes(id)) out.push(id);
  }
  return out;
}

/** Datum (JJJJ-MM-TT oder JJJJ) → ms oder null. */
function dateMs(s) {
  const m = /^(\d{4})(?:-(\d{2})-(\d{2}))?/.exec(String(s ?? ""));
  if (!m) return null;
  return Date.UTC(Number(m[1]), m[2] ? Number(m[2]) - 1 : 6, m[3] ? Number(m[3]) : 1);
}

const releaseMs = (it) => dateMs(it?.date) ?? dateMs(it?.year);

/**
 * Geschmacksprofil: je Genre-ID ein Gewicht zwischen −1 und +1.
 * seen: [{key, userRating}] (gesehen, bewertet). info: Map key → Kurzdaten {genres} oder Funktion key → Kurzdaten.
 * names: genreNameMap (für Kurzdaten ohne IDs). allGenres: IDs aller TMDB-Genres (für „nie gesehen = gemieden“).
 * dislikes: [{key, genres}]. hidden: ausgeblendete Genre-IDs (hart ausgeschlossen).
 * → {weights: Map id → Gewicht, hidden: Set, top: [IDs der Lieblingsgenres], titles, mean}
 */
export function tasteProfile({ seen = [], info = null, names = null, allGenres = [], dislikes = [], hidden = [] } = {}) {
  const look = typeof info === "function" ? info : (k) => info?.get?.(k);
  const stats = new Map(); // id → {n, sum}
  let total = 0;
  let sumAll = 0;
  for (const e of seen) {
    const r = e?.userRating;
    if (typeof r !== "number" || !Number.isFinite(r)) continue;
    const ids = expandGenres(genreIdsOf(look(e.key), names));
    if (!ids.size) continue; // ohne Kurzdaten: zählt nicht mit
    total++;
    sumAll += r;
    for (const g of ids) {
      const s = stats.get(g) || { n: 0, sum: 0 };
      s.n++;
      s.sum += r;
      stats.set(g, s);
    }
  }
  const mean = total ? sumAll / total : 0;
  const conf = Math.min(1, total / TASTE.AVOID_MIN_TITLES);
  const weights = new Map();
  for (const [g, s] of stats) {
    const bayes = (s.sum + TASTE.BAYES_K * mean) / (s.n + TASTE.BAYES_K);
    const share = s.n / total;
    const freq = clamp((share - TASTE.FREQ_NEUTRAL) / (TASTE.FREQ_FULL - TASTE.FREQ_NEUTRAL), -1, 1);
    weights.set(g, clamp((bayes - mean) / TASTE.STARS_PER_UNIT + TASTE.FREQ_WEIGHT * conf * freq, -1, 1));
  }
  if (total >= TASTE.AVOID_MIN_TITLES) {
    for (const g of allGenres) if (Number.isInteger(g) && !weights.has(g)) weights.set(g, TASTE.AVOID_WEIGHT);
  }
  // „Kein Interesse“: Genres des Titels leicht nach unten, gedeckelt.
  const penalty = new Map();
  for (const d of dislikes) {
    for (const g of expandGenres(d?.genres)) penalty.set(g, Math.min(TASTE.DISLIKE_CAP, (penalty.get(g) || 0) + TASTE.DISLIKE_STEP));
  }
  for (const [g, p] of penalty) weights.set(g, clamp((weights.get(g) || 0) - p, -1, 1));
  const hid = new Set((hidden || []).filter(Number.isInteger));
  for (const g of hid) weights.set(g, -1);
  const top = [...weights].filter(([g, w]) => w >= TASTE.FAV_GENRE_MIN && !hid.has(g))
    .sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, TASTE.FAV_GENRE_TOP).map(([g]) => g);
  return { weights, hidden: hid, top, titles: total, mean };
}

// ---------- Seeds ----------

/** Kleiner, stabiler String-Hash (cyrb53) → Zahl in [0, 1). */
export function hashUnit(str) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)) / 9007199254740992;
}

/** Aktualität: zuletzt gesehen (to, sonst from) in den letzten 2 Jahren × 1,5, bis 5 Jahre × 1,2, sonst × 1. */
export function recencyFactor(entry, now = Date.now()) {
  const at = dateMs(entry?.to) ?? dateMs(entry?.from);
  if (at == null) return 1;
  const years = (now - at) / YEAR;
  if (years <= TASTE.RECENT_YEARS) return TASTE.RECENT_FACTOR;
  if (years <= TASTE.MID_YEARS) return TASTE.MID_FACTOR;
  return 1;
}

/**
 * Alle Titel ab 7 Sternen in gewichtet-zufälliger Reihenfolge (Efraimidis–Spirakis). Der Zufall hängt nur an Tag,
 * Konto und Titel: am selben Tag stabil, jeden Tag anders. → [{key, title, weight, origin: "seen"}]
 */
export function seedOrder(seen, { day = "", account = "", now = Date.now() } = {}) {
  const rows = [];
  for (const e of seen || []) {
    if (!(e?.userRating >= TASTE.SEED_MIN_RATING) || !e.key) continue;
    const weight = (e.userRating - TASTE.SEED_BASE) ** 2 * recencyFactor(e, now);
    const u = Math.max(hashUnit(`${day}|${account}|${e.key}`), 1e-12);
    rows.push({ seed: { key: e.key, title: e.title, weight, origin: "seen" }, rank: Math.log(u) / weight });
  }
  return rows.sort((a, b) => b.rank - a.rank || (a.seed.key < b.seed.key ? -1 : 1)).map((r) => r.seed);
}

/**
 * 16 Seeds aus Gesehen (seedOrder) plus 4 zufällige Watchlist-Titel (Gewicht 1, nicht doppelt).
 * watchlist: [{key, title}]. → [{key, title, weight, origin}]
 */
export function pickSeeds(seen, { day = "", account = "", now = Date.now(), watchlist = [] } = {}) {
  const fromSeen = seedOrder(seen, { day, account, now }).slice(0, TASTE.SEED_COUNT);
  const taken = new Set(fromSeen.map((s) => s.key));
  const wl = (watchlist || []).filter((w) => w?.key && !taken.has(w.key))
    .map((w) => ({ w, u: hashUnit(`${day}|${account}|wl|${w.key}`) }))
    .sort((a, b) => a.u - b.u)
    .slice(0, TASTE.WATCHLIST_SEEDS)
    .map(({ w }) => ({ key: w.key, title: w.title, weight: TASTE.WATCHLIST_WEIGHT, origin: "list" }));
  return [...fromSeen, ...wl];
}

// ---------- Bewertung ----------

/**
 * Harte Filter für Bekanntheit und Alter: Filme ab 500, Serien ab 200 Stimmen (die letzten 18 Monate: 100 bzw. 50),
 * TMDB-Wertung ab 6,5, Titel vor 2000 ab 5000 Stimmen.
 */
export function passesFilters(it, now = Date.now()) {
  const type = it?.mediaType === "tv" ? "tv" : "movie";
  const at = releaseMs(it);
  const fresh = at != null && now - at <= TASTE.FRESH_MONTHS * MONTH;
  let need = fresh ? TASTE.FRESH_VOTES[type] : TASTE.MIN_VOTES[type];
  if (at != null && new Date(at).getUTCFullYear() < TASTE.CLASSIC_BEFORE) need = Math.max(need, TASTE.CLASSIC_VOTES);
  return (it.voteCount || 0) >= need && (it.rating || 0) >= TASTE.MIN_RATING;
}

/** Neu-Bonus: +0,4 für die letzten 3 Jahre, +0,2 für 3–10 Jahre. */
export function newBonus(it, now = Date.now()) {
  const at = releaseMs(it);
  if (at == null) return 0;
  const years = (now - at) / YEAR;
  if (years <= 3) return TASTE.NEW_3Y;
  if (years <= 10) return TASTE.NEW_10Y;
  return 0;
}

/** Erschienen in den letzten NEW_POOL_YEARS Jahren (und nicht in der Zukunft). */
export function isNew(it, now = Date.now()) {
  const at = releaseMs(it);
  return at != null && at <= now && now - at <= TASTE.NEW_POOL_YEARS * YEAR;
}

/** Mittel der Profilgewichte der Genres eines Titels (ohne Genres: 0). */
export function genreFit(it, profile) {
  const ids = (it?.genreIds || []).filter(Number.isInteger);
  if (!ids.length || !profile) return 0;
  return ids.reduce((a, g) => a + (profile.weights.get(g) || 0), 0) / ids.length;
}

const keyOf = (it) => `${it.mediaType}:${it.id}`;

/**
 * Kandidaten bewerten. cands: [{…Titel, seedSum, because, trend}] (seedSum: Summe der Seed-Gewichte, because: Key
 * des stärksten Seeds). known: Set der Keys auf Watchlist/Gesehen; dislikes: Set der abgelehnten Keys;
 * hiddenGenres: zusätzlich ausgeschlossene Genre-IDs. → gefiltert und absteigend sortiert, mit score und favGenre.
 */
export function scoreCandidates(cands, { profile = null, known = new Set(), dislikes = new Set(), hiddenGenres = [], now = Date.now() } = {}) {
  const hidden = new Set([...(profile?.hidden || []), ...(hiddenGenres || [])]);
  const top = profile?.top || [];
  const out = [];
  for (const c of cands || []) {
    const k = keyOf(c);
    if (known.has(k) || dislikes.has(k)) continue;
    const ids = c.genreIds || [];
    if (ids.some((g) => hidden.has(g))) continue;
    if (!passesFilters(c, now)) continue;
    const pop = clamp(Math.log10(1 + (c.popularity || 0)) / 3, 0, 1);
    const score = TASTE.W_SEED * Math.log1p(c.seedSum || 0)
      + TASTE.W_GENRE * genreFit(c, profile)
      + TASTE.W_QUALITY * ((c.rating || 0) - TASTE.MIN_RATING)
      + newBonus(c, now)
      + TASTE.W_POPULAR * pop
      + (c.trend ? TASTE.TREND_BONUS : 0);
    const favGenre = top.find((g) => expandGenres(ids).has(g)) ?? null;
    out.push({ ...c, score, favGenre });
  }
  return out.sort((a, b) => b.score - a.score || (keyOf(a) < keyOf(b) ? -1 : 1));
}
