# Watchlist v2 Implementation Plan – Gesehen, Stunden, Vorschläge

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Gesehen-Seite mit Sternen, Staffelauswahl und Rewatch-Zähler, Stunden-Statistik und Vorschläge-Seite – alles in TMDB gespeichert.

**Architecture:** Statische ES-Module ohne Build. `js/app.js` wird in `js/ui.js` + `js/views/*.js` zerlegt. Login wechselt auf TMDB v4 (Bearer-Lesetoken, Benutzer-access_token, Umwandlung in v3-Session). Gesehen = TMDB-Bewertungen; Staffeln/Anzahl = Kommentare in einer privaten v4-Liste. Reine Logik in `js/stats.js` und `js/suggest.js`.

**Tech Stack:** HTML/CSS/JS (ES2022-Module), TMDB API v3 + v4, `node --test`, Playwright-e2e mit gemocktem TMDB.

**Spec:** `docs/superpowers/specs/2026-12-03-seen-stats-suggestions-design.md`

## Global Constraints
- Oberfläche Deutsch, TMDB-Abfragen `language=de-DE`, Anbieter-Region `DE`.
- Kein Token/Schlüssel im Repository.
- Footer-Attribution bleibt (TMDB-Hinweis, „Streaming-Daten von JustWatch“).
- Nur relative Pfade (GitHub Pages unter `/WatchlistNils/`).
- Ab 360 px kein horizontales Scrollen.
- API-Texte nur per `textContent`; Links aus API-Daten nur `https://`.
- Keine Datei in `js/` über ~400 Zeilen.
- `npm test` = `node --test tests/*.test.js`; e2e = `node tests/e2e.mjs`.

## Review Focus
- Kaputter/fremder Kommentar in der v4-Liste → Standard (alle Staffeln, 1×), kein Absturz. (Task 3 Test)
- Serie mit noch nicht ausgestrahlten Folgen/Staffeln und Staffel 0 → nur Ausgestrahltes, ohne Specials. (Task 3 Test)
- Altes Gerät mit gespeichertem `apiKey` (v1-Einstellungen) → Einrichtung mit Hinweis „Einmal neu anmelden“. (Task 2 e2e)
- Rewatch-Zahl außerhalb 1–99 bzw. Staffel > Anzahl Staffeln → begrenzt. (Task 3 Test, Task 4 UI)
- Gesehen-Liste mit >20 Einträgen und v4-Liste mit mehreren Seiten → alle Seiten. (Task 2 Test)

---

### Task 1: app.js aufteilen (ohne Verhaltensänderung)

**Files:**
- Create: `js/ui.js`, `js/views/list.js`, `js/views/search.js`, `js/views/detail.js`
- Modify: `js/app.js` (bleibt: Zustand, Start, Login, Events)

**Interfaces:**
- Produces: `js/ui.js` exportiert mindestens `el`, `posterImg`, `safeHttps`, `toast`, `formatRuntime`, `formatSeasons`, `trailerUrl`, `streamable`, `NO_POSTER`. Gemeinsamer Zustand liegt in einem Modul (`js/state.js` oder in app.js exportiert – Wahl des Implementierers, aber ohne Zirkelimporte, die zur Ladezeit brechen). Views exportieren Render-/Lade-Funktionen, die app.js verdrahtet.

- [ ] Step 1: Zerlegen, jede Datei ≤ ~400 Zeilen, keine Logikänderung.
- [ ] Step 2: `npm test` → 11/11; `node tests/e2e.mjs` → alle Checks bestanden.
- [ ] Step 3: Commit.

### Task 2: TMDB v4-Login und neue API-Aufrufe

**Files:**
- Modify: `js/tmdb.js`, `js/store.js`, `js/app.js` (Login/Einrichtung), `index.html` (Einrichtungstext), `tests/tmdb.test.js`, `tests/e2e.mjs` (Login-Mocks), `README.md` (Einrichtung)

