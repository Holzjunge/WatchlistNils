# Watchlist

Eine persönliche Merkliste für Filme und Serien. Die Seite zeigt auf einen Blick, was auf deiner Liste steht und **bei welchem Streaming-Anbieter in Deutschland** es gerade läuft (Netflix, Disney+ usw.).

Die Seite: https://holzjunge.github.io/WatchlistNils/

Die Liste selbst liegt in deinem kostenlosen TMDB-Konto. Dadurch ist sie auf allen Geräten gleich, und es wird keine eigene Datenbank gebraucht.

## Einmalige Einrichtung (pro Gerät)

1. Lege ein kostenloses Konto bei [themoviedb.org](https://www.themoviedb.org/) an (falls noch nicht vorhanden).
2. Öffne dort **Einstellungen → API** und kopiere den **API-Lesezugriffstoken** (der lange Token, nicht der kurze API-Schlüssel). Wenn du noch keinen hast, beantrage den API-Zugang dort (privater Gebrauch).
3. Öffne https://holzjunge.github.io/WatchlistNils/ und füge den Token ins Feld ein.
4. Klicke auf **„Mit TMDB anmelden“**, bestätige bei TMDB die Freigabe und du landest wieder auf der Seite. Fertig.

Auf jedem weiteren Gerät (Handy, Tablet, Laptop) wiederholst du diese vier Schritte einmal. Hattest du früher nur den kurzen API-Schlüssel eingegeben, meldet dich die Seite einmal neu an und fragt dann nach dem Lesezugriffstoken.

**Zum Token:** Er wird nur im Browser des jeweiligen Geräts gespeichert (lokaler Speicher). Er steht nie im Repository und wird nirgendwohin hochgeladen außer an TMDB selbst.

## Benutzung

- **Suchen:** Titel oben ins Suchfeld tippen. Treffer sind Filme und Serien.
- **Hinzufügen:** Bei einem Treffer auf **„+ Watchlist“** tippen. Der Titel erscheint sofort in „Meine Liste“.
- **Filtern:** Über der Liste kannst du nach **Alle / Filme / Serien** und nach **Anbieter** filtern (z. B. nur Netflix).
- **Details:** Auf ein Poster tippen. Dort siehst du Beschreibung, Genre, Laufzeit bzw. Staffeln, alle Anbieter (Abo, kostenlos, Leihen, Kaufen) und einen Trailer-Link.
- **Gesehen:** Im Detailfenster auf **„Gesehen ✓ – von Liste entfernen“** tippen. Der Titel verschwindet von der Liste.
- **Abmelden:** Oben rechts. Beim nächsten Mal ist nur die TMDB-Anmeldung nötig, der Token bleibt gespeichert.

Wenn die Anmeldung abläuft oder der Token ungültig ist, zeigt die Seite automatisch wieder die Einrichtung.

## Tests ausführen (optional)

```
npm test              # schnelle Tests der Logik und des TMDB-Clients
node tests/e2e.mjs    # kompletter Durchlauf im Browser (benötigt Playwright)
```

Der Browser-Test startet einen eigenen kleinen Server, ersetzt alle TMDB-Antworten durch Testdaten und braucht daher weder Internet noch einen echten Schlüssel. Er legt auch die Screenshots in `tests/screenshots/` ab.

## Technik

Reine statische Seite (HTML, CSS, JavaScript-Module) ohne Build-Schritt, ausgeliefert über GitHub Pages.

## Quellen

- Diese Seite nutzt die TMDB-API, ist aber nicht von TMDB unterstützt oder zertifiziert. Filmdaten und Bilder stammen von [TMDB](https://www.themoviedb.org/).
- Streaming-Verfügbarkeit: Daten von [JustWatch](https://www.justwatch.com/).
