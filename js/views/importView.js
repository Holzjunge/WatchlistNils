// Seh-Verlauf importieren: Datei wählen, Format/Spalten, Profil, Titel erkennen, dann Vorschau (importReview.js).
import { parseCsv, detectFormat, groupEntries, profilesOf, pickMatch, splitGroup, hashText } from "../importParse.js";
import { makeEntry, mergeDuplicates, readDraft, clearDraft, draftSummary } from "../importModel.js";
import { state } from "../state.js";
import { $, el, toast } from "../ui.js";
import { handleError } from "../actions.js";
import { showReview, closeReview, getSession, refreshReview } from "./importReview.js";
import { searchTitle } from "./importRow.js";
import { cancelSave } from "./importSave.js";
import { leaveSelection } from "./selection.js";

const LABELS = { netflix: "Netflix-Verlauf", prime: "Prime-Video-Verlauf", disney: "Disney+-Verlauf", generic: "Unbekanntes Format" };
const fmtLabel = (fmt) => LABELS[fmt?.kind] || "CSV-Datei";
const num = (n) => n.toLocaleString("de-DE");
let run = null; // laufendes Erkennen: {cancelled}

const body = () => $("import-body");
const account = () => state.settings.accountId ?? null;
const myDraft = () => readDraft(account());

// ---------- Ein- und Ausstieg ----------

export function openImport() {
  leaveSelection({ focus: false }); // Import verdeckt das Raster: Auswahl-Modus beenden
  $("seen-main").hidden = true;
  $("import-view").hidden = false;
  window.scrollTo({ top: 0 });
  if (getSession()) { refreshReview(); return; } // Vorschau läuft schon
  if (!run) showStart();
}

function closeImport() {
  $("import-view").hidden = true;
  $("seen-main").hidden = false;
  window.scrollTo({ top: 0 });
}

/** Abmelden oder anderes Konto: laufende Sitzung beenden (der Entwurf bleibt beim alten Konto). */
export function resetImport() {
  if (run) { run.cancelled = true; run = null; }
  cancelSave();
  closeReview();
  if ($("import-view")) closeImport();
  body()?.replaceChildren();
}

function restart() {
  if (!confirm("Diesen Import verwerfen und neu beginnen? Gesetzte Sterne gehen verloren.")) return;
  closeReview();
  clearDraft(account());
  showStart();
}

// ---------- Schritt 1: Datei ----------

const GUIDES = [
  ["Netflix", "netflix.com → Konto → Profil wählen → „Wiedergabeaktivität“ → ganz unten „Alle herunterladen“. Du bekommst NetflixViewingHistory.csv (je Profil). Auch ViewingActivity.csv aus dem vollständigen Netflix-Datenexport funktioniert; dort wählst du das Profil."],
  ["Prime Video", "amazon.de → „Meine Daten anfordern“ → Prime Video. Im ZIP liegt eine CSV-Datei mit dem Seh-Verlauf (…Viewing…History…)."],
  ["Disney+", "Über das Disney-Datenschutzformular eine Datenauskunft anfordern. Darin die CSV-Datei mit dem Seh-Verlauf verwenden (falls als CSV enthalten)."],
];

function showStart(message) {
  const draft = myDraft();
  const parts = [];
  if (message) parts.push(el("p", { class: "notice", role: "alert", text: message }));
  if (draft && draft.entries.length) {
    const { titles, rated } = draftSummary(draft);
    parts.push(el("div", { class: "import-card import-resume" },
      el("p", { class: "import-resume-text", text: `Angefangenen Import fortsetzen (${num(titles)} Titel, ${num(rated)} bewertet)` }),
      el("div", { class: "import-buttons" },
        el("button", { type: "button", class: "btn btn-primary", text: "Fortsetzen", onclick: () => resume(draft) }),
        el("button", { type: "button", class: "btn btn-ghost", text: "Verwerfen", onclick: () => { clearDraft(account()); showStart(); } }))));
  }
  const input = el("input", { type: "file", id: "import-file", accept: ".csv,text/csv,.txt", class: "import-file" });
  input.addEventListener("change", () => { if (input.files?.[0]) readFile(input.files[0]); });
  parts.push(el("div", { class: "import-card" },
    el("h3", { class: "section-title", text: "Datei holen" }),
    el("dl", { class: "import-guides" }, ...GUIDES.flatMap(([name, text]) => [el("dt", { text: name }), el("dd", { text })])),
    el("p", { class: "notice info import-privacy", text: "Die Datei bleibt auf deinem Gerät. An TMDB werden nur die Titel zur Suche geschickt." }),
    el("label", { class: "field-label", for: "import-file", text: "CSV-Datei wählen" }),
    input));
  body().replaceChildren(...parts);
}

