// Import-Vorschau: eine Zeile je erkanntem Titel mit Sternen, „übernehmen“, anderem Treffer und Aufteilen.
import { normalizeResult } from "../logic.js";
import { pickMatch, splitGroup } from "../importParse.js";
import { coreItem, itemKey, makeEntry, mergeDuplicates, writeDraft } from "../importModel.js";
import { state, seenEntry, onSeenChanged } from "../state.js";
import { el, posterImg, toast } from "../ui.js";
import { pooled, handleError } from "../actions.js";

const PAGE = 50;
const FILTERS = [
  ["all", "Alle"], ["unrated", "Ohne Sterne"], ["unsure", "Unsicher"], ["missing", "Nicht gefunden"], ["seen", "Schon gesehen"],
];
let session = null; // {hash, fmt, profile, entries}
let root = null; // Container der Vorschau
let filter = "all";
let shown = PAGE;
const rows = new Map(); // entry.id → {li, entry}
let saveTimer = null;
let quotaWarned = false;

// ---------- Zustand ----------

const asItem = (r) => ({ mediaType: r.media_type, id: r.id });
const seenOf = (e) => (e.item ? seenEntry(asItem(e.item)) : null);
/** Häkchen „übernehmen“: ausdrücklich gesetzt, sonst an – außer nicht gefunden oder schon gesehen. */
export const included = (e) => !!e.item && (e.include ?? !seenOf(e));

const MATCHERS = {
  all: () => true,
  unrated: (e) => !!e.item && !e.rating,
  unsure: (e) => !!e.item && !e.confident,
  missing: (e) => !e.item,
  seen: (e) => !!seenOf(e),
};

/** Gefundene zuerst (Reihenfolge der Datei), nicht gefundene gesammelt unten. */
function ordered() {
  const list = session.entries.filter(MATCHERS[filter]);
  return [...list.filter((e) => e.item), ...list.filter((e) => !e.item)];
}

export function getSession() { return session; }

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

/** TMDB-Suche über den gemeinsamen Pool. 401 wird geworfen, andere Fehler → {failed: true}. */
export async function searchTitle(name, isCancelled = () => false) {
  try {
    const results = await pooled(() => {
      if (isCancelled()) throw Object.assign(new Error("abgebrochen"), { cancelled: true });
      return state.client.search(name);
    });
    return { results, failed: false };
  } catch (err) {
    if (err?.status === 401 || err?.cancelled) throw err;
    console.warn("Import-Suche", name, err);
    return { results: [], failed: true };
  }
}

// ---------- Platzhalter für Task 3 ----------

/**
 * Speichert die Auswahl (Task 3). selection: [{entryId, item (TMDB-Kerndaten), rating (0 = ohne Sterne → 6),
 * kind, maxSeason, name, seen (schon gesehen, bewusst angehakt)}].
 */
export async function startImport(selection) {
  console.info("startImport", selection.length);
  toast(`${selection.length} Titel ausgewählt. Das Speichern folgt in Kürze.`);
}

/** Für Task 3: gespeicherte Einträge aus Vorschau und Entwurf entfernen. */
export function dropEntries(ids) {
  if (!session) return;
  const drop = new Set(ids);
  session.entries = session.entries.filter((e) => !drop.has(e.id));
  renderList();
  scheduleSave();
}

function selection() {
  return session.entries.filter(included).map((e) => ({
    entryId: e.id, item: e.item, rating: e.rating, kind: e.group.kind, maxSeason: e.group.maxSeason,
    name: e.group.name, seen: !!seenOf(e),
  }));
}

// ---------- Zeile ----------

function srcLine(e) {
  const g = e.group;
  const parts = [`aus Datei: ${g.name}`];
  if (g.maxSeason != null) parts.push(`bis Staffel ${g.maxSeason}`);
  if (g.kind === "tv") parts.push(g.episodes === 1 ? "1 Folge" : `${g.episodes.toLocaleString("de-DE")} Folgen`);
  else if (g.episodes > 1) parts.push(`${g.episodes.toLocaleString("de-DE")} Einträge`);
  return parts.join(" · ");
}