**Interfaces:**
- `createClient({ readToken, accessToken?, sessionId?, fetchFn })` — v3-Basis `https://api.themoviedb.org/3`, v4-Basis `https://api.themoviedb.org/4`. Alle v3-Aufrufe: Header `Authorization: Bearer <readToken>`, kein `api_key`; `language=de-DE` wie bisher; `session_id` wo bisher. v4-Auth-Aufrufe mit Bearer `readToken`; v4-Listenaufrufe mit Bearer `accessToken`.
- Auth: `createRequestTokenV4(redirectTo) → token` (POST `/4/auth/request_token` `{redirect_to}`), `authUrlV4(token) → "https://www.themoviedb.org/auth/access?request_token=" + token`, `createAccessToken(token) → {accessToken, accountObjectId}` (POST `/4/auth/access_token` `{request_token}`; Felder `access_token`, `account_id`), `convertToSession(accessToken) → sessionId` (POST `/3/authentication/session/convert/4` `{access_token}`). Die v3-Methoden `createRequestToken`, `authUrl`, `createSession` entfallen.
- Bewertungen: `getRated(accountId) → Item[]` (`/account/{id}/rated/movies` + `/rated/tv`, alle Seiten, `sort_by=created_at.desc`, Items mit `media_type` und TMDB-Feld `rating`), `rate(type, id, value)` (POST `/{type}/{id}/rating` `{value}`), `deleteRating(type, id)` (DELETE).
- v4-Liste, Name exakt `Watchlist-App: Gesehen-Details`: `findOrCreateDetailsList(accountObjectId) → listId` (GET `/4/account/{accountObjectId}/lists` alle Seiten, Treffer per `name`; sonst POST `/4/list` `{name, iso_639_1:"de", public:false}` → `id`), `getListComments(listId) → { "movie:603": "…", "tv:1100": "…" }` (GET `/4/list/{id}?page=n`, alle Seiten, Feld `comments`; `null`-Kommentare weglassen), `setListItem(listId, type, id, comment)` (POST `/4/list/{id}/items` `{items:[{media_type, media_id}]}`, dann PUT `/4/list/{id}/items` `{items:[{media_type, media_id, comment}]}`; ein Fehler beim POST, weil bereits vorhanden, ist kein Fehler), `removeListItem(listId, type, id)` (DELETE `/4/list/{id}/items` mit Body `{items:[{media_type, media_id}]}`).
- Weitere: `getSeason(tvId, n)` (GET `/tv/{id}/season/{n}`), `getRecommendations(type, id)` (GET `/{type}/{id}/recommendations`, Seite 1, Ergebnis-Array mit gesetztem `media_type`), `getTrending()` (GET `/trending/all/week`, Ergebnis-Array).
- `js/store.js`: Felder `{readToken, accessToken, sessionId, accountId, accountObjectId, detailsListId}`; `clearSession()` löscht alles außer `readToken`; `loadSettings()` meldet `legacy: true`, wenn ein altes `apiKey` ohne `readToken` gespeichert ist.
- App: Einrichtungsseite fragt „API-Lesezugriffstoken“ (Link themoviedb.org/settings/api, Hinweis: der lange Token, nicht der kurze Schlüssel). Login: Token holen → in sessionStorage merken → weiterleiten. Rückkehr: nur mit gemerktem Token weitermachen (URL-Parameter werden nicht als Token verwendet) → access token → session → `getAccountId` → speichern → URL säubern. Ohne gemerkten Token → Einrichtung mit Hinweis. `legacy` → Einrichtung mit „Einmal neu anmelden – TMDB braucht jetzt den Lesezugriffstoken.“

- [ ] Step 1: Tests (Fake-fetch): Bearer-Header und kein `api_key`; v4-Auth-Bodies; `getRated` alle Seiten mit `rating`; `findOrCreateDetailsList` findet vorhandene / legt an mit `public:false`; `getListComments` über 2 Seiten; `setListItem` sendet POST+PUT mit Kommentar und toleriert POST-Fehler; `removeListItem` DELETE mit Body; `getRecommendations` setzt `media_type`.
- [ ] Step 2: `npm test` → FAIL.
- [ ] Step 3: Implementieren (Client, Store, App-Login, index.html, README).
- [ ] Step 4: e2e-Mocks auf v4-Login umstellen, Check „legacy apiKey → Hinweis“ ergänzen; `npm test` und `node tests/e2e.mjs` grün.
- [ ] Step 5: Commit.

### Task 3: Reine Logik – Statistik und Vorschläge

**Files:**
- Create: `js/stats.js`, `js/suggest.js`, `tests/stats.test.js`, `tests/suggest.test.js`

