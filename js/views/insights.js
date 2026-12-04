// Statistik-Seite („Rückblick“, Unterseite von Gesehen): Jahr-Wähler, Rückblick-Karten, Diagramme, Top-Listen.
// Besetzung wird beim Öffnen für fehlende Titel nachgeladen (abbrechbar); neu gerechnet bei seenChanged/statsChanged.
import { summarize, yearsWithData } from "../insights.js";
import { currentRuntimes } from "../stats.js";
import { getRuntimeInfo } from "../runtimeCache.js";
import { getCreditsInfo, putCreditsInfo } from "../creditsCache.js";
import { state, onSeenChanged, onStatsChanged } from "../state.js";
import { $, el, emptyState, formatRuntime } from "../ui.js";
import { handleError, pooled, today } from "../actions.js";
import { currentTotals } from "./seen.js";
import { openDetail } from "./detail.js";
import { recap } from "./insightsCards.js";
import { columnChart, barList, topList, fmtTime, num } from "./insightsCharts.js";

const ui = { year: undefined, weight: "hours", type: "all" }; // year: undefined = noch nicht gewählt, null = Alle Zeiten
let open = false;
let run = null; // laufendes Nachladen der Besetzung: {cancelled, done, total}
const failed = new Set(); // Titel, deren Besetzung in dieser Sitzung nicht ladbar war (still übersprungen)
let renderTimer = null;
let charts = []; // Säulendiagramme mit ResizeObserver

const visible = () => open && !$("seen-view").hidden && !$("insights-view").hidden;
const plural = (n, one, many) => `${num(n)} ${n === 1 ? one : many}`;

// ---------- Ein- und Ausstieg ----------

export function openInsights() {
  $("seen-main").hidden = true;
  $("insights-view").hidden = false;
  open = true;
  ui.year = undefined;
  failed.clear();
  window.scrollTo({ top: 0 });
  render();
  loadCredits();
}

function closeInsights() {
  open = false;
  cancelCredits();
  $("insights-view").hidden = true;
  $("seen-main").hidden = false;
  clearBody();
  window.scrollTo({ top: 0 });
}

/** Abmelden oder anderes Konto: Seite schließen, Laden abbrechen. */
export function resetInsights() {
  if (open && $("insights-view")) closeInsights();
  cancelCredits();
}

function cancelCredits() {
  if (run) run.cancelled = true;
  run = null;
  clearTimeout(renderTimer);
  renderTimer = null;
}

function clearBody() {
  for (const c of charts) c.disconnect();
  charts = [];
  $("insights-body").replaceChildren();
}

// ---------- Besetzung nachladen ----------

async function loadCredits() {
  if (run || !visible() || !state.seenLoaded || !state.client) return;
  const todo = state.seen.filter((e) => !failed.has(e.key) && !getCreditsInfo(e.key));
  if (!todo.length) return;
  const r = { cancelled: false, done: 0, total: todo.length };
  run = r;
  renderProgress();
  await Promise.all(todo.map((e) => pooled(async () => {
    if (r.cancelled) return;
    try {
      putCreditsInfo(e.key, await state.client.getCredits(e.mediaType, e.id));
    } catch (err) {
      if (err?.status === 401) {
        if (!r.cancelled) { cancelCredits(); handleError(err, "Besetzung laden"); }
        return;
      }
      failed.add(e.key); // still überspringen
    }
    if (r.cancelled) return;
    r.done++;
    renderProgress();
    scheduleRender();
  })));
  if (run !== r) return;
  run = null;
  renderProgress();
  scheduleRender(0);
}

// Seite verlassen (anderer Reiter, Suche): Laden abbrechen; zurück: weiterladen.
new MutationObserver(() => {
  if (!open) return;
  if ($("seen-view").hidden) { cancelCredits(); renderProgress(); } else { scheduleRender(0); loadCredits(); }
}).observe(document.getElementById("seen-view"), { attributes: true, attributeFilter: ["hidden"] });

function onDataChanged() {
  if (!visible()) return;
  scheduleRender();
  loadCredits();
}
onSeenChanged(onDataChanged);
onStatsChanged(onDataChanged);

/** Gedrosselt neu zeichnen (beim Nachladen höchstens alle 600 ms). */
function scheduleRender(delay = 600) {
  if (renderTimer && delay) return;
  clearTimeout(renderTimer);
  renderTimer = setTimeout(() => { renderTimer = null; if (visible()) render(); }, delay);
}

// ---------- Daten ----------

function compute(year, day) {
  const minutesByKey = currentRuntimes(state.seen, state.seenRuntime);
  const info = new Map(state.seen.map((s) => [s.key, state.seenRuntime.get(s.key)?.info ?? getRuntimeInfo(s.key)]));
  const credits = new Map(state.seen.map((s) => [s.key, getCreditsInfo(s.key)]));
  return summarize({ entries: state.seen, minutesByKey, info, credits, year, today: day });
}

