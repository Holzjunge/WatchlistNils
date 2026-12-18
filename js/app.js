import { createClient } from "./tmdb.js";
import { loadSettings, saveSettings, clearSession } from "./store.js";
import { state, hooks, onList, seenEntry } from "./state.js";
import { $, toast, closeActionToasts } from "./ui.js";
import { toggleWatchlist } from "./actions.js";
import { loadWatchlist, setFilter, renderList } from "./views/list.js";
import { runSearch } from "./views/search.js";
import { syncDetailToggle } from "./views/detail.js";
import { removeWatchItem, removeSeenItem } from "./views/cardRemove.js";
import { showView, setupTabs } from "./views/nav.js";
import { loadSeen, setSeenFilter, renderSeen } from "./views/seen.js";
import { bindSort } from "./views/sort.js";
import { bindSeenDialog, openSeenDialog } from "./views/seenDialog.js";
import { bindImport, resetImport, openImport } from "./views/importView.js";
import { bindInsights, resetInsights } from "./views/insights.js";
import { bindStory, closeStory } from "./views/story.js";
import { setSuggestFilter, bindSuggest } from "./views/suggest.js";
import { bindGenreDialog } from "./views/genreDialog.js";
import { resetSuggestPrefs, applySuggestDescription, retryPendingSuggestPrefs } from "./mySuggestPrefs.js";
import { bindShare, initShare } from "./views/share.js";
import { handleFriendLink } from "./views/friends.js";
import { bindSelection, leaveSelection } from "./views/selection.js";
import { bindProvidersDialog, initMyProviders, openProvidersDialog } from "./views/providersDialog.js";
import { bindTonight, resetTonight } from "./views/tonight.js";
import { bindRate, resetRate } from "./views/rate.js";
import { bindNewAvailable, resetNewAvailable, newAvailableReady } from "./views/newAvail.js";
import { registerServiceWorker, clearDataCaches, bindOfflineBanner } from "./pwa.js";
import { renderAuthInfo, clearAuthError } from "./authCheck.js";
import { applyIcons } from "./icons.js";
import { bindMenu, closeMenus } from "./views/menu.js";
import { bindAdminUsers, initUsage, resetAdmin } from "./views/adminUsers.js";
import { bindLegal } from "./views/legal.js";

const PENDING_KEY = "watchlist.pendingToken";
const PENDING_LOGIN_KEY = "watchlist.pendingLogin"; // {token, at}: überlebt Tab-/App-Wechsel
const PENDING_TTL = 15 * 60 * 1000;
const FRIEND_KEY = "watchlist.pendingFriend"; // {id, at}: #freund=ID überlebt die Anmeldung
let searchTimer = null;

function showSetup(message, kind = "error") {
  closeActionToasts(); // kein „Rückgängig“ für das bisherige Konto (Abmelden, 401, neue Anmeldung)
  leaveSelection({ focus: false });
  closeMenus();
  $("app").hidden = true;
  $("setup").hidden = false;
  if ($("seen-dialog").open) $("seen-dialog").close();
  if ($("detail").open) $("detail").close();
  if ($("providers-dialog").open) $("providers-dialog").close();
  if ($("genres-dialog").open) $("genres-dialog").close();
  resetAdmin(); // Nutzer-Übersicht zu, Menüeintrag nur für den Admin
  resetTonight(); // Dialog zu, gezogene Titel gehören zum bisherigen Konto
  resetRate(); // Stapel „Bewertungen nachholen“ zu, Kachel weg
  resetImport(); // Import-Sitzung gehört zum bisherigen Konto
  resetInsights();
  closeStory();
  clearDataCaches(); // TMDB-Antworten und Poster des bisherigen Kontos nicht offline aufheben
  $("read-token").value = state.settings.readToken || "";
  const msg = $("setup-message");
  msg.hidden = !message;
  msg.textContent = message || "";
  msg.className = kind === "info" ? "notice info" : "notice";
  renderAuthInfo(); // „Technische Info“ zum letzten Abmelden wegen 401
  setLoginBusy(false);
}

function setLoginBusy(busy, label = "Mit TMDB anmelden") {
  const btn = $("login-btn");
  btn.disabled = busy;
  btn.textContent = label;
}