function setStars(box, n) {
  [...box.children].forEach((b, i) => {
    b.classList.toggle("on", i < n);
    b.setAttribute("aria-pressed", String(i + 1 === n));
    b.tabIndex = i + 1 === (n || 1) ? 0 : -1;
  });
}

function starsFor(e) {
  const box = el("div", { class: "stars import-stars", role: "group", "aria-label": `Sterne für ${normalizeResult(e.item).title}` });
  const rate = (n, focus) => {
    e.rating = n === e.rating ? 0 : n; // derselbe Stern noch einmal = leeren
    setStars(box, e.rating);
    if (focus) box.children[(e.rating || n) - 1].focus();
    changed();
  };
  box.append(...Array.from({ length: 10 }, (_, i) =>
    el("button", { type: "button", class: "star", "aria-label": `${i + 1} von 10 Sternen`, text: "★", onclick: () => rate(i + 1) })));
  box.addEventListener("keydown", (ev) => {
    const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[ev.key];
    if (!step) return;
    ev.preventDefault();
    const n = Math.min(10, Math.max(1, (e.rating || 0) + step));
    e.rating = 0; // rate() setzt n (kein Leeren beim Blättern)
    rate(n, true);
  });
  setStars(box, e.rating);
  return box;
}

function rowFor(e) {
  const flags = el("p", { class: "import-flags" });
  const li = el("li", { class: "import-row" });
  if (e.item) {
    const n = normalizeResult(e.item);
    const seen = seenOf(e);
    if (!e.confident) flags.append(el("span", { class: "flag flag-warn", text: "unsicher" }));
    if (seen) flags.append(el("span", { class: "flag", text: seen.userRating ? `schon gesehen ★ ${seen.userRating}` : "schon gesehen" }));
    const box = el("input", { type: "checkbox" });
    box.checked = included(e);
    box.addEventListener("change", () => { e.include = box.checked; li.classList.toggle("off", !box.checked); changed(); });
    li.classList.toggle("off", !box.checked);
    li.append(
      el("div", { class: "import-top" },
        posterImg(n.poster, "import-poster"),
        el("div", { class: "import-text" },
          el("p", { class: "import-title" }, el("span", { text: n.title }),
            n.year ? el("span", { class: "import-year", text: ` ${n.year}` }) : null,
            el("span", { class: "type-badge", text: n.mediaType === "tv" ? "Serie" : "Film" })),
          el("p", { class: "import-src", text: srcLine(e) }),
          flags.childElementCount ? flags : null)),
      starsFor(e),
      el("div", { class: "import-actions" },
        el("label", { class: "check import-check" }, box, "übernehmen"),
        el("button", { type: "button", class: "btn btn-quiet btn-small", "aria-expanded": "false", text: "Anderer Treffer",
          onclick: (ev) => togglePanel(e, li, ev.currentTarget) }),
        e.group.via === "prefix" && e.group.members?.length > 1 ? splitButton(e) : null));
  } else {
    li.classList.add("missing");
    flags.append(el("span", { class: "flag flag-warn", text: e.failed ? "Suche fehlgeschlagen" : "nicht gefunden" }));
    li.append(el("div", { class: "import-top" },
      posterImg(null, "import-poster"),
      el("div", { class: "import-text" },
        el("p", { class: "import-title" }, el("span", { text: e.group.name })),
        el("p", { class: "import-src", text: srcLine(e) }), flags)));
    li.append(panel(e, li));
  }
  rows.set(e.id, { li, entry: e });
  return li;
}

function splitButton(e) {
  const n = e.group.members.length;
  const btn = el("button", { type: "button", class: "btn btn-quiet btn-small", text: `Aufteilen (${n})`,
    title: `In ${n} einzelne Titel aufteilen` });
  btn.addEventListener("click", () => splitEntry(e, btn));
  return btn;
}

