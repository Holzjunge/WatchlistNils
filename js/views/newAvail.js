// „Neu verfügbar“ auf der Watchlist: Snapshot pro Konto (localStorage watchlist.providerSnap.<Konto>), Vergleich,
// sobald alle Anbieter der Watchlist geladen sind (und „Meine Dienste“ gelesen ist), Badge „Neu bei …“ auf den
// Karten, Zahl für den Filter-Chip und einmal pro Sitzung (sessionStorage pro Konto) ein Hinweis mit „Zeigen“.
//
// „Meine Dienste“ geändert: es wird NICHT neu verglichen, nur die vorhandenen Marken werden neu gefiltert
// (activeMarks). Der Snapshot merkt sich alle Streaming-Dienste, darum entstehen aus alten Daten nie Marken.
import { state, hooks, keyOf, onDetailsLoaded, onMyProvidersChanged, onWatchlistChanged } from "../state.js";
import { toast } from "../ui.js";
import { myProviders } from "../myProviders.js";
import { diffSnapshot, activeMarks, parseSnapshot, shrinkSnapshot, localDay } from "../newProviders.js";

export const SNAP_KEY = "watchlist.providerSnap."; // + Konto
export const TOAST_KEY = "watchlist.newToast."; // + Konto (sessionStorage)
const RUN_DELAY = 250;
const FALLBACK_MS = 15000; // hängt ein Titel, wird danach trotzdem verglichen (er zählt als „nicht geladen“)

let account = null; // Konto, zu dem snap/marks gehören
let ready = false; // „Meine Dienste“ für dieses Konto gelesen
let snap = null; // zuletzt verglichener Snapshot (null = noch kein Lauf in dieser Sitzung)
let marks = new Map(); // key → [Provider-IDs] (heute gültig, passend zu Meine Dienste)
const lastLabel = new Map(); // key|IDs → letzter Text mit Dienstname (Rückgängig lädt die Anbieter neu)
let timer = null;
let fallbackTimer = null;
let onShow = () => {};

const isQuota = (err) => err?.name === "QuotaExceededError" || err?.name === "NS_ERROR_DOM_QUOTA_REACHED" || err?.code === 22;

function readSnap(acc) {
  try { return parseSnapshot(localStorage.getItem(SNAP_KEY + acc)); } catch { return null; }
}

/** Speichert; bei vollem Speicher werden Titel ohne Marke verworfen (verlieren nur die Erkennung). */
function writeSnap(acc, s) {
  for (let next = s; next; next = shrinkSnapshot(next)) {
    try {
      localStorage.setItem(SNAP_KEY + acc, JSON.stringify(next));
      return true;
    } catch (err) {
      if (!isQuota(err)) return false; // Speicher gesperrt: nur im Speicher weiter
    }
  }
  return false;
}

const streamIds = (p) => [...(p.flatrate || []), ...(p.free || [])].map((x) => x.id);
const watchKeys = () => state.items.map(keyOf);
const settled = (it) => !!it.providers || !!it.providersFailed;

/** Ist der Titel gerade als „neu verfügbar“ markiert? */
export const isNew = (item) => marks.has(keyOf(item));

/** Zahl der markierten Titel auf der Watchlist. */
export const newCount = () => state.items.reduce((n, it) => n + (marks.has(keyOf(it)) ? 1 : 0), 0);

/** Text des Badges: „Neu bei Netflix“, „Neu bei Netflix +1“; ohne bekannten Namen „Neu verfügbar“. */
export function newLabel(item) {
  const ids = marks.get(keyOf(item));
  if (!ids) return null;
  const all = item.providers ? [...item.providers.flatrate, ...item.providers.free] : [];
  const names = [...new Set(ids.map((id) => all.find((p) => p.id === id)?.name).filter(Boolean))];
  const cacheKey = `${keyOf(item)}|${ids.join(",")}`;
  if (!names.length) return lastLabel.get(cacheKey) || "Neu verfügbar";
  const label = names.length > 1 ? `Neu bei ${names[0]} +${names.length - 1}` : `Neu bei ${names[0]}`;
  if (lastLabel.size > 500) lastLabel.clear();
  lastLabel.set(cacheKey, label);
  return label;
}