function showApp() {
  $("setup").hidden = true;
  $("app").hidden = false;
  state.view = "list";
  showView("list");
  resetNewAvailable();
  initUsage(); // Benutzername (Admin-Eintrag) und höchstens einmal am Tag „aktiv“ melden, still
  loadWatchlist();
  loadSeen();
  // Eigenes Profil erst kennen (Prüfung „eigenes Profil“), dann einen gemerkten Freund-Link behandeln.
  initShare().then(() => {
    if ($("app").hidden || !state.client) return; // Anmeldung abgelaufen: Link bleibt gemerkt
    handlePendingFriend();
  });
  // nach initShare (setzt die Freundesliste zurück); liest dieselbe Listenbeschreibung. Erst danach „Neu verfügbar“
  // vergleichen, damit Marken mit den richtigen Diensten entstehen.
  // Dieselbe Beschreibung trägt „Kein Interesse“ und ausgeblendete Genres der Vorschläge (lokaler Stand zuerst).
  const acc = state.settings.accountId;
  const prefsToken = resetSuggestPrefs();
  initMyProviders({ onDescription: (d) => applySuggestDescription(d, prefsToken) }).finally(() => {
    newAvailableReady(acc);
    if (acc === state.settings.accountId) retryPendingSuggestPrefs();
  });
}

// ---------- #freund=ID ----------

/** Remembers #freund=ID (also across the TMDB login redirect) and removes it from the address bar. */
function rememberFriendHash() {
  const m = /^#freund=(\d{1,12})$/.exec(location.hash);
  if (!location.hash.startsWith("#freund=")) return false;
  history.replaceState(null, "", location.pathname + location.search);
  if (!m) { toast("Ungültiger Freundes-Link", "error"); return false; }
  const v = JSON.stringify({ id: m[1], at: Date.now() });
  try { sessionStorage.setItem(FRIEND_KEY, v); } catch { /* egal */ }
  try { localStorage.setItem(FRIEND_KEY, v); } catch { /* egal */ }
  return true;
}

function peekPendingFriend() {
  let raw = null;
  try { raw = sessionStorage.getItem(FRIEND_KEY); } catch { /* egal */ }
  try { raw = raw || localStorage.getItem(FRIEND_KEY); } catch { /* egal */ }
  try {
    const p = JSON.parse(raw);
    if (p && /^\d+$/.test(p.id) && Date.now() - p.at < PENDING_TTL) return p.id;
  } catch { /* egal */ }
  clearPendingFriend(); // abgelaufen oder kaputt
  return null;
}

function clearPendingFriend() {
  try { sessionStorage.removeItem(FRIEND_KEY); } catch { /* egal */ }
  try { localStorage.removeItem(FRIEND_KEY); } catch { /* egal */ }
}

let friendLinkBusy = false;
/** Handles a remembered #freund= link; it is only forgotten once handled (not when loading/saving failed). */
async function handlePendingFriend() {
  const id = peekPendingFriend();
  if (!id || friendLinkBusy) return;
  friendLinkBusy = true;
  try {
    if (await handleFriendLink(id) && peekPendingFriend() === id) clearPendingFriend();
  } finally {
    friendLinkBusy = false;
  }
  const next = peekPendingFriend(); // währenddessen kam ein anderer Link
  if (next && next !== id) handlePendingFriend();
}

hooks.showSetup = showSetup;
hooks.startSession = () => startSession();

// ---------- Anmeldung ----------

let redirecting = false; // zu TMDB weitergeleitet, die Seite blieb aber stehen (iOS-App, Zurück-Cache)
let resuming = false;

async function startLogin(readToken) {
  saveSettings({ readToken, apiKey: null });
  state.settings = loadSettings();
  setLoginBusy(true, "Weiterleitung zu TMDB …");
  const client = createClient({ readToken });
  try {
    const token = await client.createRequestTokenV4(location.origin + location.pathname);
    try { sessionStorage.setItem(PENDING_KEY, token); } catch { /* egal */ }
    try { localStorage.setItem(PENDING_LOGIN_KEY, JSON.stringify({ token, at: Date.now() })); } catch { /* egal */ }
    redirecting = true;
    location.href = client.authUrlV4(token);
  } catch (err) {
    const msg = err?.status === 401
      ? "Dieser Token wird von TMDB nicht akzeptiert. Prüfe, ob du den langen „API-Lesezugriffstoken“ kopiert hast."
      : "TMDB ist gerade nicht erreichbar. Versuche es gleich noch einmal.";
    showSetup(msg);
  }
}

