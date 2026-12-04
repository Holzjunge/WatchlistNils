// Vorschläge-Seite: „Für dich“ aus Empfehlungen zu gesehenen/gemerkten Titeln, dazu „Gerade angesagt“.
import { searchResults, groupProviders, applyFilters } from "../logic.js";
import { pickSeeds, scoreRecommendations } from "../suggest.js";
import { state, hooks, keyOf, onList, isSeen, onSeenChanged, onWatchlistChanged } from "../state.js";
import { $, el, skeletonCards, emptyState } from "../ui.js";
import { handleError, fetchDetails, pooled, toggleWatchlist } from "../actions.js";
import { cardPoster, cardMeta, providerSlot } from "./cards.js";
import { loadWatchlist } from "./list.js";
import { loadSeen } from "./seen.js";

let data = null; // {account, forYou, trending, seeds: Map key → {title, origin}, hasSeen, seedCount, seedsFailed, trendFailed}
let stale = false; // Watchlist/Gesehen haben sich seit dem Laden geändert → beim nächsten Öffnen neu laden
let loading = false;
let failed = false; // alles fehlgeschlagen
let loadSeq = 0;
let filter = "all";
const cards = new Map(); // key → {card, item}

const visible = () => !$("suggest-view").hidden;
const known = (it) => onList(it) || isSeen(it);
const sourcesReady = () => state.loaded && state.seenLoaded;

// ---------- Laden ----------

async function loadSuggestions() {
  const seq = ++loadSeq;
  loading = true;
  failed = false;
  stale = false;
  render();

  const hasSeen = state.seen.length > 0;
  const likedKeys = new Set(state.seen.filter((s) => s.userRating >= 7).map((s) => s.key));
  const seeds = [];
  const info = new Map(); // key → {title, origin: "seen" | "list"}
  if (hasSeen) {
    const wl = state.items.map((it) => ({ key: keyOf(it), title: it.title }));
    for (const s of pickSeeds(state.seen, wl)) {
      if (info.has(s.key)) continue; // Titel gesehen und gemerkt: nur einmal zählen
      info.set(s.key, { title: s.title, origin: likedKeys.has(s.key) ? "seen" : "list" });
      seeds.push({ ...s, title: s.key }); // „because“ liefert dann den Schlüssel, nicht den (evtl. doppelten) Titel
    }
  }

  let authErr = null;
  let seedsFailed = 0;
  let trendFailed = false;
  const recLists = {};
  let trending = [];
  const guard = (err) => { if (err?.status === 401) authErr = authErr || err; return err?.status !== 401; };
  await Promise.all([
    ...seeds.map(async (s) => {
      const [type, id] = s.key.split(":");
      try {
        const raw = await pooled(() => (authErr ? [] : state.client.getRecommendations(type, Number(id))));
        recLists[s.key] = searchResults(raw);
      } catch (err) {
        if (guard(err)) seedsFailed++;
      }
    }),
    (async () => {
      try {
        trending = searchResults(await pooled(() => (authErr ? [] : state.client.getTrending())));
      } catch (err) {
        if (guard(err)) trendFailed = true;
      }
    })(),
  ]);
  if (seq !== loadSeq) return;
  loading = false;
  if (authErr) {
    data = null;
    stale = true;
    handleError(authErr, "Vorschläge laden");
    return;
  }
  if (trendFailed && (!seeds.length || seedsFailed === seeds.length)) {
    console.warn("Vorschläge: keine Anfrage erfolgreich");
    data = null;
    failed = true;
    render();
    return;
  }
  const exclude = new Set([...state.items.map(keyOf), ...state.seen.map((s) => s.key)]);
  const scored = scoreRecommendations(seeds, recLists, trending, exclude);
  const dedupe = (list) => { const seen = new Set(); return list.filter((it) => !seen.has(keyOf(it)) && seen.add(keyOf(it))); };
  data = {
    account: state.settings.accountId,
    forYou: dedupe(scored.forYou),
    trending: dedupe(scored.trending),
    seeds: info, hasSeen, seedCount: seeds.length, seedsFailed, trendFailed,
  };
  cards.clear();
  render();
  loadProviders([...data.forYou, ...data.trending]);
}

