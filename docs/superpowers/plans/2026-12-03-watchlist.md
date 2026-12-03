# Watchlist Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Statische Website, die Filme/Serien über TMDB sucht, in der TMDB-Watchlist des Nutzers speichert und im Dashboard mit deutschen Streaming-Anbietern zeigt.

**Architecture:** Reine ES-Module im Browser, kein Build. `tmdb.js` kapselt alle API-Aufrufe (fetch injizierbar → testbar), `providers.js`/`filters.js` sind reine Funktionen, `app.js` rendert die Oberfläche. Zustand (API-Key, Session) in localStorage.

**Tech Stack:** HTML, CSS, JavaScript (ES2022-Module), TMDB API v3, Tests mit `node --test`, End-to-End-Check mit Playwright und gemockten TMDB-Antworten.

**Spec:** `docs/superpowers/specs/2026-12-03-watchlist-design.md`

## Global Constraints
- Sprache der Oberfläche und TMDB-Abfragen: Deutsch (`language=de-DE`), Anbieter-Region `DE`.
- Kein API-Schlüssel im Repository.
- Footer: TMDB-Logo/Hinweis „Diese Seite nutzt die TMDB-API, ist aber nicht von TMDB unterstützt oder zertifiziert.“ und „Streaming-Daten von JustWatch“.
- Lauffähig auf GitHub Pages unter Unterpfad (`/WatchlistNils/`) → nur relative Pfade.
- Ab 360 px Breite ohne horizontales Scrollen.

## Review Focus
- Ungültiger/abgelaufener API-Key oder Session (401) → Hinweis + zurück zur Einrichtung, kein leerer Bildschirm. (Task 1 Test `request wirft TmdbError mit status`, Task 4 e2e)
- Titel ohne Poster / ohne Anbieter in DE → Platzhalterbild bzw. „Derzeit nicht im Streaming“. (Task 2 Test, Task 4 e2e)
- Watchlist mit mehr als 20 Einträgen (Paginierung) → alle Seiten laden. (Task 1 Test `getWatchlist lädt alle Seiten`)
- Suche liefert Personen (`media_type: "person"`) → herausfiltern. (Task 2 Test)
- Titel/Beschreibungen mit HTML-Zeichen → immer als Text einsetzen, nie innerHTML mit API-Daten. (Task 4 e2e mit `<b>` im Titel)

---

### Task 1: TMDB-Client und Einstellungen

**Files:**
- Create: `js/tmdb.js`, `js/store.js`, `package.json` (`{"type":"module","scripts":{"test":"node --test tests/"}}`)
- Test: `tests/tmdb.test.js`

**Interfaces:**
- Produces (`js/tmdb.js`):
  - `class TmdbError extends Error { status: number }`
  - `createClient({ apiKey, sessionId?, fetchFn = fetch }) → client` mit:
    - `createRequestToken() → Promise<string>` (GET `/authentication/token/new`)
    - `authUrl(token, redirectTo) → string` (`https://www.themoviedb.org/authenticate/{token}?redirect_to=…`)
    - `createSession(token) → Promise<string>` (POST `/authentication/session/new`)
    - `getAccountId() → Promise<number>` (GET `/account`)
    - `search(query) → Promise<Array<Result>>` (GET `/search/multi`, `include_adult=false`)
    - `getWatchlist(accountId) → Promise<Array<Item>>` (movies + tv, alle Seiten, `sort_by=created_at.desc`; jedes Item bekommt `media_type`)
    - `setWatchlist(accountId, mediaType, id, onList: boolean) → Promise<void>` (POST `/account/{id}/watchlist`)
    - `getDetails(mediaType, id) → Promise<Details>` (`append_to_response=watch/providers,videos`)
  - Basis-URL `https://api.themoviedb.org/3`, alle Aufrufe mit `api_key`, `language=de-DE`, ggf. `session_id`.
- Produces (`js/store.js`): `loadSettings() → {apiKey, sessionId, accountId}` (null-Felder), `saveSettings(partial)`, `clearSession()`; jeder Zugriff in try/catch.

- [ ] Step 1: Tests schreiben mit Fake-`fetchFn`: `search hängt api_key und language an`, `getWatchlist lädt alle Seiten` (total_pages 2 → 3 Aufrufe je Typ, Ergebnis enthält Einträge beider Seiten mit media_type), `setWatchlist sendet POST-Body {media_type, media_id, watchlist}`, `request wirft TmdbError mit status` (Antwort 401 → `err.status === 401`).
- [ ] Step 2: `npm test` → FAIL (Modul fehlt).
- [ ] Step 3: Implementieren.
- [ ] Step 4: `npm test` → PASS.
- [ ] Step 5: Commit.

