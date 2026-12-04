# Watchlist v3 Implementation Plan – Mit Freunden vergleichen

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Profil per öffentlicher TMDB-Liste freigeben, Freunde per Link hinzufügen, Vergleich mit Stunden-Duell, Geschmacks-Match und Tipps.

**Architecture:** Kein Server. Eigene öffentliche v4-Liste „Watchlist-App: Profil“ (Einträge mit JSON-Kommentaren, Beschreibung = Profil-JSON mit Statistik). Freundesliste in der Beschreibung der privaten Liste „Watchlist-App: Gesehen-Details“. Reine Logik in `js/share.js` / `js/compare.js`, Ansichten in `js/views/share.js` / `js/views/friends.js`.

**Tech Stack:** HTML/CSS/JS (ES-Module), TMDB API v3/v4, `node --test`, Playwright-e2e mit gemocktem TMDB.

**Spec:** `docs/superpowers/specs/2026-12-04-friends-compare-design.md`

## Global Constraints
- Oberfläche Deutsch; TMDB `language=de-DE`, Region `DE`.
- Kein Token im Repository.
- Nur relative Pfade (GitHub Pages `/WatchlistNils/`); Teilen-Link = `location.origin + location.pathname + "#freund=" + listId`.
- Ab 360 px kein horizontales Scrollen.
- Daten von Freunden sind fremde Eingaben: nur per `textContent`; Kommentare/Beschreibungen tolerant parsen; Poster nur über TMDB-Bildbasis.
- Keine Datei in `js/` über ~400 Zeilen.
- Profil-Listenname exakt `Watchlist-App: Profil`; Profil-JSON-Version `"v":1`.
- Datenschutz-Text exakt: „Die Profil-Liste ist öffentlich: Jeder mit dem Link sieht deine gesehenen Titel, Sterne und Watchlist. Sie erscheint auch in deinem TMDB-Profil.“

## Review Focus
- Freund-Liste gelöscht/privat (404/401 beim Lesen) → Hinweis „Dieses Profil ist nicht mehr freigegeben“, kein Logout (ein 401 beim Lesen einer fremden Liste darf NICHT die eigene Session löschen). (Task 3, Task 4 e2e)
- Fremde/kaputte Beschreibung oder Kommentare → Profil abgelehnt bzw. Eintrag ignoriert, kein Absturz. (Task 1 Tests)
- Eigene Profil-Liste beim Freund-Hinzufügen → Hinweis „Das ist dein eigenes Profil“. (Task 3)
- Viele schnelle Änderungen → genau ein gebündelter Sync nach 3 s Ruhe; Sync-Fehler → Toast, kein Datenverlust lokal. (Task 2)
- Mehr als 20 Einträge in Profil-/Freundes-Liste → alle Seiten lesen; Batch-Schreiben in Blöcken (max. 50 Einträge pro Anfrage). (Task 1 Tests)

---

### Task 1: TMDB-Client-Erweiterung und reine Logik

**Files:**
- Modify: `js/tmdb.js`, `tests/tmdb.test.js`
- Create: `js/share.js`, `js/compare.js`, `tests/share.test.js`, `tests/compare.test.js`

**Interfaces:**
- `js/tmdb.js` (v4-Listen mit Benutzer-`accessToken`, außer `getListFull` mit Lesetoken):
  - `createList({name, description, isPublic}) → listId` (POST `/4/list` `{name, iso_639_1:"de", description, public}`); `findOrCreateDetailsList` nutzt das.
  - `findListByName(accountObjectId, name) → listId|null` (alle Seiten von `/4/account/{id}/lists`).
  - `updateListDescription(listId, description)` (PUT `/4/list/{id}` `{description}`).
  - `deleteList(listId)` (DELETE `/4/list/{id}`).
  - `getListFull(listId) → {name, description, public, items: Item[], comments: {key: string}}` — GET `/4/list/{id}?page=n` alle Seiten, mit Bearer **Lesetoken** (öffentliche Listen); `items` mit `media_type`; `null`-Kommentare weggelassen.
  - `addListItems(listId, items)`, `updateListItems(listId, items)`, `removeListItems(listId, items)` — `items = [{media_type, media_id, comment?}]`, in Blöcken à 50, `assertItemsOk` je Antwort; `setListItem`/`removeListItem` bleiben als dünne Wrapper (Verhalten unverändert).
  - `getAccount() → {id, username, name}` (GET `/3/account`); `getAccountId` bleibt.
