// Vorschläge-Seite, Bereich „Neu entdecken“: „Für dich“ (Empfehlungen zu gezogenen Seeds, bewertet nach
// Geschmacksprofil, js/taste.js) mit „Mehr laden“ und „Neu & beliebt für dich“ (Discover und Trend).
// „Kein Interesse“ blendet einen Titel aus (Rückgängig im Hinweis), „…“: Genres ausblenden (js/views/genreDialog.js).
// Der Umschalter zu „Nochmal schauen“ und dessen Reihen stehen in js/views/rewatch.js.
import { applyFilters } from "../logic.js";
import { TASTE, tasteProfile, scoreCandidates, isNew } from "../taste.js";
import { buildSections } from "../suggest.js";
import { state, hooks, keyOf, onList, isSeen, onSeenChanged, onWatchlistChanged, onSuggestPrefsChanged } from "../state.js";
import { $, el, skeletonCards, emptyState, toast } from "../ui.js";
import { handleError } from "../actions.js";
import { providerSlot, addCard, syncAddCard, loadProviders } from "./cards.js";
import { loadWatchlist } from "./list.js";
import { loadSeen } from "./seen.js";
import { addDislike, removeDislike, dislikeList, dislikedKeys, hiddenGenres } from "../mySuggestPrefs.js";
import { fetchSuggestions, fetchMoreSuggestions, infoOf } from "./suggestLoad.js";
import { suggestMode, syncSuggestMode, bindSuggestMode, renderRewatch } from "./rewatch.js";

let data = null; // aus suggestLoad.js: {account, cands, seeds, known, hasSeen, names, genreNames, allGenres, …}
let scored = []; // bewertete Kandidaten (beste zuerst)
let stale = false; // Watchlist/Gesehen haben sich seit dem Laden geändert → beim nächsten Öffnen neu laden
let loading = false;
let failed = false; // alles fehlgeschlagen
let loadSeq = 0;
let filter = "all";
let shownCount = TASTE.FOR_YOU_PAGE; // „Für dich“: so viele Titel sichtbar
let moreBusy = false;
const cards = new Map(); // key → {card, item}
const kept = new Set(); // hier hinzugefügt: bleiben mit Häkchen stehen, bis die Vorschläge neu laden
const providerWanted = new Set(); // Anbieter schon angefragt

const visible = () => !$("suggest-view").hidden && !$("suggest-discover").hidden; // „Nochmal schauen“: nichts laden
const known = (it) => onList(it) || isSeen(it);
const sourcesReady = () => state.loaded && state.seenLoaded;
const reduceMotion = () => !!globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

// ---------- Laden und Bewerten ----------

async function loadSuggestions() {
  const seq = ++loadSeq;
  loading = true;
  failed = false;
  stale = false;
  render();
  const res = await fetchSuggestions();
  if (seq !== loadSeq) return;
  loading = false;
  if (res.authErr) {
    data = null;
    stale = true;
    handleError(res.authErr, "Vorschläge laden");
    return;
  }
  if (res.allFailed) {
    console.warn("Vorschläge: keine Anfrage erfolgreich");
    data = null;
    failed = true;
    render();
    return;
  }
  data = res.data;
  shownCount = TASTE.FOR_YOU_PAGE;
  cards.clear();
  kept.clear();
  providerWanted.clear();
  rank();
  render();
}

/** Profil und Reihenfolge mit den aktuellen Einstellungen („Kein Interesse“, Genres) – ohne neue Anfragen. */
function rank() {
  if (!data) { scored = []; return; }
  const hidden = hiddenGenres();
  const profile = tasteProfile({
    seen: state.seen, info: infoOf, names: data.names, allGenres: data.allGenres, dislikes: dislikeList(), hidden,
  });
  scored = scoreCandidates(data.cands, { profile, known: data.known, dislikes: dislikedKeys(), hiddenGenres: hidden, now: data.now });
}

async function loadMore() {
  if (moreBusy || !data) return;
  moreBusy = true;
  render();
  const seq = loadSeq;
  const res = await fetchMoreSuggestions(data);
  if (seq !== loadSeq) return;
  moreBusy = false;
  if (res.authErr) { handleError(res.authErr, "Vorschläge laden"); return; }
  if (res.added) rank();
  render();
  announce(res.added ? "Weitere Vorschläge geladen." : "Keine weiteren Vorschläge gefunden.");
}

function announce(text) {
  $("suggest-live").textContent = "";
  setTimeout(() => { $("suggest-live").textContent = text; }, 50);
}

// ---------- „Kein Interesse“ ----------

