# Watchlist v2 – „Gesehen“-Seite, Stunden-Statistik, Vorschläge

## Context
Die Watchlist-Website (Repo `Holzjunge/WatchlistNils`, lokal `/home/user/watchlistnils`, live über GitHub Pages) funktioniert. Bisher entfernt „Gesehen ✓“ einen Titel nur von der Watchlist, danach ist er weg. Nils wünscht sich drei Dinge:
1. Eine **Gesehen-Seite** mit allen geschauten Titeln.
2. Eine **Gesamtzeit**: Filmlängen plus Folgenlängen der geschauten Serien, als Summe in Stunden.
3. Eine **Vorschläge-Seite**, die aus angesagten Titeln und dem eigenen Geschmack neue Filme und Serien empfiehlt.

Seine Entscheidungen:
- **Gesehen mit Bewertung:** Beim Markieren vergibt er 1–10 Sterne, gespeichert als TMDB-Bewertung (synchron über alle Geräte).
- **Staffeln wählbar:** Bei Serien wählt er, wie viele Staffeln er geschaut hat (Standard: alle). Gezählt werden die echten Folgenlängen.

Ausführung wie zuvor: **gründlich** (superpowers:subagent-driven-development, Review pro Task, Abschluss-Review).

**Nachtrag von Nils:** Er will angeben können, wie oft er etwas geschaut hat (z. B. How I Met Your Mother 4×). Rewatches zählen in die Gesamtstunden und werden separat ausgewiesen. Das gilt für Filme und Serien.

## Speicherung (alles in TMDB, kein eigener Server)
- **Gesehen und Sterne:** `POST /3/{movie|tv}/{id}/rating` `{value}`. Die Liste kommt aus `GET /3/account/{id}/rated/movies` und `/rated/tv` (paginiert, mit Feld `rating`). Entfernen geht über `DELETE …/rating`.
- **Staffeln und Anzahl Sichtungen:** Eine **private TMDB-v4-Liste** „Watchlist-App: Gesehen-Details“ wird automatisch angelegt (`POST /4/list`, `public: false`). Zu jedem Titel speichert sie im Kommentarfeld kompakt `{"s":7,"n":4}`, also bis Staffel 7 und 4× gesehen.
  - Ein Eintrag wird nur angelegt, wenn etwas vom Standard abweicht. Standard ist alle Staffeln und 1×.
  - Lesen: `GET /4/list/{id}` liefert die Kommentare als `comments["tv:1100"]` (paginiert).
  - Schreiben: `POST`/`PUT /4/list/{id}/items` mit `{media_type, media_id, comment}`.
  - Löschen: `DELETE /4/list/{id}/items`.
  - Ruling: Nur v4-Listen können Filme und Serien mit Zusatzinfo speichern. Der Trick mit bewerteten Folgen hätte für Filme keine Sichtungszahl erlaubt. Wenn das falsch ist, kostet es eine einmalige Neuanmeldung pro Gerät.
- **Login-Umstellung auf TMDB v4 (einmalig neu einrichten pro Gerät):**
  - Statt des kurzen API-Schlüssels gibt Nils das **„API-Lesezugriffstoken“** ein. Es steht auf derselben TMDB-Seite unter Einstellungen → API.
  - Ablauf:
    1. `POST /4/auth/request_token {redirect_to}`
    2. Weiterleitung zu `https://www.themoviedb.org/auth/access?request_token=…`
    3. Zurück auf der Seite: `POST /4/auth/access_token` liefert `access_token` und `account_id` (v4)
    4. `POST /3/authentication/session/convert/4` liefert die v3-`session_id`
    5. `GET /3/account` liefert die v3-Konto-ID
  - Alle v3-Aufrufe nutzen den Header `Authorization: Bearer <Lesetoken>` statt `api_key`. v4-Listenaufrufe nutzen das Benutzer-`access_token`.
  - CSRF-Schutz: Der Request-Token liegt in sessionStorage. Beim Zurückkommen wird ausschließlich dieser Token verwendet, nicht einer aus der URL.
  - Bestehende Einstellungen mit altem `apiKey` führen zur Einrichtungsseite mit dem Hinweis „Einmal neu anmelden“.