**Interfaces:**
- `parseSeenComment(str) → {seasons: number|null, count: number}`: JSON `{"s":7,"n":4}`; fehlend/kaputt → `{seasons:null, count:1}`; `count` auf 1–99 begrenzt, `seasons` ≥ 1 ganzzahlig sonst `null`.
- `formatSeenComment({seasons, count}) → string|null`: `null` wenn Standard (`seasons` null und `count` 1), sonst kompaktes JSON nur mit abweichenden Feldern (`{"n":4}`, `{"s":2}`, `{"s":2,"n":4}`).
- `seasonMinutes(season, today, fallback) → {minutes, episodes}`: `season.episodes[]` mit `runtime`, `air_date`; nur `air_date` gesetzt und ≤ `today` (ISO-String-Vergleich `YYYY-MM-DD`); fehlende Laufzeit → `fallback`.
- `seasonNumbersToCount(show, seasons, today) → number[]`: aus `show.seasons[]` (`season_number`, `air_date`) alle Nummern ≥ 1, ausgestrahlt (`air_date` gesetzt und ≤ `today`), und ≤ `seasons` falls gesetzt.
- `episodeFallback(show) → number`: `show.episode_run_time[0]` falls > 0, sonst 45.
- `totals(entries) → {minutes, rewatchMinutes, movieMinutes, showMinutes, movies, shows, episodes}`: `entries = [{mediaType, minutes, episodes, count}]` (minutes/episodes = einmaliges Schauen); `minutes` = Σ minutes×count; `rewatchMinutes` = Σ minutes×(count−1); `episodes` = Σ episodes×count.
- `formatHours(minutes) → "123 Std."` und `formatDays(minutes) → "≈ 5,1 Tage"` (deutsches Komma, 1 Nachkommastelle).
- `scoreRecommendations(seeds, recLists, trending, excludeKeys) → {forYou: Cand[], trending: Cand[]}`: `seeds = [{key, title, weight}]`, `recLists = {seedKey: normalizedItem[]}`, `trending = normalizedItem[]`, `excludeKeys = Set("movie:1")`. Score = Σ weight der empfehlenden Seeds + 1 falls in trending. `Cand = {...item, score, because: seedTitle (höchstes Gewicht)}`. `forYou` absteigend nach Score, max 40, ohne Excludes; `trending` = Trending ohne Excludes und ohne Titel aus `forYou`, max 20. Seeds mit `weight ≤ 0` ignorieren.
- `pickSeeds(seen, watchlist) → seeds`: gesehene mit `rating ≥ 7`, sortiert nach rating absteigend (stabil, Eingabe-Reihenfolge = neueste zuerst), max 12, `weight = rating − 5`; plus erste 6 Watchlist-Titel mit `weight = 1`.

- [ ] Step 1: Tests: Specials ausgelassen; nicht ausgestrahlte Folgen/Staffeln ignoriert; fehlende Laufzeit → Fallback (auch 45); Staffelbegrenzung; Kommentar rund (parse/format), kaputter Kommentar → Standard, Begrenzung 1–99; Rewatch-Minuten (Film 120 min × 3 → minutes 360, rewatch 240); Scoring mit zwei Seeds, Ausschluss, `because`, Trending-Bonus, Trending ohne Duplikate; `formatDays(7344)` → „≈ 5,1 Tage“.
- [ ] Step 2: `npm test` → FAIL.
- [ ] Step 3: Implementieren.
- [ ] Step 4: `npm test` → PASS.
- [ ] Step 5: Commit.

### Task 4: Gesehen-Flow, Gesehen-Seite und Navigation

**Files:**
- Create: `js/views/seen.js`, `js/views/seenDialog.js` (o. ä.)
- Modify: `js/app.js`, `js/views/detail.js`, `js/views/list.js`, `index.html`, `css/style.css`