function resume(draft) {
  showReview(body(), draft, { label: fmtLabel(draft.fmt), onRestart: restart });
}

async function readFile(file) {
  body().replaceChildren(el("p", { class: "hint", role: "status", text: "Datei wird gelesen …" }));
  let text;
  try {
    text = await file.text();
  } catch {
    showStart("Die Datei konnte nicht gelesen werden.");
    return;
  }
  await new Promise((r) => setTimeout(r)); // Hinweis zeichnen lassen, bevor große Dateien zerlegt werden
  const hash = hashText(text);
  const draft = myDraft();
  const rows = parseCsv(text);
  const parsed = { hash, headers: rows[0] || [], data: rows.slice(1), fmt: detectFormat(rows[0] || []) };
  if (draft && draft.hash === hash) { // dieselbe Datei
    if (parsed.fmt.profileCol != null && profilesOf(parsed.data, parsed.fmt).length > 1) { showSameFile(draft, parsed); return; }
    toast("Diese Datei hast du schon angefangen – es geht dort weiter.");
    resume(draft);
    return;
  }
  if (rows.length < 2) { showStart("In dieser Datei wurden keine Einträge gefunden. Ist es die CSV-Datei mit dem Seh-Verlauf?"); return; }
  if (draft) {
    const { titles, rated } = draftSummary(draft);
    if (rated && !confirm(`Angefangenen Import (${num(titles)} Titel, ${num(rated)} bewertet) verwerfen?`)) { showStart(); return; }
  }
  showFormat(parsed);
}

/** Gleiche Datei mit mehreren Profilen: weitermachen oder für ein anderes Profil neu beginnen. */
function showSameFile(draft, file) {
  const who = draft.profile ? ` (Profil ${draft.profile})` : "";
  body().replaceChildren(el("div", { class: "import-card import-resume" },
    el("p", { class: "import-resume-text", text: `Diese Datei hast du schon angefangen${who}.` }),
    el("div", { class: "import-buttons" },
      el("button", { type: "button", class: "btn btn-primary", text: "Fortsetzen", onclick: () => resume(draft) }),
      el("button", { type: "button", class: "btn btn-ghost", text: "Neu beginnen (anderes Profil)", onclick: () => {
        const { titles, rated } = draftSummary(draft);
        if (rated && !confirm(`Angefangenen Import (${num(titles)} Titel, ${num(rated)} bewertet) verwerfen?`)) return;
        showFormat(file);
      } }))));
}

// ---------- Schritt 2: Format, Spalten, Profil ----------

function colSelect(id, label, headers, value, optional) {
  const sel = el("select", { id });
  if (optional) sel.append(el("option", { value: "", text: "– keine –" }));
  else sel.append(el("option", { value: "", text: "Bitte wählen" }));
  headers.forEach((h, i) => sel.append(el("option", { value: String(i), text: String(h).trim() || `Spalte ${i + 1}` })));
  sel.value = value == null ? "" : String(value);
  return el("div", { class: "import-field" }, el("label", { for: id, text: label }), sel);
}

function previewTable(headers, data) {
  const head = el("tr", {}, ...headers.map((h, i) => el("th", { scope: "col", text: String(h).trim() || `Spalte ${i + 1}` })));
  const lines = data.slice(0, 5).map((row) => el("tr", {}, ...headers.map((_, i) => el("td", { text: row[i] ?? "" }))));
  return el("div", { class: "import-table-wrap", tabindex: "0", role: "region", "aria-label": "Erste Zeilen der Datei" },
    el("table", { class: "import-table" }, el("thead", {}, head), el("tbody", {}, ...lines)));
}

