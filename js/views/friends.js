// Freunde-Reiter, Bereich unter „Dein Profil“: Freund hinzufügen (Feld oder #freund=-Link), Freundesliste,
// Profile der Freunde laden (fremde Daten: nur textContent, tolerant parsen). Die Vergleichsansicht liegt in compareView.js.
import { parseProfileDescription, parseShareComment, parseFriendInput } from "../share.js";
import { tasteMatch } from "../compare.js";
import { normalizeResult } from "../logic.js";
import { state, hooks, onSeenChanged, onWatchlistChanged, onStatsChanged } from "../state.js";
import { $, el, toast } from "../ui.js";
import { icon } from "../icons.js";
import { handleError, pooled } from "../actions.js";
import { offlineOr, isOfflineError } from "../pwa.js";
import { loadFriends, saveFriends } from "./share.js";
import { renderCompare, formatDate } from "./compareView.js";
import { showView } from "./nav.js";

export const GONE = "Dieses Profil ist nicht mehr freigegeben";
const OWN = "Das ist dein eigenes Profil";
const NOT_PROFILE = "Das ist kein Watchlist-App-Profil";
const INVALID = "Das ist kein gültiger Link und keine gültige Nummer.";
const MAX_NAME = 40;

// Profile der Freunde für diese Sitzung: id → {status: "loading"|"ok"|"gone"|"invalid"|"error", profile, entries, promise}
const cache = new Map();
let cacheAccount = null;
let current = null; // geöffneter Vergleich (listId) oder null = Freundesliste
let friendsError = false;
let addHint = "";
let adding = false;
const removing = new Set(); // ids, deren Entfernen gerade gespeichert wird

const visible = () => !$("friends-view").hidden;
export const friendName = (rec) => String(rec?.profile?.name || "Freund").slice(0, MAX_NAME);

// ---------- Profile laden ----------

function toEntries(list) {
  const out = [];
  for (const it of list.items || []) {
    if (!it || (it.media_type !== "movie" && it.media_type !== "tv") || !Number.isInteger(it.id)) continue;
    const key = `${it.media_type}:${it.id}`;
    const c = parseShareComment(list.comments?.[key]);
    if (!c) continue; // ohne gültigen Kommentar ignorieren
    out.push({ key, rating: c.rating, seasons: c.seasons, count: c.count, onWatchlist: c.onWatchlist, item: normalizeResult(it) });
  }
  return out;
}

function resetCacheIfOtherAccount() {
  if (cacheAccount === state.settings.accountId) return;
  cacheAccount = state.settings.accountId;
  cache.clear();
  current = null;
}

/** Loads a friend's public profile (read token). 401/403/404 → "gone", never handleError (own session stays). */
export function fetchFriend(id, { force = false } = {}) {
  resetCacheIfOtherAccount();
  const old = cache.get(id);
  if (old?.promise) return old.promise;
  if (old && !force && old.status !== "error") return Promise.resolve(old);
  const rec = { status: "loading", profile: old?.profile || null, entries: old?.entries || [] };
  cache.set(id, rec);
  rerender();
  rec.promise = pooled(() => state.client.getListFull(id))
    .then((list) => {
      const profile = parseProfileDescription(list.description);
      if (!profile) { rec.status = "invalid"; return rec; }
      rec.profile = { ...profile, name: profile.name.slice(0, MAX_NAME) };
      rec.entries = toEntries(list);
      rec.status = "ok";
      return rec;
    })
    .catch((err) => {
      if ([401, 403, 404].includes(err?.status)) rec.status = "gone";
      else {
        console.warn("Freund laden", err);
        rec.status = rec.profile ? "ok" : "error"; // ältere Daten bleiben sichtbar
        if (current === id) toast(offlineOr(err, "Das Profil konnte nicht geladen werden."), "error");
      }
      return rec;
    })
    .finally(() => { rec.promise = null; if (cache.get(id) === rec) rerender(); });
  return rec.promise;
}

// ---------- Freundesliste ----------

async function ensureFriends() {
  if (state.friendsLoaded) return true;
  try {
    await loadFriends();
    friendsError = false;
    return true;
  } catch (err) {
    if (err?.status === 401) { handleError(err, "Freunde laden"); return false; }
    console.warn("Freunde laden", err);
    friendsError = true;
    rerender();
    return false;
  }
}

async function addFriendId(id) {
  if (!(await ensureFriends())) throw new Error("Freundesliste nicht geladen");
  // Liste erst in der Warteschlange bilden: schnelle Änderungen hintereinander gehen nicht verloren.
  await saveFriends((cur) => (cur.includes(id) ? cur : [...cur, id]));
}

