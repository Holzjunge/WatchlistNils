# Watchlist v5 Implementation Plan – Statistik-Seite (Jahresrückblick)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Eine Statistik-Unterseite von Gesehen im Jahresrückblick-Stil mit Jahr-Wähler, Karten zum Wischen, SVG-Diagrammen und Top-Listen. Grundlage sind echte Seh-Daten, die ab jetzt gespeichert werden (Dialog und Import).

**Nutzer-Entscheidungen** (vollständig in `/root/.claude/plans/gr-ndlich-git-ist-jetzt-sequential-hamming.md`):
- **Inhalte:** Genres, Top-Listen inklusive Schauspieler und Regie, Jahrzehnte, Produktionsland.
- **Gewichtung:** nach Stunden, mit Umschalter „nach Titeln“.
- **Datum:**
  - Im Gesehen-Dialog änderbar, vorbelegt mit heute. Bei Serien „von … bis …“.
  - Der Import übernimmt das Datum aus der Datei.
  - Bei Serien werden die Stunden tagesgenau über den Zeitraum verteilt.
  - Ein Re-Import trägt bei schon gesehenen Titeln nur das Datum nach.
- **Seite:** Unterseite von Gesehen (die Stunden-Box ist antippbar), Jahr-Wähler mit Jahren und „Alle Zeiten“.

**Tech Stack:** ES-Module ohne Build, TMDB v3/v4, `node --test`, Playwright-e2e mit gemocktem TMDB (`tests/e2e.mjs` ruft `tests/e2e-friends.mjs` und `tests/e2e-import.mjs` auf).

## Global Constraints
- **Sprache und Daten:** Die Oberfläche ist Deutsch. TMDB wird mit `language=de-DE` abgefragt.
- **Repo und Pfade:** Kein Token im Repo. Nur relative Pfade (GitHub Pages `/WatchlistNils/`).
- **Layout und Code:** Ab 360 px gibt es kein horizontales Scrollen der Seite (interne Scroller sind erlaubt). Keine Datei in `js/` über ~400 Zeilen.
- **Ausgabe:** Fremde Daten nur per `textContent`. Bilder nur über die TMDB-Bildbasis (`image.tmdb.org`). Keine Fremdbibliotheken: Diagramme sind selbst gezeichnetes SVG. Vor dem Bau der Diagramme den Skill `dataviz` laden.
- **Datumsformat:** Im Kommentar der privaten Details-Liste stehen `"a"` (von) und `"b"` (bis; nur bei Serien und nur wenn ≠ a), im Format ISO `JJJJ-MM-TT`. Die Parser sind tolerant: Ungültiges wird ignoriert, `b < a` wird getauscht. Seen-Einträge bekommen `from`/`to` (ISO oder `null`).
- **Datum bleibt privat:** Das öffentliche Freundes-Profil (`buildShareEntries`) enthält **kein** Datum.
- **Kein Datenverlust:**
  - Beim Schreiben eines Kommentars bleiben die anderen Felder (`s`, `n`, `a`, `b`) erhalten.
  - Nachtragen schreibt nur Kommentare, nie eine Bewertung.
  - Titel, die schon ein Datum haben, werden beim Nachtragen nicht verändert.
- **localStorage:** Alle Zugriffe in try/catch. Bei Quota-Fehlern nur dann kürzen, wenn der Fehler wirklich QuotaExceeded ist (Muster aus `js/runtimeCache.js`).
- **Bestehende Statistik:** Die Gesamtsummen auf Gesehen ändern sich durch diese Arbeit nicht. Tests prüfen das.

## Review Focus
- **Kommentar-Rundlauf:** alte Kommentare ohne a/b bleiben gültig. Dialog-Speichern und Import erhalten fremde Felder.
- **Verteilung:** Summe der Monatsanteile = Gesamtminuten, auch über Jahresgrenzen. Bei a = b fällt alles in einen Monat. Rewatches werden mitverteilt.
- **Jahr-Filter:** Titel ohne Datum zählen nur bei „Alle Zeiten“.
- **Besetzung nachladen:** Pool/429, Abbruch beim Verlassen, Cache, Seite bleibt bedienbar.

