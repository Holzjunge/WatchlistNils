// Gemeinsame Helfer für alle Ansichten: Fehlerbehandlung, Detail-Cache, Watchlist ändern.
import { loadSettings, clearSession } from "./store.js";
import { state, hooks, keyOf, onList } from "./state.js";
import { $, toast } from "./ui.js";

export function handleError(err, context) {
  console.warn(context, err);
  if (err?.status === 401) {
    clearSession();
    state.settings = loadSettings();
    hooks.showSetup("Deine Anmeldung ist abgelaufen oder der Lesezugriffstoken ist ungültig. Bitte melde dich neu an.");
    return;
  }
  const detail = err?.status ? err.message : "Keine Verbindung zu TMDB.";
  toast(`${context}: ${detail}`, "error");
}

export async function fetchDetails(item) {
  const key = keyOf(item);
  if (!state.details.has(key)) {
    state.details.set(key, await state.client.getDetails(item.mediaType, item.id));
  }
  return state.details.get(key);
}

export async function toggleWatchlist(item, add) {
  try {
    await state.client.setWatchlist(state.settings.accountId, item.mediaType, item.id, add);
  } catch (err) {
    handleError(err, add ? "Hinzufügen" : "Entfernen");
    return false;
  }
  if (add) {
    if (!onList(item)) {
      const entry = { ...item, providers: null };
      state.items.unshift(entry);
      hooks.loadDetails([entry]);
    }
    toast(`„${item.title}“ ist jetzt auf deiner Liste.`);
  } else {
    state.items = state.items.filter((x) => keyOf(x) !== keyOf(item));
    state.cards.delete(keyOf(item));
    toast(`„${item.title}“ von der Liste entfernt.`);
  }
  if (!$("list-view").hidden) hooks.renderList();
  return true;
}
