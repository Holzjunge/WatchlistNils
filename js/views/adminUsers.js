// Nutzer-Übersicht (v15, nur für ADMIN_USER): Konto-Menü „Nutzer“ öffnet einen Dialog mit Gel-Kachel (Konten,
// aktiv, neu) und der Liste der Konten aus dem Cloudflare Worker. Der Admin-Schlüssel liegt nur auf diesem Gerät
// (localStorage). Namen sind fremde Eingaben: nur textContent. Beim Start: Benutzername (einmalig) und Tages-Meldung.
import { USAGE_URL, ADMIN_USER } from "../config.js";
import { reportUsage, usageBase, cleanUsers, sortUsers, summarizeUsers, lastSeenText, formatDay } from "../usage.js";
import { saveSettings, loadSettings } from "../store.js";
import { state } from "../state.js";
import { $, el, toast } from "../ui.js";
import { icon } from "../icons.js";
import { bindMenu, closeMenus } from "./menu.js";

export const ADMIN_KEY_STORE = "watchlist.adminKey";
const TIMEOUT = 10000;
const DEVICE_LABEL = { iphone: "iPhone", android: "Android", computer: "Computer", other: "Unbekanntes Gerät" };

let users = [];
let loadSeq = 0;
let busy = false;

const base = () => usageBase(USAGE_URL);
const isAdmin = () => state.settings.username === ADMIN_USER;

function readKey() {
  try { return localStorage.getItem(ADMIN_KEY_STORE) || ""; } catch { return ""; }
}
function writeKey(key) {
  try {
    if (key) localStorage.setItem(ADMIN_KEY_STORE, key);
    else localStorage.removeItem(ADMIN_KEY_STORE);
  } catch { /* egal: dann gilt der Schlüssel nur bis zum Schließen */ }
}

// ---------- Start: Benutzername und Tages-Meldung ----------

function syncMenuItem() {
  $("account-users").hidden = !isAdmin();
}

/**
 * Nach jeder Anmeldung bzw. jedem Start mit Session: Benutzername kennen (gespeichert seit der Anmeldung; ältere
 * Sessions holen ihn einmal über /account), Menüeintrag zeigen, einmal am Tag melden. Fehler bleiben still.
 */
export async function initUsage() {
  syncMenuItem();
  const client = state.client;
  const account = state.settings.accountId;
  let name = state.settings.username;
  if (name == null && client?.getAccount) {
    try {
      const acc = await client.getAccount();
      if (state.client !== client || state.settings.accountId !== account) return; // inzwischen abgemeldet
      name = typeof acc?.username === "string" ? acc.username : "";
      saveSettings({ username: name });
      state.settings = loadSettings();
      syncMenuItem();
    } catch {
      return; // nächster Start versucht es wieder
    }
  }
  if (name) reportUsage({ id: account, name });
}

/** Abmelden/Kontowechsel: Dialog zu, Eintrag weg. */
export function resetAdmin() {
  loadSeq++;
  users = [];
  if ($("users-dialog").open) $("users-dialog").close();
  syncMenuItem();
}

// ---------- Worker-Anfragen ----------

async function call(path, { method = "GET", key }) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT);
  try {
    return await fetch(`${base()}${path}`, {
      method, mode: "cors", credentials: "omit", cache: "no-store", signal: ctrl.signal,
      headers: { Authorization: `Bearer ${key}` },
    });
  } finally {
    clearTimeout(timer);
  }
}

// ---------- Darstellung ----------

function show(...nodes) {
  $("users-content").replaceChildren(...nodes);
  $("users-more-wrap").hidden = !(base() && readKey());
}

function showNote() {
  show(el("p", { class: "users-note", text: "Noch nicht eingerichtet: siehe Anleitung in docs/nutzer-einrichten.md" }));
}

function showKeyForm(error = "", value = "") {
  const input = el("input", { id: "users-key", type: "password", autocomplete: "off", spellcheck: "false", autocapitalize: "off", required: "" });
  input.value = value;
  const msg = el("p", { id: "users-key-msg", class: error ? "hint error" : "hint", role: error ? "alert" : null, text: error || "Wird nur auf diesem Gerät gespeichert." });
  input.setAttribute("aria-describedby", "users-key-msg");
  const save = el("button", { type: "submit", id: "users-key-save", class: "btn btn-primary", text: "Speichern" });
  const form = el("form", { class: "users-key-form" },
    el("label", { for: "users-key", class: "users-label", text: "Admin-Schlüssel" }), input, msg, el("div", {}, save));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const key = input.value.trim();
    if (!key || save.disabled) { input.focus(); return; }
    save.disabled = true;
    save.textContent = "Wird geprüft …";
    load(key, { fromForm: true });
  });
  show(form);
  input.focus();
}

function showLoading() {
  show(el("p", { class: "hint", text: "Nutzer werden geladen …" }));
}

function showError() {
  const retry = el("button", { type: "button", class: "btn btn-ghost", text: "Nochmal versuchen", onclick: () => load(readKey()) });
  show(el("div", { class: "users-error" }, el("p", { class: "hint error", role: "alert", text: "Die Nutzer konnten nicht geladen werden. Prüfe die Verbindung und versuche es noch einmal." }), el("div", {}, retry)));
}

/** Teile mit „ · “ dazwischen; umbrochen wird nur am Trenner (jeder Teil bleibt zusammen). */
function joined(cls, parts) {
  const p = el("p", { class: cls });
  parts.forEach((t, i) => {
    if (i) p.append(" · ");
    p.append(el("span", { class: "nowrap", text: t }));
  });
  return p;
}