/** Fokus nach dem Ausblenden: „Kein Interesse“ der nächsten Karte, sonst der vorherigen, sonst die Überschrift. */
function focusAfter(card) {
  const grid = card.parentElement;
  const all = grid ? [...grid.children] : [];
  const i = all.indexOf(card);
  const next = [all[i + 1], all[i - 1]].filter(Boolean).map((c) => c.dataset.key);
  return () => {
    for (const k of next) {
      const c = grid?.querySelector(`.card[data-key="${CSS.escape(k)}"]`);
      if (c) { c.querySelector(".dislike-btn")?.focus(); return; }
    }
    grid?.querySelector(".dislike-btn")?.focus() || focusHeading();
  };
}

function focusHeading() {
  const h = $("suggest-foryou-title");
  if (!h.hasAttribute("tabindex")) h.setAttribute("tabindex", "-1");
  h.focus();
}

function dislike(item, card) {
  if (card.classList.contains("is-leaving")) return;
  const hadFocus = card.contains(document.activeElement);
  const refocus = focusAfter(card);
  card.classList.add("is-leaving");
  card.inert = true;
  const sid = state.settings.sessionId;
  setTimeout(() => {
    if (state.settings.sessionId !== sid) return;
    const saved = addDislike(item); // löst suggestPrefsChanged aus: neu bewerten und zeichnen
    if (hadFocus) refocus();
    const key = keyOf(item);
    toast(`„${item.title}“ ausgeblendet`, "info", {
      ms: 6000,
      returnFocus: () => $("suggest-foryou-grid").querySelector(".dislike-btn"),
      action: { label: "Rückgängig", onClick: () => undoDislike(key, sid) },
    });
    saved.then((res) => { if (!res.synced && res.error?.status === 401) handleError(res.error, "Kein Interesse speichern"); });
  }, reduceMotion() ? 0 : 200);
}

function undoDislike(key, sid) {
  if (state.settings.sessionId !== sid) return;
  removeDislike(key).then((res) => { if (!res.synced && res.error?.status === 401) handleError(res.error, "Rückgängig"); });
  const c = cards.get(key);
  if (c?.card.isConnected) c.card.querySelector(".card-poster")?.focus();
}

// ---------- Darstellung ----------

function reasonLine(item, fresh) {
  const seed = item.because ? data.seeds.get(item.because) : null;
  const genre = item.favGenre != null ? data.genreNames.get(item.favGenre) : null;
  const p = (...parts) => el("p", { class: "card-reason" }, ...parts);
  if (fresh && genre) return p("Neu · passt zu deinem Lieblingsgenre ", el("em", { text: genre }));
  if (seed) {
    return seed.origin === "seen"
      ? p("Weil du ", el("em", { text: seed.title }), " mochtest")
      : p("Weil ", el("em", { text: seed.title }), " auf deiner Liste steht");
  }
  if (genre) return p(isNew(item, data.now) ? "Neu · passt zu deinem Lieblingsgenre " : "Passt zu deinem Lieblingsgenre ", el("em", { text: genre }));
  return fresh ? p("Neu · gerade beliebt") : null;
}

function suggestCard(item, fresh) {
  const card = addCard(item, reasonLine(item, fresh), kept, { onDislike: dislike });
  cards.set(keyOf(item), { card, item, fresh });
  return card;
}

function fillGrid(grid, items, fresh) {
  const next = items.map((it) => {
    const c = cards.get(keyOf(it));
    if (c && c.item === it && c.fresh === fresh && !c.card.classList.contains("is-leaving")) { syncAddCard(c.card); return c.card; }
    return suggestCard(it, fresh);
  });
  const current = [...grid.children];
  if (current.length !== next.length || next.some((c, i) => c !== current[i])) grid.replaceChildren(...next);
  const missing = items.filter((it) => !it.providers && !providerWanted.has(keyOf(it)));
  for (const it of missing) providerWanted.add(keyOf(it));
  if (missing.length) loadProviders(missing, updateProviders);
}

function updateProviders(item) {
  const c = cards.get(keyOf(item));
  if (c && c.item === item) c.card.querySelector(".card-providers").replaceWith(providerSlot(item));
}

function retryButton(onclick) {
  return el("button", { type: "button", class: "btn btn-ghost", text: "Erneut laden", onclick });
}

function showOnly(nodes) {
  $("suggest-grid").replaceChildren(...nodes);
  $("suggest-grid").hidden = false;
  $("suggest-sections").hidden = true;
  $("suggest-hint").hidden = true;
  $("suggest-filters").hidden = true;
}

function syncMenu() {
  const n = hiddenGenres().length;
  $("suggest-more").classList.toggle("is-active", n > 0);
  $("suggest-more").setAttribute("aria-label", n ? `Weitere Aktionen, ${n === 1 ? "1 Genre" : `${n} Genres`} ausgeblendet` : "Weitere Aktionen");
  $("suggest-genres").textContent = n ? `Genres ausblenden (${n}) …` : "Genres ausblenden …";
  $("suggest-reset").disabled = !dislikedKeys().size;
}

