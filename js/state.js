import { loadSettings } from "./store.js";

export const state = {
  settings: loadSettings(),
  client: null,
  items: [], // Watchlist-Einträge (normalisiert, mit providers sobald geladen)
  loaded: false,
  listFailed: false, // Watchlist konnte nicht geladen werden
  filter: { type: "all", provider: null },
  details: new Map(), // key → Details-Antwort
  cards: new Map(), // key → Kachel-Element der Liste
  searchSeq: 0,
  searchSyncs: [], // aktualisieren die Buttons der Suchkacheln
  detailItem: null,
  view: "list", // aktiver Reiter: list | seen | suggest (Suche liegt darüber)
  // Gesehen: normalisierte Titel {…normalizeResult, key, userRating, seasons, count}, neueste zuerst.
  seen: [],
  seenLoaded: false,
  seenFailed: false,
  seenCommentsFailed: false, // Details-Liste nicht ladbar: Staffeln/Anzahl nicht überschreiben
  seenComments: {}, // Rohkommentare der Details-Liste: "tv:1100" → '{"s":2,"n":4}'
  seenRuntime: new Map(), // key → {minutes, episodes, totalSeasons, forSeasons, noRuntime} bzw. {failed:true}
  seenFilter: "all",
};

// Haken, die app.js/views/list.js beim Start setzen. So brauchen die gemeinsamen
// Helfer keine Imports aus Ansichten (keine Zirkelimporte).
export const hooks = {
  showSetup: () => {},
  renderList: () => {},
  loadDetails: () => {},
  renderSeen: () => {},
  renderSuggest: () => {},
  seenChanged: () => {}, // nach Laden/Speichern/Entfernen eines Gesehen-Eintrags
  watchlistChanged: () => {}, // nach Laden der Watchlist oder Hinzufügen/Entfernen
};

export const keyOf = (it) => `${it.mediaType}:${it.id}`;
export const onList = (it) => state.items.some((x) => keyOf(x) === keyOf(it));
export const seenEntry = (it) => state.seen.find((x) => x.key === keyOf(it)) || null;
export const isSeen = (it) => !!seenEntry(it);
