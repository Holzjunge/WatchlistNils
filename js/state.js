import { loadSettings } from "./store.js";

export const state = {
  settings: loadSettings(),
  client: null,
  items: [], // Watchlist-Einträge (normalisiert, mit providers sobald geladen)
  loaded: false,
  listFailed: false, // Watchlist konnte nicht geladen werden
  filter: { type: "all", provider: null, newOnly: false }, // newOnly: Chip „Neu verfügbar“ (nicht gespeichert)
  details: new Map(), // key → Details-Antwort
  cards: new Map(), // key → Kachel-Element der Liste
  searchSeq: 0,
  searchSyncs: [], // aktualisieren die Buttons der Suchkacheln
  detailItem: null,
  view: "list", // aktiver Reiter: list | seen | suggest | friends (Suche liegt darüber)
  // Gesehen: normalisierte Titel {…normalizeResult, key, userRating, seasons, count}, neueste zuerst.
  seen: [],
  seenLoaded: false,
  seenFailed: false,
  seenCommentsFailed: false, // Details-Liste nicht ladbar: Staffeln/Anzahl nicht überschreiben
  seenComments: {}, // Rohkommentare der Details-Liste: "tv:1100" → '{"s":2,"n":4}'
  seenRuntime: new Map(), // key → {minutes, episodes, totalSeasons, forSeasons, noRuntime, info: {genres, countries, created_by}} bzw. {failed:true}
  seenFilter: "all",
  sort: { list: "added", seen: "added" }, // Sortierung je Reiter (views/sort.js, localStorage watchlist.sort.<tab>)
  // Freigegebenes Profil (öffentliche TMDB-Liste „Watchlist-App: Profil“).
  share: { listId: null, name: null, syncing: false, lastSync: null, checking: false },
  friends: [], // listIds der Freunde (Beschreibung der privaten Details-Liste)
  friendsLoaded: false,
};

// Haken, die app.js/views/list.js beim Start setzen. So brauchen die gemeinsamen
// Helfer keine Imports aus Ansichten (keine Zirkelimporte).
export const hooks = {
  showSetup: () => {},
  startSession: () => {}, // mit den gespeicherten Einstellungen neu starten (app.js)
  renderList: () => {},
  loadDetails: () => {},
  renderSeen: () => {},
  renderSuggest: () => {},
  renderProfile: () => {}, // Freunde-Reiter, Bereich „Dein Profil“ (views/share.js)
  renderFriends: () => {}, // Freunde-Reiter, Freundesliste/Vergleich (Task 3, Container #friends-area)
  // Ereignisse mit mehreren Abonnenten (onSeenChanged & Co. unten):
  seenChanged: () => emit("seenChanged"), // nach Laden/Speichern/Entfernen eines Gesehen-Eintrags
  watchlistChanged: () => emit("watchlistChanged"), // nach Laden der Watchlist oder Hinzufügen/Entfernen
  statsChanged: () => emit("statsChanged"), // alle Laufzeiten der Gesehen-Statistik sind geladen
  myProvidersChanged: () => emit("myProvidersChanged"), // Auswahl „Meine Dienste“ geladen oder geändert
  detailsLoaded: () => emit("detailsLoaded"), // Details/Anbieter eines Watchlist-Titels geladen (oder fehlgeschlagen)
  suggestPrefsChanged: () => emit("suggestPrefsChanged"), // „Kein Interesse“ oder ausgeblendete Genres geändert/geladen
};

const subscribers = { seenChanged: [], watchlistChanged: [], statsChanged: [], myProvidersChanged: [], detailsLoaded: [], suggestPrefsChanged: [] };
function emit(name) {
  for (const fn of subscribers[name]) {
    try { fn(); } catch (err) { console.warn(name, err); }
  }
}
export const onSeenChanged = (fn) => subscribers.seenChanged.push(fn);
export const onWatchlistChanged = (fn) => subscribers.watchlistChanged.push(fn);
export const onStatsChanged = (fn) => subscribers.statsChanged.push(fn);
export const onMyProvidersChanged = (fn) => subscribers.myProvidersChanged.push(fn);
export const onDetailsLoaded = (fn) => subscribers.detailsLoaded.push(fn);
export const onSuggestPrefsChanged = (fn) => subscribers.suggestPrefsChanged.push(fn);

export const keyOf = (it) => `${it.mediaType}:${it.id}`;
export const onList = (it) => state.items.some((x) => keyOf(x) === keyOf(it));
export const seenEntry = (it) => state.seen.find((x) => x.key === keyOf(it)) || null;
export const isSeen = (it) => !!seenEntry(it);
