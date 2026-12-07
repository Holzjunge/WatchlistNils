// „Meine Dienste“: Auswahl der eigenen Streaming-Dienste (TMDB-Provider-IDs). Gespeichert in der Beschreibung der
// privaten Details-Liste ({"friends":[…],"providers":[…]}), dazu pro Konto in localStorage (Fallback ohne Liste).
// Leere Auswahl = alle Flatrate-Dienste gelten. Kein DOM.
//
// Reihenfolge-Regeln:
// - Ein lokal noch nicht bestätigter Stand (pending: Speichern fehlgeschlagen) gewinnt gegen die Liste und wird beim
//   nächsten Start erneut gespeichert.
// - Lesezugriffe merken Konto und Speicher-Nummer beim Start (beginProvidersRead). Antworten für ein anderes Konto
//   oder aus der Zeit vor dem letzten Speichern werden verworfen.
import { state, hooks } from "./state.js";
import { updateDetailsDescription } from "./actions.js";
import {
  cleanProviderIds, mergeDescription, parseProvidersDescription, readLocalProviders, writeLocalProviders,
} from "./providerPrefs.js";

let ids = [];
let account = null;
let saveSeq = 0; // zählt Speichervorgänge; Lesezugriffe davor sind veraltet

function set(next) {
  const clean = cleanProviderIds(next);
  const changed = clean.length !== ids.length || clean.some((id, i) => id !== ids[i]);
  ids = clean;
  if (changed) hooks.myProvidersChanged();
}

const sameAccount = () => account === state.settings.accountId;

/** Selected services as a Set of TMDB provider ids, or null when nothing is selected (= all flatrate services count). */
export function myProviders() {
  if (!sameAccount()) return null;
  return ids.length ? new Set(ids) : null;
}

/** Selected ids in the saved order (copy). */
export const myProviderIds = () => (sameAccount() ? [...ids] : []);

/** True while the local selection is not confirmed by TMDB (offline save). */
export const myProvidersPending = () => !!readLocalProviders(state.settings.accountId)?.pending;

/** App start / account change: local value first (until the list answers). */
export function resetMyProviders() {
  account = state.settings.accountId;
  saveSeq++; // Lesezugriffe des vorigen Kontos/Starts zählen nicht mehr
  set(readLocalProviders(account)?.ids || []);
}

/** Call right before reading the list description; pass the token to applyProvidersDescription. */
export const beginProvidersRead = () => ({ account: state.settings.accountId, seq: saveSeq });

/**
 * Description of the details list was read: its providers win, if present – unless the read is stale
 * (other account, or a save started since) or the local value is still pending. → true if applied.
 */
export function applyProvidersDescription(description, token) {
  if (!token || token.account !== state.settings.accountId || token.account !== account || token.seq !== saveSeq) return false;
  const fromList = parseProvidersDescription(description);
  if (!fromList) return false; // Feld fehlt: lokaler Stand bleibt
  if (readLocalProviders(account)?.pending) return false; // nicht bestätigte Auswahl gewinnt (wird erneut gespeichert)
  writeLocalProviders(account, fromList, false);
  set(fromList);
  return true;
}

/**
 * Saves the selection: locally at once (pending), then read → merge → write into the list description (friends stay).
 * pending is cleared only when this was the latest save. → {synced: true} or {synced: false, error}.
 */
export function saveMyProviders(next) {
  if (!sameAccount()) resetMyProviders();
  const clean = cleanProviderIds(next);
  const mine = ++saveSeq;
  const acc = account;
  writeLocalProviders(acc, clean, true);
  set(clean);
  return updateDetailsDescription((description) => ({
    description: mergeDescription(description, { providers: clean }),
    result: clean,
  })).then(() => {
    if (mine === saveSeq && acc === account) writeLocalProviders(acc, clean, false);
    return { synced: true };
  }, (error) => ({ synced: false, error }));
}

/** Start: a pending (offline) selection is saved again. → result of saveMyProviders or null. */
export function retryPendingProviders() {
  const local = readLocalProviders(state.settings.accountId);
  if (!local?.pending) return null;
  return saveMyProviders(local.ids);
}