**Interfaces:**
- Consumes: Task 2 (`getRated`, `rate`, `deleteRating`, `findOrCreateDetailsList`, `getListComments`, `setListItem`, `removeListItem`, `getSeason`, `getDetails`, `setWatchlist`), Task 3 (`parseSeenComment`, `formatSeenComment`, `seasonMinutes`, `seasonNumbersToCount`, `episodeFallback`, `totals`, `formatHours`, `formatDays`).
- Reiter „Meine Liste · Gesehen · Vorschläge“ (Vorschläge zunächst als leere Ansicht mit „Kommt gleich“ – Task 5 füllt sie). Aktiver Reiter per `aria-current`.
- Gesehen-Dialog (eigener `<dialog>` oder Schritt im Detail-Dialog): 10 Sterne (Buttons mit `aria-label="N von 10 Sternen"`, Pflicht), bei Serien `<select>` „Bis Staffel …“ mit Optionen 1…`number_of_seasons` und „alle“ (Standard), „Wie oft gesehen?“ −/+ 1–99 (Standard 1), „Speichern“. Bei bereits gesehenen Titeln vorbefüllt; Knopf-Text „Bewertung ändern“ und zusätzlich „Aus Gesehen entfernen“.
- Speichern: `rate` → wenn `formatSeenComment` ≠ null `setListItem` sonst (falls vorher Eintrag) `removeListItem` → falls auf Watchlist `setWatchlist(..., false)` → lokale Listen aktualisieren. Entfernen: `deleteRating` + `removeListItem`.
- `detailsListId` beim ersten Bedarf per `findOrCreateDetailsList` ermitteln und speichern.
- Detail-Dialog-Knopf „Gesehen ✓“ öffnet den Gesehen-Dialog (statt direkt zu entfernen); funktioniert auch für Titel aus Suche/Vorschlägen.
- Gesehen-Seite: Statistik-Kopf (`formatHours` gesamt, `formatDays`, Filme/Serien/Folgen, Film- vs. Serienstunden, „davon X Std. Rewatches“ nur wenn > 0; zählt mit, während Laufzeiten laden), Filter Alle/Filme/Serien, Kacheln mit ★-Note, Badge „N×“ bei count > 1, bei Serien „X von Y Staffeln“ wenn begrenzt.
- Laufzeiten: Film aus `getDetails` (vorhandener Detail-Cache/Pool), Serie: `getDetails` + `getSeason` je zu zählender Staffel; Staffelsummen im localStorage-Cache `watchlist.seasonCache` (`"tvId:n" → {minutes, episodes, at}`, 30 Tage). Gleichzeitigkeit über den vorhandenen Pool (max 6).

- [ ] Step 1: Implementieren.
- [ ] Step 2: Lokal mit gemocktem TMDB (Playwright, Skripte in /tmp) prüfen: Markieren mit 8★/bis Staffel 2/4× sendet die richtigen Aufrufe, Seite zeigt richtige Stunden, 360 px ohne horizontales Scrollen. `npm test` und `node tests/e2e.mjs` grün.
- [ ] Step 3: Commit.

### Task 5: Vorschläge-Seite

**Files:**
- Create: `js/views/suggest.js`
- Modify: `js/app.js`, `index.html`, `css/style.css`

**Interfaces:**
- Consumes: `pickSeeds`, `scoreRecommendations` (Task 3), `getRecommendations`, `getTrending` (Task 2), `normalizeResult`, `searchResults`/Personenfilter, `groupProviders`, Detail-Pool, „+ Watchlist“-Logik und Detail-Dialog aus Task 1/4.
- Laden beim ersten Öffnen des Reiters (danach gecacht bis Neuladen der Seite oder Änderung an Watchlist/Gesehen). Abschnitt „Für dich“ (mit Zeile „Weil du *X* mochtest“) und „Gerade angesagt“; Filter Alle/Filme/Serien; Anbieter-Logos nachladen; Kachel-Klick öffnet Detail. Ohne gesehene Titel: Hinweis „Markiere Titel als gesehen, dann werden die Vorschläge persönlicher.“ plus nur „Gerade angesagt“. Hinzugefügte Titel verschwinden aus den Vorschlägen.

- [ ] Step 1: Implementieren.
- [ ] Step 2: Gemockt prüfen (Playwright in /tmp); `npm test` und `node tests/e2e.mjs` grün.
- [ ] Step 3: Commit.

### Task 6: e2e erweitern, Screenshots, README

**Files:**
- Modify: `tests/e2e.mjs`, `README.md`, `tests/screenshots/*`

- [ ] Step 1: Checks ergänzen: Gesehen mit 8★, bis Staffel 2, 4× → POST rating `{value:8}`, Listeneintrag mit Kommentar `{"s":2,"n":4}`, Watchlist-POST `watchlist:false`; Gesehen-Seite zeigt erwartete Stunden (aus Mock-Laufzeiten berechnet) inkl. „davon … Rewatches“ und Badge „4×“; „Aus Gesehen entfernen“ sendet DELETE rating; Vorschläge zeigen keine bekannten Titel, „Weil du … mochtest“, „+ Watchlist“ sendet POST; legacy-Einstellungen → Hinweis.
- [ ] Step 2: Screenshots (390 px und 1280 px, deviceScaleFactor 2, nur Viewport) für Liste, Gesehen, Vorschläge.
- [ ] Step 3: README: neue Einrichtung (Lesezugriffstoken, einmal neu anmelden), Gesehen/Statistik/Rewatch, Vorschläge.
- [ ] Step 4: `npm test` und `node tests/e2e.mjs` grün; Commit.