/** Abschnitte nach Filter; Bekanntes fällt weg, hier Hinzugefügtes bleibt (mit Häkchen). */
function sections() {
  const shown = (it) => !known(it) || (kept.has(keyOf(it)) && !isSeen(it));
  return buildSections(applyFilters(scored.filter(shown), { type: filter }), { now: data.now });
}

function render() {
  if (!visible()) return;
  syncMenu();
  for (const b of document.querySelectorAll("#suggest-filters button")) {
    b.setAttribute("aria-pressed", String(b.dataset.type === filter));
  }
  if (!state.loaded && state.listFailed) {
    showOnly([emptyState("Vorschläge brauchen deine Liste", "Deine Watchlist konnte nicht geladen werden.", retryButton(() => { loadWatchlist(); render(); }))]);
    return;
  }
  if (state.seenFailed) {
    showOnly([emptyState("Vorschläge brauchen deine gesehenen Titel", "Gesehen konnte nicht geladen werden.", retryButton(() => { loadSeen(); render(); }))]);
    return;
  }
  if (failed) {
    showOnly([emptyState("Vorschläge konnten nicht geladen werden", "Prüfe deine Verbindung und versuche es noch einmal.", retryButton(loadSuggestions))]);
    return;
  }
  if (!data || !sourcesReady()) { showOnly(skeletonCards(6)); return; }

  $("suggest-grid").hidden = true;
  $("suggest-sections").hidden = false;
  $("suggest-filters").hidden = false;
  $("suggest-hint").hidden = data.hasSeen;
  const { fresh, forYou } = sections();

  const forYouBox = $("suggest-foryou-grid");
  $("suggest-foryou").hidden = !data.hasSeen;
  const page = forYou.slice(0, shownCount);
  if (data.hasSeen) {
    if (data.seedCount && data.seedsFailed === data.seedCount) {
      forYouBox.replaceChildren(emptyState("Nicht geladen", "Die persönlichen Vorschläge konnten nicht geladen werden.", retryButton(loadSuggestions)));
    } else if (!page.length) {
      forYouBox.replaceChildren(emptyState("Gerade nichts Passendes",
        scored.length ? "Kein Vorschlag passt zu diesem Filter." : "Bewerte Titel mit 7 Sternen oder mehr, dann findet sich hier mehr."));
    } else fillGrid(forYouBox, page, false);
  }
  const more = $("suggest-load-more");
  const canMore = forYou.length > shownCount || data.canFetchMore();
  more.hidden = !data.hasSeen || !page.length || (!canMore && !moreBusy);
  more.disabled = moreBusy;
  more.setAttribute("aria-busy", String(moreBusy));
  more.textContent = moreBusy ? "Lädt …" : "Mehr laden";

  const freshBox = $("suggest-fresh-grid");
  if (data.freshFailed) {
    freshBox.replaceChildren(emptyState("Nicht geladen", "Die neuen und beliebten Titel konnten nicht geladen werden.", retryButton(loadSuggestions)));
  } else if (!fresh.length) {
    freshBox.replaceChildren(emptyState("Gerade nichts Neues", "Alles Neue kennst du schon oder es passt nicht zum Filter."));
  } else fillGrid(freshBox, fresh, true);
}

function onMoreClick() {
  if (!data || moreBusy) return;
  shownCount += TASTE.FOR_YOU_PAGE;
  const { forYou } = sections();
  if (forYou.length < shownCount && data.canFetchMore()) { loadMore(); return; }
  render();
  announce("Weitere Vorschläge angezeigt.");
}

/** Called when the tab is shown. Loads on first open or after changes. */
export function renderSuggest() {
  syncSuggestMode();
  if (suggestMode() === "rewatch") { renderRewatch(); return; }
  if (data && data.account !== state.settings.accountId) { data = null; scored = []; cards.clear(); }
  if (sourcesReady() && !loading && (!data || stale || failed)) { loadSuggestions(); return; }
  render();
}

export function setSuggestFilter(type) {
  filter = type;
  shownCount = TASTE.FOR_YOU_PAGE;
  render();
}

export function bindSuggest() {
  $("suggest-load-more").addEventListener("click", onMoreClick);
  bindSuggestMode(renderSuggest);
}

// Watchlist oder Gesehen geändert: Bekanntes sofort ausblenden, neu laden erst beim nächsten Öffnen.
function sourcesChanged() {
  if (data || loading) stale = true;
  if (!visible()) return;
  if (!data && !loading && !failed && sourcesReady()) { loadSuggestions(); return; }
  render();
}

// „Kein Interesse“ oder Genres geändert (auch vom anderen Gerät): neu bewerten, ohne Anfragen.
function prefsChanged() {
  rank();
  render();
}

hooks.renderSuggest = renderSuggest;
onWatchlistChanged(sourcesChanged);
onSeenChanged(sourcesChanged);
onSuggestPrefsChanged(prefsChanged);