// ---------- Anderer Treffer ----------

function matchButton(e, r) {
  const n = normalizeResult(r);
  return el("li", {}, el("button", { type: "button", class: "match-row", onclick: () => choose(e, r) },
    posterImg(n.poster, "match-poster"),
    el("span", { class: "match-text" },
      el("span", { class: "match-title", text: n.title }),
      el("span", { class: "match-stars", text: [n.mediaType === "tv" ? "Serie" : "Film", n.year].filter(Boolean).join(", ") }))));
}

function panel(e, li) {
  const list = el("ul", { class: "match-list" });
  const hint = el("p", { class: "hint", "aria-live": "polite" });
  const input = el("input", { type: "search", "aria-label": "Titel bei TMDB suchen", enterkeyhint: "search" });
  input.value = e.group.name;
  const show = (results) => {
    const own = e.item ? itemKey(e.item) : null;
    const items = results.map(coreItem).filter((r) => r && itemKey(r) !== own).slice(0, 8);
    list.replaceChildren(...items.map((r) => matchButton(e, r)));
    hint.textContent = items.length ? "" : "Keine weiteren Treffer.";
  };
  const run = async (q) => {
    hint.textContent = "Suche läuft …";
    try {
      const { results, failed } = await searchTitle(q);
      if (failed) { hint.textContent = "Die Suche hat nicht geklappt. Versuche es noch einmal."; return; }
      show(results);
    } catch (err) {
      hint.textContent = "";
      handleError(err, "Suche");
    }
  };
  const form = el("form", { class: "import-search" }, input,
    el("button", { type: "submit", class: "btn btn-ghost btn-small", text: "Suchen" }));
  form.addEventListener("submit", (ev) => { ev.preventDefault(); if (input.value.trim()) run(input.value.trim()); });
  const box = el("div", { class: "import-alt" }, list, hint, form);
  if (e.item && e.group.members?.length > 1 && e.group.via !== "prefix") {
    box.append(el("p", { class: "hint", text: `Die Datei fasst hier ${e.group.members.length} Einträge zusammen. Falsch?` }), splitButton(e));
  }
  if (e.item) {
    if (e.alternatives.length) show(e.alternatives);
    else run(e.group.name);
  }
  return box;
}

function togglePanel(e, li, btn) {
  const open = li.querySelector(".import-alt");
  if (open) { open.remove(); btn.setAttribute("aria-expanded", "false"); return; }
  btn.setAttribute("aria-expanded", "true");
  li.append(panel(e, li));
  li.querySelector(".import-alt input").focus();
}

function choose(e, r) {
  const old = e.item;
  e.item = coreItem(r);
  e.confident = true; // vom Nutzer bestätigt
  e.failed = false;
  e.include = null;
  e.alternatives = [old, ...e.alternatives].filter((x) => x && itemKey(x) !== itemKey(e.item)).slice(0, 5);
  const before = session.entries.length;
  session.entries = mergeDuplicates(session.entries);
  if (session.entries.length < before) toast(`Mit dem vorhandenen Eintrag „${normalizeResult(e.item).title}“ zusammengeführt.`);
  renderList();
  changed();
}

async function splitEntry(e, btn) {
  const parts = splitGroup(e.group);
  if (parts.length > 10 && !confirm(`In ${parts.length} einzelne Titel aufteilen? Jeder wird einzeln bei TMDB gesucht.`)) return;
  btn.disabled = true;
  btn.textContent = "Wird aufgeteilt …";
  let made;
  try {
    made = await Promise.all(parts.map(async (p) => {
      const { results, failed } = await searchTitle(p.name);
      return makeEntry(p, pickMatch(results, p), failed);
    }));
  } catch (err) {
    btn.disabled = false;
    btn.textContent = "Aufteilen";
    handleError(err, "Aufteilen");
    return;
  }
  const i = session.entries.indexOf(e);
  if (i < 0) return; // inzwischen verworfen
  for (const m of made) m.rating = e.rating; // gesetzte Sterne gelten für alle Teile
  session.entries.splice(i, 1, ...made);
  session.entries = mergeDuplicates(session.entries);
  renderList();
  changed();
}

