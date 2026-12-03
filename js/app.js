import { createClient } from "./tmdb.js";
import { loadSettings, saveSettings, clearSession } from "./store.js";
import { state, hooks, onList } from "./state.js";
import { $ } from "./ui.js";
import { toggleWatchlist } from "./actions.js";
import { showListView, loadWatchlist, setFilter } from "./views/list.js";
import { runSearch } from "./views/search.js";
import { syncDetailToggle } from "./views/detail.js";

const PENDING_KEY = "watchlist.pendingToken";
let searchTimer = null;

function showSetup(message, kind = "error") {
  $("app").hidden = true;
  $("setup").hidden = false;
  if ($("detail").open) $("detail").close();
  $("api-key").value = state.settings.apiKey || "";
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
  showListView();
  loadWatchlist();
}

hooks.showSetup = showSetup;

// ---------- Anmeldung ----------

async function startLogin(apiKey) {
  saveSettings({ apiKey });
  state.settings = loadSettings();
  setLoginBusy(true, "Weiterleitung zu TMDB …");
  const client = createClient({ apiKey });
  try {
    const token = await client.createRequestToken();
    try { sessionStorage.setItem(PENDING_KEY, token); } catch { /* egal */ }
    location.href = client.authUrl(token, location.origin + location.pathname);
  } catch (err) {
    const msg = err?.status === 401
      ? "Dieser API-Schlüssel wird von TMDB nicht akzeptiert. Prüfe, ob du den „API-Schlüssel“ (v3) kopiert hast."
      : "TMDB ist gerade nicht erreichbar. Versuche es gleich noch einmal.";
    showSetup(msg);
  }
}

async function finishLogin(token) {
  showSetup("Anmeldung wird abgeschlossen …", "info");
  setLoginBusy(true, "Anmeldung läuft …");
  const client = createClient({ apiKey: state.settings.apiKey });
  try {
    const sessionId = await client.createSession(token);
    const accountId = await createClient({ apiKey: state.settings.apiKey, sessionId }).getAccountId();
    saveSettings({ sessionId, accountId });
    state.settings = loadSettings();
    return true;
  } catch (err) {
    showSetup(err?.status === 401
      ? "Die Anmeldung ist abgelaufen oder der API-Schlüssel ist ungültig. Bitte versuche es noch einmal."
      : "Die Anmeldung konnte nicht abgeschlossen werden. Bitte versuche es noch einmal.");
    return false;
  }
}

// ---------- Ereignisse ----------

function bindEvents() {
  $("setup-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const key = $("api-key").value.trim();
    if (!key) { $("api-key").focus(); return; }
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
    if (!q) { state.searchSeq++; showListView(); return; }
    if (q.length >= 2) searchTimer = setTimeout(() => runSearch(q), 400);
  });

  const backToList = () => {
    clearTimeout(searchTimer);
    state.searchSeq++;
    $("search-input").value = "";
    showListView();
  };
  $("back-btn").addEventListener("click", backToList);
  $("home-btn").addEventListener("click", backToList);

  $("logout-btn").addEventListener("click", () => {
    clearSession();
    state.settings = loadSettings();
    showSetup("Du bist abgemeldet.", "info");
  });

  for (const b of document.querySelectorAll(".segmented button")) {
    b.addEventListener("click", () => setFilter({ type: b.dataset.type }));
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
    const ok = await toggleWatchlist(item, !removing);
    btn.disabled = false;
    if (ok && removing) dialog.close();
    else syncDetailToggle();
    if (ok) state.searchSyncs.forEach((fn) => fn());
  });
}

// ---------- Start ----------

async function init() {
  bindEvents();
  const params = new URLSearchParams(location.search);
  const token = params.get("request_token");
  const cleanUrl = () => history.replaceState(null, "", location.pathname);

  if (params.get("denied") === "true") {
    cleanUrl();
    try { sessionStorage.removeItem(PENDING_KEY); } catch { /* egal */ }
    showSetup("Du hast die Anmeldung bei TMDB abgelehnt. Ohne Freigabe kann die Seite deine Liste nicht lesen.");
    return;
  }
  if (token && params.get("approved") === "true") {
    cleanUrl();
    let pending = null;
    try { pending = sessionStorage.getItem(PENDING_KEY); sessionStorage.removeItem(PENDING_KEY); } catch { /* egal */ }
    // Nur eine Anmeldung abschließen, die auf diesem Gerät gestartet wurde (Schutz vor untergeschobenen Links).
    if (!pending || pending !== token) {
      showSetup("Diese Anmeldung wurde nicht hier gestartet. Bitte melde dich über den Button neu an.");
      return;
    }
    if (!state.settings.apiKey) { showSetup("Bitte gib zuerst deinen API-Schlüssel ein."); return; }
    if (!(await finishLogin(token))) return;
  }

  const { apiKey, sessionId, accountId } = state.settings;
  if (!apiKey || !sessionId || accountId == null) { showSetup(); return; }
  state.client = createClient({ apiKey, sessionId });
  showApp();
}

init();
