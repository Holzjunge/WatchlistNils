// Import-Vorschau: Liste, Filter, Kopfzeile, Entwurf speichern. Zeilen in importRow.js.
import { itemKey, writeDraft, clearDraft, mergeDuplicates, yieldToConfident, fileDates } from "../importModel.js";
import { state, onSeenChanged, onWatchlistChanged } from "../state.js";
import { el, toast } from "../ui.js";
import { handleError } from "../actions.js";
import { rowFor, togglePanel, restoreQuery, researchFailed, bumpedHint } from "./importRow.js";
import { runImport } from "./importSave.js";

const PAGE = 50;
const FILTERS = [
  ["all", "Alle"], ["unrated", "Ohne Sterne"], ["unsure", "Unsicher"], ["missing", "Nicht gefunden"], ["seen", "Schon gesehen"],
];
let session = null; // {hash, account, fmt, profile, entries}
let root = null; // Container der Vorschau
let label = "";
let filter = "all";
let shown = PAGE;
let saveTimer = null;
let quotaWarned = false;
let seenMap = null; // key → Gesehen-Eintrag (wird bei seenChanged verworfen)
let pinned = new Set(); // gerade bearbeitete Einträge (id): bleiben sichtbar, bis der Filter gewechselt wird

// ---------- Zustand ----------

function seenOf(e) {
  if (!e.item) return null;
  if (!seenMap) seenMap = new Map(state.seen.map((s) => [s.key, s]));
  return seenMap.get(itemKey(e.item)) || null;
}
/** Häkchen „übernehmen“: ausdrücklich gesetzt, sonst an – außer nicht gefunden oder schon gesehen. */
const included = (e) => !!e.item && (e.include ?? !seenOf(e));
/** Erst wenn Gesehen geladen ist, ist „schon gesehen“ verlässlich (sonst würde Task 3 überschreiben). */
const seenReady = () => state.seenLoaded && !state.seenFailed;
/** Watchlist geladen: sonst würden gespeicherte Titel nicht von der Watchlist entfernt. */
const listReady = () => state.loaded && !state.listFailed;
/** Wird mit 6 gespeichert: angehakt, ohne neue Sterne und ohne bisherige Bewertung. */
const unratedSel = (e) => included(e) && !e.rating && !seenOf(e)?.userRating;
/** Schon gesehen ohne Datum, Datei hat eines: Kandidat für „Datum nachtragen“. */
const datable = (e) => !state.seenCommentsFailed && !!e.group.lastDate && !!seenOf(e) && !seenOf(e).from;
/** Wird beim Import nur mit Datum nachgetragen (Schalter an, nicht angehakt). */
const backfills = (e) => session?.backfill !== false && datable(e) && !included(e);

const MATCHERS = {
  all: () => true,
  unrated: unratedSel,
  unsure: (e) => !!e.item && !e.confident,
  missing: (e) => !e.item,
  seen: (e) => !!seenOf(e),
};

/** Gefundene zuerst (Reihenfolge der Datei), nicht gefundene gesammelt unten; gerade bearbeitete passen immer. */
function ordered() {
  const list = session.entries.filter((e) => pinned.has(e.id) || MATCHERS[filter](e));
  return [...list.filter((e) => e.item), ...list.filter((e) => !e.item)];
}

/** Nach einer Auswahl: Zeile id im Filter behalten und die Seite so weit aufklappen, dass sie darauf liegt. */
function reveal(id) {
  pinned.add(id);
  const i = ordered().findIndex((e) => e.id === id);
  if (i >= shown) shown = (Math.floor(i / PAGE) + 1) * PAGE;
}

function setFilter(key) {
  filter = key;
  shown = PAGE;
  pinned = new Set();
  renderList();
}

export function getSession() { return session; }

const ctx = {
  session: () => session, seenOf, included, backfills, changed,
  relist: (keepId) => { if (keepId != null) reveal(keepId); renderList(); scheduleSave(); },
};

// ---------- Entwurf ----------