- **„Gesehen“ aus der Watchlist:** Bewertung setzen, Details-Eintrag setzen, falls nötig, dann von der Watchlist entfernen. Das geht auch für Titel, die gar nicht auf der Watchlist stehen, über die Detailansicht der Suche oder der Vorschläge.

## Stunden-Berechnung
- **Film:** `runtime` aus den Details (fehlt sie, zählt 0 und der Titel wird als „ohne Laufzeit“ gezählt).
- **Serie:** Für Staffel 1…N (Staffel 0 „Specials“ ausgenommen) wird `GET /tv/{id}/season/{n}` geladen. Summiert werden die `runtime` der bereits ausgestrahlten Folgen (`air_date` ≤ heute). Hat eine Folge keine Laufzeit, gilt `episode_run_time[0]` der Serie bzw. 45 Minuten.
- **Rewatches:** Minuten pro Titel = (Film-Laufzeit bzw. Summe der geschauten Staffeln) × Anzahl Sichtungen. Die Statistik zeigt die Gesamtstunden und darunter „davon X Std. Rewatches“.
- Staffelsummen werden in localStorage zwischengespeichert (`watchlist.seasonCache`, Schlüssel `tvId:season`, 30 Tage gültig), damit nicht bei jedem Öffnen neu geladen wird.
- **Anzeige oben auf der Gesehen-Seite:**
  - „123 Std. geschaut“ (dazu Tage, z. B. „≈ 5,1 Tage“)
  - Anzahl Filme, Serien und Folgen
  - Aufteilung Film- und Serienstunden
  - Die Werte zählen hoch, während die Daten laden.

## Vorschläge
- **Ausgangstitel:** bis zu 12 gesehene Titel mit Note ≥ 7 (höchste und neueste zuerst), dazu bis zu 6 Watchlist-Titel. Für jeden wird `GET /{type}/{id}/recommendations` (Seite 1) geladen.
- **Punkte pro Kandidat:**
  - Summe der Gewichte aller Ausgangstitel, die ihn empfehlen. Das Gewicht ist (Note − 5) bei gesehenen Titeln und 1 bei Watchlist-Titeln.
  - Plus Trend-Bonus, wenn er in `GET /trending/all/week` vorkommt.
- **Ausgeschlossen:** alles, was schon auf der Watchlist oder in Gesehen steht, sowie Personen.
- **Abschnitte:**
  1. **„Für dich“:** nach Punkten sortiert, mit Begründung „Weil du *X* mochtest“ (der Ausgangstitel mit dem höchsten Gewicht).
  2. **„Gerade angesagt“:** Trending ohne bereits Bekanntes.
  - Filter wie gehabt: Alle / Filme / Serien.
- Kacheln mit „+ Watchlist“, die Anbieter werden nachgeladen. Ohne gesehene Titel zeigt die Seite einen Hinweis und nur „Gerade angesagt“.

## Oberfläche
- **Navigation:** Reiter **Meine Liste · Gesehen · Vorschläge** unter der Kopfzeile, auf dem Handy als gut erreichbare Leiste. Die Suche bleibt oben.
- **Gesehen-Dialog:** Er öffnet sich beim Klick auf „Gesehen ✓“ in der Detailansicht und enthält:
  - 10 Sterne zum Antippen (Pflicht)
  - bei Serien ein Staffel-Auswahlfeld „Bis Staffel …“ (Standard: alle)
  - „Wie oft gesehen?“ mit − / + (1–99, Standard 1)
  - „Speichern“
  Ist der Titel schon gesehen, heißt der Button „Bewertung ändern“, und es gibt zusätzlich „Aus Gesehen entfernen“.
- **Gesehen-Seite:**
  - Statistik-Kopf
  - Raster mit Poster, Titel, ★-Note, Badge „4×“ bei mehrfachen Sichtungen und bei Serien „3 von 5 Staffeln“
  - sortiert nach neuestem Eintrag, wie TMDB liefert (`sort_by=created_at.desc`)
  - Filter: Alle / Filme / Serien