/** Zum Titel aus der Statistik den vollständigen Gesehen-Eintrag öffnen (enthält alles für die Detailansicht). */
function openTitle(item) {
  openDetail(state.seen.find((s) => s.key === item.key) || item);
}

// ---------- Darstellung ----------

function renderProgress() {
  const box = $("insights-progress");
  if (!box) return;
  if (!run || !visible()) { box.hidden = true; box.replaceChildren(); return; }
  box.hidden = false;
  box.replaceChildren(
    el("span", { text: `Lade Besetzung ${num(run.done)} / ${num(run.total)} …` }),
    el("progress", { max: String(run.total), value: String(run.done), "aria-hidden": "true" }));
}

function yearChips(years) {
  const chip = (value, label) => el("button", {
    type: "button", class: "chip", "aria-pressed": String(ui.year === value), "data-fid": `year-${value}`, text: label,
    onclick: () => { if (ui.year === value) return; ui.year = value; render({ resetScroll: true }); },
  });
  $("insights-years").replaceChildren(...years.map((y) => chip(y, String(y))), chip(null, "Alle Zeiten"));
  $("insights-years").hidden = !years.length;
}

function segmented(label, options, current, onPick, fid) {
  return el("div", { class: "segmented segmented-small", role: "group", "aria-label": label },
    ...options.map(([value, text]) => el("button", {
      type: "button", "aria-pressed": String(current === value), "data-fid": `${fid}-${value}`, text,
      onclick: () => { if (current !== value) onPick(value); },
    })));
}

function box(title, note, ...children) {
  return el("section", { class: "insights-box" },
    el("h3", { class: "insights-box-title", text: title }),
    note ? el("p", { class: "insights-box-note", text: note }) : null,
    ...children);
}

const emptyNote = (text) => el("p", { class: "insights-empty", text });

function genreBox(s) {
  const list = s.genres[ui.type][ui.weight];
  const byHours = ui.weight === "hours";
  const rows = list.map((g) => ({
    name: g.name, value: g.value,
    display: byHours ? fmtTime(g.value) : plural(g.value, "Titel", "Titel"),
    title: byHours ? `${g.name}: ${Math.round(g.share * 100)} % deiner Stunden` : `${g.name}: in ${Math.round(g.share * 100)} % deiner Titel`,
  }));
  return box("Genres",
    byHours ? "Nach Stunden. Hat ein Titel mehrere Genres, teilt sich seine Zeit auf." : "Anteil der Titel. Ein Titel zählt in jedem seiner Genres.",
    el("div", { class: "insights-toggles" },
      segmented("Gewichtung", [["hours", "Stunden"], ["titles", "Titel"]], ui.weight, (v) => { ui.weight = v; render(); }, "w"),
      segmented("Art", [["all", "Alle"], ["movie", "Filme"], ["tv", "Serien"]], ui.type, (v) => { ui.type = v; render(); }, "t")),
    rows.length ? barList(rows, { label: "Genres" }) : emptyNote(state.seen.length ? "Genres werden geladen …" : "Keine Genres."));
}

function body(s, { year, complete, scrollLeft }) {
  const parts = [recap(s, { year, complete, onOpen: openTitle, scrollLeft })];
  const grid = el("div", { class: "insights-grid" });
  const perYear = year == null;
  if (s.monthly.length) {
    const chart = columnChart(s.monthly.map((m) => ({ ...m, long: perYear ? m.label : `${monthName(m.key)} ${year}` })),
      { caption: perYear ? "Stunden pro Jahr" : `Stunden pro Monat ${year}` });
    charts.push(chart);
    grid.append(box(perYear ? "Stunden pro Jahr" : "Stunden pro Monat", perYear ? "Nur Titel mit Datum." : null, chart));
    grid.lastChild.classList.add("insights-wide");
  }
  grid.append(genreBox(s));
  const decades = s.decades.filter((d) => d.minutes > 0 || d.titles > 0);
  grid.append(box("Jahrzehnte", "Nach Erscheinungsjahr, in Stunden.", decades.length
    ? barList(decades.map((d) => ({ name: d.label, value: d.minutes, display: fmtTime(d.minutes), title: `${d.label}: ${plural(d.titles, "Titel", "Titel")}` })), { label: "Jahrzehnte" })
    : emptyNote("Noch keine Daten.")));
  grid.append(box("Länder", "Produktionsland, in Stunden.", s.countries.length
    ? countryList(s.countries)
    : emptyNote("Länder werden geladen …")));
  const loading = !!run;
  grid.append(box("Meiste Stunden", "Serien", s.topShows.length
    ? topList(s.topShows, { value: (it) => fmtTime(it.minutes), meta: (it) => [it.year, it.episodes ? plural(it.episodes, "Folge", "Folgen") : null].filter(Boolean).join(" · "), onOpen: openTitle })
    : emptyNote("Keine Serien in diesem Zeitraum.")));
  grid.append(box("Rewatches", null, s.rewatchChamps.length
    ? topList(s.rewatchChamps, { value: (it) => `${num(it.count)}×`, meta: (it) => [it.mediaType === "tv" ? "Serie" : "Film", it.year].filter(Boolean).join(", "), onOpen: openTitle })
    : emptyNote("Noch nichts mehrmals gesehen.")));
  grid.append(box("Längste Filme", null, s.longestMovies.length
    ? topList(s.longestMovies, { value: (it) => formatRuntime(it.runtime), meta: (it) => String(it.year || ""), onOpen: openTitle })
    : emptyNote("Keine Filme in diesem Zeitraum.")));
  const personMeta = (p) => fmtTime(p.minutes);
  const personValue = (p) => plural(p.titles, "Titel", "Titel");
  grid.append(box("Schauspieler", "Ab zwei deiner Titel.", s.actors.length
    ? topList(s.actors, { kind: "person", value: personValue, meta: personMeta })
    : emptyNote(loading ? "Besetzung wird geladen …" : "Noch niemand in zwei deiner Titel.")));
  grid.append(box("Regie und Serien-Schöpfer", "Ab zwei deiner Titel.", s.directors.length
    ? topList(s.directors, { kind: "person", value: personValue, meta: personMeta })
    : emptyNote(loading ? "Besetzung wird geladen …" : "Noch niemand bei zwei deiner Titel.")));
  parts.push(grid);
  return parts;
}

