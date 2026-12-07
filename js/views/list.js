import { groupProviders, normalizeResult, applyFilters, providerOptions } from "../logic.js";
import { state, hooks, keyOf } from "../state.js";
import { $, el, toast, skeletonCards, emptyState, syncChildren } from "../ui.js";
import { handleError, fetchDetails, pooled } from "../actions.js";
import { listCard, updateCard } from "./cards.js";
import { syncDetailToggle } from "./detail.js";
import { showView } from "./nav.js";
import { decorateSelection, leaveSelection } from "./selection.js";
import { sortedFor, sortNeedsRuntime } from "./sort.js";
import { isNew, newCount } from "./newAvail.js";
import { tonightFan } from "./tiles.js";

export function showListView() {
  showView("list");
}

export async function loadWatchlist() {
  state.loaded = false;
  state.listFailed = false;
  state.items = [];
  state.cards.clear();
  $("list-select").hidden = true;
  $("tonight-btn").hidden = true;
  $("list-grid").replaceChildren(...skeletonCards(6));
  $("list-count").textContent = "";
  try {
    const raw = await state.client.getWatchlist(state.settings.accountId);
    state.items = raw.map((r) => ({ ...normalizeResult(r), providers: null }));
    state.loaded = true;
    renderList();
    state.searchSyncs.forEach((fn) => fn());
    syncDetailToggle();
    hooks.watchlistChanged();
    loadAllDetails(state.items);
  } catch (err) {
    state.listFailed = true;
    hooks.watchlistChanged();
    $("list-grid").replaceChildren(emptyState("Liste konnte nicht geladen werden", "Prüfe deine Verbindung und versuche es noch einmal.",
      el("button", { type: "button", class: "btn btn-ghost", text: "Erneut laden", onclick: loadWatchlist })));
    handleError(err, "Liste laden");
  }
}

export function renderList() {
  if (!state.loaded) return;
  renderListGrid();
  $("list-select").hidden = !$("list-grid").querySelector(".card[data-key]"); // nichts Auswählbares (leer/Filter)
  decorateSelection("list");
}

function renderListGrid() {
  renderChips();
  const grid = $("list-grid");
  const n = state.items.length;
  $("list-count").textContent = n === 1 ? "1 Titel" : `${n} Titel`;
  $("filters").hidden = n === 0;
  $("list-sort-field").hidden = n === 0;
  $("tonight-btn").hidden = n === 0;
  tonightFan($("tonight-btn"), state.items);
  if (!n) {
    grid.replaceChildren(emptyState("Deine Liste ist leer", "Suche oben nach einem Film oder einer Serie und tippe auf „+ Watchlist“.",
      el("button", { type: "button", class: "btn btn-primary", text: "Titel suchen", onclick: () => $("search-input").focus() })));
    return;
  }
  const shown = applyFilters(state.items, state.filter).filter((it) => !state.filter.newOnly || isNew(it));
  if (!shown.length) {
    grid.replaceChildren(emptyState("Nichts gefunden", "Kein Titel auf deiner Liste passt zu diesem Filter.",
      el("button", { type: "button", class: "btn btn-ghost", text: "Filter zurücksetzen", onclick: () => setFilter({ type: "all", provider: null, newOnly: false }) })));
    return;
  }
  // Anzeige-Reihenfolge = Filter, dann Sortierung; state.items bleibt in Grundreihenfolge (Rückgängig-Anker).
  const next = sortedFor("list", shown).map((it) => state.cards.get(keyOf(it)) || listCard(it));
  // Nur umbauen, wenn sich die sichtbaren Kacheln wirklich ändern (Fokus bleibt erhalten).
  syncChildren(grid, next);
}

function renderChips() {
  const options = providerOptions(state.items);
  if (state.filter.provider != null && !options.some((o) => o.id === state.filter.provider)) {
    state.filter.provider = null;
  }
  const fresh = newCount();
  if (!fresh) state.filter.newOnly = false;
  const box = $("provider-chips");
  const signature = `${options.map((o) => o.id).join(",")}|${fresh}`;
  if (box.dataset.signature !== signature) {
    box.dataset.signature = signature;
    // Anbieter-Chips und „Neu verfügbar“ schließen sich aus; „Alle Anbieter“ setzt beide zurück.
    const chip = (id, name) => {
      const b = el("button", { type: "button", class: "chip", text: name,
        onclick: () => setFilter({ provider: state.filter.provider === id ? null : id, newOnly: false }) });
      b.chipId = id;
      return b;
    };
    const newChip = () => {
      const b = el("button", { type: "button", class: "chip chip-new", text: `Neu verfügbar (${fresh})`,
        onclick: () => setFilter({ newOnly: !state.filter.newOnly, provider: null }) });
      b.chipId = "new";
      return b;
    };
    box.replaceChildren(...(options.length || fresh
      ? [chip(null, "Alle Anbieter"), ...(fresh ? [newChip()] : []), ...options.map((o) => chip(o.id, o.name))] : []));
  }
  for (const b of box.children) {
    const on = b.chipId === "new" ? state.filter.newOnly : !state.filter.newOnly && state.filter.provider === b.chipId;
    b.setAttribute("aria-pressed", String(on));
  }
  for (const b of document.querySelectorAll("#filters .segmented button")) {
    b.setAttribute("aria-pressed", String(b.dataset.type === state.filter.type));
  }
}

export function setFilter(partial) {
  const next = { ...state.filter, ...partial };
  if (next.type !== state.filter.type || next.provider !== state.filter.provider || !!next.newOnly !== !!state.filter.newOnly) {
    leaveSelection({ focus: false });
  }
  state.filter = next;
  renderList();
}

let renderQueued = false;
function scheduleRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    if ($("list-view").hidden) return;
    // Anbieter-Bereiche werden in updateCard direkt aktualisiert; das Raster nur bei aktivem Anbieter-Filter
    // oder Sortierung nach Laufzeit (kommt mit den Details) neu ordnen.
    if (state.filter.provider != null || state.filter.newOnly || sortNeedsRuntime("list")) renderList();
    else renderChips();
  });
}

export async function loadAllDetails(items) {
  let failed = 0;
  let authFailed = false;
  await Promise.all(items.map(async (item) => {
    try {
      const d = await pooled(() => (authFailed ? null : fetchDetails(item)));
      if (!d) return;
      item.providers = groupProviders(d["watch/providers"]);
    } catch (err) {
      if (err?.status === 401) {
        if (!authFailed) { authFailed = true; handleError(err, "Details laden"); }
        return;
      }
      item.providersFailed = true;
      failed++;
    }
    updateCard(item);
    scheduleRender();
    hooks.detailsLoaded();
  }));
  if (failed) toast(`Für ${failed} Titel konnten die Anbieter nicht geladen werden.`, "error");
}

hooks.renderList = renderList;
hooks.loadDetails = loadAllDetails;
