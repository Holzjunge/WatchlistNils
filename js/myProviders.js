// „Meine Dienste“: Auswahl der eigenen Streaming-Dienste (TMDB-Provider-IDs). Gespeichert in der Beschreibung der
// privaten Details-Liste ({"friends":[…],"providers":[…]}), dazu pro Konto in localStorage (Fallback ohne Liste).
// Leere Auswahl = alle Flatrate-Dienste gelten. Kein DOM.
import { state, hooks } from "./state.js";
import { updateDetailsDescription } from "./actions.js";
import {
  cleanProviderIds, mergeDescription, parseProvidersDescription, readLocalProviders, writeLocalProviders,
} from "./providerPrefs.js";

let ids = [];
let account = null;

function set(next) {
  const clean = cleanProviderIds(next);
  const changed = clean.length !== ids.length || clean.some((id, i) => id !== ids[i]);
  ids = clean;
  if (changed) hooks.myProvidersChanged();
}

/** Selected services as a Set of TMDB provider ids, or null when nothing is selected (= all flatrate services count). */
export function myProviders() {
  if (account !== state.settings.accountId) return null;
  return ids.length ? new Set(ids) : null;
}

/** Selected ids in the saved order (copy). */
export const myProviderIds = () => (account === state.settings.accountId ? [...ids] : []);

/** App start / account change: local value first (until the list answers). */
export function resetMyProviders() {
  account = state.settings.accountId;
  set(readLocalProviders(account) || []);
}

/** Description of the details list was read (friends.js/share.js): its providers win, if present. */
export function applyProvidersDescription(description) {
  if (account !== state.settings.accountId) resetMyProviders();
  const fromList = parseProvidersDescription(description);
  if (!fromList) return; // Feld fehlt: lokaler Stand bleibt
  writeLocalProviders(account, fromList);
  set(fromList);
}

/**
 * Saves the selection: locally at once, then read → merge → write into the list description (friends stay).
 * → {synced: true} or {synced: false, error}.
 */
export async function saveMyProviders(next) {
  if (account !== state.settings.accountId) resetMyProviders();
  const clean = cleanProviderIds(next);
  writeLocalProviders(account, clean);
  set(clean);
  try {
    await updateDetailsDescription((description) => ({
      description: mergeDescription(description, { providers: clean }),
      result: clean,
    }));
    return { synced: true };
  } catch (error) {
    return { synced: false, error };
  }
}
