// Statistik-Seite („Rückblick“, Unterseite von Gesehen): Jahr-Wähler, Rückblick-Karten, Diagramme, Top-Listen.
// Besetzung wird beim Öffnen für fehlende Titel nachgeladen (abbrechbar); dabei werden nur die davon abhängigen
// Teile neu gezeichnet. Bei seenChanged/statsChanged wird die ganze Seite gedrosselt neu gezeichnet.
import { summarize, yearsWithData } from "../insights.js";
import { currentRuntimes, seenTotals } from "../stats.js";
import { getRuntimeInfo } from "../runtimeCache.js";
import { getCreditsInfo, putCreditsInfo } from "../creditsCache.js";
import { state, onSeenChanged, onStatsChanged } from "../state.js";
import { $, el, emptyState } from "../ui.js";
import { handleError, pooled, today } from "../actions.js";
import { currentTotals } from "./seen.js";
import { openDetail } from "./detail.js";
import { recap, startTile, actorCard, updateCard, trackBusy } from "./insightsCards.js";
import { columnChart, barList, topList, expandable, fmtTime, num } from "./insightsCharts.js";
import { renderUndated } from "./insightsUndated.js";

// year: undefined = noch nicht gewählt, null = Alle Zeiten. expanded/tables: aufgeklappte Listen bzw. Tabellen.
const ui = { year: undefined, weight: "hours", type: "all", expanded: new Set(), tables: new Set() };
const WORKERS = 3; // höchstens so viele Besetzungs-Anfragen gleichzeitig im gemeinsamen Pool
let open = false;
let run = null; // laufendes Nachladen der Besetzung: {cancelled, done, total}
const failed = new Set(); // Titel, deren Besetzung in dieser Sitzung nicht ladbar war (still übersprungen)
const inflight = new Map(); // key → laufende Besetzungs-Anfrage (auch aus einem abgebrochenen Lauf)
let gen = 0; // erhöht bei jedem Abbruch
let renderTimer = null;
let creditsTimer = null;
let charts = []; // Säulendiagramme mit ResizeObserver

const visible = () => open && !$("seen-view").hidden && !$("insights-view").hidden;
const plural = (n, one, many) => `${num(n)} ${n === 1 ? one : many}`;
const body = () => $("insights-body");
let noteEl = null; // Hinweis „Titel ohne Datum“: unter der Kartenreihe im Body (wird beim Neuzeichnen umgehängt)
const noteBox = () => (noteEl ||= $("insights-note"));
/** Frische Daten für die Story (recap:play): Besetzung und Ladezustand können sich seit dem Zeichnen geändert haben. */
const snapshot = () => ({ s: compute(), year: ui.year, busy: busyState()?.mark });
/** Laufzeit kompakt für schmale Listen: 162 → "2:42 Std.", 45 → "45 Min." */
const clock = (min) => (min < 60 ? `${min} Min.` : `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")} Std.`);

// ---------- Ein- und Ausstieg ----------

export function openInsights() {
  $("seen-main").hidden = true;
  $("insights-view").hidden = false;
  open = true;
  ui.year = undefined;
  failed.clear();
  window.scrollTo({ top: 0 });
  render({ force: true });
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
  inflight.clear(); // neues Konto: nie auf Anfragen des alten Clients warten
}

function cancelCredits() {
  gen++; // wartende Anfragen abgebrochener Läufe starten nicht mehr
  if (run) run.cancelled = true;
  run = null;
  for (const t of [renderTimer, creditsTimer]) clearTimeout(t);
  renderTimer = creditsTimer = null;
}

function clearBody() {
  for (const c of charts) c.disconnect();
  charts = [];
  body().replaceChildren();
}

// ---------- Besetzung nachladen ----------

