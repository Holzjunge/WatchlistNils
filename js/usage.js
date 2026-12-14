// Nutzer-Übersicht (v15): die App meldet höchstens einmal pro Kalendertag und Konto „bin aktiv“ an den Cloudflare
// Worker (worker/usage-worker.js). Still: ohne USAGE_URL keine Anfrage, Fehler werden verschluckt (nie ein Hinweis,
// nie ein Abmelden). Dazu die reinen Helfer der Admin-Seite (Sortierung, Kachel-Zahlen, „zuletzt gestern“).
import { USAGE_URL } from "./config.js";

export const PING_KEY = "watchlist.usagePing"; // {id, day}
export const PING_TIMEOUT = 8000;
export const DEVICES = ["iphone", "android", "computer", "other"];
const MAX_NAME = 64;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Adresse ohne Schrägstrich am Ende; leer = Funktion aus. */
export function usageBase(url = USAGE_URL) {
  return typeof url === "string" ? url.trim().replace(/\/+$/, "") : "";
}

/** iPhone/iPad → "iphone" (iPadOS meldet sich als Mac mit Touch), Android → "android", sonst "computer". */
export function deviceType(ua = "", touchPoints = 0) {
  const s = String(ua || "");
  if (/iPhone|iPad|iPod/.test(s)) return "iphone";
  if (/Android/i.test(s)) return "android";
  if (/Macintosh/.test(s) && touchPoints > 1) return "iphone";
  return "computer";
}

const pad = (n) => String(n).padStart(2, "0");
/** Kalendertag in Ortszeit: "2026-12-14". */
export const localDay = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function readPing(storage) {
  try {
    const v = JSON.parse(storage?.getItem(PING_KEY));
    return v && typeof v === "object" ? v : null;
  } catch {
    return null;
  }
}

let inflight = null; // Konto, dessen Meldung gerade läuft (zwei Starts kurz hintereinander)

/**
 * Meldet {id, name} einmal pro Tag. deps (für Tests): url, fetchFn, storage, now, ua, touchPoints, timeout.
 * → Promise<boolean> (true: gesendet und vom Worker angenommen). Wirft nie.
 */
export async function reportUsage({ id, name } = {}, deps = {}) {
  const {
    url = USAGE_URL, fetchFn = globalThis.fetch, storage = globalThis.localStorage, now = new Date(),
    ua = globalThis.navigator?.userAgent, touchPoints = globalThis.navigator?.maxTouchPoints || 0, timeout = PING_TIMEOUT,
  } = deps;
  const base = usageBase(url);
  const sid = id == null ? "" : String(id);
  const clean = typeof name === "string" ? [...name.trim()].slice(0, MAX_NAME).join("") : "";
  if (!base || !sid || !clean || typeof fetchFn !== "function") return false;
  const day = localDay(now);
  const last = readPing(storage);
  if (last?.id === sid && last.day === day) return false;
  if (inflight === sid) return false;
  inflight = sid;
  const ctrl = typeof AbortController === "function" ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeout) : null;
  try {
    // text/plain: einfache Anfrage ohne Preflight; der Worker liest den Body trotzdem als JSON.
    const res = await fetchFn(`${base}/ping`, {
      method: "POST",
      keepalive: true,
      mode: "cors",
      credentials: "omit",
      cache: "no-store",
      headers: { "Content-Type": "text/plain;charset=UTF-8" },
      body: JSON.stringify({ id: sid, name: clean, device: deviceType(ua, touchPoints) }),
      signal: ctrl?.signal,
    });
    if (!res?.ok) return false;
    try { storage?.setItem(PING_KEY, JSON.stringify({ id: sid, day })); } catch { /* egal */ }
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
    inflight = null;
  }
}

// ---------- Admin-Seite: reine Helfer ----------

const time = (iso) => (typeof iso === "string" ? Date.parse(iso) : NaN);

/** Antwort des Workers säubern (fremde Daten): nur bekannte Felder, Name als Text, Gerät aus der Liste. */
export function cleanUsers(list) {
  if (!Array.isArray(list)) return [];
  return list.filter((u) => u && typeof u === "object" && typeof u.id === "string" && u.id).map((u) => ({
    id: u.id,
    name: typeof u.name === "string" && u.name.trim() ? [...u.name].slice(0, MAX_NAME).join("") : "Unbekannt",
    device: DEVICES.includes(u.device) ? u.device : "other",
    first: Number.isNaN(time(u.first)) ? null : u.first,
    last: Number.isNaN(time(u.last)) ? null : u.last,
  }));
}

/** Zuletzt aktiv zuerst (ohne Datum ans Ende), bei Gleichstand nach Name. */
export function sortUsers(users) {
  const t = (u) => (u.last ? time(u.last) : -Infinity);
  return [...users].sort((a, b) => t(b) - t(a) || a.name.localeCompare(b.name, "de"));
}

/** Kalendertage zwischen iso und now (Ortszeit); Zukunft zählt als heute. */
export function daysAgo(iso, now = new Date()) {
  const d = new Date(time(iso));
  if (Number.isNaN(d.getTime())) return null;
  const a = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const b = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.max(0, Math.round((a - b) / DAY_MS));
}

/** "02.12.2026" */
export function formatDay(iso) {
  const d = new Date(time(iso));
  return Number.isNaN(d.getTime()) ? "" : `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`;
}

/** "zuletzt heute" / "zuletzt gestern" / "zuletzt vor 5 Tagen" / ab 31 Tagen "zuletzt am 02.11.2026". */
export function lastSeenText(iso, now = new Date()) {
  const n = daysAgo(iso, now);
  if (n == null) return "zuletzt unbekannt";
  if (n === 0) return "zuletzt heute";
  if (n === 1) return "zuletzt gestern";
  if (n <= 30) return `zuletzt vor ${n} Tagen`;
  return `zuletzt am ${formatDay(iso)}`;
}

/** Zahlen der Kachel: Konten gesamt, in den letzten 7 Tagen aktiv (heute eingeschlossen), neu im laufenden Monat. */
export function summarizeUsers(users, now = new Date()) {
  let active = 0;
  let fresh = 0;
  for (const u of users) {
    const n = daysAgo(u.last, now);
    if (n != null && n < 7) active++;
    const f = new Date(time(u.first));
    if (!Number.isNaN(f.getTime()) && f.getFullYear() === now.getFullYear() && f.getMonth() === now.getMonth()) fresh++;
  }
  return { total: users.length, active, fresh };
}