async function loadProviders(items) {
  let authFailed = false;
  await Promise.all(items.map(async (item) => {
    try {
      const d = await pooled(() => (authFailed ? null : fetchDetails(item)));
      if (!d) return;
      item.providers = groupProviders(d["watch/providers"]);
    } catch (err) {
      if (err?.status === 401) {
        if (!authFailed) { authFailed = true; handleError(err, "Anbieter laden"); }
        return;
      }
      item.providersFailed = true;
    }
    const c = cards.get(keyOf(item));
    if (c && c.item === item) c.card.querySelector(".card-providers").replaceWith(providerSlot(item));
  }));
}

// ---------- Darstellung ----------

function reasonLine(item) {
  const seed = item.because ? data.seeds.get(item.because) : null;
  if (!seed) return null;
  return seed.origin === "seen"
    ? el("p", { class: "card-reason" }, "Weil du ", el("em", { text: seed.title }), " mochtest")
    : el("p", { class: "card-reason" }, "Weil ", el("em", { text: seed.title }), " auf deiner Liste steht");
}

function suggestCard(item) {
  const btn = el("button", { type: "button", class: "btn btn-primary", text: "+ Watchlist" });
  btn.addEventListener("click", async () => {
    if (!state.loaded || btn.disabled) return;
    btn.disabled = true;
    btn.textContent = "Wird hinzugefügt …";
    const ok = await toggleWatchlist(item, true);
    // Erfolg: watchlistChanged hat die Kachel schon entfernt.
    if (!ok) { btn.disabled = false; btn.textContent = "+ Watchlist"; }
  });
  const card = el("article", { class: "card" },
    cardPoster(item), el("h3", { class: "card-title", text: item.title }), cardMeta(item), reasonLine(item),
    providerSlot(item), btn);
  cards.set(keyOf(item), { card, item });
  return card;
}

function fillGrid(grid, items) {
  const next = items.map((it) => {
    const c = cards.get(keyOf(it));
    return c && c.item === it ? c.card : suggestCard(it);
  });
  const current = [...grid.children];
  if (current.length !== next.length || next.some((c, i) => c !== current[i])) grid.replaceChildren(...next);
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

function render() {
  if (!visible()) return;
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
  const pick = (list) => applyFilters(list.filter((it) => !known(it)), { type: filter });

  const forYouBox = $("suggest-foryou-grid");
  $("suggest-foryou").hidden = !data.hasSeen;
  if (data.hasSeen) {
    const items = pick(data.forYou);
    if (data.seedCount && data.seedsFailed === data.seedCount) {
      forYouBox.replaceChildren(emptyState("Nicht geladen", "Die persönlichen Vorschläge konnten nicht geladen werden.", retryButton(loadSuggestions)));
    } else if (!items.length) {
      forYouBox.replaceChildren(emptyState("Gerade nichts Passendes",
        data.forYou.length ? "Kein Vorschlag passt zu diesem Filter." : "Bewerte Titel mit 7 Sternen oder mehr, dann findet sich hier mehr."));
    } else fillGrid(forYouBox, items);
  }

  const trendBox = $("suggest-trending-grid");
  const trend = pick(data.trending);
  if (data.trendFailed) {
    trendBox.replaceChildren(emptyState("Nicht geladen", "Die angesagten Titel konnten nicht geladen werden.", retryButton(loadSuggestions)));
  } else if (!trend.length) {
    trendBox.replaceChildren(emptyState("Gerade nichts Neues", "Alles Angesagte kennst du schon oder es passt nicht zum Filter."));
  } else fillGrid(trendBox, trend);
}

/** Called when the tab is shown. Loads on first open or after changes. */
export function renderSuggest() {
  if (data && data.account !== state.settings.accountId) { data = null; cards.clear(); }
  if (sourcesReady() && !loading && (!data || stale || failed)) { loadSuggestions(); return; }
  render();
}

export function setSuggestFilter(type) {
  filter = type;
  render();
}

// Watchlist oder Gesehen geändert: Bekanntes sofort ausblenden, neu laden erst beim nächsten Öffnen.
function sourcesChanged() {
  if (data || loading) stale = true;
  if (!visible()) return;
  if (!data && !loading && !failed && sourcesReady()) { loadSuggestions(); return; }
  render();
}

hooks.renderSuggest = renderSuggest;
onWatchlistChanged(sourcesChanged);
onSeenChanged(sourcesChanged);