/** Speichert den Entwurf gedrosselt; ein Speicherfehler wird einmal gemeldet. */
export function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSave, 400);
}
export function flushSave() {
  clearTimeout(saveTimer);
  saveTimer = null;
  if (!session) return;
  if (!writeDraft(session) && !quotaWarned) {
    quotaWarned = true;
    toast("Der Browser-Speicher ist voll: Der Entwurf kann nicht gesichert werden. Schließe den Import ab, bevor du neu lädst.", "error");
  }
}
window.addEventListener("pagehide", () => { if (saveTimer) flushSave(); });
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden" && saveTimer) flushSave(); });

// ---------- Schnittstelle für Task 3 ----------

/**
 * Speichert die Auswahl (importSave.js). selection: [{entryId, mediaType (= item.media_type, maßgeblich), item (TMDB-Kerndaten),
 * rating (0 = ohne Sterne → 6), kind (Gruppe, nur Info), maxSeason, name, seen (schon gesehen, bewusst angehakt),
 * from/to (Datum aus der Datei)}]. opts.dates: [{item, from, to}] nur Datum nachtragen.
 */
export function startImport(sel, opts) {
  if (!root || !session) return;
  flushSave();
  const api = {
    root, lock, finish: finishImport, retry: retryImport, active: () => !!session,
    drop: (ids) => { dropEntries(ids); if (session) flushSave(); }, // sofort sichern: nach einem Absturz nicht doppelt senden
  };
  return runImport(sel, api, opts);
}

/** „Erneut versuchen“: nur diese Einträge, mit ihrem aktuellen Stand (Häkchen, Sterne). */
export function retryImport(ids) {
  if (!session) return;
  const sel = selection().filter((s) => ids.has(s.entryId));
  if (!sel.length) { toast("Keiner dieser Titel ist noch ausgewählt."); return; }
  return startImport(sel, { ask: false });
}

/** Während des Speicherns ist die Vorschau gesperrt (nur die Fortschrittskarte bleibt bedienbar). */
function lock(on) {
  if (!root) return;
  for (const c of root.children) if (!c.classList.contains("import-run")) c.inert = on;
}

/** Gespeicherte Einträge aus Vorschau und Entwurf entfernen. Sind alle weg, ist der Import beendet. */
export function dropEntries(ids) {
  if (!session) return 0;
  const drop = new Set(ids);
  session.entries = session.entries.filter((e) => !drop.has(e.id));
  if (!session.entries.length) { finishImport(); return 0; }
  renderList();
  scheduleSave();
  return session.entries.length;
}

/** Import abgeschlossen: Vorschau schließen und Entwurf löschen. */
export function finishImport() {
  clearTimeout(saveTimer);
  saveTimer = null;
  const account = session?.account ?? state.settings.accountId ?? null;
  closeReview();
  clearDraft(account);
}

function selection() {
  return session.entries.filter(included).map((e) => ({
    entryId: e.id, mediaType: e.item.media_type, item: e.item, rating: e.rating, kind: e.group.kind,
    maxSeason: e.group.maxSeason, name: e.group.name, seen: !!seenOf(e), oldRating: seenOf(e)?.userRating || 0,
    ...fileDates(e.group, e.item.media_type),
  }));
}

/** „Datum nachtragen“: nie für einen Titel, der auch ausgewählt ist (der bekommt sein Datum über record). */
function dateSelection(sel) {
  const chosen = new Set(sel.map((s) => itemKey(s.item)));
  return session.entries.filter((e) => backfills(e) && !chosen.has(itemKey(e.item)))
    .map((e) => ({ item: e.item, ...fileDates(e.group, e.item.media_type) }));
}

// ---------- Liste, Filter, Kopfzeile ----------

function changed() {
  renderHead();
  scheduleSave();
}

