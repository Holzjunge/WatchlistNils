// Gesehen-Seite: Laden der bewerteten Titel, Laufzeiten/Statistik und Raster.
import { normalizeResult } from "../logic.js";
import {
  parseSeenComment, seasonMinutes, seasonNumbersToCount, episodeFallback, seenTotals, formatHours, formatDays,
} from "../stats.js";
import { state, hooks, keyOf } from "../state.js";
import { getRuntimeInfo, putRuntimeInfo } from "../runtimeCache.js";
import { $, el, posterImg, skeletonCards, emptyState, toast, syncChildren } from "../ui.js";
import { handleError, fetchDetails, pooled, today, withDetailsList } from "../actions.js";
import { loadSeenData } from "../seenLoad.js";
import { openDetail, syncDetailToggle } from "./detail.js";
import { metaText } from "./cards.js";
import { splitBar } from "./tiles.js";
import { icon } from "../icons.js";
import { decorateSelection, leaveSelection } from "./selection.js";
import { sortedFor, sortNeedsRuntime } from "./sort.js";

const SEASON_CACHE_KEY = "watchlist.seasonCache";
const SEASON_TTL = 30 * 24 * 60 * 60 * 1000;
const cards = new Map(); // key → Kachel der Gesehen-Seite
let loadSeq = 0;

// ---------- Laden ----------

export function seenFromRated(r, comments) {
  const n = normalizeResult(r);
  const key = keyOf(n);
  const { seasons, count, from, to, confirmed = false } = parseSeenComment(comments[key]);
  const tv = n.mediaType === "tv";
  return { ...n, key, userRating: r.rating ?? null, seasons: tv ? seasons : null, count, from, to: tv ? to : null, confirmed };
}

export async function loadSeen() {
  const seq = ++loadSeq;
  state.seen = [];
  state.seenLoaded = false;
  state.seenFailed = false;
  state.seenComments = {};
  state.seenCommentsFailed = false;
  cards.clear();
  renderSeen();
  // Bewertungen und (bei bekannter Liste) Kommentare gleichzeitig; ohne Listen-ID erst nach den Bewertungen,
  // damit ohne gesehene Titel keine Liste angelegt wird.
  const listId = state.settings.detailsListId;
  let data;
  try {
    data = await loadSeenData({
      getRated: () => state.client.getRated(state.settings.accountId),
      prefetchComments: listId ? () => state.client.getListComments(listId) : null,
      getComments: () => withDetailsList((id) => state.client.getListComments(id)),
    });
  } catch (err) {
    if (seq !== loadSeq) return;
    state.seenFailed = true;
    renderSeen();
    syncDetailToggle();
    hooks.seenChanged();
    handleError(err, "Gesehen laden");
    return;
  }
  const { rated, comments, commentsError } = data;
  const loadFailed = !!commentsError;
  if (commentsError) {
    if (seq !== loadSeq) return;
    // 401 nur auf der Details-Liste: Gegenprobe in handleError; die Bewertungen trotzdem zeigen (wie bei anderen Fehlern).
    if (commentsError.status === 401) handleError(commentsError, "Gesehen-Details laden");
    else {
      console.warn("Gesehen-Details", commentsError);
      toast("Staffeln und Anzahl der Sichtungen konnten nicht geladen werden.", "error");
    }
  }
  if (seq !== loadSeq) return;
  state.seenComments = comments;
  state.seenCommentsFailed = loadFailed;
  state.seen = rated.map((r) => seenFromRated(r, comments));
  state.seenLoaded = true;
  renderSeen();
  syncDetailToggle();
  hooks.seenChanged();
  loadRuntimes(state.seen);
}

// ---------- Laufzeiten ----------

let seasonCache = null; // einmal aus localStorage gelesen (sonst JSON.parse je Staffel und Start)
function readSeasonCache() {
  if (!seasonCache) {
    try { seasonCache = JSON.parse(localStorage.getItem(SEASON_CACHE_KEY)) || {}; } catch { seasonCache = {}; }
  }
  return seasonCache;
}

function writeSeasonCache(key, value) {
  try {
    const cache = readSeasonCache();
    const now = Date.now();
    for (const [k, v] of Object.entries(cache)) if (!(now - v.at < SEASON_TTL)) delete cache[k];
    cache[key] = value;
    localStorage.setItem(SEASON_CACHE_KEY, JSON.stringify(cache));
  } catch { /* Speicher voll oder gesperrt: dann eben ohne Cache */ }
}

async function seasonSum(show, n, day) {
  const key = `${show.id}:${n}`;
  const hit = readSeasonCache()[key];
  if (hit && Date.now() - hit.at < SEASON_TTL) return hit;
  const season = await pooled(() => state.client.getSeason(show.id, n));
  const sum = seasonMinutes(season, day, episodeFallback(show));
  // Laufende Staffeln (noch nicht alle Folgen ausgestrahlt) nicht festschreiben.
  const complete = (season?.episodes || []).length > 0 && season.episodes.every((ep) => ep.air_date && ep.air_date <= day);
  const value = { minutes: sum.minutes, episodes: sum.episodes, at: Date.now() };
  if (complete) writeSeasonCache(key, value);
  return value;
}