async function finishLogin(token) {
  showSetup("Anmeldung wird abgeschlossen …", "info");
  setLoginBusy(true, "Anmeldung läuft …");
  const { readToken } = state.settings;
  const client = createClient({ readToken });
  try {
    const { accessToken, accountObjectId } = await client.createAccessToken(token);
    const sessionId = await client.convertToSession(accessToken);
    const acc = await createClient({ readToken, sessionId }).getAccount(); // derselbe Aufruf liefert den Benutzernamen
    const username = typeof acc.username === "string" ? acc.username : "";
    saveSettings({ accessToken, accountObjectId, sessionId, accountId: acc.id, username, detailsListId: null, shareListId: null, shareName: null });
    state.settings = loadSettings();
    clearAuthError();
    return true;
  } catch (err) {
    showSetup(err?.status === 401 || err?.status === 403
      ? "Die Anmeldung wurde nicht freigegeben oder ist abgelaufen. Bitte versuche es noch einmal."
      : "Die Anmeldung konnte nicht abgeschlossen werden. Bitte versuche es noch einmal.");
    return false;
  }
}

// ---------- Ereignisse ----------

function bindEvents() {
  $("setup-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const key = $("read-token").value.trim();
    if (!key) { $("read-token").focus(); return; }
    startLogin(key);
  });

  $("search-form").addEventListener("submit", (e) => {
    e.preventDefault();
    clearTimeout(searchTimer);
    $("search-input").blur();
    runSearch($("search-input").value);
  });
  $("search-input").addEventListener("input", () => {
    clearTimeout(searchTimer);
    const q = $("search-input").value.trim();
    if (!q) { state.searchSeq++; showView(state.view); return; }
    if (q.length >= 2) searchTimer = setTimeout(() => runSearch(q), 400);
  });

  const leaveSearch = (view) => {
    clearTimeout(searchTimer);
    state.searchSeq++;
    $("search-input").value = "";
    showView(view);
  };
  $("back-btn").addEventListener("click", () => leaveSearch(state.view));
  $("home-btn").addEventListener("click", () => leaveSearch("list"));
  for (const tab of document.querySelectorAll("#tabs [data-view]")) {
    tab.addEventListener("click", () => {
      leaveSearch(tab.dataset.view);
      window.scrollTo({ top: 0 });
    });
  }

  // Konto-Menü im Kopf: Meine Dienste, Seh-Verlauf importieren, Abmelden
  bindMenu($("account-btn"), $("account-menu"));
  $("account-providers").addEventListener("click", openProvidersDialog);
  $("account-import").addEventListener("click", () => {
    leaveSearch("seen");
    openImport();
  });
  $("logout-btn").addEventListener("click", () => {
    clearAuthError();
    clearSession();
    state.settings = loadSettings();
    showSetup("Du bist abgemeldet.", "info");
  });

  for (const b of document.querySelectorAll("#filters .segmented button")) {
    b.addEventListener("click", () => setFilter({ type: b.dataset.type }));
  }
  for (const b of document.querySelectorAll("#seen-filters button")) {
    b.addEventListener("click", () => setSeenFilter(b.dataset.type));
  }
  bindSort((tab) => (tab === "list" ? renderList() : renderSeen()));
  // „…“ je Reiter: Auswählen plus Meine Dienste (Liste) bzw. Importieren (Gesehen)
  bindMenu($("list-more"), $("list-more-menu"));
  bindMenu($("seen-more"), $("seen-more-menu"));
  for (const b of document.querySelectorAll("#suggest-filters button")) {
    b.addEventListener("click", () => setSuggestFilter(b.dataset.type));
  }
  bindSuggest();
  bindGenreDialog(); // „…“ der Vorschläge: Genres ausblenden, ausgeblendete Titel zurücksetzen

  const dialog = $("detail");
  $("detail-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (e) => { if (e.target === dialog) dialog.close(); });
  dialog.addEventListener("close", () => { state.detailItem = null; });
  $("detail-toggle").addEventListener("click", async () => {
    const item = state.detailItem;
    if (!item || !state.loaded) return;
    const btn = $("detail-toggle");
    const removing = onList(item);
    if (removing) { // sofort weg, Hinweis mit „Rückgängig“ (wie früher das ✕ auf der Karte)
      dialog.close();
      removeWatchItem(item);
      return;
    }
    btn.disabled = true;
    await toggleWatchlist(item, !removing);
    btn.disabled = false;
    syncDetailToggle();
    state.searchSyncs.forEach((fn) => fn());
  });
  $("detail-unseen").addEventListener("click", () => {
    const entry = state.detailItem && seenEntry(state.detailItem);
    if (!entry) return;
    dialog.close();
    removeSeenItem(entry);
  });
  $("detail-seen").addEventListener("click", () => {
    if (state.detailItem) openSeenDialog(state.detailItem);
  });
  bindSeenDialog();
  bindImport();
  bindInsights();
  bindStory();
  bindShare();
  bindSelection();
  bindProvidersDialog();
  bindAdminUsers();
  bindTonight();
  bindRate();
  bindNewAvailable({ show: () => { // „Zeigen“ im Hinweis „N Titel neu bei deinen Diensten“
    leaveSearch("list");
    setFilter({ newOnly: true, provider: null });
    window.scrollTo({ top: 0 });
  } });
}