/** Chips, Kopfzeile und Leiste in einem Durchlauf. */
function renderHead() {
  if (!root || !session) return;
  const counts = { all: 0, unrated: 0, unsure: 0, missing: 0, seen: 0 };
  let sel = 0;
  let dates = 0;
  let datables = 0;
  let failedSearches = 0;
  for (const e of session.entries) {
    counts.all++;
    if (e.failed) failedSearches++;
    if (!e.item) { counts.missing++; continue; }
    if (!e.confident) counts.unsure++;
    if (seenOf(e)) counts.seen++;
    if (included(e)) { sel++; if (unratedSel(e)) counts.unrated++; }
    if (datable(e)) { datables++; if (backfills(e)) dates++; }
  }
  const backfill = root.querySelector(".import-backfill");
  backfill.hidden = !datables;
  backfill.querySelector("input").checked = session.backfill !== false;
  const research = root.querySelector(".import-research");
  if (!research.disabled) research.hidden = !failedSearches;
  const de = (n) => n.toLocaleString("de-DE");
  root.querySelector(".import-lead").textContent =
    `${label} · ${de(counts.all - counts.missing)} von ${de(counts.all)} Titeln gefunden`;
  root.querySelector(".import-chips").replaceChildren(...FILTERS.map(([key, text]) =>
    el("button", { type: "button", class: "chip", "aria-pressed": String(filter === key), text: `${text} ${de(counts[key])}`,
      onclick: () => setFilter(key) })));

  const long = root.querySelector(".import-summary .long");
  const short = root.querySelector(".import-summary .short");
  const btn = root.querySelector(".import-go");
  if (!seenReady()) {
    long.textContent = short.textContent = state.seenFailed
      ? "Gesehen konnte nicht geladen werden – Importieren erst danach."
      : "Gesehen wird noch geladen …";
    btn.disabled = true;
  } else if (!listReady()) {
    long.textContent = short.textContent = state.listFailed
      ? "Watchlist konnte nicht geladen werden – Importieren erst danach."
      : "Watchlist wird noch geladen …";
    btn.disabled = true;
  } else {
    long.textContent = counts.unrated
      ? `${de(sel)} ausgewählt · davon ${de(counts.unrated)} ohne Sterne (werden mit 6 gespeichert)`
      : `${de(sel)} ausgewählt`;
    short.textContent = counts.unrated ? `${de(sel)} · ${de(counts.unrated)} ohne ★` : `${de(sel)} ausgewählt`;
    btn.disabled = !sel && !dates;
  }
  const extra = dates ? ` · ${dates === 1 ? "1 Datum" : `${de(dates)} Daten`}` : "";
  btn.setAttribute("aria-label", `${de(sel)} Titel importieren${dates ? `, bei ${de(dates)} das Datum nachtragen` : ""}`);
  btn.querySelector(".long").textContent = `${de(sel)} Titel importieren${extra}`;
  btn.querySelector(".short").textContent = `Importieren (${de(sel)})${extra}`;
}

function setMore(rest) {
  const more = root.querySelector(".import-more");
  more.hidden = rest <= 0;
  more.textContent = `Weitere ${Math.min(PAGE, rest)} anzeigen`;
}

export function renderList() {
  if (!root || !session) return;
  const list = ordered();
  const ul = root.querySelector(".import-list");
  ul.replaceChildren(...list.slice(0, shown).map((e) => rowFor(e, ctx)));
  if (!list.length) ul.append(el("li", { class: "hint import-empty", text: "Kein Titel passt zu diesem Filter." }));
  setMore(list.length - shown);
  renderHead();
}

function showMore() {
  const list = ordered();
  root.querySelector(".import-list").append(...list.slice(shown, shown + PAGE).map((e) => rowFor(e, ctx)));
  shown += PAGE;
  setMore(list.length - shown);
}

/** Neu aufbauen und dabei offene Panels (mit Suchtext) und den Fokus behalten. */
function rerenderKeepingState() {
  const ul = root.querySelector(".import-list");
  const panels = new Map();
  for (const li of ul.querySelectorAll(".import-row")) {
    const input = li.querySelector(".import-alt input");
    if (input) panels.set(li.dataset.id, input.value);
  }
  const active = document.activeElement;
  const focusLi = active && ul.contains(active) ? active.closest(".import-row") : null;
  const controls = (li) => [...li.querySelectorAll("button, input")];
  const inSearch = !!active?.matches?.(".import-alt input");
  const focusIdx = focusLi && !inSearch ? controls(focusLi).indexOf(active) : -1;
  renderList();
  for (const li of ul.querySelectorAll(".import-row")) {
    const id = li.dataset.id;
    if (!panels.has(id)) continue;
    if (li.classList.contains("missing")) restoreQuery(li, panels.get(id));
    else {
      const e = session.entries.find((x) => String(x.id) === id);
      if (e) togglePanel(e, li, ctx, panels.get(id));
    }
  }
  if (focusLi) {
    const li = ul.querySelector(`.import-row[data-id="${focusLi.dataset.id}"]`);
    const target = inSearch ? li?.querySelector(".import-alt input") : li && controls(li)[focusIdx];
    (target || li?.querySelector("button, input"))?.focus();
  }
}

