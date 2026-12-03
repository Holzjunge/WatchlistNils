import { searchResults } from "../logic.js";
import { state } from "../state.js";
import { $, skeletonCards, emptyState } from "../ui.js";
import { handleError } from "../actions.js";
import { searchCard } from "./cards.js";
import { showListView } from "./list.js";

export function showSearchView() {
  $("list-view").hidden = true;
  $("search-view").hidden = false;
}

export async function runSearch(query) {
  const q = query.trim();
  if (!q) { showListView(); return; }
  const seq = ++state.searchSeq;
  showSearchView();
  $("search-title").textContent = `Suche: ${q}`;
  state.searchSyncs = [];
  $("search-grid").replaceChildren(...skeletonCards(6));
  try {
    const results = searchResults(await state.client.search(q));
    if (seq !== state.searchSeq) return;
    $("search-grid").replaceChildren(...(results.length
      ? results.map(searchCard)
      : [emptyState("Keine Treffer", `Zu „${q}“ gibt es keine Filme oder Serien. Versuch einen anderen Titel.`)]));
  } catch (err) {
    if (seq !== state.searchSeq) return;
    $("search-grid").replaceChildren();
    handleError(err, "Suche");
  }
}
