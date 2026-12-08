// Freunde-Reiter, Bereich „Dein Profil“ (Visitenkarte): Profil freigeben, Link teilen, automatisch abgleichen,
// Freigabe beenden („Jetzt aktualisieren“ und „Freigabe beenden“ im „…“-Menü der Karte).
// Außerdem die Freundesliste (Beschreibung der privaten Details-Liste) für die Freunde-Ansicht.
import {
  buildShareEntries, diffShare, buildProfileDescription, parseProfileDescription, parseFriendsDescription,
} from "../share.js";
import { parseDescriptionObject, mergeDescription } from "../providerPrefs.js";
import { applyProvidersDescription, beginProvidersRead } from "../myProviders.js";
import { state, hooks, keyOf, onSeenChanged, onWatchlistChanged, onStatsChanged } from "../state.js";
import { loadSettings, saveSettings } from "../store.js";
import { $, toast } from "../ui.js";
import { handleError, today, withDetailsList, updateDetailsDescription } from "../actions.js";
import { offlineOr } from "../pwa.js";
import { currentTotals } from "./seen.js";
import { bindMenu, closeMenus } from "./menu.js";

export const PROFILE_LIST_NAME = "Watchlist-App: Profil";
const SYNC_DELAY = 3000;
const SYNC_ERROR = "Profil konnte nicht aktualisiert werden";
const LOADING = "Deine Daten werden noch geladen. Versuche es gleich noch einmal.";

let timer = null;
let running = null; // laufender Abgleich (nie zwei gleichzeitig)
let again = false; // während des Abgleichs geändert → danach erneut
let busy = false; // Freigeben/Beenden läuft
let accountName = null; // TMDB-Benutzername als Vorschlag für den Anzeigenamen
let accountAsked = false;
let nameTouched = false;
let initSeq = 0;

export const shareLink = (listId = state.share.listId) => `${location.origin}${location.pathname}#freund=${listId}`;

// Nur mit vollständig geladenen Daten abgleichen – sonst würden Einträge aus dem Profil gelöscht.
const ready = () => state.loaded && !state.listFailed && state.seenLoaded && !state.seenFailed && !state.seenCommentsFailed;

function setShare(partial) {
  Object.assign(state.share, partial);
  renderProfile();
}

function remember(listId, name) {
  saveSettings({ shareListId: listId, shareName: name });
  state.settings = loadSettings();
  setShare({ listId, name });
}

function forget() {
  clearTimeout(timer);
  again = false;
  saveSettings({ shareListId: null, shareName: null });
  state.settings = loadSettings();
  setShare({ listId: null, name: null, lastSync: null });
}

// ---------- Start ----------

/** Called on app start: takes the remembered profile list or looks it up by name (other device). */
export async function initShare() {
  const seq = ++initSeq;
  clearTimeout(timer);
  again = false;
  accountName = null;
  accountAsked = false;
  nameTouched = false;
  state.friends = [];
  state.friendsLoaded = false;
  friendsPromise = null;
  const { shareListId, shareName } = state.settings;
  Object.assign(state.share, { listId: shareListId, name: shareName, syncing: false, lastSync: null, checking: !shareListId });
  renderProfile();
  if (shareListId) return; // Gesehen/Watchlist melden sich nach dem Laden → Abgleich
  try {
    const id = await state.client.findListByName(state.settings.accountObjectId, PROFILE_LIST_NAME);
    if (seq !== initSeq) return;
    if (id) { remember(id, null); scheduleSync(); }
  } catch (err) {
    if (seq !== initSeq) return;
    if (err?.status === 401) { handleError(err, "Profil prüfen"); return; }
    console.warn("Profil-Liste suchen", err);
  }
  setShare({ checking: false });
}

// ---------- Abgleich ----------

const keyParts = (k) => {
  const i = k.indexOf(":");
  return { media_type: k.slice(0, i), media_id: Number(k.slice(i + 1)) };
};