/** Zeigt die Vorschau für eine Sitzung im Container; onRestart: „Neu beginnen“. */
export function showReview(container, sess, opts) {
  session = sess;
  root = container;
  label = opts.label;
  filter = "all";
  shown = PAGE;
  pinned = new Set();
  quotaWarned = false;
  seenMap = null;
  const twin = () => [el("span", { class: "long" }), el("span", { class: "short", "aria-hidden": "true" })];
  container.replaceChildren(
    el("div", { class: "import-review-head" },
      el("p", { class: "import-lead" }),
      el("div", { class: "import-head-buttons" },
        el("button", { type: "button", class: "btn btn-quiet btn-small import-research", hidden: "", text: "Fehlgeschlagene Suchen wiederholen",
          onclick: (ev) => researchAll(ev.currentTarget) }),
        el("button", { type: "button", class: "btn btn-quiet btn-small", text: "Neu beginnen", onclick: opts.onRestart }))),
    el("p", { class: "hint import-help", text: "Tippe Sterne an. Ohne Sterne werden angehakte Titel mit 6 gespeichert." }),
    el("label", { class: "check import-backfill", hidden: "" },
      el("input", { type: "checkbox", onchange: (ev) => { session.backfill = ev.currentTarget.checked; rerenderKeepingState(); scheduleSave(); } }),
      "Bei schon gesehenen Titeln das Datum nachtragen"),
    el("div", { class: "chips import-chips", role: "group", "aria-label": "Filter" }),
    el("ul", { class: "import-list" }),
    el("button", { type: "button", class: "btn btn-ghost import-more", hidden: "", onclick: showMore }),
    el("div", { class: "import-bar" },
      el("p", { class: "import-summary", role: "status", "aria-live": "polite" }, ...twin()),
      el("button", { type: "button", class: "btn btn-primary import-go", onclick: () => { const sel = selection(); startImport(sel, { dates: dateSelection(sel) }); } }, ...twin())));
  renderList();
  scheduleSave();
}

/** Vorschau verlassen (z. B. Neu beginnen, Abmelden). Ein ausstehender Entwurf wird vorher gespeichert. */
export function closeReview() {
  if (saveTimer) flushSave();
  session = null;
  root = null;
}

/** Beim Öffnen der Import-Ansicht: Gesehen-Stand neu bewerten. */
export function refreshReview() {
  seenMap = null;
  if (root && session) rerenderKeepingState();
}

/** „Fehlgeschlagene Suchen wiederholen“: alle Einträge mit fehlgeschlagener Suche erneut suchen. */
async function researchAll(btn) {
  const sess = session;
  btn.disabled = true;
  btn.textContent = "Suche läuft …";
  try {
    const found = await researchFailed(sess.entries.filter((e) => e.failed));
    if (session !== sess) return;
    toast(found ? `${found.toLocaleString("de-DE")} Titel gefunden.` : "Keine weiteren Titel gefunden.");
  } catch (err) {
    handleError(err, "Suche");
  } finally {
    btn.disabled = false;
    btn.textContent = "Fehlgeschlagene Suchen wiederholen";
    if (session === sess && root) {
      const bumped = yieldToConfident(session.entries); // eine manuelle Wahl wird nicht still verschluckt
      session.entries = mergeDuplicates(session.entries);
      renderList();
      scheduleSave();
      if (bumped.length) toast(bumpedHint(bumped));
    }
  }
}

onWatchlistChanged(() => renderHead());

// Gesehen lädt später oder ändert sich: Markierungen und Standard-Häkchen neu bewerten.
onSeenChanged(() => {
  seenMap = null;
  if (root && session && !root.closest("[hidden]")) rerenderKeepingState();
});