## Code-Struktur
`js/app.js` hat 605 Zeilen und muss vor dem Ausbau aufgeteilt werden:
- `js/ui.js`: `el`, `toast`, `posterImg`, `safeHttps`, `formatRuntime`, Fehlerbehandlung
- `js/views/list.js`, `js/views/search.js`, `js/views/detail.js` (Inhalte aus dem heutigen app.js), dazu neu `js/views/seen.js` und `js/views/suggest.js`
- `js/app.js`: Start, Login, Reiter-Navigation, gemeinsamer Zustand
- Neue reine Logik (mit Unit-Tests):
  - `js/stats.js`: `seasonMinutes(season, today, fallback)`, `parseSeenComment(str) → {seasons|null, count}` (tolerant bei kaputtem JSON → Standard), `totals(items) → {minutes, rewatchMinutes, movies, shows, episodes}`
  - `js/suggest.js`: `scoreRecommendations(seeds, recLists, trending, excludeKeys)`
- Erweiterung `js/tmdb.js`:
  - Auth auf v4 (`createRequestTokenV4`, `authUrlV4`, `createAccessToken`, `convertToSession`), Bearer-Header statt `api_key`
  - `getRated(accountId)`, `rate(type, id, value)`, `deleteRating(type, id)`
  - `findOrCreateDetailsList(accountObjectId)`, `getListComments(listId)`, `setListItem(listId, type, id, comment)`, `removeListItem(listId, type, id)`
  - `getSeason(tvId, n)`, `getRecommendations(type, id)`, `getTrending()`
- `js/store.js`: Einstellungen werden zu `{readToken, accessToken, sessionId, accountId, accountObjectId, detailsListId}`.
- Weiterverwendet werden: `groupProviders`, `normalizeResult`, `applyFilters` (`js/logic.js`), der Detail-Worker-Pool und `TmdbError`/401-Behandlung.

## Tasks
1. **Aufteilen von app.js** ohne Verhaltensänderung. Danach `npm test` und `node tests/e2e.mjs` grün (25/25).
2. **TMDB-Client: v4-Login, Bearer, Bewertungen, v4-Liste, Staffeln, Empfehlungen und Trending** plus Tests mit Fake-fetch (URLs, Header, Bodies, Paginierung). Dazu Einrichtungsseite und Login-Ablauf in der App auf v4 umstellen; das e2e wird an den neuen Login angepasst.
3. **`js/stats.js` und `js/suggest.js`** plus Unit-Tests:
   - Specials ausgelassen
   - nicht ausgestrahlte Folgen ignoriert
   - fehlende Laufzeit → Fallback
   - Kommentar → Staffeln und Anzahl, kaputter Kommentar → Standard
   - Rewatch-Minuten
   - Scoring, Ausschluss und Begründung
4. **Gesehen-Flow:** Dialog mit Sternen, Staffeln und Anzahl, Gesehen-Seite und Statistik, Reiter-Navigation.
5. **Vorschläge-Seite.**
6. **e2e erweitern** (gemockt):
   - Gesehen mit 8 Sternen, bis Staffel 2 und 4× → Rating-POST, Listen-Eintrag mit `{"s":2,"n":4}`, Watchlist-POST false
   - Gesehen-Seite zeigt korrekte Stunden inklusive Rewatch-Anteil und das Badge „4×“
   - Vorschläge ohne Bekanntes, „+ Watchlist“ funktioniert
   - Screenshots, README-Update (neue Einrichtung mit Lesezugriffstoken)
7. **Abschluss-Review**, dann Push nach `main`. GitHub Pages ist bereits aktiv, es wird nur gepusht.

## Verifikation
- `npm test` grün, mit neuen Tests für tmdb, stats und suggest.
- `node tests/e2e.mjs` grün, mit allen alten und neuen Checks. Screenshots in 390 px und 1280 px gehen an Nils.
- Nach dem Push lädt `https://holzjunge.github.io/WatchlistNils/`. Den Test mit echten TMDB-Daten macht Nils im Browser (TMDB ist von hier nicht erreichbar).
