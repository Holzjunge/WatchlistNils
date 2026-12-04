import { createClient } from "./tmdb.js";
import { loadSettings, saveSettings, clearSession } from "./store.js";
import { state, hooks, onList } from "./state.js";
import { $ } from "./ui.js";
import { toggleWatchlist } from "./actions.js";
import { loadWatchlist, setFilter } from "./views/list.js";
import { runSearch } from "./views/search.js";
import { syncDetailToggle } from "./views/detail.js";
import { showView } from "./views/nav.js";
import { loadSeen, setSeenFilter } from "./views/seen.js";
import { bindSeenDialog, openSeenDialog } from "./views/seenDialog.js";
import { setSuggestFilter } from "./views/suggest.js";
import { bindShare, initShare } from "./views/share.js";

const PENDING_KEY = "watchlist.pendingToken";
const PENDING_LOGIN_KEY = "watchlist.pendingLogin"; // {token, at}: überlebt Tab-/App-Wechsel
const PENDING_TTL = 15 * 60 * 1000;
let searchTimer = null;

function showSetup(message, kind = "error") {
  $("app").hidden = true;
  $("setup").hidden = false;
  if ($("seen-dialog").open) $("seen-dialog").close();
  if ($("detail").open) $("detail").close();
  $("read-token").value = state.settings.readToken || "";
  const msg = $("setup-message");
  msg.hidden = !message;
  msg.textContent = message || "";
  msg.className = kind === "info" ? "notice info" : "notice";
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
  loadWatchlist();
  loadSeen();
  initShare();
}

hooks.showSetup = showSetup;

// ---------- Anmeldung ----------

async function startLogin(readToken) {
  saveSettings({ readToken, apiKey: null });
  state.settings = loadSettings();
  setLoginBusy(true, "Weiterleitung zu TMDB …");
  const client = createClient({ readToken });
  try {
    const token = await client.createRequestTokenV4(location.origin + location.pathname);
    try { sessionStorage.setItem(PENDING_KEY, token); } catch { /* egal */ }
    try { localStorage.setItem(PENDING_LOGIN_KEY, JSON.stringify({ token, at: Date.now() })); } catch { /* egal */ }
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
    const accountId = await createClient({ readToken, sessionId }).getAccountId();
    saveSettings({ accessToken, accountObjectId, sessionId, accountId, detailsListId: null, shareListId: null, shareName: null });
    state.settings = loadSettings();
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

  $("logout-btn").addEventListener("click", () => {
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
  for (const b of document.querySelectorAll("#suggest-filters button")) {
    b.addEventListener("click", () => setSuggestFilter(b.dataset.type));
  }

  const dialog = $("detail");
  $("detail-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (e) => { if (e.target === dialog) dialog.close(); });
  dialog.addEventListener("close", () => { state.detailItem = null; });
  $("detail-toggle").addEventListener("click", async () => {
    const item = state.detailItem;
    if (!item || !state.loaded) return;
    const btn = $("detail-toggle");
    const removing = onList(item);
    btn.disabled = true;
    await toggleWatchlist(item, !removing);
    btn.disabled = false;
    syncDetailToggle();
    state.searchSyncs.forEach((fn) => fn());
  });
  $("detail-seen").addEventListener("click", () => {
    if (state.detailItem) openSeenDialog(state.detailItem);
  });
  bindSeenDialog();
  bindShare();
}

// ---------- Start ----------

/** Gemerkten Login-Token holen (sessionStorage zuerst, sonst nicht abgelaufener localStorage-Eintrag) und löschen. */
function takePendingToken() {
  let token = null;
  try { token = sessionStorage.getItem(PENDING_KEY); sessionStorage.removeItem(PENDING_KEY); } catch { /* egal */ }
  try {
    const raw = localStorage.getItem(PENDING_LOGIN_KEY);
    localStorage.removeItem(PENDING_LOGIN_KEY);
    if (!token && raw) {
      const p = JSON.parse(raw);
      if (p && typeof p.token === "string" && p.token && Date.now() - p.at < PENDING_TTL) token = p.token;
    }
  } catch { /* egal */ }
  return token;
}

async function init() {
  bindEvents();
  // TMDB leitet ohne verlässliche Parameter zurück: weitermachen nur mit dem hier gemerkten Token.
  // Query nur als Hinweis-Auslöser, nie als Token.
  const q = new URLSearchParams(location.search);
  const hadQuery = q.has("request_token") || q.has("approved") || q.has("denied");
  if (location.search) history.replaceState(null, "", location.pathname);
  const pending = takePendingToken();
  const loggedIn = !!(state.settings.accessToken && state.settings.sessionId);

  if (!pending && hadQuery && !state.settings.legacy && !loggedIn) {
    showSetup("Diese Anmeldung wurde nicht hier gestartet. Bitte melde dich über den Button neu an.");
    return;
  }
  if (pending) {
    if (!state.settings.readToken) { showSetup("Bitte gib zuerst deinen API-Lesezugriffstoken ein."); return; }
    if (!(await finishLogin(pending))) return;
  }

  const { readToken, accessToken, sessionId, accountId, accountObjectId } = state.settings;
  if (state.settings.legacy) { showSetup("Einmal neu anmelden – TMDB braucht jetzt den Lesezugriffstoken."); return; }
  if (!readToken || !accessToken || !sessionId || accountId == null || !accountObjectId) { showSetup(); return; }
  state.client = createClient({ readToken, accessToken, sessionId });
  showApp();
}

init();
