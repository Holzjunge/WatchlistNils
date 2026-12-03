import { groupProviders, normalizeResult, applyFilters, providerOptions } from "../logic.js";
import { state, hooks, keyOf } from "../state.js";
import { $, el, toast, skeletonCards, emptyState } from "../ui.js";
import { handleError, fetchDetails } from "../actions.js";
import { listCard, updateCard } from "./cards.js";
import { syncDetailToggle } from "./detail.js";

const DETAIL_CONCURRENCY = 6;

export function showListView() {
  $("search-view").hidden = true;
  $("list-view").hidden = false;
  renderList();
}

export async function loadWatchlist() {
  state.loaded = false;
  state.items = [];
  state.cards.clear();
  $("list-grid").replaceChildren(...skeletonCards(6));
  $("list-count").textContent = "";
  try {
    const raw = await state.client.getWatchlist(state.settings.accountId);
    state.items = raw.map((r) => ({ ...normalizeResult(r), providers: null }));
    state.loaded = true;
    renderList();
    state.searchSyncs.forEach((fn) => fn());
    syncDetailToggle();
    loadAllDetails(state.items);
  } catch (err) {
    $("list-grid").replaceChildren(emptyState("Liste konnte nicht geladen werden", "Prüfe deine Verbindung und versuche es noch einmal.",
      el("button", { type: "button", class: "btn btn-ghost", text: "Erneut laden", onclick: loadWatchlist })));
    handleError(err, "Liste laden");
  }
}

export function renderList() {
  if (!state.loaded) return;
  renderChips();
  const grid = $("list-grid");
  const n = state.items.length;
  $("list-count").textContent = n === 1 ? "1 Titel" : `${n} Titel`;
  $("filters").hidden = n === 0;
  if (!n) {
    grid.replaceChildren(emptyState("Deine Liste ist leer", "Suche oben nach einem Film oder einer Serie und tippe auf „+ Watchlist“.",
      el("button", { type: "button", class: "btn btn-primary", text: "Titel suchen", onclick: () => $("search-input").focus() })));
    return;
  }
  const shown = applyFilters(state.items, state.filter);
  if (!shown.length) {
    grid.replaceChildren(emptyState("Nichts gefunden", "Kein Titel auf deiner Liste passt zu diesem Filter.",
      el("button", { type: "button", class: "btn btn-ghost", text: "Filter zurücksetzen", onclick: () => setFilter({ type: "all", provider: null }) })));
    return;
  }
  const next = shown.map((it) => state.cards.get(keyOf(it)) || listCard(it));
  const current = [...grid.children];
  // Nur umbauen, wenn sich die sichtbaren Kacheln wirklich ändern (Fokus bleibt erhalten).
  if (current.length !== next.length || next.some((c, i) => c !== current[i])) grid.replaceChildren(...next);
}

function renderChips() {
  const options = providerOptions(state.items);
  if (state.filter.provider != null && !options.some((o) => o.id === state.filter.provider)) {
    state.filter.provider = null;
  }
  const box = $("provider-chips");
  const signature = options.map((o) => o.id).join(",");
  if (box.dataset.signature !== signature) {
    box.dataset.signature = signature;
    const chip = (id, name) => {
      const b = el("button", { type: "button", class: "chip", text: name,
        onclick: () => setFilter({ provider: state.filter.provider === id ? null : id }) });
      b.chipId = id;
      return b;
    };
    box.replaceChildren(...(options.length ? [chip(null, "Alle Anbieter"), ...options.map((o) => chip(o.id, o.name))] : []));
  }
  for (const b of box.children) b.setAttribute("aria-pressed", String(state.filter.provider === b.chipId));
  for (const b of document.querySelectorAll(".segmented button")) {
    b.setAttribute("aria-pressed", String(b.dataset.type === state.filter.type));
  }
}

export function setFilter(partial) {
  state.filter = { ...state.filter, ...partial };
  renderList();
}

let renderQueued = false;
function scheduleRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    if ($("list-view").hidden) return;
    // Anbieter-Bereiche werden in updateCard direkt aktualisiert; das Raster nur bei aktivem Anbieter-Filter neu ordnen.
    if (state.filter.provider != null) renderList();
    else renderChips();
  });
}

export async function loadAllDetails(items) {
  const queue = [...items];
  let failed = 0;
  let authFailed = false;
  async function worker() {
    while (queue.length && !authFailed) {
      const item = queue.shift();
      try {
        const d = await fetchDetails(item);
        item.providers = groupProviders(d["watch/providers"]);
      } catch (err) {
        if (err?.status === 401) { authFailed = true; handleError(err, "Details laden"); return; }
        item.providersFailed = true;
        failed++;
      }
      updateCard(item);
      scheduleRender();
    }
  }
  await Promise.all(Array.from({ length: Math.min(DETAIL_CONCURRENCY, queue.length) }, worker));
  if (failed) toast(`Für ${failed} Titel konnten die Anbieter nicht geladen werden.`, "error");
}

hooks.renderList = renderList;
hooks.loadDetails = loadAllDetails;
