// Zustand der Vorschlags-Einstellungen („Kein Interesse“, ausgeblendete Genres) für das angemeldete Konto. Kein DOM.
// Jede Änderung gilt sofort (lokal, localStorage) und wird als Änderung (op) gemerkt. Das Speichern liest die
// Listenbeschreibung, wendet die offenen Änderungen auf den Stand bei TMDB an (anderes Gerät bleibt erhalten) und
// schreibt zurück; was danach dazukam, folgt im nächsten Durchgang. Offline bleiben die ops lokal und werden beim
// nächsten Start übertragen. Dazu die TMDB-Genre-Listen (Filme, Serien), 30 Tage im localStorage.
import { state, hooks } from "./state.js";
import { updateDetailsDescription, pooled, handleError } from "./actions.js";
import { mergeDescription, parseDescriptionObject } from "./providerPrefs.js";
import { toast } from "./ui.js";
import { isOfflineError } from "./pwa.js";
import {
  applyOps, emptyPrefs, encodePrefs, parseSuggestDescription, readLocalPrefs, writeLocalPrefs, readGenreCache, writeGenreCache,
} from "./suggestPrefs.js";

let prefs = emptyPrefs();
let ops = []; // noch nicht übertragen
let account = null;
let queue = Promise.resolve(); // Speichervorgänge nacheinander
let busy = 0; // laufende Speichervorgänge
let readSeq = 0;

const sameAccount = () => account === state.settings.accountId;
const signature = (p) => JSON.stringify(encodePrefs(p));

function set(next) {
  const changed = signature(next) !== signature(prefs);
  prefs = next;
  writeLocalPrefs(account, prefs, ops);
  if (changed) hooks.suggestPrefsChanged();
}

/** App-Start / Kontowechsel: lokaler Stand zuerst. → Token für applySuggestDescription. */
export function resetSuggestPrefs() {
  account = state.settings.accountId;
  readSeq++;
  const local = readLocalPrefs(account);
  ops = local?.ops || [];
  prefs = local ? { dislikes: local.dislikes, hiddenGenres: local.hiddenGenres } : emptyPrefs();
  hooks.suggestPrefsChanged();
  return { account, seq: readSeq };
}

/** Beschreibung der Details-Liste gelesen: ihr Stand plus offene lokale Änderungen gilt. → true, wenn übernommen. */
export function applySuggestDescription(description, token) {
  if (!token || token.account !== account || !sameAccount() || token.seq !== readSeq || busy) return false;
  const remote = parseSuggestDescription(description);
  const base = { dislikes: remote.dislikes ?? prefs.dislikes, hiddenGenres: remote.hiddenGenres ?? prefs.hiddenGenres };
  if (remote.dislikes == null && remote.hiddenGenres == null && !ops.length) return false; // nie gespeichert: lokal bleibt
  set(applyOps(base, ops));
  return true;
}

/** Abgelehnte Titel als Set der Keys. */
export const dislikedKeys = () => new Set(sameAccount() ? prefs.dislikes.map((d) => d.key) : []);
/** Abgelehnte Titel [{key, genres}], älteste zuerst (Kopie). */
export const dislikeList = () => (sameAccount() ? prefs.dislikes.map((d) => ({ ...d, genres: [...d.genres] })) : []);
/** Ausgeblendete Genre-IDs (Kopie). */
export const hiddenGenres = () => (sameAccount() ? [...prefs.hiddenGenres] : []);
/** Noch nicht zu TMDB übertragene Änderungen? */
export const suggestPrefsPending = () => ops.length > 0;

/**
 * Überträgt offene Änderungen; Aufrufe laufen nacheinander (jeder schreibt, was bei seinem Start offen ist).
 * → {synced: true} oder {synced: false, error}.
 */