async function syncNow(listId) {
  const client = state.client;
  const seenDetails = Object.fromEntries(state.seen.map((s) => [s.key, { seasons: s.seasons, count: s.count }]));
  const wanted = buildShareEntries(state.seen, seenDetails, state.items.map((it) => ({ key: keyOf(it) })));
  const list = await client.getListFull(listId, { asUser: true });
  // Einträge ohne Kommentar zählen als vorhanden (sonst schlägt das erneute Hinzufügen fehl).
  const current = {};
  for (const it of list.items) current[`${it.media_type}:${it.id}`] = "";
  Object.assign(current, list.comments);
  const { add, update, remove } = diffShare(current, wanted);
  if (remove.length) await client.removeListItems(listId, remove.map(keyParts));
  if (add.length) await client.addListItems(listId, add.map(keyParts));
  const put = [...add, ...update];
  if (put.length) await client.updateListItems(listId, put.map((k) => ({ ...keyParts(k), comment: wanted.get(k) })));

  const old = parseProfileDescription(list.description);
  const name = old?.name || state.share.name || accountName || "Ich";
  if (old && old.name !== state.share.name && state.share.listId === listId) remember(listId, old.name);
  const { totals, complete } = currentTotals();
  if (!complete && old) return;
  const description = buildProfileDescription({ name, totals, watchCount: state.items.length, today: today() });
  const fresh = parseProfileDescription(description);
  const same = old && Object.keys(fresh).every((k) => fresh[k] === old[k]); // „at“ zählt mit: Stand höchstens 1× pro Tag erneuern
  if (!same) await client.updateListDescription(listId, description);
}

/** Debounced sync after changes (3 s); does nothing while not shared. */
export function scheduleSync(delay = SYNC_DELAY) {
  if (!state.share.listId) return;
  clearTimeout(timer);
  timer = setTimeout(() => runSync(), delay);
}

/** Runs a sync now (never two at once; a change during a sync schedules another one). */
export function runSync({ manual = false } = {}) {
  clearTimeout(timer);
  timer = null;
  if (running) { again = true; return running; }
  const listId = state.share.listId;
  if (!listId || busy || !state.client || !state.settings.accessToken) return Promise.resolve(); // abgemeldet: nichts tun
  if (!ready()) {
    if (manual) toast(LOADING);
    return Promise.resolve();
  }
  setShare({ syncing: true });
  running = (async () => {
    try {
      await syncNow(listId);
      if (state.share.listId === listId) state.share.lastSync = new Date();
    } catch (err) {
      if (state.share.listId !== listId || busy) return; // Freigabe inzwischen beendet bzw. wird gerade beendet
      if (err?.status === 401) { handleError(err, SYNC_ERROR); return; }
      if (err?.status === 404) {
        forget();
        toast("Deine Profil-Liste gibt es bei TMDB nicht mehr. Du kannst dein Profil neu freigeben.", "error");
        return;
      }
      console.warn(SYNC_ERROR, err);
      toast(offlineOr(err, SYNC_ERROR), "error");
    } finally {
      running = null;
      setShare({ syncing: false });
      if (again) { again = false; scheduleSync(); }
    }
  })();
  return running;
}

// ---------- Freigeben, teilen, beenden ----------

async function shareProfile() {
  const input = $("profile-name");
  const name = input.value.trim().slice(0, 40);
  if (!name) { input.focus(); toast("Bitte gib einen Anzeigenamen ein.", "error"); return; }
  if (!$("profile-ok").checked || busy) return;
  if (!ready()) { toast(LOADING); return; }
  busy = true;
  renderProfile();
  try {
    const { totals } = currentTotals();
    const description = buildProfileDescription({ name, totals, watchCount: state.items.length, today: today() });
    // Schon auf einem anderen Gerät freigegeben? Dann dieselbe Liste weiterverwenden.
    let id = await state.client.findListByName(state.settings.accountObjectId, PROFILE_LIST_NAME);
    if (id) await state.client.updateListDescription(id, description, { isPublic: true });
    else id = await state.client.createList({ name: PROFILE_LIST_NAME, isPublic: true, description });
    busy = false;
    remember(id, name);
  } catch (err) {
    busy = false;
    renderProfile();
    if (err?.status === 401) handleError(err, "Profil freigeben");
    else { console.warn("Profil freigeben", err); toast(offlineOr(err, "Profil konnte nicht freigegeben werden."), "error"); }
    return;
  }
  toast("Dein Profil ist freigegeben.");
  await runSync();
}