---

### Task 1: Datum im Datenmodell und im Gesehen-Dialog

**Files:** `js/stats.js`, `tests/stats.test.js`, `js/views/seen.js` (`seenFromRated`), `js/views/seenDialog.js`, `index.html`, `css/style.css`, `js/share.js` + `tests/share.test.js` (Test: kein Datum im Profil).

**Interfaces:**
- `parseSeenComment(str) → {seasons, count, from, to}`
- `formatSeenComment({seasons, count, from, to}) → string|null`
- `isoDate(s) → string|null`

**Dialog:**
- Feld „Gesehen am“ (`type=date`). Vorbelegt mit dem gespeicherten `from`; bei einem neuen Gesehen-Eintrag mit heute (`today()` aus `actions.js`); bei einem bestehenden Eintrag ohne Datum leer.
- Bei Serien die Felder „von“ und „bis“. Leeres „bis“ bedeutet gleich „von“.
- Ein leeres Feld steht für „ohne Datum“.
- Gespeichert wird über den vorhandenen Kommentar-Pfad (inklusive `seenCommentsFailed`-Verhalten und `forgetPending`).
- Ist ein vorhandener Kommentar nur das Datum (Film ohne s/n), wird er gesetzt bzw. entfernt wie bisher.

- [ ] Tests zuerst: Rundlauf, Altformat, ungültige Daten, Tausch b<a, b weglassen wenn = a, Share ohne Datum.
- [ ] Implementieren. Dialog gemockt mit Playwright prüfen (Skript im Scratchpad).
- [ ] `npm test` und `node tests/e2e.mjs` grün, anschließend `git checkout -- tests/screenshots`. Commit.

### Task 2: Import mit Datum und „Datum nachtragen“

**Files:** `js/importParse.js` (`firstDate`; bei > 400 Zeilen Hilfsfunktionen auslagern), `js/importModel.js` (Entwurf mit Daten), `js/views/importSave.js`, `js/views/importReview.js`/`importRow.js`, `tests/importParse.test.js`, `tests/e2e-import.mjs`.

**Speichern:**
- Bei Serien wird `a = firstDate` und `b = lastDate` gespeichert, bei Filmen `a = lastDate`.
- Bei schon gesehenen und bewusst angehakten Titeln bleibt ein vorhandenes Datum erhalten.

**Nachtragen:**
- Schalter im Vorschau-Kopf: „Bei schon gesehenen Titeln das Datum nachtragen“ (Standard an).
- Betroffen sind schon gesehene Titel **ohne** gespeichertes `from`, deren Gruppe ein Datum hat und die **nicht** angehakt sind. Sie bekommen in der Zeile den Hinweis „Datum wird nachgetragen“.
- Beim Import werden für sie nur Kommentare geschrieben, über die Pending- und Batch-Mechanik. Dabei bleiben `s` und `n` aus `state.seenComments` erhalten. Es wird **keine** Bewertung gesendet und **keine** Watchlist-Änderung gemacht.
- Der Import-Knopf zählt diese Titel mit: „Importieren (7) · 40 Daten“. Er ist auch aktiv, wenn es nur Daten nachzutragen gibt.
- Die Bestätigung nennt die Anzahl.
- Am Ende steht in der Zusammenfassung „X Daten nachgetragen“.

- [ ] Unit-Tests (`firstDate`, Netflix-Datumsformate).
- [ ] Implementieren.
- [ ] `tests/e2e-import.mjs` erweitern:
  - neuer Titel → Kommentar mit a/b
  - schon gesehener Titel ohne Datum → nur Kommentar `{"s":…,"a":…,"b":…}`, keine Bewertung
  - Titel mit vorhandenem Datum → unverändert
- [ ] Beide Suites grün. Commit.