export function syncSuggestPrefs() {
  const run = async () => {
    if (!ops.length) return { synced: true };
    if (!sameAccount()) return { synced: false, error: null }; // abgemeldet/anderes Konto: nichts schreiben
    const acc = account;
    const sent = ops.length;
    const mine = ops.slice(0, sent);
    busy++;
    try {
      const next = await updateDetailsDescription((description) => {
        // unlesbar (z. B. gekürzt): nicht überschreiben, sonst gingen Freunde und Dienste verloren
        if (typeof description === "string" && description.trim() && !parseDescriptionObject(description)) {
          throw Object.assign(new Error("Beschreibung der Details-Liste unlesbar"), { unreadable: true });
        }
        const remote = parseSuggestDescription(description);
        const merged = applyOps({ dislikes: remote.dislikes ?? [], hiddenGenres: remote.hiddenGenres ?? [] }, mine);
        return { description: mergeDescription(description, encodePrefs(merged)), result: merged };
      });
      if (acc !== account) return { synced: false, error: null };
      ops = ops.slice(sent);
      set(applyOps(next, ops));
      return { synced: true };
    } catch (error) {
      return { synced: false, error };
    } finally {
      busy--;
    }
  };
  const p = queue.then(run, run);
  queue = p;
  return p;
}

let warned = false; // Hinweis „nur auf diesem Gerät“ höchstens einmal je Sitzung

/**
 * Ergebnis von syncSuggestPrefs melden: 401 → handleError (Abmeldung), sonstiger Fehler → höchstens ein Hinweis je
 * Sitzung (force: auch erneut, nach ausdrücklichem Speichern). offline: still bleiben (ops werden später übertragen).
 * → true, wenn ein Fehler vorlag.
 */
export function reportSuggestSync(res, context, { force = false, quietOffline = false } = {}) {
  if (!res || res.synced || !res.error) return false;
  if (res.error.status === 401) { handleError(res.error, context); return true; }
  console.warn(context, res.error);
  if (quietOffline && isOfflineError(res.error)) return true;
  if (warned && !force) return true;
  warned = true;
  toast("Nur auf diesem Gerät gespeichert – wird beim nächsten Start zu TMDB übertragen.", "error");
  return true;
}

/** Start: offline gemachte Änderungen erneut übertragen (401 meldet sich selbst). → Promise oder null. */
export function retryPendingSuggestPrefs() {
  if (!ops.length || !sameAccount()) return null;
  return syncSuggestPrefs().then((res) => {
    reportSuggestSync(res, "Vorschläge speichern", { quietOffline: true });
    return res;
  });
}

function change(op) {
  if (!sameAccount()) resetSuggestPrefs();
  ops.push(op);
  set(applyOps(prefs, [op]));
  return syncSuggestPrefs();
}

/** „Kein Interesse“ an item ({mediaType, id, genreIds}). → Promise wie syncSuggestPrefs. */
export const addDislike = (item) => change({ op: "add", d: { key: `${item.mediaType}:${item.id}`, genres: item.genreIds || [] } });
/** Rückgängig. */
export const removeDislike = (key) => change({ op: "remove", key });
/** Ausgeblendete Genres ersetzen. */
export const setHiddenGenres = (ids) => change({ op: "genres", ids });
/** Alle „Kein Interesse“ zurücksetzen. */
export const resetDislikes = () => change({ op: "reset" });

// ---------- Genre-Listen ----------

let genres = null; // {movie, tv}
let genresPromise = null;

/** Genre-Listen (deutsch) aus dem Cache oder von TMDB. Fehler → leere Liste für diesen Typ (nicht gecacht). */
export function loadGenres() {
  if (genres) return Promise.resolve(genres);
  if (!genresPromise) {
    const one = async (type) => {
      const hit = readGenreCache(type);
      if (hit) return { list: hit, ok: true };
      try {
        const list = await pooled(() => state.client.getGenres(type));
        writeGenreCache(type, list);
        return { list, ok: true };
      } catch (err) {
        if (err?.status === 401) throw err;
        console.warn("Genres laden", type, err);
        return { list: [], ok: false };
      }
    };
    genresPromise = Promise.all([one("movie"), one("tv")]).then(([m, t]) => {
      const out = { movie: m.list, tv: t.list };
      if (m.ok && t.ok) genres = out; // Fehler: beim nächsten Mal erneut versuchen
      return out;
    }).finally(() => { genresPromise = null; });
  }
  return genresPromise;
}

/** Nur für Tests und Kontowechsel: Genre-Listen im Speicher vergessen (localStorage bleibt). */
export function forgetGenres() { genres = null; }