function countryList(countries) {
  const rows = countries.map((c) => ({ name: c.name, flag: c.flag, value: c.minutes, display: fmtTime(c.minutes), title: `${c.name}: ${plural(c.titles, "Titel", "Titel")}` }));
  const LIMIT = 8;
  const list = barList(rows, { label: "Länder" });
  if (rows.length <= LIMIT) return list;
  const items = [...list.children];
  items.forEach((li, i) => { li.hidden = i >= LIMIT; });
  const more = el("button", { type: "button", class: "btn btn-quiet toplist-more", text: `Alle ${rows.length} Länder zeigen` });
  more.addEventListener("click", () => {
    const opening = items[LIMIT].hidden;
    items.forEach((li, i) => { if (i >= LIMIT) li.hidden = !opening; });
    more.textContent = opening ? "Weniger zeigen" : `Alle ${rows.length} Länder zeigen`;
  });
  return el("div", {}, list, more);
}

const MONTHS = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
const monthName = (key) => MONTHS[Number(key.slice(5, 7)) - 1] || key;

function render({ resetScroll = false } = {}) {
  if (!open) return;
  const fid = document.activeElement?.dataset?.fid;
  const oldTrack = document.querySelector("#insights-body .recap-track");
  const scrollLeft = resetScroll || !oldTrack ? 0 : oldTrack.scrollLeft;
  clearBody();
  const target = $("insights-body");
  const note = $("insights-note");
  note.hidden = true;
  renderProgress();

  if (state.seenFailed) {
    $("insights-years").hidden = true;
    target.replaceChildren(emptyState("Gesehen konnte nicht geladen werden", "Prüfe deine Verbindung und versuche es noch einmal."));
    return;
  }
  if (!state.seenLoaded) {
    $("insights-years").hidden = true;
    target.replaceChildren(el("div", { class: "skeleton insights-skeleton", "aria-hidden": "true" }));
    return;
  }
  if (!state.seen.length) {
    $("insights-years").hidden = true;
    target.replaceChildren(emptyState("Noch nichts gesehen", "Markiere Titel als gesehen, dann entsteht hier dein Rückblick."));
    return;
  }

  const day = today();
  const years = yearsWithData(state.seen, day);
  const current = Number(day.slice(0, 4));
  if (ui.year === undefined) ui.year = years.includes(current) ? current : null;
  if (ui.year != null && !years.includes(ui.year)) ui.year = null;
  yearChips(years);
  $("insights-heading").textContent = ui.year != null ? `Dein Jahr ${ui.year}` : "Alle Zeiten";

  const s = compute(ui.year, day);
  const { complete } = currentTotals();
  if (s.undated > 0) {
    note.hidden = false;
    note.textContent = ui.year != null
      ? `${plural(s.undated, "Titel", "Titel")} ohne Datum ${s.undated === 1 ? "zählt" : "zählen"} hier nicht mit – nachtragen über Import oder im Gesehen-Dialog.`
      : `${plural(s.undated, "Titel", "Titel")} ohne Datum – nachtragen über Import oder im Gesehen-Dialog.`;
  }
  $("insights-busy").hidden = complete;
  target.replaceChildren(...body(s, { year: ui.year, complete, scrollLeft }));
  if (fid) document.querySelector(`[data-fid="${CSS.escape(fid)}"]`)?.focus({ preventScroll: true });
}

export function bindInsights() {
  $("insights-open").addEventListener("click", (e) => { e.stopPropagation(); openInsights(); });
  $("seen-stats").addEventListener("click", (e) => { if (!e.target.closest("button, a")) openInsights(); });
  $("insights-back").addEventListener("click", closeInsights);
}
