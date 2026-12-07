// Sortieren auf Watchlist und Gesehen: Auswahl je Reiter (localStorage „watchlist.sort.<tab>“, nur auf dem Gerät),
// Laufzeit je Reiter und die sortierte Anzeige-Reihenfolge. Die Grundreihenfolge in state.items/state.seen bleibt
// unverändert (Löschen/Rückgängig rechnet mit ihr).
import { sortItems, validSortKey, runtimeFromDetails } from "../logic.js";
import { state, keyOf } from "../state.js";
import { getRuntimeInfo } from "../runtimeCache.js";
import { $ } from "../ui.js";

export const SORT_STORAGE = { list: "watchlist.sort.list", seen: "watchlist.sort.seen" };

export function readSort(tab) {
  try { return validSortKey(tab, localStorage.getItem(SORT_STORAGE[tab])); } catch { return "added"; }
}

function writeSort(tab, key) {
  try {
    if (key === "added") localStorage.removeItem(SORT_STORAGE[tab]);
    else localStorage.setItem(SORT_STORAGE[tab], key);
  } catch { /* Speicher gesperrt: gilt dann nur bis zum Neuladen */ }
}

/**
 * Laufzeit für „Laufzeit“:
 * - Watchlist: Filme die Filmlänge, Serien die Folgenlänge (aus state.details, sonst Laufzeit-Cache).
 * - Gesehen: die geschaute Zeit aus der Statistik (state.seenRuntime: Filme = Filmlänge, Serien = Summe der
 *   gesehenen Staffeln); noch nicht geladen, ohne Laufzeit oder fehlgeschlagen → kein Wert (ans Ende).
 */
const runtimeOf = {
  list: (it) => {
    const key = keyOf(it);
    return runtimeFromDetails(it.mediaType, state.details.get(key)) ?? runtimeFromDetails(it.mediaType, getRuntimeInfo(key));
  },
  seen: (it) => {
    const rt = state.seenRuntime.get(it.key ?? keyOf(it));
    return rt && !rt.failed && !rt.noRuntime ? rt.minutes : null;
  },
};

/** Laufzeit eines Watchlist-Titels in Minuten (Filme: Filmlänge, Serien: Folgenlänge) oder null. */
export const watchlistRuntime = (it) => runtimeOf.list(it);

/** Gefilterte Einträge in Anzeige-Reihenfolge des Reiters. */
export const sortedFor = (tab, items) => sortItems(items, state.sort[tab], { runtimeOf: runtimeOf[tab] });

/** Hängt die Laufzeit-Sortierung von nachgeladenen Daten ab? (dann nach dem Laden neu ordnen) */
export const sortNeedsRuntime = (tab) => state.sort[tab] === "runtime";

/** Selects mit dem gemerkten Wert füllen und verdrahten; render(tab) ordnet die Ansicht neu. */
export function bindSort(render) {
  for (const tab of ["list", "seen"]) {
    state.sort[tab] = readSort(tab);
    const select = $(`${tab}-sort`);
    select.value = state.sort[tab];
    select.addEventListener("change", () => {
      const key = validSortKey(tab, select.value);
      state.sort[tab] = key;
      writeSort(tab, key);
      render(tab);
    });
  }
}