export async function removeFriend(id) {
  if (removing.has(id)) return;
  const rec = cache.get(id);
  const name = rec?.profile ? friendName(rec) : "Diesen Freund";
  if (!confirm(`${name} aus deinen Freunden entfernen? Seine Daten bleiben unberührt.`)) return;
  removing.add(id);
  rerender();
  try {
    await saveFriends((cur) => cur.filter((f) => f !== id));
  } catch (err) {
    if (err?.status === 401) { handleError(err, "Freund entfernen"); return; }
    console.warn("Freund entfernen", err);
    toast(offlineOr(err, "Der Freund konnte nicht entfernt werden."), "error");
    return;
  } finally {
    removing.delete(id);
    rerender();
  }
  if (current === id) current = null;
  toast(`${name} wurde entfernt.`);
  rerender();
}

const isOwn = (id) => !!state.share.listId && String(state.share.listId) === id;

function openCompare(id) {
  current = id;
  if (!visible()) showView("friends");
  else rerender();
  window.scrollTo({ top: 0 });
}

/** Checks and adds a friend from the input field. */
async function addFromInput() {
  if (adding) return;
  const input = $("friend-input");
  const id = parseFriendInput(input.value);
  const setHint = (text) => { addHint = text; rerender(); };
  if (!id) { setHint(INVALID); return; }
  if (isOwn(id)) { setHint(OWN); return; }
  if (!(await ensureFriends())) { if (friendsError) setHint(offlineOr(null, "Deine Freundesliste konnte nicht geladen werden.")); return; }
  if (state.friends.includes(id)) { input.value = ""; setHint(""); openCompare(id); return; }
  adding = true;
  setHint("Profil wird geprüft …");
  const rec = await fetchFriend(id, { force: true });
  const done = (text) => { adding = false; setHint(text); };
  if (rec.status === "gone") { done("Dieses Profil gibt es nicht oder es ist nicht freigegeben."); return; }
  if (rec.status === "invalid") { done(NOT_PROFILE); return; }
  if (rec.status !== "ok") { done("Das Profil konnte nicht geladen werden. Versuche es noch einmal."); return; }
  try {
    await addFriendId(id);
  } catch (err) {
    adding = false;
    if (err?.status === 401) { handleError(err, "Freund speichern"); return; }
    console.warn("Freund speichern", err);
    setHint(isOfflineError(err) ? offlineOr(err, "Der Freund konnte nicht gespeichert werden.") : "Der Freund konnte nicht gespeichert werden. Versuche es noch einmal.");
    return;
  }
  adding = false;
  input.value = "";
  addHint = "";
  toast(`${friendName(rec)} ist jetzt dein Freund.`);
  openCompare(id);
}

/**
 * #freund=ID: load profile → confirm → save → open comparison.
 * Returns false when the link should be kept for later (friend list or saving failed), else true.
 */
export async function handleFriendLink(id) {
  if (!/^\d+$/.test(String(id || ""))) return true;
  id = String(id);
  showView("friends");
  if (isOwn(id)) { toast(OWN); return true; }
  if (!(await ensureFriends())) { if (friendsError) toast(offlineOr(null, "Deine Freundesliste konnte nicht geladen werden."), "error"); return false; }
  if (state.friends.includes(id)) { openCompare(id); return true; }
  const rec = await fetchFriend(id, { force: true });
  if (rec.status === "gone") { toast("Dieses Profil gibt es nicht oder es ist nicht freigegeben.", "error"); return true; }
  if (rec.status === "invalid") { toast(NOT_PROFILE, "error"); return true; }
  if (rec.status !== "ok") { toast(offlineOr(null, "Das Profil konnte nicht geladen werden."), "error"); return false; }
  if (!confirm(`${friendName(rec)} als Freund hinzufügen?`)) return true;
  try {
    await addFriendId(id);
  } catch (err) {
    if (err?.status === 401) { handleError(err, "Freund speichern"); return false; }
    console.warn("Freund speichern", err);
    toast(offlineOr(err, "Der Freund konnte nicht gespeichert werden."), "error");
    return false;
  }
  toast(`${friendName(rec)} ist jetzt dein Freund.`);
  openCompare(id);
  return true;
}

// ---------- Darstellung ----------

function matchText(rec) {
  if (rec.status !== "ok" || !state.seenLoaded || state.seenFailed) return null;
  const { percent } = tasteMatch(state.seen, rec.entries);
  return percent == null ? null : `${percent} % Match`;
}