- `js/share.js`:
  - `shareKey(type, id) = "movie:603"` (wie `keyOf`).
  - `buildShareEntries(seen, seenDetails, watchlist) → Map<key, commentString>`: `seen = [{key, mediaType, id, userRating}]`, `seenDetails = {key: {seasons, count}}`; Kommentar JSON mit `r` (Sterne, ganzzahlig 1–10), `s` nur wenn seasons gesetzt, `n` nur wenn count > 1, `w:1` wenn auf Watchlist. Schlüssel-Reihenfolge `r,s,n,w`.
  - `parseShareComment(str) → {rating: number|null, seasons: number|null, count: number, onWatchlist: boolean} | null` (null bei kaputtem JSON/Nicht-Objekt; rating nur 1–10; count 1–99, Standard 1).
  - `diffShare(currentComments, wanted) → {add: key[], update: key[], remove: key[]}` (`currentComments` = `{key: comment}` der Profil-Liste).
  - `buildProfileDescription({name, totals, watchCount, today}) → string` = JSON `{"v":1,"name","min","rw","mov","tv","ep","wl","at"}` (aus `totals` von stats.js: minutes, rewatchMinutes, movies, shows, episodes); Name auf 40 Zeichen gekürzt.
  - `parseProfileDescription(str) → {name, minutes, rewatchMinutes, movies, shows, episodes, watchCount, at} | null` (null ohne `"v":1` oder ohne Name; Zahlen ≥ 0 sonst 0).
  - `parseFriendInput(str) → string|null`: akzeptiert `…#freund=8234567`, vollständige URL mit diesem Hash, `https://www.themoviedb.org/list/8234567…` und reine Ziffernfolge; sonst null.
  - `buildFriendsDescription(ids) → string` / `parseFriendsDescription(str) → string[]` (`{"friends":[…]}`, tolerant → []).
- `js/compare.js`:
  - `duel(mine, theirs) → [{label, mine, theirs, unit, winner: "mine"|"theirs"|"tie"}]` für Stunden (`minutes`), Filme, Serien, Folgen, Rewatch-Stunden, Watchlist; Labels deutsch: „Stunden“, „Filme“, „Serien“, „Folgen“, „Rewatch-Stunden“, „Auf der Watchlist“.
  - `tasteMatch(mySeen, theirEntries) → {percent: number|null, common: number, agree: Row[], disagree: Row[]}`; `mySeen = [{key, userRating, title, poster, mediaType, id}]`, `theirEntries = [{key, rating, …item}]`; gemeinsam = beide Ratings gesetzt; `percent = round(100 × (1 − mean|diff| / 9))`, null wenn common < 3; `agree` = diff aufsteigend, dann Summe der Sterne absteigend, max 10; `disagree` = diff absteigend (nur diff ≥ 2), max 10; `Row = {key, title, poster, mediaType, id, mine, theirs, diff}`.
  - `tipsFrom(theirEntries, mySeenKeys: Set, myWatchKeys: Set) → entries[]`: rating ≥ 7, nicht in beiden Sets, sortiert nach rating absteigend (stabil), max 30.