/** Kurzdaten für die Laufzeit: aus dem Cache, sonst einmal die Details laden. */
async function runtimeInfo(entry) {
  const hit = getRuntimeInfo(entry.key);
  if (hit) return hit;
  return putRuntimeInfo(entry.key, entry.mediaType, await pooled(() => fetchDetails(entry)));
}

async function computeRuntime(entry) {
  const d = await runtimeInfo(entry);
  // Für die Statistik-Seite: Genres, Länder, Serien-Schöpfer (ändert die Summen nicht).
  const info = { genres: d.genres || [], countries: d.countries || [], created_by: d.created_by || [] };
  if (entry.mediaType === "movie") {
    return { minutes: d.runtime > 0 ? d.runtime : 0, episodes: 0, noRuntime: !(d.runtime > 0), forSeasons: null, info };
  }
  const day = today();
  const show = { ...d, id: entry.id };
  const sums = await Promise.all(seasonNumbersToCount(show, entry.seasons, day).map((n) => seasonSum(show, n, day)));
  return {
    minutes: sums.reduce((a, s) => a + s.minutes, 0),
    episodes: sums.reduce((a, s) => a + s.episodes, 0),
    totalSeasons: d.number_of_seasons || null,
    forSeasons: entry.seasons,
    noRuntime: false,
    info,
  };
}

export async function loadRuntimes(entries) {
  const seq = loadSeq;
  let authFailed = false;
  await Promise.all(entries.map(async (entry) => {
    const cached = state.seenRuntime.get(entry.key);
    if (cached && !cached.failed && cached.forSeasons === entry.seasons) return;
    try {
      if (authFailed) return;
      const rt = await computeRuntime(entry);
      state.seenRuntime.set(entry.key, rt);
    } catch (err) {
      if (err?.status === 401) {
        if (!authFailed) { authFailed = true; handleError(err, "Laufzeiten laden"); }
        return;
      }
      console.warn("Laufzeit", entry.key, err);
      state.seenRuntime.set(entry.key, { failed: true });
    }
    if (seq !== loadSeq) return;
    updateSeenCard(entry);
    scheduleStats();
  }));
  if (seq === loadSeq && !authFailed) hooks.statsChanged();
}

// ---------- Darstellung ----------

const plural = (n, one, many) => `${n.toLocaleString("de-DE")} ${n === 1 ? one : many}`;

let statsQueued = false;
function scheduleStats() {
  if (statsQueued) return;
  statsQueued = true;
  requestAnimationFrame(() => {
    statsQueued = false;
    // Laufzeit-Sortierung: nachgeladene Laufzeiten ordnen das Raster neu (Kacheln werden wiederverwendet).
    if (sortNeedsRuntime("seen") && !$("seen-view").hidden) renderSeen();
    else renderStats();
  });
}

/** Gesehen-Statistik wie auf der Gesehen-Seite: Summen plus Ladezustand der Laufzeiten. */
function computeStats() {
  return seenTotals(state.seen, state.seenRuntime);
}

/** Totals for the shared profile; complete = seen loaded and every runtime loaded without error. */
export function currentTotals() {
  const { t, pending, failedRuntimes } = computeStats();
  const complete = state.seenLoaded && !state.seenFailed && !state.seenCommentsFailed && pending === 0 && failedRuntimes === 0;
  return { totals: t, complete };
}

function renderStats() {
  const box = $("seen-stats");
  if (!state.seenLoaded || !state.seen.length) { box.hidden = true; return; }
  box.hidden = false;
  const { t, pending, noRuntime, failedRuntimes } = computeStats();
  // Gel-Kachel: groß die Stunden, darunter „geschaut · ≈ 0,7 Tage“, Balken Filme/Serien mit Legende, Fakten
  $("seen-hours").textContent = formatHours(t.minutes);
  $("seen-days").textContent = `geschaut · ${formatDays(t.minutes)}`;
  $("seen-counts").textContent = [plural(t.movies, "Film", "Filme"), plural(t.shows, "Serie", "Serien"), plural(t.episodes, "Folge", "Folgen")].join(" · ");
  splitBar($("seen-bar"), t.movieMinutes, t.showMinutes);
  $("seen-split-movie").textContent = `${formatHours(t.movieMinutes)} Filme`;
  $("seen-split-tv").textContent = `${formatHours(t.showMinutes)} Serien`;
  $("seen-split-movie").hidden = !(t.movieMinutes > 0);
  $("seen-split-tv").hidden = !(t.showMinutes > 0);
  $("seen-rewatch").hidden = !(t.rewatchMinutes > 0);
  $("seen-rewatch").replaceChildren(icon("refresh"), `${formatHours(t.rewatchMinutes)} Rewatches`); // davon, in der Legende
  const notes = [];
  if (pending) notes.push(`Laufzeiten werden geladen … (noch ${pending})`);
  if (noRuntime) notes.push(`${plural(noRuntime, "Film", "Filme")} ohne Laufzeit`);
  if (!pending && failedRuntimes) notes.push(`${plural(failedRuntimes, "Titel", "Titel")} nicht geladen`);
  $("seen-note").textContent = notes.join(" · ");
  $("seen-note").hidden = !notes.length;
  box.setAttribute("aria-busy", String(pending > 0));
}