function tile(list) {
  const s = summarizeUsers(list);
  return el("section", { class: "users-tile", "aria-label": "Überblick" },
    el("p", { class: "users-total" },
      el("span", { class: "users-num", text: String(s.total) }),
      el("span", { class: "users-num-label", text: s.total === 1 ? "Konto verbunden" : "Konten verbunden" })),
    joined("users-sub", [`${s.active} in den letzten 7 Tagen aktiv`, `${s.fresh} neu diesen Monat`]));
}

function row(u, i) {
  const own = u.id === String(state.settings.accountId);
  const name = el("p", { class: "users-name" }, el("span", { class: "users-name-text", text: u.name }));
  if (own) name.append(el("span", { class: "users-you", text: " (du)" }));
  const meta = joined("users-meta", [u.first ? `seit ${formatDay(u.first)}` : "", lastSeenText(u.last)].filter(Boolean));
  const more = el("button", { type: "button", class: "icon-btn users-row-more", "aria-label": `Weitere Aktionen zu ${u.name}` }, icon("more"));
  const del = el("button", { type: "button", role: "menuitem", class: "menu-item menu-danger", text: "Eintrag löschen" });
  const menu = el("div", { class: "menu", role: "menu", id: `users-row-menu-${i}`, "aria-label": u.name }, del);
  bindMenu(more, menu);
  del.addEventListener("click", () => removeUser(u));
  return el("li", { class: "users-row", "data-id": u.id },
    el("span", { class: `users-device users-device-${u.device}` }, icon(u.device === "computer" || u.device === "other" ? "laptop" : "phone"),
      el("span", { class: "visually-hidden", text: DEVICE_LABEL[u.device] })),
    el("div", { class: "users-main" }, name, meta),
    el("div", { class: "menu-wrap" }, more, menu));
}

function showUsers() {
  const sorted = sortUsers(users);
  const list = sorted.length
    ? el("ul", { class: "users-list", "aria-label": "Konten, zuletzt aktive zuerst" }, ...sorted.map(row))
    : el("p", { class: "hint", text: "Noch keine Meldungen. Sobald jemand die App öffnet, erscheint das Konto hier." });
  show(tile(sorted), list);
}

// ---------- Ablauf ----------

/** Lädt die Liste mit key. fromForm: Schlüssel erst nach Erfolg speichern. */
async function load(key, { fromForm = false } = {}) {
  if (!key) { showKeyForm(); return; }
  const seq = ++loadSeq;
  if (!fromForm) showLoading(); // aus dem Formular: Knopf zeigt „Wird geprüft …“, der Fokus bleibt
  let res = null;
  try {
    res = await call("/users", { key });
  } catch { /* offline, Zeitüberschreitung */ }
  if (seq !== loadSeq || !$("users-dialog").open) return;
  if (res?.status === 401) {
    if (!fromForm) writeKey("");
    showKeyForm("Schlüssel stimmt nicht");
    return;
  }
  let data = null;
  try { data = res?.ok ? await res.json() : null; } catch { /* kaputte Antwort */ }
  if (seq !== loadSeq) return;
  if (!data || !Array.isArray(data.users)) {
    if (fromForm) showKeyForm("Die Nutzer konnten nicht geladen werden. Prüfe die Verbindung und versuche es noch einmal.", key);
    else showError();
    return;
  }
  if (fromForm) writeKey(key);
  users = cleanUsers(data.users);
  showUsers();
  $("users-live").textContent = `${users.length} ${users.length === 1 ? "Konto" : "Konten"} geladen`;
  if (fromForm) $("users-title").focus();
}

async function removeUser(u) {
  if (busy) return;
  if (!confirm(`Eintrag „${u.name}“ löschen? Öffnet das Konto die App wieder, erscheint es erneut.`)) return;
  const key = readKey();
  busy = true;
  let res = null;
  try {
    res = await call(`/users/${encodeURIComponent(u.id)}`, { method: "DELETE", key });
  } catch { /* offline */ }
  busy = false;
  if (!$("users-dialog").open) return;
  if (res?.status === 401) { writeKey(""); showKeyForm("Schlüssel stimmt nicht"); return; }
  if (!res?.ok) { toast("Der Eintrag konnte nicht gelöscht werden.", "error"); return; }
  users = users.filter((x) => x.id !== u.id);
  showUsers();
  $("users-title").focus();
  toast(`Eintrag „${u.name}“ gelöscht.`);
}

export function openAdminUsers() {
  if (!isAdmin()) return;
  loadSeq++;
  if (!$("users-dialog").open) $("users-dialog").showModal();
  if (!base()) { showNote(); $("users-close").focus(); return; }
  const key = readKey();
  if (!key) { showKeyForm(); return; }
  $("users-title").focus();
  load(key);
}

export function bindAdminUsers() {
  $("account-users").addEventListener("click", openAdminUsers);
  bindMenu($("users-more"), $("users-menu"));
  $("users-refresh").addEventListener("click", () => load(readKey()));
  $("users-forget").addEventListener("click", () => {
    if (!confirm("Admin-Schlüssel von diesem Gerät entfernen? Danach musst du ihn neu eingeben.")) return;
    writeKey("");
    loadSeq++;
    showKeyForm();
    toast("Admin-Schlüssel entfernt.");
  });
  const dialog = $("users-dialog");
  $("users-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (e) => { if (e.target === dialog) dialog.close(); });
  dialog.addEventListener("close", () => { loadSeq++; closeMenus(); });
}
