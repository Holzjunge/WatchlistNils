const LOGO_BASE = "https://image.tmdb.org/t/p/w92";
const POSTER_BASE = "https://image.tmdb.org/t/p/w342";

function toProviders(list) {
  const seen = new Set();
  const out = [];
  const sorted = [...(list || [])].sort(
    (a, b) => (a.display_priority ?? 9999) - (b.display_priority ?? 9999)
  );
  for (const p of sorted) {
    if (seen.has(p.provider_id)) continue;
    seen.add(p.provider_id);
    out.push({
      id: p.provider_id,
      name: p.provider_name,
      logo: p.logo_path ? LOGO_BASE + p.logo_path : null,
    });
  }
  return out;
}

export function groupProviders(watchProviders, region = "DE") {
  const r = watchProviders?.results?.[region];
  if (!r) return { flatrate: [], free: [], rent: [], buy: [], link: null };
  const flatrate = toProviders(r.flatrate);
  const flatIds = new Set(flatrate.map((p) => p.id));
  const notFlat = (p) => !flatIds.has(p.id);
  return {
    flatrate,
    free: toProviders([...(r.free || []), ...(r.ads || [])]),
    rent: toProviders(r.rent).filter(notFlat),
    buy: toProviders(r.buy).filter(notFlat),
    link: r.link || null,
  };
}

export function normalizeResult(r) {
  const date = r.release_date || r.first_air_date || "";
  const year = /^\d{4}/.test(date) ? date.slice(0, 4) : null;
  const exact = /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null;
  const rating = r.vote_average ? Math.round(r.vote_average * 10) / 10 : null;
  return {
    id: r.id,
    mediaType: r.media_type,
    title: r.title || r.name || "",
    year,
    date: exact,
    poster: r.poster_path ? POSTER_BASE + r.poster_path : null,
    rating,
    overview: r.overview || "",
    // Für die Vorschläge (js/taste.js): Genres, Stimmenzahl und Beliebtheit laut TMDB.
    genreIds: Array.isArray(r.genre_ids) ? r.genre_ids.filter((g) => Number.isInteger(g)) : [],
    voteCount: Number.isFinite(r.vote_count) ? r.vote_count : 0,
    popularity: Number.isFinite(r.popularity) ? r.popularity : 0,
  };
}

export function searchResults(raw) {
  return (raw || []).filter((r) => r.media_type !== "person").map(normalizeResult);
}

export function applyFilters(items, { type = "all", provider = null } = {}) {
  return items.filter((it) => {
    if (type !== "all" && it.mediaType !== type) return false;
    if (provider == null) return true;
    const p = it.providers;
    if (!p) return false;
    return [...p.flatrate, ...p.free].some((x) => x.id === provider);
  });
}

