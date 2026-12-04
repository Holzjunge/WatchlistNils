# Watchlist v3 – Mit Freunden vergleichen

## Context
Die Watchlist-Website (Repo `Holzjunge/WatchlistNils`, lokal `/home/user/watchlistnils`, live unter https://holzjunge.github.io/WatchlistNils/) speichert alles im TMDB-Konto des Nutzers. Jedes TMDB-Konto ist ein eigener Nutzer. Nils möchte sich mit Freunden vergleichen, die die Seite mit ihrem eigenen Konto nutzen.

TMDB gibt fremde Bewertungen und Watchlists nicht über die API heraus. Darum muss jeder seine Daten aktiv freigeben.

Nils hat entschieden:
- **Was verglichen wird:** **Stunden-Duell**, **Geschmacks-Match** und **Tipps vom anderen** („Zusammen schauen“ nicht).
- **Was freigegeben wird:** **Gesehen und Watchlist**. Die Watchlist-Daten werden mit freigegeben, damit „Zusammen schauen“ später ohne neue Freigabe nachrüstbar ist. In v3 nutzen nur das Duell (Anzahl auf der Watchlist) und die Tipps (Markierung „steht auch auf ihrer/seiner Liste“) sie.

Ausführung wie zuvor: **gründlich** (subagent-driven, Review pro Task, Abschluss-Review).

## Lösung: öffentliche „Profil“-Liste bei TMDB (kein eigener Server)
- **Profil freigeben** (Button auf dem neuen Reiter „Freunde“):
  - Die App legt eine **öffentliche** TMDB-v4-Liste „Watchlist-App: Profil“ an (`POST /4/list`, `public: true`).
  - **Inhalt:**
    - Jeder gesehene Titel hat als Kommentar `{"r":8,"s":2,"n":4}` (Sterne; Staffeln und Anzahl nur, wenn vom Standard abweichend).
    - Jeder Watchlist-Titel hat den Kommentar `{"w":1}`.
    - Ein Titel, der in beiden steht (kommt praktisch nicht vor), bekommt beide Felder.
  - **Beschreibung der Liste:** JSON mit Anzeigename und fertig berechneter Statistik `{"v":1,"name":"Nils","min":…,"rw":…,"mov":…,"tv":…,"ep":…,"wl":…,"at":"2026-12-04"}`. Ein Freund muss so keine hunderte Staffel-Anfragen für fremde Serien machen.
  - **Anzeigename:** Vorbelegt mit dem TMDB-Benutzernamen (`GET /3/account` → `username`), änderbar.
- **Automatisch aktuell:** Nach jeder Änderung an Gesehen oder Watchlist gleicht die App die Profil-Liste gebündelt ab.
  - Der Abgleich startet 3 s nach der letzten Änderung.
  - Neue Titel werden per `POST` hinzugefügt, Kommentare per `PUT` geändert, entfernte Titel per `DELETE` gelöscht. Mehrere Einträge gehen jeweils in einer Anfrage.
  - Ist die Stunden-Statistik fertig berechnet, wird die Beschreibung aktualisiert (`PUT /4/list/{id}` mit `{description}`).
  - Über „Jetzt aktualisieren“ geht es auch von Hand.
- **Freigabe beenden:** Die Liste wird gelöscht (`DELETE /4/list/{id}`), mit Rückfrage.
- **Teilen:**
  - Der Link lautet `https://holzjunge.github.io/WatchlistNils/#freund=<listId>` und kann über einen „Link kopieren“-Button kopiert werden (auf dem Handy mit `navigator.share`, falls vorhanden).
  - Statt des Links kann man auch die reine Listen-Nummer eingeben.
- **Freund hinzufügen:** Öffnet man den Link oder fügt die Nummer im Freunde-Reiter ein, liest die App die Liste (`GET /4/list/{id}?page=n`, alle Seiten, mit Lesetoken – öffentliche Listen sind ohne Freigabe lesbar) und prüft, ob es ein Watchlist-App-Profil ist (Beschreibung mit `"v":1`). Dann wird der Freund gespeichert.
- **Freundesliste synchron über Geräte:** Sie wird in der bestehenden **privaten** Liste „Watchlist-App: Gesehen-Details“ gespeichert, und zwar in deren Beschreibung als `{"friends":[…listIds]}` (`PUT /4/list/{id}`).
  - Ruling: Das ist der einzige gerätübergreifende Speicher ohne Server.
- **Gegenseitig:** Damit ihr euch gegenseitig seht, muss jeder sein Profil freigeben und dem anderen seinen Link schicken. Sehen kann man nur Freunde, die selbst freigegeben haben.
- **Datenschutz-Hinweis in der App:** Der Hinweis „Die Profil-Liste ist öffentlich: Jeder mit dem Link sieht deine gesehenen Titel, Sterne und Watchlist. Sie erscheint auch in deinem TMDB-Profil.“ erscheint vor dem Freigeben und muss bestätigt werden.

## Vergleichsansicht (Reiter „Freunde“ → Freund antippen)
- **Stunden-Duell:**
  - Verglichen werden Stunden (dazu Tage), Filme, Serien, Folgen, Rewatch-Stunden und die Anzahl auf der Watchlist.
  - Die Werte stehen nebeneinander mit Balken. Der höhere Wert wird hervorgehoben, darunter steht „Stand: <Datum>“ des Freundes.
  - Die eigenen Werte kommen live aus der Gesehen-Statistik.
- **Geschmacks-Match:**
  - Grundlage sind die gemeinsam gesehenen Titel, also beide haben Sterne vergeben.
  - Match = `round(100 × (1 − Ø|Differenz| / 9))`.
  - Ab 3 gemeinsamen Titeln wird der Prozentwert gezeigt, sonst „Zu wenig gemeinsame Titel“.
  - Darunter folgen zwei Listen:
    - „Da seid ihr euch einig“: kleinste Differenz, beste gemeinsame Bewertung zuerst, max. 10.
    - „Da gehen die Meinungen auseinander“: größte Differenz, max. 10.
  - Jede Zeile zeigt Poster, Titel, deine Sterne und die Sterne des Freundes.
- **Tipps von <Name>:**
  - Gezeigt werden Titel, die der Freund mit mindestens 7 Sternen gesehen hat und die du weder gesehen noch auf der Watchlist hast.
  - Sortiert nach seinen Sternen, max. 30.
  - Die Kacheln haben „+ Watchlist“ und Anbieter wie bei den Vorschlägen. Ein Klick öffnet die Detailansicht.
- **Freund entfernen:** Der Freund wird nur aus deiner Freundesliste gelöscht, seine Daten bleiben unberührt.
- **Fehlerfälle:**
  - Liste gelöscht oder privat (404 / 401 beim Lesen) → „Dieses Profil ist nicht mehr freigegeben“, Freund kann entfernt werden.
  - Kaputte oder fremde Kommentare → betroffene Einträge werden ignoriert.

## Code
Weiterverwendet werden:
- **`js/tmdb.js`:** request helper, `listRequest`, `assertItemsOk`, 429-Retry, `getListComments`-Muster.
- **`js/stats.js`:** `totals`, `formatHours`, `formatDays`, `parseSeenComment`.
- **`js/logic.js`:** `normalizeResult`, `applyFilters`, `groupProviders`.
- **Gemeinsam genutzt:** Detail-Pool, `toggleWatchlist`, `openDetail`, Karten aus `js/views/cards.js`.
- **Hooks und Zustand in `js/state.js`:** `seenChanged`, `watchlistChanged`, `state.seen`, `state.items`, `state.seenRuntime`.

Neu bzw. erweitert:
- **`js/tmdb.js`:**
  - `createList({name, description, public})` (bestehendes `findOrCreateDetailsList` darauf umbauen)
  - `updateListDescription(listId, description)`
  - `deleteList(listId)`
  - `getListFull(listId) → {name, description, items:[{media_type,id,title|name,poster_path,…}], comments}` (alle Seiten)
  - `addListItems(listId, items)`, `updateListItems(listId, items)`, `removeListItems(listId, items)` (Batch; die bisherigen Einzel-Funktionen bauen darauf auf)
  - `getAccount()` mit `username`
- **`js/share.js` (rein, getestet):**
  - `buildShareEntries(seen, seenDetails, watchlist) → Map key→comment`
  - `diffShare(currentComments, wanted) → {add, update, remove}`
  - `buildProfileDescription(name, totals, watchCount, today)`
  - `parseProfileDescription(str) → profile|null`
  - `parseShareComment(str) → {rating|null, seasons|null, count, onWatchlist}`
  - `parseFriendInput(str) → listId|null` (Link, `#freund=` oder Nummer)
- **`js/compare.js` (rein, getestet):**
  - `duel(mine, theirs)`
  - `tasteMatch(mySeen, theirEntries) → {percent|null, common, agree[], disagree[]}`
  - `tipsFrom(theirEntries, mySeenKeys, myWatchKeys) → []`
- **Ansichten:**
  - `js/views/share.js`: Freigeben, Link kopieren, aktualisieren, beenden, Auto-Sync mit Debounce
  - `js/views/friends.js`: Freundesliste, hinzufügen, entfernen, Vergleichsansicht
  - neuer Reiter „Freunde“ in `index.html` und `js/views/nav.js`
  - `#freund=`-Link-Behandlung in `js/app.js`
- **`js/store.js`:** `shareListId` (zusätzlich zur Suche per Name beim Start, falls nicht gespeichert).

## Tasks
1. **TMDB-Client** (Batch-Listen-Aufrufe, öffentliche Liste, Beschreibung, Löschen, `getListFull`, Username) **plus `js/share.js` und `js/compare.js`** mit Unit-Tests:
   - Kommentar-Rundlauf, Diff
   - Beschreibung kaputt → null
   - Link-Parsing (Link, Hash, Nummer, Müll)
   - Match-Formel mit Grenzfällen (< 3 gemeinsam → null, alle gleich → 100, max. Differenz → 0)
   - Sortierung der Einig/Uneinig-Listen
   - Tipps schließen Gesehenes und Watchlist aus, ≥ 7, max. 30
2. **Freigabe:** Freigeben mit Datenschutz-Bestätigung und Anzeigename, Link kopieren/teilen, Auto-Sync mit Debounce, Beschreibung nach fertiger Statistik, Beenden mit Rückfrage. Die Freundesliste liegt in der Beschreibung der privaten Liste.
3. **Freunde-Reiter und Vergleich:** Freund per Link oder Nummer hinzufügen, Freundesliste, Vergleichsansicht mit Duell, Match und Tipps, entfernen, Fehlerfälle. Ab 360 px kein horizontales Scrollen.
4. **e2e erweitern** (gemockt):
   - Freigeben sendet `POST /4/list` mit `public:true` und Einträgen mit den richtigen Kommentaren.
   - Eine Änderung an Gesehen löst einen PUT-Sync aus.
   - Ein Freund-Link öffnet und speichert den Freund.
   - Das Duell zeigt die erwarteten Zahlen.
   - Der Match-Wert ist aus den Mock-Sternen berechnet.
   - Tipps schließen Bekanntes aus, „+ Watchlist“ funktioniert.
   - Ein gelöschtes Profil zeigt den Hinweis.
   - Dazu Screenshots und das README (Freigabe erklären, Datenschutz).
5. **Abschluss-Review**, dann Push nach `main`.

## Verifikation
- `npm test` und `node tests/e2e.mjs` grün, mit allen alten und neuen Checks.
- Screenshots des Freunde-Reiters und der Vergleichsansicht (390 px und 1280 px) gehen an Nils.
- Echter Test durch Nils: Er gibt sein Profil frei und öffnet den Link selbst in einem privaten Browserfenster mit einem zweiten TMDB-Konto. Alternativ schickt er den Link einem Freund.
