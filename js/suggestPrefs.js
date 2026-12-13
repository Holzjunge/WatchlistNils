// Einstellungen der Vorschläge ohne DOM: „Kein Interesse“ (dislikes) und ausgeblendete Genres (hiddenGenres).
// Gespeichert in der Beschreibung der privaten Details-Liste ({"friends":…,"providers":…,"dislikes":…,"hiddenGenres":…}),
// dazu pro Konto in localStorage (Zwischenspeicher, auch für noch nicht übertragene Änderungen). Alles in try/catch.
// Muster: js/providerPrefs.js. Den Zustand hält js/mySuggestPrefs.js.
import { parseDescriptionObject } from "./providerPrefs.js";

// Die Beschreibung trägt auch Freunde und Dienste: „Kein Interesse“ bleibt klein, damit TMDB das Schreiben nie
// ablehnt (oder kürzt). Die ältesten fallen raus, bis beides passt.
export const MAX_DISLIKES = 250;
export const DISLIKES_BUDGET = 6000; // Zeichen der kodierten Liste (JSON)
const MAX_GENRES = 60;
const LOCAL_KEY = "watchlist.suggestPrefs."; // + Konto
export const GENRES_KEY = "watchlist.genres."; // + movie | tv
export const GENRES_TTL = 30 * 24 * 60 * 60 * 1000;

const isPlainObject = (o) => !!o && typeof o === "object" && !Array.isArray(o);
const KEY_RE = /^(movie|tv):(\d{1,9})$/;

/** Genre-IDs: positive ganze Zahlen (auch "18"), ohne Doppelte, höchstens 60. Sonst []. */
export function cleanGenreIds(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const v of list) {
    const n = typeof v === "string" && /^\d+$/.test(v.trim()) ? Number(v) : v;
    if (Number.isInteger(n) && n > 0 && n < 1e6 && !out.includes(n)) out.push(n);
    if (out.length >= MAX_GENRES) break;
  }
  return out;
}

/**
 * Kompakt für die Beschreibung: {key: "movie:603", genres: [28, 878]} → "m603:28,878" (ohne Genres "m603").
 * So passen 250 Einträge in etwa 5 KB.
 */
export function encodeDislike(d) {
  const m = KEY_RE.exec(d?.key ?? "");
  if (!m) return null;
  const g = cleanGenreIds(d.genres).slice(0, 8);
  return `${m[1][0]}${m[2]}${g.length ? ":" + g.join(",") : ""}`;
}

/** Gegenstück zu encodeDislike; nimmt auch volle Keys ("tv:1399") und Objekte {key, genres}. → {key, genres} | null */
export function decodeDislike(v) {
  if (isPlainObject(v)) {
    const m = KEY_RE.exec(String(v.key ?? ""));
    return m ? { key: `${m[1]}:${Number(m[2])}`, genres: cleanGenreIds(v.genres).slice(0, 8) } : null;
  }
  if (typeof v !== "string") return null;
  const full = KEY_RE.exec(v);
  if (full) return { key: `${full[1]}:${Number(full[2])}`, genres: [] };
  const m = /^([mt])(\d{1,9})(?::([\d,]*))?$/.exec(v);
  if (!m) return null;
  const genres = m[3] ? cleanGenreIds(m[3].split(",").filter(Boolean)) : [];
  return { key: `${m[1] === "m" ? "movie" : "tv"}:${Number(m[2])}`, genres: genres.slice(0, 8) };
}

/**
 * Älteste zuerst; ein Key nur einmal (der neueste Eintrag gilt), höchstens 250 und kodiert höchstens 6000 Zeichen
 * (die neuesten bleiben).
 */
export function cleanDislikes(list) {
  if (!Array.isArray(list)) return [];
  const byKey = new Map();
  for (const v of list) {
    const d = decodeDislike(v);
    if (!d) continue;
    byKey.delete(d.key); // wieder ans Ende
    byKey.set(d.key, d);
  }
  const out = [...byKey.values()].slice(-MAX_DISLIKES);
  let size = 2; // []
  let i = out.length;
  while (i > 0) {
    const next = size + encodeDislike(out[i - 1]).length + 3; // "…",
    if (next > DISLIKES_BUDGET) break;
    size = next;
    i--;
  }
  return i ? out.slice(i) : out;
}