function seenMeta(entry) {
  const parts = [metaText(entry)];
  if (entry.mediaType === "tv" && entry.seasons != null) {
    const total = state.seenRuntime.get(entry.key)?.totalSeasons ?? state.details.get(entry.key)?.number_of_seasons;
    if (!total) parts.push(`bis Staffel ${entry.seasons}`);
    else if (entry.seasons < total) parts.push(`${entry.seasons} von ${total} Staffeln`);
  }
  return parts.join(" · ");
}

function seenCard(entry) {
  const poster = el("button", { type: "button", class: "card-poster", "aria-label": `Details zu ${entry.title}` },
    posterImg(entry.poster));
  if (entry.userRating != null) {
    poster.append(el("span", { class: "rating", "aria-label": `Deine Bewertung: ${entry.userRating} von 10`,
      text: `★ ${entry.userRating.toLocaleString("de-DE")}` }));
  }
  if (entry.count > 1) poster.append(el("span", { class: "badge-count", "aria-label": `${entry.count}-mal gesehen`, text: `${entry.count}×` }));
  poster.addEventListener("click", () => openDetail(entry));
  const card = el("article", { class: "card", "data-key": entry.key }, poster,
    el("h3", { class: "card-title", text: entry.title }),
    el("p", { class: "card-meta", text: seenMeta(entry) }));
  cards.set(entry.key, { card, entry });
  return card;
}

function updateSeenCard(entry) {
  const c = cards.get(entry.key);
  if (c && c.entry === entry) c.card.querySelector(".card-meta").textContent = seenMeta(entry);
}

export function renderSeen() {
  renderSeenGrid();
  $("seen-select").hidden = !$("seen-grid").querySelector(".card[data-key]"); // nichts Auswählbares (leer/Filter)
  decorateSelection("seen");
}

function renderSeenGrid() {
  for (const b of document.querySelectorAll("#seen-filters button")) {
    b.setAttribute("aria-pressed", String(b.dataset.type === state.seenFilter));
  }
  const grid = $("seen-grid");
  const n = state.seen.length;
  $("seen-count").textContent = state.seenLoaded ? plural(n, "Titel", "Titel") : "";
  $("seen-filters").hidden = !state.seenLoaded || n === 0;
  $("seen-sort-field").hidden = !state.seenLoaded || n === 0;
  renderStats();
  if (state.seenFailed) {
    grid.replaceChildren(emptyState("Gesehen konnte nicht geladen werden", "Prüfe deine Verbindung und versuche es noch einmal.",
      el("button", { type: "button", class: "btn btn-ghost", text: "Erneut laden", onclick: loadSeen })));
    return;
  }
  if (!state.seenLoaded) { grid.replaceChildren(...skeletonCards(6)); return; }
  if (!n) {
    grid.replaceChildren(emptyState("Noch nichts gesehen",
      "Öffne einen Titel und tippe auf „Gesehen“. Hier siehst du dann, wie viele Stunden du schon geschaut hast."));
    return;
  }
  const shown = state.seen.filter((s) => state.seenFilter === "all" || s.mediaType === state.seenFilter);
  if (!shown.length) {
    grid.replaceChildren(emptyState("Nichts gefunden", "Kein gesehener Titel passt zu diesem Filter.",
      el("button", { type: "button", class: "btn btn-ghost", text: "Alle zeigen", onclick: () => setSeenFilter("all") })));
    return;
  }
  // Anzeige-Reihenfolge = Filter, dann Sortierung; state.seen bleibt in Grundreihenfolge (Rückgängig-Anker).
  syncChildren(grid, sortedFor("seen", shown).map((s) => {
    const c = cards.get(s.key);
    return c && c.entry === s ? c.card : seenCard(s);
  }));
}

export function setSeenFilter(type) {
  if (type !== state.seenFilter) leaveSelection({ focus: false });
  state.seenFilter = type;
  renderSeen();
}

/** After a save/remove: refresh page, stats and the affected runtime. */
export function seenUpdated(entry) {
  if (entry) cards.delete(entry.key);
  if (!$("seen-view").hidden) renderSeen();
  if (entry) loadRuntimes([entry]);
  hooks.seenChanged();
}

/** After an import: many new/replaced entries at once, one seenChanged. */
export function seenAddedMany(entries) {
  for (const e of entries) cards.delete(e.key);
  if (!$("seen-view").hidden) renderSeen();
  syncDetailToggle();
  if (entries.length) loadRuntimes(entries);
  hooks.seenChanged();
}

hooks.renderSeen = renderSeen;
