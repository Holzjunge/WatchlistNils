// Gemeinsame Helfer für alle Ansichten: Fehlerbehandlung, Detail-Cache, Watchlist ändern.
import { loadSettings, saveSettings } from "./store.js";
import { state, hooks, keyOf, onList } from "./state.js";
import { $, toast } from "./ui.js";
import { reinsertAt, createKeyChain } from "./logic.js";
import { isOfflineError, OFFLINE_ERROR } from "./pwa.js";
import { handleAuthError } from "./authCheck.js";

export function handleError(err, context) {
  console.warn(context, err);
  if (err?.status === 401) { // erst Gegenprobe (authCheck.js), abgemeldet wird nur bei wirklich ungültiger Anmeldung
    handleAuthError(err, context);
    return;
  }
  if (isOfflineError(err)) {
    toast(`${context}: ${OFFLINE_ERROR}`, "error");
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

/** Remembered details list, or looked up by name – never created (app start). → id or null. */
export async function findDetailsList() {
  if (state.settings.detailsListId) return state.settings.detailsListId;
  const id = await state.client.findDetailsList(state.settings.accountObjectId);
  if (id) { saveSettings({ detailsListId: id }); state.settings = loadSettings(); }
  return id || null;
}

/** Reads the details list head (description) without ever creating the list: 404 → forget id, look up once. → meta or null. */
export async function readDetailsMeta() {
  const id = await findDetailsList();
  if (!id) return null;
  try {
    return await state.client.getListMeta(id);
  } catch (err) {
    if (err?.status !== 404) throw err;
    saveSettings({ detailsListId: null });
    state.settings = loadSettings();
    const again = await findDetailsList();
    return again ? state.client.getListMeta(again) : null;
  }
}

// Beschreibung der Details-Liste (JSON mit friends, providers …): alle Schreibzugriffe in einer Warteschlange,
// jeweils Lesen → Zusammenführen → Schreiben auf dem aktuellen Stand bei TMDB (anderes Gerät, andere Felder).
let descriptionChain = Promise.resolve();
/** update(description) → {description, result}; resolves with result. Throws on errors. */
export function updateDetailsDescription(update) {
  const run = () => withDetailsList(async (id) => {
    const meta = await state.client.getListMeta(id);
    const { description, result } = update(meta.description);
    await state.client.updateListDescription(id, description);
    return result;
  });
  const p = descriptionChain.then(run, run);
  descriptionChain = p.catch(() => {});
  return p;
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

/** Setzt den Titel bei TMDB auf die Watchlist und lokal vorn ein, ohne Hinweis („Nochmal schauen“). Fehler werfen. */
export async function addToWatchlist(item) {
  await state.client.setWatchlist(state.settings.accountId, item.mediaType, item.id, true);
  if (!onList(item)) {
    const entry = { ...item, providers: null };
    state.items.unshift(entry);
    hooks.loadDetails([entry]);
  }
  hooks.watchlistChanged();
  if (!$("list-view").hidden) hooks.renderList();
}

export async function toggleWatchlist(item, add) {
  if (add) {
    try {
      await addToWatchlist(item);
    } catch (err) {
      handleError(err, "Hinzufügen");
      return false;
    }
    toast(`„${item.title}“ ist jetzt auf deiner Liste.`);
    return true;
  }
  try {
    await state.client.setWatchlist(state.settings.accountId, item.mediaType, item.id, false);
  } catch (err) {
    handleError(err, "Entfernen");
    return false;
  }
  dropFromWatchlistLocal(item);
  toast(`„${item.title}“ von der Liste entfernt.`);
  if (!$("list-view").hidden) hooks.renderList();
  return true;
}

// ---------- Watchlist: entfernen und Rückgängig (einzeln oder viele) ----------

const watchChain = createKeyChain(); // pro Titel nacheinander: Rückgängig wartet auf ein laufendes Entfernen

/**
 * Runs setWatchlist for every item over the pool. 401 stops the rest, so does a logout/account switch
 * (sessionId no longer sid). → {ok, failed, error, auth, gone}
 */
async function setManyWatchlist(items, add, onProgress, sid) {
  const live = () => (state.settings.sessionId ?? null) === sid;
  let auth = null;
  let error = null;
  let done = 0;
  const okSet = new Set();
  await Promise.all(items.map((it) => pooled(async () => {
    if (!auth && live()) {
      try {
        await state.client.setWatchlist(state.settings.accountId, it.mediaType, it.id, add);
        okSet.add(it);
      } catch (err) {
        if (err?.status === 401) auth ??= err;
        else error ??= err;
      }
    }
    onProgress?.(++done, items.length);
  })));
  return { ok: items.filter((it) => okSet.has(it)), failed: items.filter((it) => !okSet.has(it)), error, auth, gone: !live() };
}

/**
 * Entfernt Titel sofort lokal (ein Render, ein watchlistChanged), dann bei TMDB über den Pool.
 * Fehlgeschlagene kommen an ihre alte Stelle zurück. → Promise<{ok, failed, items, positions, error, aborted}>;
 * das Promise trägt .snapshot = {items, positions} sofort (für Rückgängig während des Entfernens).
 * positions sind undurchsichtig ({index, order}): unverändert an restoreWatchlist zurückgeben.
 * 401 meldet es selbst (Abmelden); andere Fehler stehen in error, die Meldung macht der Aufrufer.
 */
export function removeFromWatchlist(items, { onProgress } = {}) {
  const order = state.items.map(keyOf);
  const sid = state.settings.sessionId ?? null; // Rückgängig nur in derselben Anmeldung
  const pairs = [];
  for (const it of items) {
    const index = order.indexOf(keyOf(it));
    if (index >= 0 && !pairs.some((p) => p.index === index)) pairs.push({ index, order, item: state.items[index] });
  }
  pairs.sort((a, b) => a.index - b.index);
  const position = (p) => ({ index: p.index, order: p.order, sid });
  const snapshot = { items: pairs.map((p) => p.item), positions: pairs.map(position) };
  dropManyFromWatchlistLocal(snapshot.items);
  const p = watchChain(snapshot.items.map(keyOf), async () => {
    const res = await setManyWatchlist(snapshot.items, false, onProgress, sid);
    const okPairs = pairs.filter((p) => res.ok.includes(p.item));
    if (res.gone) { // abgemeldet/Konto gewechselt: alter Zustand ist verworfen, nichts mehr anfassen oder melden
      return { ok: res.ok, failed: res.failed, items: okPairs.map((p) => p.item), positions: okPairs.map(position), error: null, aborted: true };
    }
    const back = pairs.filter((p) => res.failed.includes(p.item) && !onList(p.item));
    if (back.length) {
      for (const b of back) state.cards.delete(keyOf(b.item));
      state.items = reinsertAt(state.items, back, keyOf);
      if (!$("list-view").hidden) hooks.renderList();
      hooks.watchlistChanged();
    }
    if (res.auth) handleError(res.auth, "Entfernen");
    return {
      ok: res.ok, failed: res.failed, items: okPairs.map((p) => p.item), positions: okPairs.map(position),
      error: res.auth ?? res.error, aborted: !!res.auth,
    };
  });
  p.snapshot = snapshot;
  return p;
}

/**
 * Rückgängig: setzt die Titel wieder auf die Watchlist (Pool) und an ihre alten Stellen (Anker: Nachbarn von
 * damals, sonst Index); Details/Anbieter werden neu geladen wie bei toggleWatchlist. Wartet auf ein laufendes
 * Entfernen derselben Titel; Titel, die schon (wieder) auf der Liste stehen, bleiben unberührt.
 * positions: aus removeFromWatchlist (eine Zahl geht auch, dann nur Index). → Promise<{ok, failed, error, aborted}>
 * Ohne Anmeldung oder mit einer anderen Session als beim Entfernen passiert nichts (aborted: true).
 */
export function restoreWatchlist(items, positions, { onProgress } = {}) {
  return watchChain(items.map(keyOf), async () => {
    // Abgemeldet oder anderes Konto seit dem Entfernen: nichts schreiben.
    const cur = state.settings.sessionId;
    if (!cur || positions.some((pos) => pos && typeof pos === "object" && "sid" in pos && pos.sid !== cur)) {
      return { ok: [], failed: [], error: null, aborted: true };
    }
    const pairs = items.map((item, i) => {
      const pos = positions[i];
      return typeof pos === "number" ? { index: pos, item } : { ...pos, item };
    }).filter((p) => !onList(p.item));
    const res = await setManyWatchlist(pairs.map((p) => p.item), true, onProgress, cur);
    if (res.gone) return { ok: [], failed: res.failed, error: null, aborted: true };
    const back = pairs.filter((p) => res.ok.includes(p.item) && !onList(p.item))
      .map((p) => {
        const { providersFailed, ...rest } = p.item; // Anbieter frisch laden
        return { ...p, item: { ...rest, providers: null } };
      });
    if (back.length) {
      for (const b of back) state.cards.delete(keyOf(b.item));
      state.items = reinsertAt(state.items, back, keyOf);
      hooks.loadDetails(back.map((b) => b.item));
      if (!$("list-view").hidden) hooks.renderList();
      hooks.watchlistChanged();
    }
    if (res.auth) handleError(res.auth, "Wiederherstellen");
    return { ok: back.map((b) => b.item), failed: res.failed, error: res.auth ?? res.error, aborted: !!res.auth };
  });
}