/** prev: beim Abbrechen des Erkennens gewählte Spalten und Profil behalten. */
function showFormat(file, prev = null) {
  let fmt = { ...(prev?.fmt || file.fmt) };
  const needCols = file.fmt.kind === "generic" || file.fmt.titleCol == null
    || (prev && ["titleCol", "seasonCol", "episodeCol"].some((k) => prev.fmt[k] !== file.fmt[k]));
  const profiles = profilesOf(file.data, fmt);
  let profile = prev ? prev.profile : profiles[0] || null;
  const status = el("p", { class: "import-lead" });
  const go = el("button", { type: "button", class: "btn btn-primary", text: "Titel erkennen" });
  const colsHint = el("p", { class: "hint", "aria-live": "polite" });
  const cols = el("div", { class: "import-cols", hidden: needCols ? null : "" });
  const toggle = el("button", { type: "button", class: "btn btn-quiet btn-small", text: "Spalten ändern", hidden: needCols ? "" : null,
    onclick: () => { cols.hidden = false; toggle.hidden = true; cols.querySelector("select").focus(); } });

  const sync = () => {
    status.textContent = `Erkannt: ${fmtLabel(fmt)} · ${num(file.data.length)} ${file.data.length === 1 ? "Eintrag" : "Einträge"}`;
    go.disabled = fmt.titleCol == null;
    colsHint.textContent = fmt.titleCol == null ? "Bitte wähle die Spalte mit dem Titel." : "";
  };
  const pick = (id, key) => {
    const s = cols.querySelector(`#${id}`);
    s.addEventListener("change", () => { fmt = { ...fmt, [key]: s.value === "" ? null : Number(s.value) }; sync(); });
  };
  cols.append(
    el("p", { class: "hint", text: "Welche Spalte enthält was? Die Vorschau zeigt die ersten Zeilen." }),
    el("div", { class: "import-fields" },
      colSelect("import-col-title", "Titel (Pflicht)", file.headers, fmt.titleCol, false),
      colSelect("import-col-season", "Staffel (optional)", file.headers, fmt.seasonCol, true),
      colSelect("import-col-episode", "Folge (optional)", file.headers, fmt.episodeCol, true)),
    colsHint,
    previewTable(file.headers, file.data));
  pick("import-col-title", "titleCol");
  pick("import-col-season", "seasonCol");
  pick("import-col-episode", "episodeCol");

  const parts = [el("div", { class: "import-format" }, status, toggle)];
  if (profiles.length > 1) {
    const sel = el("select", { id: "import-profile" }, ...profiles.map((p) => el("option", { value: p, text: p })),
      el("option", { value: "", text: "Alle Profile" }));
    sel.value = profile ?? "";
    sel.addEventListener("change", () => { profile = sel.value || null; });
    parts.push(el("div", { class: "import-field" },
      el("label", { for: "import-profile", text: "Wessen Verlauf? (Profil)" }), sel));
  }
  parts.push(cols);
  go.addEventListener("click", () => recognize(file, fmt, profile));
  parts.push(el("div", { class: "import-buttons" }, go,
    el("button", { type: "button", class: "btn btn-ghost", text: "Andere Datei", onclick: () => showStart() })));
  body().replaceChildren(el("div", { class: "import-card" }, ...parts));
  sync();
}

// ---------- Schritt 3: Erkennen ----------

async function recognize(file, fmt, profile) {
  const groups = groupEntries(file.data, fmt, { profile });
  if (!groups.length) { showStart("In dieser Datei wurden keine Titel gefunden."); return; }
  const me = { cancelled: false };
  run = me;
  let done = 0;
  let total = groups.length;
  const text = el("p", { class: "import-lead", role: "status" });
  const bar = el("progress", { class: "import-progress", max: String(total), value: "0" });
  const cancel = el("button", { type: "button", class: "btn btn-ghost", text: "Abbrechen",
    onclick: () => { me.cancelled = true; run = null; showFormat(file, { fmt, profile }); } });
  const tick = () => {
    if (me.cancelled) return;
    text.textContent = `Erkenne ${num(done)} / ${num(total)} …`;
    bar.max = total;
    bar.value = done;
  };
  body().replaceChildren(el("div", { class: "import-card" }, text, bar, el("div", { class: "import-buttons" }, cancel)));
  tick();

  const cache = new Map(); // gleiche Namen nur einmal suchen
  const find = (name) => {
    if (!cache.has(name)) cache.set(name, searchTitle(name, () => me.cancelled));
    return cache.get(name);
  };
  const match = async (g) => {
    const { results, failed } = await find(g.name);
    return makeEntry(g, pickMatch(results, g), failed);
  };
  let out;
  try {
    out = await Promise.all(groups.map(async (g) => {
      const { results, failed } = await find(g.name);
      const m = pickMatch(results, g);
      let made;
      // Präfix-Gruppe ohne sicheren Serien-Treffer: wohl doch einzelne Filme („Mission: …“).
      if (g.via === "prefix" && !failed && !m.confident && m.item?.media_type !== "tv" && g.members.length > 1) {
        const parts = splitGroup(g);
        total += parts.length - 1;
        tick();
        made = await Promise.all(parts.map(async (p) => { const e = await match(p); done++; tick(); return e; }));
      } else {
        made = [makeEntry(g, m, failed)];
        done++;
        tick();
      }
      return made;
    }));
  } catch (err) {
    if (me.cancelled || err?.cancelled) return;
    me.cancelled = true;
    run = null;
    showStart();
    handleError(err, "Titel erkennen");
    return;
  }
  if (me.cancelled) return;
  run = null;
  const session = { hash: file.hash, account: account(), fmt, profile, entries: mergeDuplicates(out.flat()) };
  showReview(body(), session, { label: fmtLabel(fmt), onRestart: restart });
}

export function bindImport() {
  $("import-open").addEventListener("click", openImport);
  $("import-back").addEventListener("click", closeImport);
}