export const emptyPrefs = () => ({ dislikes: [], hiddenGenres: [] });

/** Beschreibung → {dislikes, hiddenGenres}; ein fehlendes oder kaputtes Feld ist null. */
export function parseSuggestDescription(str) {
  const o = parseDescriptionObject(str);
  return {
    dislikes: o && Array.isArray(o.dislikes) ? cleanDislikes(o.dislikes) : null,
    hiddenGenres: o && Array.isArray(o.hiddenGenres) ? cleanGenreIds(o.hiddenGenres) : null,
  };
}

/** Patch für mergeDescription (kompakte Form). */
export function encodePrefs(p) {
  return {
    dislikes: cleanDislikes(p?.dislikes).map(encodeDislike).filter(Boolean),
    hiddenGenres: cleanGenreIds(p?.hiddenGenres),
  };
}

/**
 * Änderungen nacheinander anwenden. ops: {op: "add", d: {key, genres}} | {op: "remove", key} |
 * {op: "genres", ids} | {op: "reset"} (alle „Kein Interesse“ zurücksetzen). Unbekanntes wird übersprungen.
 * Auf den Stand eines anderen Geräts angewandt bleiben dessen Einträge erhalten.
 */
export function applyOps(base, ops) {
  let dislikes = cleanDislikes(base?.dislikes);
  let hiddenGenres = cleanGenreIds(base?.hiddenGenres);
  for (const o of Array.isArray(ops) ? ops : []) {
    if (o?.op === "add") dislikes = cleanDislikes([...dislikes, o.d]);
    else if (o?.op === "remove") dislikes = dislikes.filter((d) => d.key !== o.key);
    else if (o?.op === "genres") hiddenGenres = cleanGenreIds(o.ids);
    else if (o?.op === "reset") dislikes = [];
  }
  return { dislikes, hiddenGenres };
}

const cleanOps = (ops) => (Array.isArray(ops) ? ops : []).filter((o) => isPlainObject(o) && ["add", "remove", "genres", "reset"].includes(o.op)).slice(-200);

// ---------- localStorage ----------

/** Lokaler Stand je Konto: {dislikes, hiddenGenres, ops} (ops: noch nicht zu TMDB übertragen) oder null. */
export function readLocalPrefs(account) {
  try {
    const o = JSON.parse(localStorage.getItem(LOCAL_KEY + account));
    if (!isPlainObject(o)) return null;
    return { dislikes: cleanDislikes(o.dislikes), hiddenGenres: cleanGenreIds(o.hiddenGenres), ops: cleanOps(o.ops) };
  } catch { return null; }
}

export function writeLocalPrefs(account, prefs, ops = []) {
  try {
    localStorage.setItem(LOCAL_KEY + account, JSON.stringify({ ...encodePrefs(prefs), ops: cleanOps(ops) }));
  } catch { /* Speicher nicht verfügbar */ }
}

/** Genre-Liste eines Typs aus dem Cache (30 Tage) oder null. */
export function readGenreCache(type, now = Date.now()) {
  try {
    const o = JSON.parse(localStorage.getItem(GENRES_KEY + type));
    if (!o || !Array.isArray(o.list) || !(now - o.at < GENRES_TTL) || o.at > now) return null;
    const list = o.list.filter((g) => Number.isInteger(g?.id) && typeof g.name === "string");
    return list.length ? list : null;
  } catch { return null; }
}

/** Leere Listen werden nicht gespeichert. */
export function writeGenreCache(type, list, now = Date.now()) {
  if (!Array.isArray(list) || !list.length) return;
  try { localStorage.setItem(GENRES_KEY + type, JSON.stringify({ at: now, list })); } catch { /* Speicher nicht verfügbar */ }
}

/**
 * Chips für den Dialog: Filme und Serien nach Namen zusammengeführt, alphabetisch. → [{name, ids: [...]}]
 */
export function mergeGenreLists(movie, tv) {
  const map = new Map();
  for (const g of [...(movie || []), ...(tv || [])]) {
    if (!Number.isInteger(g?.id) || typeof g.name !== "string" || !g.name.trim()) continue;
    const name = g.name.trim();
    const k = name.toLocaleLowerCase("de");
    const e = map.get(k) || { name, ids: [] };
    if (!e.ids.includes(g.id)) e.ids.push(g.id);
    map.set(k, e);
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, "de"));
}