// ---------- Liste, Filter, Kopfzeile ----------

function changed() {
  renderBar();
  renderChips();
  scheduleSave();
}

function renderChips() {
  const box = root.querySelector(".import-chips");
  box.replaceChildren(...FILTERS.map(([key, label]) => {
    const n = session.entries.filter(MATCHERS[key]).length;
    return el("button", { type: "button", class: "chip", "aria-pressed": String(filter === key),
      text: `${label} ${n.toLocaleString("de-DE")}`,
      onclick: () => { filter = key; shown = PAGE; renderChips(); renderList(); } });
  }));
}

function renderBar() {
  const sel = session.entries.filter(included);
  const unrated = sel.filter((e) => !e.rating).length;
  const n = sel.length.toLocaleString("de-DE");
  root.querySelector(".import-summary").textContent = unrated
    ? `${n} ausgewählt · davon ${unrated.toLocaleString("de-DE")} ohne Sterne (werden mit 6 gespeichert)`
    : `${n} ausgewählt`;
  const btn = root.querySelector(".import-go");
  btn.textContent = `${n} Titel importieren`;
  btn.disabled = !sel.length;
}

export function renderList() {
  if (!root || !session) return;
  rows.clear();
  const list = ordered();
  const ul = root.querySelector(".import-list");
  ul.replaceChildren(...list.slice(0, shown).map(rowFor));
  if (!list.length) ul.append(el("li", { class: "hint import-empty", text: "Kein Titel passt zu diesem Filter." }));
  const more = root.querySelector(".import-more");
  const rest = list.length - shown;
  more.hidden = rest <= 0;
  more.textContent = `Weitere ${Math.min(PAGE, rest)} anzeigen`;
  renderChips();
  renderBar();
}

function showMore() {
  const list = ordered();
  const ul = root.querySelector(".import-list");
  ul.append(...list.slice(shown, shown + PAGE).map(rowFor));
  shown += PAGE;
  const rest = list.length - shown;
  const more = root.querySelector(".import-more");
  more.hidden = rest <= 0;
  more.textContent = `Weitere ${Math.min(PAGE, rest)} anzeigen`;
}

/** Zeigt die Vorschau für eine Sitzung im Container; onRestart: „Neu beginnen“. */
export function showReview(container, sess, { label, onRestart }) {
  session = sess;
  root = container;
  filter = "all";
  shown = PAGE;
  quotaWarned = false;
  const found = sess.entries.filter((e) => e.item).length;
  container.replaceChildren(
    el("div", { class: "import-review-head" },
      el("p", { class: "import-lead", text: `${label} · ${found.toLocaleString("de-DE")} von ${sess.entries.length.toLocaleString("de-DE")} Titeln gefunden` }),
      el("button", { type: "button", class: "btn btn-quiet btn-small", text: "Neu beginnen", onclick: onRestart })),
    el("p", { class: "hint import-help", text: "Tippe Sterne an. Ohne Sterne werden angehakte Titel mit 6 gespeichert." }),
    el("div", { class: "chips import-chips", role: "group", "aria-label": "Filter" }),
    el("ul", { class: "import-list" }),
    el("button", { type: "button", class: "btn btn-ghost import-more", hidden: "", onclick: showMore }),
    el("div", { class: "import-bar" },
      el("p", { class: "import-summary", role: "status", "aria-live": "polite" }),
      el("button", { type: "button", class: "btn btn-primary import-go", onclick: () => startImport(selection()) })));
  renderList();
  scheduleSave();
}

export function closeReview() {
  if (saveTimer) flushSave();
  session = null;
  root = null;
  rows.clear();
}

// Gesehen lädt später oder ändert sich: Markierungen und Standard-Häkchen neu bewerten.
onSeenChanged(() => {
  if (root && session && !root.closest("[hidden]")) renderList();
});