### Task 3: Zusatzdaten und reine Statistik-Logik

**Files:** `js/runtimeCache.js` (+ Test), neu `js/creditsCache.js` (+ Test), `js/tmdb.js` (`getCredits`, + Test), neu `js/insights.js` + `tests/insights.test.js`; bei Bedarf die Laufzeit-Berechnung aus `js/views/seen.js` nach `js/stats.js` verschieben, ohne Verhaltensänderung.

**Laufzeit-Cache erweitern:**
- `genres` `[{id, name}]`
- `countries` (ISO-Codes: bei Filmen `production_countries[].iso_3166_1`, bei Serien `origin_country`)
- bei Serien `created_by` `[{id, name}]`
- Cache-Version anheben (alte Einträge sind dann Misses).

**`getCredits(type, id)`:**
- movie → `/movie/{id}/credits`, Ergebnis `{cast: Top 10 nach order [{id, name, profile_path}], directors: [{id, name}]}` (job „Director“).
- tv → `/tv/{id}/aggregate_credits`, Ergebnis `cast` Top 10 nach `total_episode_count` (mit diesem Feld). `directors` leer, Regie kommt dann aus `created_by`.

**`creditsCache.js`:**
- localStorage `watchlist.creditsCache`, TTL 90 Tage, Quota-Behandlung wie bei `runtimeCache`.
- Funktionen `getCreditsInfo(key)` und `putCreditsInfo(key, data)`.

**`js/insights.js` (rein):**
- Eingaben: Seen-Einträge (mit `from`, `to`, `count`, `seasons`, `mediaType`, `year`, `key`, `title`, `poster`), die Laufzeit-Infos (`state.seenRuntime` bzw. Minuten je Key) sowie die Cache-Daten für Genres, Länder und Credits.
- `allocate(entry, minutes) → Map<"JJJJ-MM", min>`: tagesgenau anteilig über `from…to`. Ohne Datum leer.
- `yearsWithData(...)`
- `summarize({entries, minutesByKey, info, credits, year|null}) → {minutes, days, movies, shows, episodes, rewatchMinutes, undated, topMonth, monthly[], genres{movie,tv,all}×{hours,titles}, decades[], countries[], topShows[], rewatchChamps[], longestMovies[], actors[], directors[]}`. Dabei gilt:
  - Bei einem Jahr nur die Anteile aus diesem Jahr; ein Titel zählt, wenn sein Anteil > 0 ist.
  - Mehrere Genres bzw. Länder teilen sich die Minuten gleichmäßig.
  - Genres: Top 8 + „Sonstige“.
  - Personen erst ab 2 Titeln, sortiert nach Titelanzahl, dann nach Minuten.
  - Bei „Alle Zeiten“ liefert `monthly` Jahreswerte.
- Hilfsfunktionen: `flagEmoji(iso)`, `countryName(iso)` (`Intl.DisplayNames` mit Fallback auf den ISO-Code).

- [ ] Tests zuerst:
  - Verteilung über die Jahresgrenze, Summe gleich Gesamtminuten, a = b
  - Jahr-Filter und Titel ohne Datum
  - Genre-Teilung und beide Gewichtungen
  - Schwelle für Personen
  - Länder-Teilung
  - Fake-fetch für `getCredits`
  - Cache-Version und TTL
  - unveränderte Gesamtsummen der bestehenden Gesehen-Statistik
- [ ] Implementieren, `npm test` grün, Commit.

### Task 4: Statistik-Seite

**Files:** neu `js/views/insights.js` + `js/views/insightsCharts.js` (SVG), `index.html` (`#insights-view` im Gesehen-Bereich wie `#import-view`), `js/views/seen.js` (Stunden-Box antippbar: „Statistik ansehen →“), `js/app.js`, `css/style.css`.

**Kopf:**
- „← Zurück“.
- Jahr-Chips „2026 · 2025 · … · Alle Zeiten“. Standard ist das aktuelle Jahr, wenn es dafür Daten gibt, sonst „Alle Zeiten“.
- Hinweis „N Titel ohne Datum – nachtragen über Import oder im Gesehen-Dialog“.