- [ ] Step 1: Tests (Fake-fetch bzw. rein): createList-Body inkl. `public:true`; getListFull über 2 Seiten mit Lesetoken; Batch in 50er-Blöcken bei 120 Einträgen; deleteList/updateListDescription Methode+Body; Kommentar-Rundlauf (`{"r":8,"s":2,"n":4}`, `{"w":1}`, `{"r":7,"w":1}`), kaputte Kommentare → null; diff; Beschreibung kaputt/fehlende Version → null; parseFriendInput (Hash-Link, volle URL, TMDB-Listen-URL, Ziffern, Müll → null); Freundes-Beschreibung tolerant; Match: <3 → null, alle gleich → 100, Differenz 9 überall → 0, Beispiel mit Diffs [0,1,2] → round(100×(1−1/9)) = 89; agree/disagree-Sortierung; Tipps-Ausschluss, Schwelle 7, max 30; duel-Gewinner inkl. Gleichstand.
- [ ] Step 2: `npm test` → FAIL.
- [ ] Step 3: Implementieren.
- [ ] Step 4: `npm test` → PASS (alle bisherigen + neue); `node tests/e2e.mjs` weiter grün.
- [ ] Step 5: Commit.

### Task 2: Profil freigeben und synchron halten

**Files:**
- Create: `js/views/share.js`
- Modify: `js/app.js`, `js/state.js`, `js/store.js`, `index.html`, `css/style.css`, ggf. `js/views/nav.js` (Reiter „Freunde“ anlegen, Inhalt Task 3)

**Interfaces:**
- Consumes: Task 1; `state.seen`, Gesehen-Details (`state.seenComments`/Parser aus Task 4 v2), `state.items`, `totals`-Eingaben aus `js/views/seen.js` (Statistik muss als Funktion abrufbar sein, z. B. `currentTotals() → {totals, complete: boolean}` – falls nicht vorhanden, in seen.js exportieren), Hooks `seenChanged`/`watchlistChanged` (bestehende Abonnenten dürfen nicht überschrieben werden – bei Bedarf Hooks zu Listen von Callbacks machen).
- Produces (für Task 3): `state.share = {listId|null, name|null, syncing, lastSync}`; `state.friends: string[]`; Funktionen `saveFriends(ids)` (schreibt Beschreibung der privaten Detail-Liste, bestehende Beschreibung bleibt sonst unberührt → JSON-Feld `friends`), `loadFriends()`.
- Reiter „Freunde“ (neben Vorschläge). Oberer Bereich „Dein Profil“:
  - Nicht freigegeben: Erklärtext + Feld „Anzeigename“ (vorbelegt `getAccount().username`) + Datenschutz-Text (exakt aus Global Constraints) + Checkbox „Verstanden“ + Button „Profil freigeben“ (erst aktiv mit Checkbox).
  - Freigegeben: „Dein Profil ist freigegeben als *Name*“, Button „Link teilen“ (`navigator.share` wenn vorhanden, sonst Zwischenablage, sonst Link markierbar anzeigen), „Jetzt aktualisieren“, „Freigabe beenden“ (`confirm`-Dialog oder eigener Bestätigungsdialog), Zeile „Zuletzt aktualisiert: …“.
- Freigeben: `createList({name:"Watchlist-App: Profil", isPublic:true, description})` → `shareListId` speichern (store + gerätübergreifend: beim Start `findListByName`, falls lokal nicht bekannt) → voller Sync.
- Sync: gewünschte Einträge `buildShareEntries` vs. `getListFull(eigene Liste).comments` → `diffShare` → add/update/remove (Batch). Beschreibung nur aktualisieren, wenn Statistik vollständig ist und sich geändert hat. Debounce 3 s nach `seenChanged`/`watchlistChanged`; nie parallel (laufender Sync → danach erneut). Fehler → Toast „Profil konnte nicht aktualisiert werden“, 401 → bestehender handleError.
- Freigabe beenden: `deleteList`, `shareListId` löschen.

- [ ] Step 1: Implementieren.
- [ ] Step 2: Gemockt prüfen (Playwright, Skripte in /tmp): Freigeben sendet POST `/4/list` mit `public:true` + Einträge mit erwarteten Kommentaren; Gesehen-Änderung → nach ~3 s genau ein Sync mit PUT; Beenden → DELETE; 360 px ohne horizontales Scrollen; keine Konsolenfehler. `npm test` und `node tests/e2e.mjs` grün.
- [ ] Step 3: Commit.

### Task 3: Freunde hinzufügen und vergleichen

**Files:**
- Create: `js/views/friends.js` (bei > ~400 Zeilen: `js/views/compareView.js` abtrennen)
- Modify: `js/app.js` (`#freund=`-Behandlung), `index.html`, `css/style.css`