### Task 2: Reine Logik – Anbieter, Suche, Filter

**Files:**
- Create: `js/logic.js`
- Test: `tests/logic.test.js`

**Interfaces:**
- Produces:
  - `groupProviders(watchProviders, region = "DE") → { flatrate: P[], free: P[], rent: P[], buy: P[], link: string|null }` mit `P = {id, name, logo}`; `free` vereint `free`+`ads`; Anbieter, die in `flatrate` sind, nicht nochmal in `rent`/`buy`; nach `display_priority` sortiert; fehlende Region → alle Listen leer.
  - `normalizeResult(r) → {id, mediaType, title, year, poster, rating, overview}` (`title` aus `title`|`name`, `year` aus `release_date`|`first_air_date`, `poster` null wenn kein `poster_path`, sonst `https://image.tmdb.org/t/p/w342…`).
  - `searchResults(raw) → normalized[]` ohne `media_type: "person"`.
  - `applyFilters(items, {type: "all"|"movie"|"tv", provider: id|null}) → items`; `items` haben `providers` aus `groupProviders`; Anbieter-Filter prüft `flatrate` und `free`.
  - `providerOptions(items) → {id, name}[]` eindeutig, nach Name sortiert.

- [ ] Step 1: Tests: Flatrate-Anbieter nicht doppelt in rent; fehlendes `DE` → leer; Personen gefiltert; Serie mit `first_air_date` → year; ohne poster_path → `poster === null`; Filter `type: "tv"` und `provider: 8`.
- [ ] Step 2: `npm test` → FAIL.
- [ ] Step 3: Implementieren.
- [ ] Step 4: `npm test` → PASS.
- [ ] Step 5: Commit.

### Task 3: Oberfläche

**Files:**
- Create: `index.html`, `css/style.css`, `js/app.js`, `img/no-poster.svg`

**Interfaces:**
- Consumes: alles aus Task 1 und 2.
- Ansichten:
  1. **Einrichtung** (kein apiKey oder keine Session): Feld für API-Key mit Link zu themoviedb.org/settings/api, Button „Mit TMDB anmelden“ → Token holen, `pendingToken` speichern, weiterleiten. Beim Rückkehren mit `?request_token=…&approved=true` → Session + Account-ID holen, speichern, URL säubern.
  2. **Dashboard**: Kopf mit Suchfeld; Filterleiste (Alle/Filme/Serien + Anbieter-Chips); Kachel-Raster (Poster, Titel, Jahr, ★ Bewertung, Flatrate-Logos, sonst „Leihen/Kaufen“ bzw. „Derzeit nicht im Streaming“). Details pro Item parallel nachladen (max. 6 gleichzeitig).
  3. **Suche**: Ergebnisse als Kacheln mit „+ Watchlist“ / „✓ Auf der Liste“.
  4. **Detail-Dialog** (`<dialog>`): Beschreibung, Laufzeit bzw. Staffeln, Genres, Anbieter gruppiert (Abo / Kostenlos / Leihen / Kaufen) mit JustWatch-Link, Trailer-Link (YouTube, de bevorzugt), Button „Gesehen ✓ – von Liste entfernen“.
- 401 → `clearSession()`, Einrichtung mit Hinweis. Andere Fehler → Toast.
- Dunkles Design, CSS-Variablen, Raster `repeat(auto-fill, minmax(150px, 1fr))`.
- Alle API-Texte per `textContent`.

- [ ] Step 1: Implementieren.
- [ ] Step 2: Lokal mit `python3 -m http.server` starten, im Browser öffnen, Konsole fehlerfrei.
- [ ] Step 3: Commit.

### Task 4: End-to-End-Check und Veröffentlichung

**Files:**
- Create: `tests/e2e.mjs` (Playwright, TMDB-Routen gemockt), `README.md` (Einrichtung auf Deutsch)

- [ ] Step 1: e2e-Skript: Einrichtung → Login-Rückkehr simulieren → Dashboard zeigt 2 Titel (einer mit Netflix, einer ohne Anbieter & ohne Poster, Titel enthält `<b>` als Text) → Filter „Serien“ → Suche „dune“ → hinzufügen sendet POST → Detail → „Gesehen“ entfernt Kachel → 401 führt zur Einrichtung. Screenshots in 390 px und 1280 px.
- [ ] Step 2: `node tests/e2e.mjs` → alle Checks OK.
- [ ] Step 3: Commit, nach GitHub pushen, GitHub Pages (Branch `main`, Ordner `/`) aktivieren.