/** Höchstens WORKERS Besetzungs-Anfragen gleichzeitig, über alle (auch abgebrochene) Läufe hinweg. */
let slotsUsed = 0;
const slotWaiters = [];
async function withSlot(fn) {
  while (slotsUsed >= WORKERS) await new Promise((resolve) => slotWaiters.push(resolve));
  slotsUsed++;
  try {
    return await fn();
  } finally {
    slotsUsed--;
    slotWaiters.shift()?.();
  }
}

/**
 * Eine Anfrage je Titel; ein neuer Lauf nutzt eine noch laufende mit. Liefert false, wenn die Anfrage nicht
 * gestartet wurde, weil ihr Lauf inzwischen abgebrochen ist (dann erneut aufrufen).
 */
function fetchCredits(e) {
  if (!inflight.has(e.key)) {
    const client = state.client;
    const myGen = gen;
    const p = withSlot(async () => {
      if (myGen !== gen) return false;
      putCreditsInfo(e.key, await pooled(() => client.getCredits(e.mediaType, e.id)));
      return true;
    }).finally(() => { if (inflight.get(e.key) === p) inflight.delete(e.key); });
    inflight.set(e.key, p);
  }
  return inflight.get(e.key);
}

/** attempted: Titel des gerade beendeten Laufs – erneut nur, wenn wirklich neue dazugekommen sind. */
async function loadCredits(attempted = null) {
  if (run || !visible() || !state.seenLoaded || !state.client) return;
  const todo = state.seen.filter((e) => !failed.has(e.key) && !getCreditsInfo(e.key));
  if (!todo.length || (attempted && todo.every((e) => attempted.has(e.key)))) return;
  const r = { cancelled: false, done: 0, total: todo.length, attempted: new Set(todo.map((e) => e.key)) };
  run = r;
  announce(`Lade Besetzung für ${plural(todo.length, "Titel", "Titel")} …`);
  renderProgress();
  const queue = [...todo];
  // Wenige Arbeiter nacheinander statt aller Anfragen auf einmal: der gemeinsame Pool bleibt frei für anderes.
  const worker = async () => {
    while (!r.cancelled && queue.length) {
      const e = queue.shift();
      try {
        while (!r.cancelled && (await fetchCredits(e)) === false) { /* alte, nie gestartete Anfrage: neu stellen */ }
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
      scheduleCredits();
    }
  };
  await Promise.all(Array.from({ length: WORKERS }, worker));
  if (run !== r) return;
  run = null;
  renderProgress();
  announce("Besetzung geladen.");
  scheduleCredits(0);
  loadCredits(r.attempted); // Titel, die während des Laufs dazugekommen sind
}

// Seite verlassen (anderer Reiter, Suche): Laden abbrechen; zurück: neu zeichnen und weiterladen.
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

/** Ganze Seite gedrosselt neu zeichnen; wartet, solange die Karten-Leiste berührt oder gescrollt wird. */
function scheduleRender(delay = 600) {
  if (renderTimer && delay) return;
  clearTimeout(renderTimer);
  renderTimer = setTimeout(() => { renderTimer = null; if (visible()) render(); }, delay);
}

/** Nur die besetzungsabhängigen Teile gedrosselt neu zeichnen. */
function scheduleCredits(delay = 600) {
  if (creditsTimer && delay) return;
  clearTimeout(creditsTimer);
  creditsTimer = setTimeout(() => { creditsTimer = null; if (visible()) renderCredits(); }, delay);
}

// ---------- Daten ----------

function compute() {
  const minutesByKey = currentRuntimes(state.seen, state.seenRuntime);
  const info = new Map(state.seen.map((s) => [s.key, state.seenRuntime.get(s.key)?.info ?? getRuntimeInfo(s.key)]));
  const credits = new Map(state.seen.map((s) => [s.key, getCreditsInfo(s.key)]));
  return summarize({ entries: state.seen, minutesByKey, info, credits, year: ui.year, today: today() });
}

/** Zum Titel aus der Statistik den vollständigen Gesehen-Eintrag öffnen (enthält alles für die Detailansicht). */
function openTitle(item) {
  openDetail(state.seen.find((s) => s.key === item.key) || item);
}

/** null, wenn alles geladen ist; sonst der Zustand für Kopfzeile und Stunden-Karte. */
function busyState() {
  if (currentTotals().complete) return null;
  const pending = state.seenLoaded ? seenTotals(state.seen, state.seenRuntime).pending : 1;
  if (pending) return { line: "Laufzeiten werden geladen – wird berechnet …", mark: "wird berechnet …" };
  const line = state.seenCommentsFailed
    ? "Die Gesehen-Details (Staffeln, Sichtungen, Daten) konnten nicht geladen werden – die Zahlen sind unvollständig."
    : "Nicht alle Laufzeiten konnten geladen werden – die Zahlen sind unvollständig.";
  return { line, mark: "unvollständig" };
}

// ---------- Darstellung: Hilfen ----------

/** Fokus über ein Neuzeichnen retten (stabile data-fid). Fehlt ein Gruppen-Element (data-fid-group/-index, z. B. Titel
 * ohne Datum), bekommt ihn dieselbe Stelle der Gruppe, sonst „<Gruppe>-toggle“, zuletzt die Überschrift. */
function keepFocus(fn) {
  const { fid, fidGroup: group, fidIndex } = document.activeElement?.dataset || {};
  fn();
  if (!fid || (document.activeElement?.isConnected && document.activeElement !== document.body)) return;
  const byFid = (f) => document.querySelector(`[data-fid="${CSS.escape(f)}"]`);
  const peers = group ? document.querySelectorAll(`[data-fid-group="${CSS.escape(group)}"]`) : [];
  (byFid(fid) || peers[Math.min(Number(fidIndex) || 0, peers.length - 1)]
    || (group && (byFid(`${group}-toggle`) || $("insights-heading"))))?.focus({ preventScroll: true });
}

const replaceBox = (next) => body().querySelector(`[data-box="${next.dataset.box}"]`)?.replaceWith(next);

const announce = (text) => { $("insights-live").textContent = text; };

function renderProgress() {
  const box = $("insights-progress");
  if (!box) return;
  if (!run || !visible()) { box.hidden = true; box.replaceChildren(); return; }
  box.hidden = false;
  box.replaceChildren(
    el("span", { text: `Lade Besetzung ${num(run.done)} / ${num(run.total)} …` }),
    el("progress", { max: String(run.total), value: String(run.done), "aria-label": "Besetzung laden" }));
}

function yearChips(years) {
  const chip = (value, label) => el("button", {
    type: "button", class: "chip", "aria-pressed": String(ui.year === value), "data-fid": `year-${value}`, text: label,
    onclick: () => { if (ui.year === value) return; ui.year = value; render({ force: true, resetScroll: true }); },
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

function box(id, title, note, ...children) {
  return el("section", { class: "insights-box", "data-box": id },
    el("h3", { class: "insights-box-title", text: title }),
    note ? el("p", { class: "insights-box-note", text: note }) : null,
    ...children);
}

const emptyNote = (text) => el("p", { class: "insights-empty", text });
/** Auf-/Zuklapp-Zustand einer Liste in ui.expanded. */
const fold = (id) => ({ id, expanded: ui.expanded.has(id), onToggle: (o) => (o ? ui.expanded.add(id) : ui.expanded.delete(id)) });

// ---------- Darstellung: Bereiche ----------

function genreBox(s) {
  const list = s.genres[ui.type][ui.weight];
  const byHours = ui.weight === "hours";
  const rows = list.map((g) => ({
    name: g.name, value: g.value,
    display: byHours ? fmtTime(g.value) : plural(g.value, "Titel", "Titel"),
    title: byHours ? `${g.name}: ${Math.round(g.share * 100)} % deiner Stunden` : `${g.name}: in ${Math.round(g.share * 100)} % deiner Titel`,
  }));
  const redraw = () => keepFocus(() => replaceBox(genreBox(compute())));
  return box("genres", "Genres",
    byHours ? "Nach Stunden. Hat ein Titel mehrere Genres, teilt sich seine Zeit auf." : "Anteil der Titel. Ein Titel zählt in jedem seiner Genres.",
    el("div", { class: "insights-toggles" },
      segmented("Gewichtung", [["hours", "Stunden"], ["titles", "Titel"]], ui.weight, (v) => { ui.weight = v; redraw(); }, "w"),
      segmented("Art", [["all", "Alle"], ["movie", "Filme"], ["tv", "Serien"]], ui.type, (v) => { ui.type = v; redraw(); }, "t")),
    rows.length ? barList(rows, { label: "Genres" }) : emptyNote("Genres werden geladen …"));
}

function countryList(countries) {
  const rows = countries.map((c) => ({ name: c.name, flag: c.flag, value: c.minutes, display: fmtTime(c.minutes), title: `${c.name}: ${plural(c.titles, "Titel", "Titel")}` }));
  const list = barList(rows, { label: "Länder" });
  return expandable(list, [...list.children], { ...fold("countries"), limit: 8, noun: "Länder" });
}

const personMeta = (p) => fmtTime(p.minutes);
const personValue = (p) => plural(p.titles, "Titel", "Titel");
const creditsNote = (text) => emptyNote(run ? "Besetzung wird geladen …" : text);

function actorsBox(s) {
  return box("actors", "Schauspieler", "Ab zwei deiner Titel.", s.actors.length
    ? topList(s.actors, { kind: "person", value: personValue, meta: personMeta, ...fold("actors") })
    : creditsNote("Noch niemand in zwei deiner Titel."));
}

function directorsBox(s) {
  return box("directors", "Regie und Serien-Schöpfer", "Ab zwei deiner Titel.", s.directors.length
    ? topList(s.directors, { kind: "person", value: personValue, meta: personMeta, ...fold("directors") })
    : creditsNote("Noch niemand bei zwei deiner Titel."));
}

function monthlyBox(s, year) {
  const perYear = year == null;
  const MONTHS = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
  const chart = columnChart(s.monthly.map((m) => ({ ...m, long: perYear ? m.label : `${MONTHS[Number(m.key.slice(5, 7)) - 1]} ${year}` })),
    { caption: perYear ? "Stunden pro Jahr" : `Stunden pro Monat ${year}`, id: "monthly", open: ui.tables.has("monthly"),
      onToggle: (o) => (o ? ui.tables.add("monthly") : ui.tables.delete("monthly")) });
  charts.push(chart);
  const b = box("monthly", perYear ? "Stunden pro Jahr" : "Stunden pro Monat", perYear ? "Nur Titel mit Datum." : null, chart);
  b.classList.add("insights-wide");
  return b;
}

function sections(s, year) {
  const grid = el("div", { class: "insights-grid" });
  if (s.monthly.length) grid.append(monthlyBox(s, year));
  grid.append(genreBox(s));
  const decades = s.decades.filter((d) => d.minutes > 0 || d.titles > 0);
  grid.append(box("decades", "Jahrzehnte", "Nach Erscheinungsjahr, in Stunden.", decades.length
    ? barList(decades.map((d) => ({ name: d.label, value: d.minutes, display: fmtTime(d.minutes), title: `${d.label}: ${plural(d.titles, "Titel", "Titel")}` })), { label: "Jahrzehnte" })
    : emptyNote("Noch keine Daten.")));
  grid.append(box("countries", "Länder", "Produktionsland, in Stunden.", s.countries.length ? countryList(s.countries) : emptyNote("Länder werden geladen …")));
  grid.append(box("shows", "Meiste Stunden", "Serien", s.topShows.length
    ? topList(s.topShows, { value: (it) => fmtTime(it.minutes), meta: (it) => [it.year, it.episodes ? plural(it.episodes, "Folge", "Folgen") : null].filter(Boolean).join(" · "), onOpen: openTitle, ...fold("shows") })
    : emptyNote("Keine Serien in diesem Zeitraum.")));
  grid.append(box("rewatch", "Rewatches", null, s.rewatchChamps.length
    ? topList(s.rewatchChamps, { value: (it) => `${num(it.count)}×`, meta: (it) => [it.mediaType === "tv" ? "Serie" : "Film", it.year].filter(Boolean).join(", "), onOpen: openTitle, ...fold("rewatch") })
    : emptyNote("Noch nichts mehrmals gesehen.")));
  grid.append(box("longest", "Längste Filme", null, s.longestMovies.length
    ? topList(s.longestMovies, { value: (it) => clock(it.runtime), meta: (it) => String(it.year || ""), onOpen: openTitle, ...fold("longest") })
    : emptyNote("Keine Filme in diesem Zeitraum.")));
  grid.append(actorsBox(s), directorsBox(s));
  return grid;
}

// ---------- Darstellung: Seite ----------

/** Nach jeder geladenen Besetzung (gedrosselt): Schauspieler-Karte, Schauspieler- und Regie-Liste. */
function renderCredits() {
  if (!body().querySelector('[data-box="actors"]')) return;
  const s = compute();
  keepFocus(() => { replaceBox(actorsBox(s)); replaceBox(directorsBox(s)); });
  if (trackBusy()) { scheduleCredits(400); return; } // Karte erst, wenn die Leiste ruht
  keepFocus(() => updateCard(body().querySelector(".recap"), "rust", actorCard(s)));
}

function render({ force = false, resetScroll = false } = {}) {
  if (!open) return;
  if (!force && trackBusy()) { scheduleRender(400); return; } // Leiste nicht unter dem Finger ersetzen
  clearTimeout(creditsTimer);
  creditsTimer = null;
  keepFocus(() => draw(resetScroll));
}

function draw(resetScroll) {
  const oldTrack = body().querySelector(".recap-track");
  const scrollLeft = resetScroll || !oldTrack ? 0 : oldTrack.scrollLeft;
  clearBody();
  const target = body();
  const note = noteBox();
  note.hidden = true;
  renderProgress();

  const empty = (title, text) => { $("insights-years").hidden = true; target.replaceChildren(emptyState(title, text)); };
  if (state.seenFailed) return empty("Gesehen konnte nicht geladen werden", "Prüfe deine Verbindung und versuche es noch einmal.");
  if (!state.seenLoaded) {
    $("insights-years").hidden = true;
    target.replaceChildren(el("div", { class: "skeleton insights-skeleton", "aria-hidden": "true" }));
    return;
  }
  if (!state.seen.length) return empty("Noch nichts gesehen", "Markiere Titel als gesehen, dann entsteht hier dein Rückblick.");

  const day = today();
  const years = yearsWithData(state.seen, day);
  const current = Number(day.slice(0, 4));
  if (ui.year === undefined) ui.year = years.includes(current) ? current : null;
  if (ui.year != null && !years.includes(ui.year)) ui.year = null;
  yearChips(years);

  const s = compute();
  renderUndated(note, state.seen, ui);
  const busy = busyState();
  const busyLine = $("insights-busy");
  busyLine.hidden = !busy;
  if (busy && busyLine.textContent !== busy.line) busyLine.textContent = busy.line; // nur bei Änderung setzen
  target.replaceChildren(...[startTile({ s, year: ui.year, busy: busy?.mark }, snapshot), // Zeitraum steht im Titel der Kachel
    recap(s, { year: ui.year, busy: busy?.mark, onOpen: openTitle, scrollLeft }), note, sections(s, ui.year)].filter(Boolean));
}

export function bindInsights() {
  $("insights-open").addEventListener("click", (e) => { e.stopPropagation(); openInsights(); });
  $("seen-stats").addEventListener("click", (e) => {
    if (e.target.closest("button, a") || String(window.getSelection?.() || "")) return; // markierter Text: kein Öffnen
    openInsights();
  });
  $("insights-back").addEventListener("click", closeInsights);
}
