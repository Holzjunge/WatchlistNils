// Gemeinsame Helfer für alle Ansichten: Fehlerbehandlung, Detail-Cache, Watchlist ändern.
import { loadSettings, saveSettings, clearSession } from "./store.js";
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

const inflight = new Map(); // key → laufende Details-Anfrage (Liste und Gesehen fragen sonst doppelt)

export async function fetchDetails(item) {
  const key = keyOf(item);
  if (state.details.has(key)) return state.details.get(key);
  if (!inflight.has(key)) {
    const p = state.client.getDetails(item.mediaType, item.id)
      .then((d) => { state.details.set(key, d); return d; })
      .finally(() => inflight.delete(key));
    inflight.set(key, p);
  }
  return inflight.get(key);
}

// Gemeinsamer Pool für TMDB-Anfragen im Hintergrund: höchstens 6 gleichzeitig.
const POOL_SIZE = 6;
let active = 0;
const waiting = [];
export async function pooled(fn) {
  if (active < POOL_SIZE) active++;
  else await new Promise((resolve) => waiting.push(resolve));
  try {
    return await fn();
  } finally {
    const next = waiting.shift();
    if (next) next(); else active--;
  }
}

/** Local date as YYYY-MM-DD. */
export function today() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// Private TMDB-Liste mit den Gesehen-Details: beim ersten Bedarf suchen/anlegen und merken.
let listPromise = null;
export async function ensureDetailsList() {
  if (state.settings.detailsListId) return state.settings.detailsListId;
  if (!listPromise) {
    listPromise = state.client.findOrCreateDetailsList(state.settings.accountObjectId)
      .then((id) => { saveSettings({ detailsListId: id }); state.settings = loadSettings(); return id; })
      .finally(() => { listPromise = null; });
  }
  return listPromise;
}

/** Runs fn(listId); if the remembered list is gone (404), looks it up again once. */
export async function withDetailsList(fn) {
  const id = await ensureDetailsList();
  try {
    return await fn(id);
  } catch (err) {
    if (err?.status !== 404) throw err;
    saveSettings({ detailsListId: null });
    state.settings = loadSettings();
    return fn(await ensureDetailsList());
  }
}

/** Removes a title from the local watchlist state (after TMDB confirmed it). */
export function dropFromWatchlistLocal(item) {
  state.items = state.items.filter((x) => keyOf(x) !== keyOf(item));
  state.cards.delete(keyOf(item));
  if (!$("list-view").hidden) hooks.renderList();
  hooks.watchlistChanged();
}

/** Several titles at once (import): one render and one watchlistChanged. */
export function dropManyFromWatchlistLocal(items) {
  if (!items.length) return;
  const keys = new Set(items.map(keyOf));
  state.items = state.items.filter((x) => !keys.has(keyOf(x)));
  for (const k of keys) state.cards.delete(k);
  if (!$("list-view").hidden) hooks.renderList();
  hooks.watchlistChanged();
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
    hooks.watchlistChanged();
    toast(`„${item.title}“ ist jetzt auf deiner Liste.`);
  } else {
    dropFromWatchlistLocal(item);
    toast(`„${item.title}“ von der Liste entfernt.`);
  }
  if (!$("list-view").hidden) hooks.renderList();
  return true;
}