**Rückblick-Karten:**
- Horizontaler Scroller mit `scroll-snap`, Punkte-Indikator, ab 900 px Raster.
- Karten:
  1. Stunden (≈ Tage) mit Filmen, Serien und Folgen
  2. Lieblingsgenre in %
  3. Meistgeschaute Serie (Poster und Stunden)
  4. Stärkster Monat
  5. Lieblingsschauspieler (Foto und Anzahl Titel)
  6. Lieblingsjahrzehnt
  7. Top-Land mit Flagge
  8. Rewatch-Champion
- Karten ohne Daten werden ausgelassen.

**Diagramme und Listen:**
- Balken: Stunden pro Monat bzw. pro Jahr.
- Genres als horizontale Balken, mit Umschalter Stunden/Titel und Alle/Filme/Serien.
- Jahrzehnte.
- Länder mit Flagge.
- Top-Listen mit Postern bzw. Profilbildern:
  - meiste Stunden (Serien)
  - Rewatches
  - längste Filme
  - Schauspieler
  - Regie bzw. Serien-Schöpfer
- Ein Klick auf einen Titel öffnet die Detailansicht (`openDetail`).

**Daten laden:**
- Fehlende Laufzeit- und Genre-Infos kommen aus dem vorhandenen Laufzeit-Ladevorgang.
- Credits werden beim Öffnen für fehlende Titel über `pooled` nachgeladen, mit Fortschritt „Lade Besetzung x / y …“.
- Beim Verlassen der Seite wird das Laden abgebrochen. Ein 401 geht an `handleError`, andere Fehler werden still übersprungen.
- Neu gerechnet wird bei `seenChanged`/`statsChanged`, solange die Seite offen ist, gedrosselt.
- Solange `currentTotals().complete` falsch ist, steht dort „wird berechnet …“.

**Darstellung:** Dunkles Design wie in der App, mit vorhandenen Tokens. Diagramme mit Achsen bzw. Beschriftung lesbar, Zahlen deutsch formatiert (`toLocaleString("de-DE")`).

- [ ] Vor dem Bau den Skill `dataviz` laden.
- [ ] Implementieren.
- [ ] Gemockt per Playwright prüfen (Scratchpad):
  - Jahr-Wechsel ändert die Zahlen
  - Umschalter funktionieren
  - Besetzung wird mit Fortschritt nachgeladen
  - 360 px ohne horizontales Scrollen
  - keine Konsolenfehler
- [ ] Screenshots selbst ansehen.
- [ ] Beide Suites grün, Commit.

### Task 5: e2e, Screenshots, README

**Files:** neu `tests/e2e-insights.mjs` (von `tests/e2e.mjs` aufgerufen), `tests/e2e-import.mjs` falls nötig, `README.md`, `tests/screenshots/statistik-390.png`, `statistik-1280.png`.

- [ ] e2e:
  - Datum im Dialog wird gespeichert (Kommentar mit a/b)
  - Jahr-Wähler: Zahlen entsprechen den aus dem Mock berechneten Werten (Rechnung im Kommentar), inklusive einer Serie über die Jahresgrenze
  - „ohne Datum“ zählt nur bei „Alle Zeiten“
  - Genre-Umschalter
  - Besetzung nachgeladen, Lieblingsschauspieler korrekt
  - 360 px
  - keine Konsolenfehler
- [ ] Screenshots (dsf 2, Viewport).
- [ ] README-Abschnitt „Statistik“: Datum (Dialog, Import, Nachtragen per Re-Import), Jahr-Wähler, Gewichtung nach Stunden, Grenzen (Rewatches ohne eigenes Datum; Titel ohne Datum nur bei „Alle Zeiten“; Besetzung wird beim ersten Öffnen geladen).
- [ ] Beide Suites grün. Commit.
