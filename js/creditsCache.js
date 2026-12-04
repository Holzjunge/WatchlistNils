// Besetzung und Regie je Titel für die Statistik-Seite (localStorage, 90 Tage). Gleiche Speicher- und
// Quota-Behandlung wie der Laufzeit-Cache.
import { createLsCache } from "./runtimeCache.js";

export const CREDITS_CACHE_KEY = "watchlist.creditsCache";
export const CREDITS_CACHE_VERSION = 1;
export const CREDITS_TTL = 90 * 24 * 60 * 60 * 1000;

const cache = createLsCache(CREDITS_CACHE_KEY, CREDITS_CACHE_VERSION);

/** {cast, directors} aus dem Cache oder null (fehlt/abgelaufen). */
export function getCreditsInfo(key, now = Date.now()) {
  return cache.get(key, now);
}

/** Speichert das Ergebnis von getCredits und gibt es zurück. */
export function putCreditsInfo(key, data, now = Date.now()) {
  return cache.put(key, data, CREDITS_TTL, now);
}

export function flushCreditsCache(now = Date.now()) {
  return cache.flush(now);
}

/** Nur für Tests. */
export function resetCreditsCache() {
  cache.reset();
}
