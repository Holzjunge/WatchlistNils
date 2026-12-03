import { loadSettings } from "./store.js";

export const state = {
  settings: loadSettings(),
  client: null,
  items: [], // Watchlist-Einträge (normalisiert, mit providers sobald geladen)
  loaded: false,
  filter: { type: "all", provider: null },
  details: new Map(), // key → Details-Antwort
  cards: new Map(), // key → Kachel-Element der Liste
  searchSeq: 0,
  searchSyncs: [], // aktualisieren die Buttons der Suchkacheln
  detailItem: null,
};

// Haken, die app.js/views/list.js beim Start setzen. So brauchen die gemeinsamen
// Helfer keine Imports aus Ansichten (keine Zirkelimporte).
export const hooks = {
  showSetup: () => {},
  renderList: () => {},
  loadDetails: () => {},
};

export const keyOf = (it) => `${it.mediaType}:${it.id}`;
export const onList = (it) => state.items.some((x) => keyOf(x) === keyOf(it));