/** Badge auf dem Poster setzen/entfernen (listCard und nach jedem Lauf). */
export function decorateNew(card, item) {
  const poster = card?.querySelector(".card-poster");
  if (!poster) return;
  const label = newLabel(item);
  let badge = poster.querySelector(".new-badge");
  if (!label) badge?.remove();
  else {
    if (!badge) {
      badge = document.createElement("span");
      badge.className = "new-badge";
      poster.append(badge);
    }
    badge.textContent = label;
  }
  const text = label ? `Details zu ${item.title} – ${label}` : `Details zu ${item.title}`;
  // Im Auswahl-Modus steht dort „… auswählen“; das Original liegt in dataset.label (selection.js stellt es wieder her).
  if (poster.dataset.label != null) poster.dataset.label = text;
  else poster.setAttribute("aria-label", text);
}

function syncBadges() {
  for (const it of state.items) {
    const card = state.cards.get(keyOf(it));
    if (card) decorateNew(card, it);
  }
}

function refresh() {
  syncBadges();
  hooks.renderList();
}

function setMarks(list) {
  marks = new Map(list.map((m) => [m.key, m.providerIds]));
}

const toasted = new Set(); // Konten mit Hinweis in dieser Sitzung (falls sessionStorage gesperrt ist)
function maybeToast() {
  const n = newCount();
  if (!n || toasted.has(account)) return;
  toasted.add(account);
  const key = TOAST_KEY + account;
  try {
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, "1");
  } catch { /* gesperrt: der Modul-Zustand reicht für diese Seite */ }
  toast(`${n} Titel neu bei deinen Diensten`, "info", { action: { label: "Zeigen", onClick: () => onShow() }, ms: 8000 });
}

/** force: nach FALLBACK_MS auch mit noch ladenden Titeln (die behalten ihren alten Stand). */
function run({ force = false } = {}) {
  timer = null;
  if (!ready || account !== state.settings.accountId || !state.loaded) return;
  if (!force && !state.items.every(settled)) return; // erst, wenn alle Anbieter da sind (oder fehlgeschlagen)
  clearTimeout(fallbackTimer);
  fallbackTimer = null;
  // Leere Watchlist: Snapshot leeren, sonst würde ein später wieder hinzugefügter Titel mit alten Daten verglichen.
  const current = new Map(state.items.map((it) => [keyOf(it), it.providersFailed || !it.providers ? null : streamIds(it.providers)]));
  const today = localDay();
  const res = diffSnapshot(snap || readSnap(account), current, myProviders(), today);
  snap = res.snap;
  writeSnap(account, snap);
  setMarks(res.newly);
  refresh();
  maybeToast();
}

function schedule() {
  clearTimeout(timer);
  timer = setTimeout(run, RUN_DELAY);
}

function detailsLoaded() {
  syncBadges(); // Dienstnamen im Badge, sobald die Anbieter eines Titels da sind
  schedule();
}

/** Gespeicherte Marken sofort zeigen (vor dem Vergleich, der auf alle Anbieter wartet). */
function applyStored() {
  const s = snap || readSnap(account);
  if (!s) return;
  setMarks(activeMarks(s, myProviders(), localDay()));
  refresh();
}

function myProvidersChanged() {
  if (account !== state.settings.accountId) return;
  const s = snap || readSnap(account);
  if (!ready || !s) return;
  setMarks(activeMarks(s, myProviders(), localDay(), watchKeys()));
  refresh();
}

/** Start/Kontowechsel (vor dem Laden der Watchlist): Zustand des bisherigen Kontos vergessen. */
export function resetNewAvailable() {
  clearTimeout(timer);
  clearTimeout(fallbackTimer);
  timer = null;
  fallbackTimer = null;
  account = state.settings.accountId;
  ready = false;
  snap = null;
  marks = new Map();
  lastLabel.clear();
}

/** „Meine Dienste“ für das Konto ist gelesen (oder der lokale Stand bleibt): ab jetzt darf verglichen werden. */
export function newAvailableReady(acc) {
  if (acc !== account || acc !== state.settings.accountId) return;
  ready = true;
  applyStored();
  clearTimeout(fallbackTimer);
  fallbackTimer = setTimeout(() => { fallbackTimer = null; run({ force: true }); }, FALLBACK_MS);
  schedule();
}

/** show: „Zeigen“ im Hinweis (Watchlist zeigen, Chip setzen, nach oben). */
export function bindNewAvailable({ show }) {
  onShow = show;
  // Nur nach geladenen Anbietern vergleichen, nicht beim Entfernen: so übersteht eine Marke „Rückgängig“
  // (entfernte Titel fallen beim nächsten Lauf aus dem Snapshot).
  onDetailsLoaded(detailsLoaded);
  // Geladene leere Watchlist (kein detailsLoaded): Snapshot leeren. Entfernen des letzten Titels zählt auch.
  onWatchlistChanged(() => { if (state.loaded && !state.items.length) schedule(); });
  onMyProvidersChanged(myProvidersChanged);
}
