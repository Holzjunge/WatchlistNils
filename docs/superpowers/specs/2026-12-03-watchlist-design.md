# Watchlist – Design

## Zweck
Persönliche Watchlist für Filme und Serien. Titel suchen (Infos von TMDB), zur Liste hinzufügen,
im Dashboard sehen, was man schauen will und wo es in Deutschland streambar ist.
Zunächst nur ein Nutzer, aber auf mehreren Geräten (Handy, Laptop) mit derselben Liste.

## Ziele
- Suche nach Filmen und Serien (deutsche Texte), Hinzufügen per Klick.
- Dashboard mit Kacheln: Poster, Titel, Jahr, Bewertung, Streaming-Anbieter (DE).
  Flatrate hervorgehoben, Leihen/Kaufen darunter. Filter nach Anbieter und Film/Serie.
- Detailansicht: Beschreibung, Laufzeit bzw. Staffeln, Trailer-Link.
- „Gesehen“ entfernt den Titel von der Liste.
- Synchron über Geräte.

## Nicht-Ziele
- Geteilte Listen mit anderen (evtl. später, dann Speicher auf eigene DB umstellen).
- Eigener Server / Backend.

## Anti-Ziele
- API-Schlüssel im öffentlichen Code.

## Ansätze
- **A (gewählt): Statische Seite + TMDB-Konto als Speicher.** Liste liegt in der TMDB-Watchlist
  des Nutzers; Login über TMDB (v3 request token → session id). Kein Backend, kostenlos, sync automatisch.
- B: Statische Seite + eigene Datenbank (Supabase). Flexibler für geteilte Listen, mehr Einrichtung.
- C: Claude-Artefakt. Unklar, ob externe Abrufe zu TMDB erlaubt sind; an Claude gebunden.

## Technik (Entscheidungen von Claude)
- Reines HTML/CSS/JavaScript ohne Build-Schritt, gehostet auf GitHub Pages.
- API-Schlüssel und TMDB-Session werden im Browser (localStorage) gespeichert, einmal pro Gerät.
- Dunkles, mobiltaugliches Design.
- Pflicht-Hinweis: TMDB-Attribution und „Streaming-Daten von JustWatch“.