async function shareLinkClick() {
  const url = shareLink();
  if (navigator.share) {
    try {
      await navigator.share({ title: "Mein Watchlist-Profil", text: "Vergleich dich mit mir:", url });
      return;
    } catch (err) {
      if (err?.name === "AbortError") return;
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    toast("Link kopiert.");
    return;
  } catch { /* kein Zugriff auf die Zwischenablage */ }
  const field = $("profile-link");
  field.value = url;
  field.hidden = false;
  field.focus();
  field.select();
}

async function stopSharing() {
  const listId = state.share.listId;
  if (!listId || busy) return;
  if (!confirm("Freigabe beenden? Deine Profil-Liste wird bei TMDB gelöscht. Freunde sehen dein Profil dann nicht mehr.")) return;
  busy = true;
  clearTimeout(timer);
  renderProfile();
  try {
    await state.client.deleteList(listId);
  } catch (err) {
    if (err?.status !== 404) {
      busy = false;
      renderProfile();
      if (err?.status === 401) handleError(err, "Freigabe beenden");
      else { console.warn("Freigabe beenden", err); toast(offlineOr(err, "Die Freigabe konnte nicht beendet werden."), "error"); }
      return;
    }
  }
  busy = false;
  const refocus = $("profile-box").contains(document.activeElement); // „…“ verschwindet: Fokus auf die Überschrift
  forget();
  if (refocus) { $("profile-title").setAttribute("tabindex", "-1"); $("profile-title").focus(); }
  toast("Die Freigabe ist beendet.");
}

// ---------- Freundesliste (Beschreibung der privaten Details-Liste) ----------

let friendsPromise = null;

/** Loads the friend list ids into state.friends (and „Meine Dienste“ from the same description). Throws on errors. */
export function loadFriends() {
  if (!friendsPromise) {
    const token = beginProvidersRead(); // Antwort für ein anderes Konto / vor einem Speichern wird verworfen
    friendsPromise = withDetailsList((id) => state.client.getListMeta(id))
      .then((meta) => {
        state.friends = parseFriendsDescription(meta.description);
        state.friendsLoaded = true;
        applyProvidersDescription(meta.description, token);
        return state.friends;
      })
      .finally(() => { friendsPromise = null; });
  }
  return friendsPromise;
}

/**
 * Saves the friend list ids; other fields of the description (providers …) stay as they are. Throws on errors.
 * ids may be an updater fn(currentIds) → ids; it runs inside the queue, on the latest saved list.
 */
export async function saveFriends(ids) {
  const clean = await updateDetailsDescription((description) => {
    // Basis ist der aktuelle Stand bei TMDB (ein anderes Gerät kann inzwischen Freunde ergänzt haben).
    const obj = parseDescriptionObject(description);
    const base = obj && Array.isArray(obj.friends) ? parseFriendsDescription(description) : [...state.friends];
    const result = [...new Set((typeof ids === "function" ? ids(base) : ids).map(String))];
    return { description: mergeDescription(description, { friends: result }), result };
  });
  state.friends = clean;
  state.friendsLoaded = true;
  return clean;
}

// ---------- Darstellung ----------

async function askAccountName() {
  accountAsked = true;
  try {
    const acc = await state.client.getAccount();
    accountName = acc.username || acc.name || "";
  } catch (err) {
    console.warn("Benutzername", err);
    accountName = "";
  }
  renderProfile();
}

const clock = (d) => d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });

/** Zweite Zeile der Visitenkarte: „aktualisiert 21:03“ bzw. was gerade läuft. */
function profileStatus(s) {
  if (busy) return "wird beendet …";
  if (s.syncing) return "wird aktualisiert …";
  return s.lastSync ? `aktualisiert ${clock(s.lastSync)}` : "noch nicht aktualisiert";
}

export function renderProfile() {
  const s = state.share;
  const on = !!s.listId;
  $("profile-on").hidden = !on;
  $("profile-more-wrap").hidden = !on;
  $("profile-form").hidden = on || s.checking;
  $("profile-checking").hidden = on || !s.checking;
  if (on) {
    $("profile-shared-name").textContent = s.name || "…";
    $("profile-sync").disabled = s.syncing || busy;
    $("profile-stop").disabled = busy;
    $("profile-last").textContent = `Freigegeben · ${profileStatus(s)}`;
    return;
  }
  if (!$("profile-menu").hidden) closeMenus();
  $("profile-link").hidden = true;
  const input = $("profile-name");
  // Vorschlag nur in ein leeres, unberührtes Feld, das gerade nicht bearbeitet wird (Antwort kommt asynchron).
  if (!nameTouched && !input.value && accountName && document.activeElement !== input) input.value = accountName.slice(0, 40);
  if (!accountAsked && state.client && !$("friends-view").hidden) askAccountName();
  const btn = $("profile-share");
  btn.disabled = busy || !$("profile-ok").checked;
  btn.textContent = busy ? "Wird freigegeben …" : "Profil freigeben";
}

export function bindShare() {
  bindMenu($("profile-more"), $("profile-menu"));
  $("profile-ok").addEventListener("change", renderProfile);
  $("profile-name").addEventListener("input", () => { nameTouched = true; });
  $("profile-form").addEventListener("submit", (e) => { e.preventDefault(); shareProfile(); });
  $("profile-share-link").addEventListener("click", shareLinkClick);
  $("profile-sync").addEventListener("click", () => runSync({ manual: true }));
  $("profile-stop").addEventListener("click", stopSharing);
}

hooks.renderProfile = renderProfile;
onSeenChanged(() => scheduleSync());
onWatchlistChanged(() => scheduleSync());
onStatsChanged(() => scheduleSync());
