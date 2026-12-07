// 401 von TMDB: erst prüfen, ob die Anmeldung wirklich ungültig ist (Gegenprobe /account), dann abmelden.
// Ein 401 auf einem Nebenpfad (Liste, Endpunkt ohne Berechtigung, Ausreißer) meldet so nicht mehr das Konto ab.
import { loadSettings, clearSession } from "./store.js";
import { state, hooks } from "./state.js";
import { $, toast } from "./ui.js";

export const LAST_AUTH_KEY = "watchlist.lastAuthError";
export const VERIFY_TTL = 30 * 1000;
export const EXPIRED_TEXT = "Deine Anmeldung ist abgelaufen oder der Lesezugriffstoken ist ungültig. Bitte melde dich neu an.";

let check = null; // {client, promise, pending, at}
const toasted = new Map(); // "Kontext|Pfad" → Zeit des letzten Hinweises (nicht 20× dieselbe Meldung)

/**
 * Gegenprobe für client: v3 /account mit Session. Gleichzeitige Aufrufe teilen sich ein Promise, ein Ergebnis
 * gilt VERIFY_TTL lang. → Promise<"valid" | "invalid" | "unknown"> (unknown: offline, 5xx …, wird nicht gemerkt)
 */
export function verifySession(client, now = Date.now()) {
  if (check && check.client === client && (check.pending || now - check.at < VERIFY_TTL)) return check.promise;
  const entry = { client, pending: true, at: now };
  entry.promise = Promise.resolve()
    .then(() => client.getAccount())
    .then(() => "valid", (err) => (err?.status === 401 ? "invalid" : "unknown"))
    .then((result) => {
      entry.pending = false;
      entry.at = Date.now();
      if (result === "unknown" && check === entry) check = null;
      return result;
    });
  check = entry;
  return entry.promise;
}

/** Nur für Tests: gemerkte Gegenprobe und Hinweise vergessen. */
export function resetAuthCheck() {
  check = null;
  toasted.clear();
}

function errorInfo(err, context) {
  return {
    context: String(context || ""),
    path: typeof err?.path === "string" ? err.path : null,
    code: Number.isInteger(err?.code) ? err.code : null,
    message: typeof err?.message === "string" ? err.message.slice(0, 200) : null,
    at: Date.now(),
  };
}

export function rememberAuthError(err, context) {
  try { localStorage.setItem(LAST_AUTH_KEY, JSON.stringify(errorInfo(err, context))); } catch { /* egal */ }
}

export function readAuthError() {
  try {
    const v = JSON.parse(localStorage.getItem(LAST_AUTH_KEY));
    return v && typeof v === "object" ? v : null;
  } catch {
    return null;
  }
}

export function clearAuthError() {
  try { localStorage.removeItem(LAST_AUTH_KEY); } catch { /* egal */ }
  renderAuthInfo();
}

/** „Technische Info: Gesehen laden – /3/account/…/rated/tv – Code 3“ (ohne Token oder Session). */
export function authInfoText(info = readAuthError()) {
  if (!info) return "";
  const parts = [info.context || "Unbekannt"];
  if (info.path) parts.push(info.path);
  if (Number.isInteger(info.code)) parts.push(`Code ${info.code}`);
  return `Technische Info: ${parts.join(" – ")}`;
}

/** Zeile unter der Meldung der Einrichtung (#setup-tech), nur mit gemerktem Auth-Fehler. */
export function renderAuthInfo() {
  const box = $("setup-tech");
  if (!box) return;
  const text = authInfoText();
  box.textContent = text;
  box.hidden = !text;
}

function logout(err, context) {
  const stored = loadSettings();
  if (stored.sessionId && stored.sessionId !== state.settings.sessionId) {
    // Ein anderer Tab hat sich inzwischen neu angemeldet: dessen Session nicht löschen, sondern übernehmen.
    console.warn("401 einer älteren Session; die neue Anmeldung aus einem anderen Tab wird übernommen", context, err?.path);
    state.settings = stored;
    hooks.startSession();
    return;
  }
  rememberAuthError(err, context);
  clearSession();
  state.settings = loadSettings();
  hooks.showSetup(EXPIRED_TEXT);
}

function once(key, now = Date.now()) {
  const last = toasted.get(key);
  if (last != null && now - last < VERIFY_TTL) return false;
  toasted.set(key, now);
  return true;
}

/**
 * 401 aus handleError: Fehler eines alten Clients ignorieren, sonst Gegenprobe. Nur wenn auch /account 401 liefert,
 * wird abgemeldet (mit gemerkter Technischer Info). Sonst ein Hinweis mit Kontext. Synchron aufrufbar.
 * → Promise (für Tests)
 */
export function handleAuthError(err, context) {
  const client = state.client;
  if (err?.client && err.client !== client) { // Nachläufer einer früheren Anmeldung
    console.warn("401 einer früheren Anmeldung ignoriert", context, err.path);
    return Promise.resolve("stale");
  }
  if (!state.settings.sessionId) return Promise.resolve("loggedOut"); // schon abgemeldet
  if (!client?.getAccount) { logout(err, context); return Promise.resolve("invalid"); }
  return verifySession(client).then((result) => {
    if (state.client !== client || !state.settings.sessionId) return "stale"; // inzwischen ab- oder neu angemeldet
    if (result === "invalid") { logout(err, context); return result; }
    console.warn(`401 trotz gültiger Anmeldung: ${context}`, err?.path, err?.code, err?.message);
    if (!once(`${context}|${err?.path ?? ""}|${result}`)) return result;
    if (result === "valid") {
      const why = String(err?.message || "401").replace(/[.!\s]+$/, "");
      toast(`${context}: TMDB verweigert den Zugriff (${why}).`, "error");
    } else {
      toast(`${context}: TMDB lehnt die Anfrage ab, die Anmeldung ließ sich gerade nicht prüfen. Versuche es gleich noch einmal.`, "error");
    }
    return result;
  });
}
