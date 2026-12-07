// „Meine Dienste“ ohne DOM: Beschreibung der privaten Details-Liste lesen/zusammenführen, Auswahl-Katalog
// (DE-Anbieter von TMDB) zusammenführen/sortieren, localStorage-Fallback und Katalog-Cache (try/catch).

const MAX_PROVIDERS = 200;
const LOCAL_KEY = "watchlist.myProviders."; // + Konto
export const CATALOG_KEY = "watchlist.providerCatalog";
export const CATALOG_TTL = 30 * 24 * 60 * 60 * 1000;
const LOGO_BASE = "https://image.tmdb.org/t/p/w92";

// Reine Leih-/Kauf-Shops (kein Abo) – in der Auswahl „Meine Dienste“ nicht sinnvoll.
// 2 Apple TV (Store), 3 Google Play, 10 Amazon Video, 35 Rakuten TV, 40 Chili, 68 Microsoft Store, 130 Sky Store, 192 YouTube.
const STORES = new Set([2, 3, 10, 35, 40, 68, 130, 192]);

const isPlainObject = (o) => !!o && typeof o === "object" && !Array.isArray(o);

/** Description string → plain object, or null (empty, not JSON, array, number …). */
export function parseDescriptionObject(str) {
  try {
    const o = JSON.parse(str);
    return isPlainObject(o) ? o : null;
  } catch { return null; }
}

/** Read → merge → write: keeps every other field (friends, …); a non-object description is replaced. */
export function mergeDescription(str, patch) {
  return JSON.stringify({ ...(parseDescriptionObject(str) || {}), ...patch });
}

/** Cleans a list of provider ids: positive integers (also "8"), unique, at most 200. Anything else → []. */
export function cleanProviderIds(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const v of list) {
    const n = typeof v === "string" && /^\d+$/.test(v.trim()) ? Number(v) : v;
    if (Number.isInteger(n) && n > 0 && n < 1e7 && !out.includes(n)) out.push(n);
    if (out.length >= MAX_PROVIDERS) break;
  }
  return out;
}

/** providers from the description: ids, or null when the field is missing or not a list. */
export function parseProvidersDescription(str) {
  const o = parseDescriptionObject(str);
  return o && Array.isArray(o.providers) ? cleanProviderIds(o.providers) : null;
}

// ---------- Katalog ----------

function toEntry(p, region) {
  if (!p || !Number.isInteger(p.provider_id) || p.provider_id <= 0) return null;
  const name = typeof p.provider_name === "string" ? p.provider_name.trim().slice(0, 60) : "";
  if (!name) return null;
  const prio = Number(p.display_priorities?.[region] ?? p.display_priority);
  return {
    id: p.provider_id,
    name,
    logo: typeof p.logo_path === "string" && /^\/[\w.-]+$/.test(p.logo_path) ? LOGO_BASE + p.logo_path : null,
    prio: Number.isFinite(prio) ? prio : 9999,
  };
}

/** Merges /watch/providers/movie and /tv (raw results) → [{id, name, logo, prio}] by priority, without stores. */
export function mergeCatalog(movie, tv, region = "DE") {
  const map = new Map();
  for (const p of [...(Array.isArray(movie) ? movie : []), ...(Array.isArray(tv) ? tv : [])]) {
    const e = toEntry(p, region);
    if (!e || STORES.has(e.id)) continue;
    const old = map.get(e.id);
    if (!old) map.set(e.id, e);
    else { old.prio = Math.min(old.prio, e.prio); old.logo = old.logo || e.logo; }
  }
  return [...map.values()].sort((a, b) => a.prio - b.prio || a.name.localeCompare(b.name, "de"));
}

/**
 * Order for the dialog: services on the watchlist first (most titles first), then the rest by priority.
 * Services from the watchlist that the catalog lacks are added (name/logo from the titles).
 * items: watchlist entries with providers {flatrate, free}. → {onList: [...], others: [...]}
 */
export function orderCatalog(catalog, items) {
  const counts = new Map();
  const extra = new Map();
  for (const it of items || []) {
    const p = it?.providers;
    if (!p) continue;
    const ids = new Set();
    for (const x of [...(p.flatrate || []), ...(p.free || [])]) {
      if (!x || !Number.isInteger(x.id) || ids.has(x.id)) continue;
      ids.add(x.id);
      counts.set(x.id, (counts.get(x.id) || 0) + 1);
      if (!extra.has(x.id)) extra.set(x.id, { id: x.id, name: String(x.name || ""), logo: x.logo || null, prio: 9999 });
    }
  }
  const all = [...(catalog || [])];
  for (const [id, e] of extra) if (!all.some((c) => c.id === id) && e.name) all.push(e);
  const onList = all.filter((c) => counts.has(c.id)).sort((a, b) => counts.get(b.id) - counts.get(a.id) || a.prio - b.prio);
  const others = all.filter((c) => !counts.has(c.id));
  return { onList, others };
}

// ---------- localStorage ----------

/**
 * Local selection per account: {ids, pending}. pending = not yet confirmed by TMDB (saving failed or still running);
 * then the local value wins over the list and the next start saves it again. Old format (plain array) → pending false.
 */
export function readLocalProviders(account) {
  try {
    const raw = localStorage.getItem(LOCAL_KEY + account);
    if (raw == null) return null;
    const o = JSON.parse(raw);
    if (Array.isArray(o)) return { ids: cleanProviderIds(o), pending: false };
    if (!isPlainObject(o)) return null;
    return { ids: cleanProviderIds(o.ids), pending: o.pending === true };
  } catch { return null; }
}

export function writeLocalProviders(account, ids, pending = false) {
  try {
    localStorage.setItem(LOCAL_KEY + account, JSON.stringify({ ids: cleanProviderIds(ids), pending: !!pending }));
  } catch { /* Speicher nicht verfügbar */ }
}

const catalogKey = (region) => `${CATALOG_KEY}.${region}`;

export function readCatalogCache(region = "DE", now = Date.now()) {
  try {
    const o = JSON.parse(localStorage.getItem(catalogKey(region)));
    if (!o || !Array.isArray(o.list) || !(now - o.at < CATALOG_TTL) || o.at > now) return null;
    const list = o.list.filter((e) => e && Number.isInteger(e.id) && typeof e.name === "string");
    return list.length ? list : null;
  } catch { return null; }
}

/** Caches the catalog of a region; an empty list is not cached (TMDB answered with nothing). */
export function writeCatalogCache(list, region = "DE", now = Date.now()) {
  if (!Array.isArray(list) || !list.length) return;
  try { localStorage.setItem(catalogKey(region), JSON.stringify({ at: now, list })); } catch { /* Speicher nicht verfügbar */ }
}