**Interfaces:**
- Consumes: Task 1 (`getListFull`, `parseProfileDescription`, `parseShareComment`, `parseFriendInput`, `duel`, `tasteMatch`, `tipsFrom`), Task 2 (`state.friends`, `saveFriends`, `state.share`), bestehende Karten/`toggleWatchlist`/`openDetail`/Anbieter-Pool, `normalizeResult`.
- „Freunde“-Bereich unter „Dein Profil“: Feld „Link oder Nummer“ + „Hinzufügen“; Liste der Freunde (Name, Stand-Datum, Match-% falls berechenbar); Tippen öffnet Vergleich.
- `#freund=ID` beim Öffnen der Seite (auch nach Login): Profil laden → Bestätigung „*Name* als Freund hinzufügen?“ → speichern → Vergleich öffnen; Hash danach entfernen.
- Hinzufügen-Prüfungen: ungültige Eingabe → Hinweis; eigenes Profil → „Das ist dein eigenes Profil“; schon vorhanden → direkt öffnen; kein Watchlist-App-Profil → „Das ist kein Watchlist-App-Profil“.
- Lesefehler einer Freundesliste (404, 401, 403) → „Dieses Profil ist nicht mehr freigegeben“ + „Entfernen“; diese Fehler dürfen **nicht** über `handleError` die eigene Session löschen.
- Vergleichsansicht: Kopf „Du vs. *Name*“, Zurück-Button; Abschnitt „Stunden-Duell“ (Zeilen aus `duel`, Balken, Gewinner hervorgehoben, „Stand: …“); „Geschmacks-Match“ (große Prozentzahl oder „Zu wenig gemeinsame Titel“, „N gemeinsam gesehen“, Listen „Da seid ihr euch einig“ / „Da gehen die Meinungen auseinander“ mit Poster, Titel, „Du ★ x · *Name* ★ y“); „Tipps von *Name*“ (Kacheln mit „+ Watchlist“, Anbieter, Klick → Detail; hinzugefügte verschwinden); „Freund entfernen“.
- Eigene Duell-Werte live aus der Gesehen-Statistik; solange unvollständig: „wird berechnet …“.

- [ ] Step 1: Implementieren.
- [ ] Step 2: Gemockt prüfen (Playwright in /tmp): Link öffnet Bestätigung, Freund wird in privater Listenbeschreibung gespeichert; Duell-Zahlen; Match-Prozent aus Mock-Sternen; Tipps ohne Bekanntes; „+ Watchlist“ POST; gelöschtes Profil → Hinweis ohne Logout; eigenes Profil → Hinweis; 360 px ohne horizontales Scrollen. `npm test` und `node tests/e2e.mjs` grün.
- [ ] Step 3: Commit.

### Task 4: e2e, Screenshots, README

**Files:**
- Modify: `tests/e2e.mjs`, `README.md`, `tests/screenshots/*`

- [ ] Step 1: e2e-Checks ergänzen: Freigeben (POST `/4/list` `public:true`, Einträge/Kommentare exakt), Sync nach Gesehen-Änderung (PUT mit neuem Kommentar), Freund per `#freund=`-Link (Bestätigung, Speichern in privater Beschreibung `{"friends":[…]}`), Duell-Werte, Match-% (aus Mock berechnet, Rechnung im Kommentar), Tipps-Ausschluss + „+ Watchlist“, gelöschtes Profil → Hinweis und Session bleibt, Freigabe beenden → DELETE.
- [ ] Step 2: Screenshots (390/1280, dsf 2, nur Viewport): `freunde-*.png` (Profil + Freundesliste), `vergleich-*.png`.
- [ ] Step 3: README: Freunde-Funktion erklären (Freigeben, Datenschutz-Hinweis, Link teilen, gegenseitig freigeben, Freigabe beenden, Liste „Watchlist-App: Profil“ nicht von Hand ändern).
- [ ] Step 4: `npm test` und `node tests/e2e.mjs` grün; Commit.