function friendRow(id) {
  const rec = cache.get(id);
  if (!rec) fetchFriend(id);
  const status = rec?.status || "loading";
  if (status === "gone" || status === "invalid") {
    return el("li", { class: "friend-row friend-gone" },
      el("div", { class: "friend-main" },
        el("span", { class: "friend-name", text: rec.profile ? friendName(rec) : `Profil ${id}` }),
        el("span", { class: "friend-meta", text: status === "gone" ? GONE : NOT_PROFILE })),
      el("button", { type: "button", class: "btn btn-ghost btn-danger", text: removing.has(id) ? "Wird entfernt …" : "Entfernen",
        disabled: removing.has(id) ? "" : null, onclick: () => removeFriend(id) }));
  }
  const meta = status === "ok"
    ? [rec.profile.at ? `Stand: ${formatDate(rec.profile.at)}` : null, matchText(rec)].filter(Boolean).join(" · ")
    : status === "error" ? "Konnte nicht geladen werden – tippen zum erneuten Laden" : "Profil wird geladen …";
  const btn = el("button", { type: "button", class: "friend-main friend-open" },
    el("span", { class: "friend-name", text: rec?.profile ? friendName(rec) : status === "error" ? `Profil ${id}` : "…" }),
    el("span", { class: "friend-meta", text: meta }));
  btn.addEventListener("click", () => {
    if (status === "error") fetchFriend(id, { force: true });
    else openCompare(id);
  });
  return el("li", { class: "friend-row" }, btn, el("span", { class: "friend-chevron", "aria-hidden": "true" }, icon("chevron-right")));
}

function renderList(area) {
  const form = el("form", { class: "friend-add", id: "friend-form" },
    el("label", { class: "field-label", for: "friend-input", text: "Link oder Nummer" }),
    el("div", { class: "friend-add-row" },
      el("div", { class: "friend-field" }, icon("user", "friend-field-icon"),
        el("input", { id: "friend-input", type: "text", inputmode: "url", autocomplete: "off", autocapitalize: "off", spellcheck: "false",
          placeholder: "z. B. …#freund=8234567" })),
      el("button", { type: "submit", class: "btn btn-primary", id: "friend-add", text: adding ? "Wird geprüft …" : "Hinzufügen" })),
    el("p", { class: addHint && addHint !== "Profil wird geprüft …" ? "hint error" : "hint", id: "friend-hint", role: "status", text: addHint }));
  form.addEventListener("submit", (e) => { e.preventDefault(); addFromInput(); });

  const box = el("section", { class: "friends", "aria-labelledby": "friends-list-title" },
    el("h3", { class: "section-title", id: "friends-list-title", text: "Freunde" }), form);
  if (!state.share.listId && !state.share.checking) {
    box.append(el("p", { class: "hint friends-mutual", text: "Damit Freunde sich auch mit dir vergleichen können, gib oben dein Profil frei und schick ihnen deinen Link." }));
  }
  if (friendsError) {
    box.append(el("div", { class: "notice" }, `${offlineOr(null, "Deine Freundesliste konnte nicht geladen werden.")} `,
      el("button", { type: "button", class: "btn btn-ghost", text: "Erneut laden", onclick: () => { friendsError = false; rerender(); } })));
  } else if (!state.friendsLoaded) {
    box.append(el("p", { class: "hint", text: "Freunde werden geladen …" }));
  } else if (!state.friends.length) {
    box.append(el("p", { class: "hint", id: "friends-empty", text: "Noch keine Freunde. Füge oben den Link oder die Nummer eines Freundes ein." }));
  } else {
    box.append(el("ul", { class: "friend-list", id: "friend-list" }, ...state.friends.map(friendRow)));
  }
  // Eingabe und Fokus beim Neuaufbau behalten
  const old = $("friend-input");
  const keep = old ? { value: old.value, focus: document.activeElement === old } : null;
  area.replaceChildren(box);
  if (keep) { $("friend-input").value = keep.value; if (keep.focus) $("friend-input").focus(); }
}

export function renderFriends() {
  if (!visible() || !state.client) return;
  resetCacheIfOtherAccount();
  const area = $("friends-area");
  if (!state.friendsLoaded && !friendsError) ensureFriends().then((ok) => { if (ok) rerender(); });
  if (current && state.friendsLoaded && !state.friends.includes(current)) current = null;
  if (current) {
    const id = current;
    const rec = cache.get(id);
    if (!rec) fetchFriend(id);
    area.classList.add("comparing");
    $("profile-box").hidden = true;
    renderCompare(area, {
      id,
      rec: cache.get(id),
      name: friendName(cache.get(id)),
      onBack: () => { current = null; rerender(); window.scrollTo({ top: 0 }); },
      onRefresh: () => fetchFriend(id, { force: true }).then(rerender),
      removing: removing.has(id),
      onRemove: () => removeFriend(id),
    });
    return;
  }
  area.classList.remove("comparing");
  $("profile-box").hidden = false;
  renderList(area);
}

let queued = false;
function rerender() {
  if (queued) return;
  queued = true;
  queueMicrotask(() => { queued = false; renderFriends(); });
}

hooks.renderFriends = renderFriends;
onSeenChanged(rerender);
onWatchlistChanged(rerender);
onStatsChanged(rerender);