// ---------- Start ----------

/**
 * Gemerkten Login-Token holen (sessionStorage zuerst, sonst nicht abgelaufener localStorage-Eintrag) und löschen
 * (remove false: nur nachsehen).
 */
function takePendingToken(remove = true) {
  let token = null;
  try { token = sessionStorage.getItem(PENDING_KEY); if (remove) sessionStorage.removeItem(PENDING_KEY); } catch { /* egal */ }
  try {
    const raw = localStorage.getItem(PENDING_LOGIN_KEY);
    if (remove) localStorage.removeItem(PENDING_LOGIN_KEY);
    if (!token && raw) {
      const p = JSON.parse(raw);
      if (p && typeof p.token === "string" && p.token && Date.now() - p.at < PENDING_TTL) token = p.token;
    }
  } catch { /* egal */ }
  return token;
}

/**
 * App vom iPhone-Home-Bildschirm: TMDB öffnet sich in einem eigenen Browser-Fenster, die Rückleitung landet nicht
 * hier, und die Seite hinge bei „Weiterleitung zu TMDB …“. Kommt sie wieder nach vorn, mit dem gemerkten Token
 * weitermachen. Noch nicht bestätigt → Hinweis von finishLogin, der Token bleibt für den nächsten Versuch.
 */
async function resumeLogin() {
  if (!redirecting || resuming || document.visibilityState !== "visible") return;
  const token = takePendingToken(false);
  if (!token) {
    redirecting = false;
    state.settings = loadSettings(); // anderer Tab hat die Anmeldung schon abgeschlossen?
    if (state.settings.accessToken && state.settings.sessionId) { startSession(); return; }
    showSetup("Die Anmeldung wurde nicht abgeschlossen. Bitte tippe noch einmal auf „Mit TMDB anmelden“.", "info");
    return;
  }
  resuming = true;
  try {
    if (!(await finishLogin(token))) return;
    redirecting = false;
    takePendingToken();
    startSession();
  } finally {
    resuming = false;
  }
}

/** Mit gespeicherter Anmeldung die App zeigen, sonst die Einrichtung. */
function startSession() {
  const { readToken, accessToken, sessionId, accountId, accountObjectId } = state.settings;
  if (state.settings.legacy) { showSetup("Einmal neu anmelden – TMDB braucht jetzt den Lesezugriffstoken."); return; }
  if (!readToken || !accessToken || !sessionId || accountId == null || !accountObjectId) { showSetup(); return; }
  state.client = createClient({ readToken, accessToken, sessionId });
  showApp();
}

async function init() {
  applyIcons();
  setupTabs();
  bindEvents();
  bindLegal(); // Impressum & Datenschutz: Konto-Menü und Einrichtung, unabhängig von der Anmeldung
  bindOfflineBanner();
  window.addEventListener("pageshow", resumeLogin);
  document.addEventListener("visibilitychange", resumeLogin);
  rememberFriendHash();
  // Link bei geöffneter App eingefügt: nur der Hash ändert sich.
  window.addEventListener("hashchange", () => {
    if (!rememberFriendHash() || $("app").hidden || !state.client) return;
    handlePendingFriend();
  });
  // TMDB leitet ohne verlässliche Parameter zurück: weitermachen nur mit dem hier gemerkten Token.
  // Query nur als Hinweis-Auslöser, nie als Token.
  const q = new URLSearchParams(location.search);
  const hadQuery = q.has("request_token") || q.has("approved") || q.has("denied");
  if (location.search) history.replaceState(null, "", location.pathname);
  const pending = takePendingToken();
  // Eine schon wartende neue Version sofort aktivieren (ein Neuladen) – nicht mitten in der Anmeldung.
  registerServiceWorker({ applyWaiting: !pending && !hadQuery });
  const loggedIn = !!(state.settings.accessToken && state.settings.sessionId);

  if (!pending && hadQuery && !state.settings.legacy && !loggedIn) {
    showSetup("Diese Anmeldung wurde nicht hier gestartet. Bitte melde dich über den Button neu an.");
    return;
  }
  if (pending) {
    if (!state.settings.readToken) { showSetup("Bitte gib zuerst deinen API-Lesezugriffstoken ein."); return; }
    if (!(await finishLogin(pending))) return;
  }
  startSession();
}

init();