export function providerOptions(items) {
  const map = new Map();
  for (const it of items) {
    if (!it.providers) continue;
    for (const p of [...it.providers.flatrate, ...it.providers.free]) {
      if (!map.has(p.id)) map.set(p.id, { id: p.id, name: p.name });
    }
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Puts removed entries back where they were. pairs: [{index, item, order}] – index and order (the keys of the whole
 * list before the removal) come from the moment of removal. Anchor: right after the nearest earlier key from order
 * that is in the list now, else right before the nearest later one, else at index. So undo works in any order and
 * survives titles added or removed in between.
 */
export function reinsertAt(list, pairs, keyOf) {
  const out = [...list];
  for (const p of [...pairs].sort((a, b) => a.index - b.index)) {
    const pos = new Map(out.map((x, i) => [keyOf(x), i]));
    const order = p.order || [];
    let at = -1;
    for (let i = Math.min(p.index, order.length) - 1; i >= 0 && at < 0; i--) if (pos.has(order[i])) at = pos.get(order[i]) + 1;
    for (let i = p.index + 1; i < order.length && at < 0; i++) if (pos.has(order[i])) at = pos.get(order[i]);
    if (at < 0) at = Math.min(Math.max(0, p.index), out.length);
    out.splice(at, 0, p.item);
  }
  return out;
}

/** Runs async jobs per key one after another: run(keys, fn) waits for every earlier job on any of these keys. */
export function createKeyChain() {
  const tails = new Map();
  return function run(keys, fn) {
    const uniq = [...new Set(keys)];
    const prev = uniq.map((k) => tails.get(k)).filter(Boolean);
    const p = Promise.allSettled(prev).then(() => fn());
    const tail = p.then(() => {}, () => {});
    for (const k of uniq) tails.set(k, tail);
    tail.then(() => { for (const k of uniq) if (tails.get(k) === tail) tails.delete(k); });
    return p;
  };
}

// ---------- Sortieren ----------

/** Sortierschlüssel je Reiter; der erste ist der Standard (Grundreihenfolge = „Zuletzt hinzugefügt“). */
export const SORT_KEYS = {
  list: ["added", "tmdb", "runtime", "newest", "oldest", "az"],
  seen: ["added", "tmdb", "mine", "runtime", "newest", "oldest", "az"],
};

/** Beschriftung je Schlüssel (Sortier-Menü). */
export const SORT_LABELS = {
  added: "Zuletzt hinzugefügt", tmdb: "TMDB-Bewertung", mine: "Meine Bewertung", runtime: "Laufzeit",
  newest: "Neueste zuerst", oldest: "Älteste zuerst", az: "A–Z",
};

/** Gespeicherten Wert prüfen: früheres „year“ → „newest“, unbekannt/fremd → Standard „added“. */
export const validSortKey = (tab, key) => {
  const k = key === "year" ? "newest" : key;
  return SORT_KEYS[tab]?.includes(k) ? k : "added";
};

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Erscheinen als Zahl JJJJMMTT; ohne genaues Datum das Jahr als JJJJ0000 (steht bei „Neueste“ hinter den datierten
 * Titeln desselben Jahres), sonst null.
 */
function releaseValue(it) {
  const m = ISO_DATE.exec(it.date ?? "");
  if (m) return Number(m[1] + m[2] + m[3]);
  return /^\d{4}$/.test(it.year ?? "") ? Number(it.year) * 10000 : null;
}

/** Erscheinen für die Karte: noch nicht erschienen → „ab 14.03.2027“, sonst das Jahr (oder null). today: JJJJ-MM-TT. */
export function releaseLabel(it, today) {
  const m = ISO_DATE.exec(it?.date ?? "");
  if (m && it.date > today) return `ab ${m[3]}.${m[2]}.${m[1]}`;
  return it?.year ?? null;
}

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const positive = (v) => (num(v) != null && v > 0 ? v : null);

/**
 * Laufzeit in Minuten aus TMDB-Details (voll oder schlank aus runtimeCache) oder null.
 * Filme: runtime. Serien: Folgenlänge (episode_run_time[0], sonst Länge der letzten/nächsten Folge).
 */
export function runtimeFromDetails(mediaType, d) {
  if (!d || typeof d !== "object") return null;
  if (mediaType === "movie") return positive(d.runtime);
  const ert = Array.isArray(d.episode_run_time) ? d.episode_run_time.find((x) => positive(x) != null) : null;
  return positive(ert) ?? positive(d.last_episode_to_air?.runtime) ?? positive(d.next_episode_to_air?.runtime);
}

// Wert je Schlüssel (null = kein Wert → ans Ende) und Richtung (1 aufsteigend, -1 absteigend).
const SORTERS = {
  tmdb: { dir: -1, value: (it) => positive(it.rating) },
  mine: { dir: -1, value: (it) => num(it.userRating) },
  runtime: { dir: 1, value: (it, ctx) => positive(ctx.runtimeOf?.(it)) },
  newest: { dir: -1, value: releaseValue },
  oldest: { dir: 1, value: releaseValue },
  az: { dir: 1, value: (it) => (typeof it.title === "string" && it.title.trim() ? it.title.trim() : null) },
};

// Ein Collator statt localeCompare mit Optionen je Vergleich (400 Titel: ~1 ms statt ~12 ms).
let deCollator = null;
const collator = () => (deCollator ||= new Intl.Collator("de", { sensitivity: "base", numeric: true }));

/**
 * Reine, stabile Sortierung für Watchlist und Gesehen. items in Grundreihenfolge (zuletzt hinzugefügt zuerst);
 * key aus SORT_KEYS; ctx.runtimeOf(item) → Minuten|null. Gleiche Werte behalten die Grundreihenfolge,
 * Titel ohne Wert stehen am Ende (ebenfalls in Grundreihenfolge). „added“/unbekannt → Kopie in Grundreihenfolge.
 */
export function sortItems(items, key, ctx = {}) {
  const list = [...(items || [])];
  const s = SORTERS[key];
  if (!s) return list;
  const rows = list.map((it, i) => ({ it, i, v: s.value(it, ctx) }));
  const cmp = key === "az"
    ? collator().compare
    : (a, b) => (a - b) * s.dir;
  rows.sort((a, b) => {
    if (a.v == null || b.v == null) return (a.v == null) - (b.v == null) || a.i - b.i;
    return cmp(a.v, b.v) || a.i - b.i;
  });
  return rows.map((r) => r.it);
}
