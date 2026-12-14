# Watchlist

Eine persönliche Merkliste für Filme und Serien. Die Seite zeigt auf einen Blick, was auf deiner Liste steht und **bei welchem Streaming-Anbieter in Deutschland** es gerade läuft (Netflix, Disney+ usw.).

Die Seite: https://holzjunge.github.io/WatchlistNils/

Die Liste selbst liegt in deinem kostenlosen TMDB-Konto. Dadurch ist sie auf allen Geräten gleich, und es wird keine eigene Datenbank gebraucht.

## Einmalige Einrichtung (pro Gerät)

1. Lege ein kostenloses Konto bei [themoviedb.org](https://www.themoviedb.org/) an (falls noch nicht vorhanden).
2. Öffne dort **Einstellungen → API** und kopiere den **API-Lesezugriffstoken** (der lange Token, nicht der kurze API-Schlüssel). Wenn du noch keinen hast, beantrage den API-Zugang dort (privater Gebrauch).
3. Öffne https://holzjunge.github.io/WatchlistNils/ und füge den Token ins Feld ein.
4. Klicke auf **„Mit TMDB anmelden“**, bestätige bei TMDB die Freigabe und du landest wieder auf der Seite. Fertig.

Auf jedem weiteren Gerät (Handy, Tablet, Laptop) wiederholst du diese vier Schritte einmal.

**Nach diesem Update:** Die Seite braucht jetzt den langen **API-Lesezugriffstoken** (nicht mehr den kurzen API-Schlüssel) und zusätzliche Rechte, um deine Gesehen-Details zu speichern. Deshalb muss sich **jedes Gerät einmal neu anmelden** und die Freigabe bei TMDB erneut bestätigen. Hattest du früher nur den kurzen API-Schlüssel eingegeben, meldet dich die Seite automatisch einmal neu an und fragt dann nach dem Lesezugriffstoken.

**Zum Token:** Er wird nur im Browser des jeweiligen Geräts gespeichert (lokaler Speicher). Er steht nie im Repository und wird nirgendwohin hochgeladen außer an TMDB selbst.

**Wichtig:** Die Seite legt in deinem TMDB-Konto automatisch eine **private Liste „Watchlist-App: Gesehen-Details“** an. Dort merkt sie sich, bis zu welcher Staffel und wie oft du etwas gesehen hast, außerdem deine Freundesliste und deine Auswahl unter „Meine Dienste“. Bitte lösche diese Liste nicht, sonst gehen diese Angaben verloren (Sternebewertungen bleiben erhalten).

## Benutzung

- **Suchen:** Titel oben ins Suchfeld tippen. Treffer sind Filme und Serien.
- **Hinzufügen:** Bei einem Treffer auf **„+ Watchlist“** tippen. Der Titel erscheint sofort in „Meine Liste“.
- **Filtern:** Über der Liste kannst du nach **Alle / Filme / Serien** und nach **Anbieter** filtern (z. B. nur Netflix).
- **Details:** Auf ein Poster tippen. Dort siehst du Beschreibung, Genre, Laufzeit bzw. Staffeln, alle Anbieter (Abo, kostenlos, Leihen, Kaufen) und einen Trailer-Link.
- **Konto-Menü:** Der runde Knopf oben rechts öffnet **Meine Dienste**, **„Seh-Verlauf importieren“** und **Abmelden** (rot, ganz unten). Nach dem Abmelden ist beim nächsten Mal nur die TMDB-Anmeldung nötig, der Token bleibt gespeichert.
- **Menüs:** Alle Menüs (Konto, Sortieren, „…“) lassen sich auch per Tastatur bedienen: Enter oder Pfeiltaste öffnet, die Pfeiltasten wählen, Esc schließt und der Fokus springt zurück auf den Knopf. Ein Tipp daneben schließt das Menü ebenfalls.

Wenn die Anmeldung abläuft oder der Token ungültig ist, zeigt die Seite automatisch wieder die Einrichtung.

### Gesehen

Im Detailfenster auf **„Gesehen“** (mit Häkchen) tippen. Es öffnet sich ein Fenster, in dem du

- mit **Sternen (1 bis 10)** bewertest,
- bei Serien unter **„Bis Staffel …“** wählst, wie weit du gekommen bist, und
- unter **„Wie oft gesehen?“** die Anzahl einstellst (mehr als einmal = Rewatch).

Mit „Speichern“ verschwindet der Titel von der Liste und landet im Tab **Gesehen**. Dort zeigt jede Kachel Sterne, Staffelstand und bei Rewatches ein Zähler-Abzeichen (z. B. „4×“). Über das Detailfenster kannst du Angaben ändern oder den Titel mit **„Aus Gesehen entfernen“** wieder zurücknehmen.

Oben auf der Gesehen-Seite steht die **Statistik-Kachel**: groß die Stunden, die du insgesamt geschaut hast (und ungefähr Tage), ein geteilter Balken Filme/Serien mit Legende, die Rewatch-Stunden und die Zahl der Filme, Serien und Folgen. Die Stunden werden aus den Laufzeiten bei TMDB berechnet; bei Serien zählen nur die Folgen bis zu deiner gewählten Staffel, die schon erschienen sind, jeweils mal die Anzahl deiner Sichtungen.

Im Fenster gibt es außerdem **„Gesehen am“**, vorbelegt mit heute. Bei Serien sind es zwei Felder **„von“** und **„bis“** (leeres „bis“ = derselbe Tag). Ein leeres Feld heißt „ohne Datum“. Das Datum steht nur in deiner privaten Liste „Watchlist-App: Gesehen-Details“, nie im freigegebenen Profil.

### Löschen

Auf den Karten gibt es kein ✕ mehr. Gelöscht wird so:

- **Einzeln:** Poster antippen und im Detailfenster **„Von der Liste entfernen“** bzw. **„Aus Gesehen entfernen“** wählen. Der Titel verschwindet sofort. Danach erscheint 5 Sekunden lang ein Hinweis mit **„Rückgängig“**.
- **Mehrere:** Im „…“-Menü über dem Raster auf **„Auswählen“** tippen. Die Kopfzeile wird zur Auswahl-Leiste mit **Abbrechen** (Schließen-Icon), der Anzahl („2 ausgewählt“), **„Alle“** (nur die gerade gefilterten Karten, erneut tippen hebt die Auswahl auf) und einem roten **Papierkorb**. Karten antippen markiert sie, statt ihre Details zu öffnen. Die Reiterleiste unten bleibt frei. Esc, ein Tab-Wechsel, die Suche oder Abmelden beenden den Modus. Nach dem Löschen bleibt „Rückgängig“ 8 Sekunden lang verfügbar. Konnte ein Titel nicht gelöscht werden, kommt er zurück, und ein Hinweis nennt, wie viele es waren.
- **Bei Gesehen** wird auch deine **Bewertung** bei TMDB gelöscht. „Rückgängig“ stellt sie wieder her, zusammen mit Staffel, Anzahl und Datum.
- **Abmelden:** Meldest du dich ab, solange der Hinweis noch zu sehen ist, geht „Rückgängig“ nicht mehr.

### Statistik

Tippe auf der Gesehen-Kachel auf **„Statistik ansehen“**. Es öffnet sich dein Rückblick; mit **„Zurück“** kommst du wieder zu Gesehen.

**Jahr wählen:** Oben stehen die Jahre, in denen du etwas gesehen hast (z. B. „2026 · 2025“), und **„Alle Zeiten“**. Voreingestellt ist das aktuelle Jahr, wenn es dafür Daten gibt, sonst „Alle Zeiten“.

**Was du siehst:**

- **Start-Kachel** „Dein Jahr 2026“ (bzw. „Deine Watchlist-Geschichte“) mit einer Collage deiner meistgeschauten Titel und dem Knopf **„Rückblick ansehen“** (siehe unten).
- **Rückblick-Karten** zum Wischen (am Computer als Raster): Stunden (mit Filmen, Serien, Folgen), Lieblingsgenre bei Filmen und bei Serien, Lieblingsfilm, meistgeschaute Serie, stärkster Monat, Lieblingsschauspieler, Lieblingsjahrzehnt, Top-Land und Rewatch-Champion. Karten ohne Daten fallen weg.
- **Stunden pro Monat** als Säulen (bei „Alle Zeiten“ Stunden pro Jahr), auf Wunsch auch als Tabelle.
- **Genres** nach Stunden, mit Umschalter **„Titel“** (Anteil der Titel) und **Alle / Filme / Serien**.
- **Jahrzehnte** (nach Erscheinungsjahr) und **Produktionsländer**.
- **Top-Listen:** meiste Stunden (Serien), Rewatches, längste Filme, Schauspieler sowie Regie und Serien-Schöpfer (Personen ab zwei deiner Titel). Ein Tipp auf einen Titel öffnet sein Detailfenster.

**Gewichtung:** Alles zählt nach **Stunden**, nicht nach Anzahl. Hat ein Titel mehrere Genres oder Länder, teilt sich seine Zeit auf. Die Stunden einer Serie werden **tagesgenau über ihren Zeitraum** („von“ bis „bis“) verteilt. Schaust du eine Serie vom 10. Dezember bis 20. Februar, landet also ein Teil im alten und der Rest im neuen Jahr.

**Woher das Datum kommt:**

- **Im Gesehen-Fenster** unter „Gesehen am“ bzw. „von“ / „bis“.
- **Beim Import** wird das Datum aus der Datei gespeichert: bei Filmen der letzte Tag, bei Serien die erste bis letzte Folge.
- **Nachtragen:** Für Titel, die du schon vorher als gesehen markiert hattest, importierst du einfach **dieselbe Datei noch einmal**. Mit dem Schalter „Bei schon gesehenen Titeln das Datum nachtragen“ (Standard an) bekommen sie nur das Datum; Sterne, Staffel und Anzahl bleiben, wie sie sind. Titel, die schon ein Datum haben, werden nicht verändert.

**Grenzen:**

- Rewatches haben kein eigenes Datum. Sie zählen im selben Zeitraum wie die erste Sichtung.
- Titel **ohne Datum** zählen nur bei **„Alle Zeiten“**. Unter den Rückblick-Karten steht, wie viele es sind; **„… Titel ohne Datum anzeigen“** klappt die Liste auf. Ein Tipp auf einen Titel („Datum +“) öffnet das Gesehen-Fenster direkt im Datumsfeld, so trägst du das Datum gleich nach. Danach zählt der Titel im passenden Jahr mit.
- Die **Besetzung** (Schauspieler, Regie) wird beim ersten Öffnen einmal für alle gesehenen Titel geladen („Lade Besetzung …“). Bei vielen Titeln dauert das einen Moment; danach ist sie im Browser gespeichert und kommt sofort.

Screenshots: `tests/screenshots/statistik-390.png` (Statistik mit Start-Kachel).

#### Jahresrückblick als Story

**„Rückblick ansehen“** auf der Start-Kachel spielt deinen Rückblick für den gewählten Zeitraum **im Vollbild** ab, wie eine Story: nach einem kurzen Vorfilm (Countdown 3-2-1) der Vorspann „Dein Jahr …“, dann je eine Szene für Stunden, Lieblingsgenre (Filme und Serien), Lieblingsfilm, Serie, Monat, Schauspieler, Jahrzehnt, Land und Rewatch-Champion (Szenen ohne Daten fallen weg) und am Ende die **Eintrittskarte** mit allen Zahlen. Jede Szene steht etwa 6 Sekunden; die Balken oben zeigen den Fortschritt.

Das **Lieblingsgenre** erscheint als Wand aus Postern dieses Genres mit einem Anteilsbalken der Top-Genres, das **Lieblingsjahrzehnt** als Filmstreifen mit Zeitstrahl über alle Jahrzehnte und deinem ältesten Titel. Das **Top-Land** zeigt bis zu drei Länder als Stempel auf einer Reisepass-Seite; dieselben Motive stehen auch in der Kartenreihe der Statistik.

**Filme und Serien getrennt:** Der Rückblick unterscheidet zwischen Filmen und Serien. Statt eines Lieblingsgenres gibt es zwei Szenen, **„Lieblingsgenre bei Filmen“** und **„… bei Serien“**; eine Art braucht dafür mindestens 2 Titel mit Genre (hat keine Art genug, bleibt das gemeinsame Lieblingsgenre). Unter den Stunden zeigt ein **geteilter Balken**, wie viel davon Filme und wie viel Serien waren. Neu ist die Szene **„Lieblingsfilm“**: der Film mit deiner höchsten eigenen Bewertung im Zeitraum (bei Gleichstand der öfter gesehene, dann der zuletzt gesehene), mit Poster und Sternen; ohne bewertete Filme fällt sie weg. Die Säulen des Jahrzehnt-Zeitstrahls sind zweifarbig (Filme hell, Serien als Kontur), und Jahrzehnt und Länder-Stempel nennen „4 Filme · 2 Serien“. Eintrittskarte und Teilen-Bild führen Genre Filme, Genre Serien, Lieblingsfilm, Top-Serie und Lieblingsschauspieler.

- **Tippen:** rechts oder in der Mitte weiter, im linken Drittel zurück (Tippen während des Countdowns beendet ihn).
- **Gedrückt halten** pausiert, solange der Finger liegt.
- **Nach unten wischen** schließt die Story, ebenso **✕** oben rechts.
- **Tastatur:** **→** weiter, **←** zurück, **Leertaste** Pause/Weiter, **Esc** schließen.
- **Pause-Knopf** oben neben dem ✕; im Hintergrund (anderer Tab, Bildschirm aus) pausiert die Story von selbst.
- **Weniger Bewegung** (Systemeinstellung „Bewegung reduzieren“): kein Countdown, kein Hochzählen, kein Überblenden und **kein automatisches Weiterschalten**, du blätterst selbst.

**Als Bild teilen:** Auf der Eintrittskarte erstellt **„Als Bild teilen“** ein Bild (PNG, 1080 × 1920) im Look der Karte, oben mit den Postern deiner meistgeschauten Titel. Auf dem Handy öffnet sich das **Teilen-Menü** (z. B. für Nachrichten), sonst wird das Bild als `watchlist-rueckblick-2026.png` **heruntergeladen**. Das Bild enthält **nur Statistik** (Zeitraum, Stunden, Anzahl Filme/Serien/Folgen, Lieblingsgenre je Art, Lieblingsfilm, Top-Serie, Lieblingsschauspieler) – keinen Kontonamen, keine E-Mail und keinen Schlüssel.

Screenshots: `tests/screenshots/story-intro-390.png` (Vorspann), `tests/screenshots/story-390.png` (Szene der Story), `tests/screenshots/share-ticket.png` (geteiltes Bild).

### Seh-Verlauf importieren

Im Konto-Menü oben rechts mit **„Seh-Verlauf importieren“** (oder im Tab **Gesehen** im „…“-Menü mit **„Importieren“**) holst du deinen bisherigen Verlauf aus Netflix, Prime Video oder Disney+ in die App, statt jeden Titel einzeln einzutragen.

**Datei holen:**

- **Netflix:** netflix.com → Konto → Profil wählen → **Wiedergabeaktivität** → ganz unten **„Alle herunterladen“**. Du bekommst `NetflixViewingHistory.csv`. Auch der vollständige Datenexport von Netflix (`ViewingActivity.csv`) funktioniert; dort wählst du vor dem Erkennen, wessen Profil importiert werden soll.
- **Prime Video:** Bei Amazon unter **„Meine Daten anfordern“** die Kategorie Prime Video anfordern. Im ZIP, das per E-Mail kommt, die CSV-Datei mit dem Wiedergabeverlauf auswählen.
- **Disney+:** Über eine Datenschutz-Anfrage (Auskunft über deine Daten) bei Disney+. In der Antwort die CSV-Datei mit dem Wiedergabeverlauf verwenden (falls als CSV enthalten).

> **Datenschutz:** Die Datei wird nur in deinem Browser gelesen und nirgends hochgeladen. An TMDB gehen nur die Titelnamen (für die Suche) und danach deine Bewertungen. Hast du dein Profil freigegeben, zeigt es die importierten Titel danach auch öffentlich; die App weist dich vor dem Speichern darauf hin.

**Vorschau:** Die App fasst Folgen zu Serien zusammen (mit der höchsten Staffel aus der Datei), sucht jeden Titel bei TMDB und zeigt eine Liste zum Prüfen:

- **Sterne** vergibst du direkt in der Liste. Angehakte Titel **ohne Sterne werden mit 6 Sternen** gespeichert.
- Ist das Häkchen **„übernehmen“** entfernt, wird der Titel übersprungen und gar nicht gespeichert.
- **„unsicher“** heißt: Der Treffer passt nicht eindeutig. Mit **„Anderer Treffer“** wählst du eine Alternative oder suchst selbst. Titel ohne Treffer stehen unten und lassen sich dort zuordnen.
- **„Aufteilen“** trennt eine Gruppe, die die App fälschlich als eine Serie erkannt hat, in einzelne Titel.
- Titel, die du **schon gesehen** hast, sind markiert und nicht angehakt. Deine bisherige Bewertung bleibt, außer du hakst sie bewusst an und vergibst neue Sterne (ohne neue Sterne bleiben die bisherigen).

Mit **„N Titel importieren“** werden die Bewertungen gespeichert; bei Serien zusätzlich „Bis Staffel …“. Titel, die noch auf deiner Watchlist stehen, werden von dort entfernt. Was nicht gespeichert werden konnte, steht danach in einer Liste mit **„Erneut versuchen“**.

**Entwurf:** Deine Auswahl und Sterne werden laufend im Browser gemerkt (je TMDB-Konto). Du kannst die Seite schließen und später mit **„Angefangenen Import fortsetzen“** weitermachen. Der Entwurf bleibt nur auf diesem Gerät; mit **„Verwerfen“** löschst du ihn.

**Grenzen:**

- Netflix wird zuverlässig erkannt. Prime Video und Disney+ ändern ihre Exporte öfter; sie werden nach bester Mühe erkannt. Passt etwas nicht, wählst du die Spalten (Titel, ggf. Staffel und Folge) selbst.
- Rewatches erkennt der Import nicht. Die Anzahl trägst du danach im Detailfenster des Titels unter „Wie oft gesehen?“ ein.

### Vorschläge

Der Tab **Vorschläge** hat oben einen Umschalter: **„Neu entdecken“** zeigt Titel, die du noch nicht kennst, **„Nochmal schauen“** zeigt deine Lieblinge zum Wiedersehen. Die App merkt sich, welchen Bereich du zuletzt offen hattest.

„Neu entdecken“ hat zwei Abschnitte:

- **Für dich:** Empfehlungen von TMDB, ausgehend von deinen gut bewerteten Titeln (ab 7 Sternen, höhere zählen stärker, kürzlich Gesehenes auch) und einigen Titeln deiner Liste. Die Ausgangstitel werden jeden Tag leicht durchgemischt, deshalb sieht die Auswahl nicht immer gleich aus. Bei jedem Vorschlag steht, warum er auftaucht („Weil du … mochtest“). Unten holt **„Mehr laden“** weitere Vorschläge.
- **Neu & beliebt für dich:** neue, gerade beliebte Titel der letzten Jahre aus deinen Lieblingsgenres, dazu passende Titel aus dem TMDB-Trend.

Die App lernt aus deinen Bewertungen, welche Genres du magst und welche du meidest, und sortiert danach. Unbekanntes fällt weg: Filme brauchen mindestens 500 Stimmen bei TMDB, Serien 200, die Wertung muss mindestens 6,5 sein (ganz neue Titel brauchen weniger Stimmen). Neuere Titel bekommen einen kleinen Vorsprung, alte Klassiker bleiben nur, wenn sie sehr bekannt sind. Titel, die schon auf deiner Liste stehen oder die du gesehen hast, werden nicht vorgeschlagen.

- Mit dem runden **„+“** unten rechts auf dem Poster setzt du einen Vorschlag direkt auf deine Liste. Danach zeigt der Knopf ein Häkchen, und die Karte bleibt stehen, bis die Vorschläge neu laden; erneut tippen nimmt den Titel wieder von der Liste.
- **Kein Interesse:** Der kleine runde Knopf mit dem durchgestrichenen Auge oben rechts auf dem Poster blendet den Vorschlag aus. Ein Hinweis bietet einige Sekunden lang „Rückgängig“. Die Genres des Titels rücken dabei ein wenig nach hinten.
- **Genres ausblenden:** Im **„…“-Menü** wählst du Genres, die nie vorgeschlagen werden sollen. **„Ausgeblendete Titel zurücksetzen“** holt alle mit „Kein Interesse“ ausgeblendeten Titel zurück (mit Rückfrage).

Ausgeblendete Titel und Genres liegen in der Beschreibung deiner privaten Liste „Watchlist-App: Gesehen-Details“ und gelten so auf allen deinen Geräten.

### Nochmal schauen

Unter **„Nochmal schauen“** stehen Titel, die du mit **8 oder mehr** bewertet und seit mindestens einem Jahr nicht gesehen hast, in waagerechten Reihen zum Durchwischen (auf dem Computer mit den Pfeil-Knöpfen neben der Überschrift):

- **Deine Lieblinge:** deine 9er und 10er, die du schon am öftesten gesehen hast, zuerst, danach die, die am längsten her sind.
- **Passt zur Jahreszeit:** im Dezember Weihnachtliches, im Oktober Horror und Mystery, im Sommer Abenteuer und Komödien. In den anderen Monaten oder ohne Treffer fehlt die Reihe.
- **Lange nicht gesehen:** Filme mit Datum, die am längsten her sind.
- **Serien für einen neuen Durchlauf:** abgeschlossene Serien (ist der Status unbekannt, auch andere).

Jeder Titel steht höchstens in einer Reihe, eine Reihe erscheint erst ab 3 Titeln. Unter jeder Karte steht, wann du den Titel zuletzt gesehen hast, und deine Sterne („Vor 6 Jahren gesehen · ★ 9“; ohne Datum „Gesehen: unbekannt“). Titel ohne Datum zählen wie vor drei Jahren gesehen (bei „Lange nicht gesehen“ fehlen sie).

- Das runde **„+“** setzt den Titel auf deine Watchlist.
- **„Gerade geschaut“** zählt einen weiteren Durchgang (Anzahl + 1) und setzt das Datum auf heute (bei Filmen „gesehen am“, bei Serien „bis“). Die Karte verschwindet dann aus den Reihen; ein Hinweis bietet einige Sekunden lang „Rückgängig“ und stellt Anzahl und Datum wieder her. Stand der Titel auf deiner Watchlist, kommt er dabei auch dorthin zurück.

Hast du noch nichts mit 8 oder mehr bewertet, steht dort „Noch keine Rewatch-Tipps“. Für „Nochmal schauen“ fragt die App keine neuen Vorschläge bei TMDB an, nur die Streaming-Anbieter der Karten, die du gerade siehst.

### Freunde

Im Tab **Freunde** vergleichst du dich mit Freunden, die die App ebenfalls nutzen.

**Dein Profil** steht oben als Visitenkarte. Solange es nicht freigegeben ist, steht dort das Formular mit dem Hauptknopf **„Profil freigeben“**. Danach zeigt die Karte deinen Namen groß und darunter „Freigegeben · aktualisiert 21:03“, dazu den Hauptknopf **„Link teilen“**. Seltenes liegt im **„…“-Menü** der Karte: **„Jetzt aktualisieren“** und **„Freigabe beenden“** (rot).

**Profil freigeben:** Auf der Karte gibst du einen Anzeigenamen ein (vorbelegt mit deinem TMDB-Benutzernamen), setzt das Häkchen bei „Verstanden“ und tippst auf **„Profil freigeben“**. Die App legt dafür bei TMDB eine **öffentliche** Liste „Watchlist-App: Profil“ an und hält sie automatisch aktuell (wenige Sekunden nach jeder Änderung; mit „Jetzt aktualisieren“ im „…“-Menü auch sofort).

> **Datenschutz:** Die Profil-Liste ist öffentlich. Jeder mit dem Link sieht deine gesehenen Titel, deine Sterne und deine Watchlist. Die Liste erscheint auch in deinem TMDB-Profil. Mit veröffentlicht werden außerdem deine Summen (Stunden, Filme, Serien, Folgen, Rewatch-Stunden, Anzahl auf der Watchlist) sowie gewählte Staffeln und Rewatch-Anzahlen je Titel.
>
> Der Anzeigename lässt sich nach dem Freigeben nicht ändern. Dafür die Freigabe beenden und neu freigeben.

**Link teilen:** Mit **„Link teilen“** schickst du deinen Profil-Link (…`#freund=` und eine Nummer) per Messenger oder kopierst ihn.

**Gegenseitig:** Freundschaften sind nicht automatisch beidseitig. Jeder gibt sein eigenes Profil frei und schickt dem anderen seinen Link. Nur wer freigegeben hat, kann von anderen verglichen werden.

**Freund hinzufügen:** Einfach den Link eines Freundes öffnen und die Rückfrage bestätigen. Oder unter „Freunde“ den Link oder nur die Nummer einfügen und auf „Hinzufügen“ tippen. Deine Freundesliste wird in deiner privaten TMDB-Liste „Watchlist-App: Gesehen-Details“ gespeichert (zusammen mit „Meine Dienste“). Sie ist deshalb auf allen deinen Geräten gleich.

**Der Vergleich** („Du vs. Name“) zeigt:

- **Stunden-Duell:** geschaute Stunden (mit Tagen), Filme, Serien, Folgen, Rewatch-Stunden und Titel auf der Watchlist, jeweils mit Gewinner. Die Werte des Freundes stammen von seiner letzten Aktualisierung („Stand: …“).
- **Geschmacks-Match:** Für alle Titel, die ihr beide mit Sternen bewertet habt, zählt der Unterschied eurer Sterne. Match = 100 % × (1 − durchschnittlicher Unterschied ÷ 9). Ab 3 gemeinsamen Titeln gibt es eine Prozentzahl. Dazu kommen Listen, wo ihr euch einig seid und wo eure Meinungen auseinandergehen.
- **Ihr beide:** Im Look des Jahresrückblicks zeigen Karten euren gemeinsamen Favoriten (höchste Sternsumme), den größten Streitfall (ab 3 Sternen Unterschied) und alle Titel, die ihr beide gesehen habt, und das Duell endet mit einem Spielstand wie „Lena gewinnt 4:2“.
- **Tipps:** Titel, die dein Freund mit mindestens 7 Sternen bewertet hat und die du weder gesehen noch auf deiner Liste hast. Mit dem runden **„+“** auf dem Poster übernimmst du einen Tipp direkt.

Ist das Profil eines Freundes nicht mehr freigegeben, zeigt die App „Dieses Profil ist nicht mehr freigegeben“. Du kannst ihn dann entfernen.

**Freigabe beenden:** **„Freigabe beenden“** im „…“-Menü der Profil-Karte löscht deine Profil-Liste bei TMDB, nachdem du bestätigt hast. Freunde sehen dein Profil danach nicht mehr. Du kannst später jederzeit neu freigeben.

Bitte die Liste „Watchlist-App: Profil“ **nicht von Hand bei TMDB ändern**. Die App überschreibt sie beim nächsten Abgleich, und fehlerhafte Einträge stören den Vergleich.

### Meine Dienste und Links zu den Diensten

Mit **„Meine Dienste“** (im Konto-Menü oben rechts oder im „…“-Menü über der Liste) wählst du einmal deine Abos aus, z. B. Netflix und Disney+. Die Auswahl steht in deiner privaten Liste „Watchlist-App: Gesehen-Details“ und gilt damit auf allen Geräten. Ohne Auswahl gelten alle Streaming-Dienste. Die Auswahl nutzen „Was schaue ich heute?“ („Nur meine Dienste“) und „Neu verfügbar“.

**Antippen eines Dienst-Logos** (auf der Karte oder in den Details) öffnet die **Suche dieses Dienstes** mit dem Titel, z. B. die Netflix-Suche nach „Dune“. Das klappt bei Netflix, Prime Video, Disney+, Apple TV+, WOW, RTL+, Joyn, Paramount+, MagentaTV, ARD und ZDF. Bei Diensten ohne bekannte Suche (z. B. Sky Go) öffnet sich stattdessen die Angebotsseite von TMDB/JustWatch zum Titel. Das Logo öffnet nie die Details, ein Tipp aufs Poster schon.

### Sortieren

Über „Meine Liste“ und „Gesehen“ öffnet der **Sortier-Knopf** (Pfeile-Icon) ein Menü; die aktuelle Wahl hat ein Häkchen. Zur Wahl stehen Zuletzt hinzugefügt (Standard), TMDB-Bewertung, Laufzeit, **„Neueste zuerst“**, **„Älteste zuerst“** und A–Z, bei Gesehen zusätzlich **Meine Bewertung**.

„Neueste zuerst“ und „Älteste zuerst“ sortieren nach dem **genauen Erscheinungsdatum** (Kinostart bzw. erste Folge), nicht nur nach dem Jahr. Kennt TMDB nur das Jahr, zählt das Jahr. Noch nicht erschienene Titel stehen bei „Neueste zuerst“ oben, ihre Karte zeigt dann „ab 14.03.2027“ statt des Jahres. Titel ohne Wert (z. B. ohne Datum oder Laufzeit) stehen am Ende. Die Wahl merkt sich das Gerät pro Reiter; eine früher gewählte Sortierung „Jahr“ wird zu „Neueste zuerst“.

### „Was schaue ich heute?“

Die Kachel **„Was schaue ich heute?“** auf „Meine Liste“ (mit einem Fächer aus Postern deiner Watchlist) öffnet eine **Vollbild-Szene** wie die Story: am Handy über den ganzen Bildschirm, am Computer als hochkantige Bühne. Sie zieht einen zufälligen Titel aus deiner Watchlist und zeigt ihn als großes Poster, darunter Titel, Eckdaten (z. B. „Film · 2020 · 1 Std. 35 Min.“) und die TMDB-Bewertung. Ein Tipp aufs Poster öffnet die Details.

Oben stehen die Filter als Chips:

- **Länge:** Jede Länge, „bis 1,5 Std.“, „bis 2 Std.“, „bis 2,5 Std.“. Bei Serien zählt die Länge einer Folge.
- **Art:** Filme und Serien, Filme oder Serien.
- **„Nur meine Dienste“** (ohne gewählte Dienste „Nur Flatrate“): Umschalter, nur Titel, die bei einem deiner Dienste im Abo oder kostenlos laufen (ohne Leihen/Kaufen).

Unten zieht **„Noch einer“** den nächsten. Kein Titel kommt doppelt, bis alle passenden einmal dran waren. Gut bewertete Titel kommen etwas öfter. Daneben öffnet der Logo-Knopf (z. B. **„Bei Netflix ansehen“**) den Titel direkt beim Dienst; ohne passenden Dienst fehlt er. Der Schließen-Knopf oben rechts oder Esc schließt die Szene.

### Bewertungen nachholen

Beim Import bekommen Titel ohne eigene Sterne automatisch eine **6**. Solange es solche Titel gibt, steht auf der Gesehen-Seite unter der Statistik-Kachel eine zweite Kachel, z. B. **„42 Titel warten auf deine Bewertung“** (mit einem Fächer aus ihren Postern). Sie öffnet einen **Kartenstapel im Vollbild**, ähnlich wie bei Tinder.

Jede Karte zeigt das Poster, Titel, Eckdaten (z. B. „Film · 2024 · 2 Std. 46 Min.“ oder „Serie · 2019 · 3 Staffeln“), wann du ihn gesehen hast (z. B. „Gesehen im März 2024“, falls ein Datum bekannt ist), „★ 8,2 bei TMDB“ und zwei Zeilen Beschreibung. Ein Tipp auf die Karte öffnet die Details. Oben steht in der Mitte der Fortschritt („12 von 42“), links der Knopf **Rückgängig**, rechts Schließen. Darunter wählst du

- in der **Leiste 1 bis 10** deine Sterne. Vorausgewählt ist die **gerundete TMDB-Wertung** („Vorschlag nach TMDB: 8“), ohne TMDB-Wertung die 6. Du kannst auch mit dem Finger über die Leiste wischen.
- bei **„Wie oft gesehen?“** 1×, 2×, 3×, 4× oder **5×+**. „5×+“ zeigt einen Zähler mit − und + bis 99.

Dann wischst du die Karte weg:

- **nach rechts** (oder „Speichern“): speichert, was in der Leiste steht. Bleibt es bei der 6, gilt die 6 als **bestätigt**: Sie wird in deiner privaten Liste „Watchlist-App: Gesehen-Details“ gemerkt, und der Titel taucht nicht wieder auf.
- **nach links** (oder das Lesezeichen): **„Nochmal schauen“**. Der Titel verlässt Gesehen (samt Bewertung) und kommt auf deine Watchlist. Stand er schon dort, wird er nur aus Gesehen entfernt. Klappt einer der beiden Schritte nicht, bleibt alles, wie es war.
- **nach oben oder unten** (oder „Überspringen“): die Karte wandert ans Ende. Sind nur noch übersprungene Titel übrig, ist die Runde vorbei; sie bleiben fürs nächste Mal offen.

Der rote **Papierkorb** entfernt den Titel nur aus Gesehen, ohne ihn auf die Watchlist zu setzen.

**Rückgängig** (Knopf oben links, Strg/⌘+Z oder die Rücktaste) nimmt die letzte Aktion zurück, auch mehrmals hintereinander: Die Karte liegt wieder oben, mit den Sternen und der Anzahl, die du gewählt hattest. Gespeichertes bekommt die alte Bewertung zurück (bei der Import-6 auch ohne Bestätigung), Entferntes kommt wieder in Gesehen, und „Nochmal schauen“ nimmt den Titel auch wieder von der Watchlist. Nach dem Entfernen und nach „Nochmal schauen“ bietet zusätzlich ein Hinweis einige Sekunden lang „Rückgängig“. Beim Schließen der Szene wird der Verlauf verworfen.

Beim allerersten Öffnen zeigt die oberste Karte kurz, wie das Wischen geht (bei „Bewegung reduzieren“ nur als Text).

Mit der Tastatur: → speichert, ← „Nochmal schauen“, Entf entfernt, ↑ und ↓ überspringen, die Ziffern 1–9 und 0 (= 10) setzen die Sterne, Strg/⌘+Z oder die Rücktaste nehmen zurück, Esc schließt. Am Ende zeigt eine Abschluss-Szene, wie viele Titel du neu bewertet hast, deinen neuen Durchschnitt und wie viele wieder auf der Watchlist sind, entfernt oder übersprungen wurden; **„Fertig“** schließt sie, Rückgängig führt zurück zur letzten Karte. Konnten die Gesehen-Details nicht geladen werden, lassen sich nur die Sterne ändern, die Anzahl nicht.

### Neu verfügbar

Die App merkt sich auf dem Gerät (getrennt pro Konto), bei welchen Diensten deine Watchlist-Titel laufen.

- **Beim ersten Mal** speichert sie nur diesen Stand (Grundlinie), es gibt noch keine Marken.
- Ist ein Titel später **neu bei einem deiner Dienste** (Meine Dienste, ohne Auswahl alle Streaming-Dienste), bekommt er auf dem Poster die Marke **„Neu bei …“**. Neu bei einem fremden Dienst zählt nicht.
- Die Marke bleibt **7 Tage**.
- War ein Dienst nur kurz weg (bis zu 30 Tage) und kommt zurück, zählt das nicht als neu. Titel, deren Anbieter gerade nicht geladen werden konnten, verlieren nichts.
- Mit dem Filter-Chip **„Neu verfügbar (N)“** siehst du nur diese Titel. Beim Öffnen erscheint einmal pro Sitzung ein Hinweis „N Titel neu bei deinen Diensten“ mit **„Zeigen“**.

### Nutzer-Übersicht (Admin)

Damit Nils sieht, wer die App nutzt, meldet jede App höchstens **einmal am Tag** an einen kleinen Cloudflare Worker: TMDB-Benutzername, Kontonummer, Gerätetyp (iPhone, Android oder Computer); erste Anmeldung und „zuletzt aktiv“ setzt der Worker. Fehler bleiben still, und ohne eingetragene Worker-Adresse (`USAGE_URL` in `js/config.js`) wird gar nichts gesendet. Nur der Benutzer `nils.bholz` sieht im Konto-Menü **„Nutzer“**: eine Kachel mit der Zahl der Konten und darunter die Liste, geschützt durch einen Admin-Schlüssel, der nur auf seinem Gerät liegt. Einrichtung Schritt für Schritt: [docs/nutzer-einrichten.md](docs/nutzer-einrichten.md), Code des Workers: `worker/usage-worker.js`.

## App fürs Handy

Die Seite lässt sich wie eine App auf den Startbildschirm legen. Sie startet dann ohne Browser-Leiste und zeigt deine Liste auch ohne Internet.

- **iPhone/iPad (Safari):** Seite öffnen, unten auf **Teilen** (Quadrat mit Pfeil) tippen, dann **„Zum Home-Bildschirm“**.
- **Android (Chrome):** Seite öffnen, oben rechts im Menü **⋮** auf **„App installieren“** (oder „Zum Startbildschirm hinzufügen“) tippen.
- **Computer (Chrome/Edge):** In der Adressleiste auf das Installieren-Symbol klicken.

Auf iPhone/iPad hat die App vom Home-Bildschirm einen eigenen Speicher. Dort meldest du dich deshalb einmal neu an (Token einfügen, TMDB bestätigen). Auf Android und am Computer bleibt die Anmeldung aus dem Browser erhalten.

**Offline:** Ohne Verbindung siehst du den letzten Stand von allem, was du zuletzt geöffnet hast (Liste, Gesehen, Details, Poster). Oben erscheint dann „Offline – du siehst den letzten Stand. Änderungen gehen gerade nicht.“

- Hinzufügen, Gesehen, Bewerten, Löschen und Import gehen offline nicht. Versuchst du es trotzdem, erscheint ein klarer Hinweis.
- Suche, Vorschläge und Titel, die du noch nie geöffnet hast, brauchen Internet.
- Anmelden geht nur online.

**Neue Version:** Die App lädt eine neue Version im Hintergrund komplett herunter. Wird sie gefunden, während die App offen ist, erscheint unten „Neue Version verfügbar“ mit **„Neu laden“**. Sonst wird sie beim nächsten Öffnen aktiv: Die Seite lädt dann einmal kurz neu. Strg+Shift+R ist nicht mehr nötig.

**Abmelden** löscht die offline gespeicherten TMDB-Daten und Poster auf dem Gerät, damit beim nächsten Konto nichts davon liegen bleibt.

## Tests ausführen (optional)

```
npm test              # schnelle Tests der Logik und des TMDB-Clients (läuft auch als GitHub Action bei Push/PR auf main)
node tests/e2e.mjs    # kompletter Durchlauf im Browser (benötigt Playwright)
```

Der Browser-Test startet einen eigenen kleinen Server, ersetzt alle TMDB-Antworten durch Testdaten und braucht daher weder Internet noch einen echten Schlüssel. Er legt auch die Screenshots (Liste, Gesehen, Vorschläge, „Nochmal schauen“ (`nochmal-…`), Freunde, Vergleich, Import-Vorschau mit Sternen, Statistik, Löschen im Auswahl-Modus, „Was schaue ich heute?“, „Bewertungen nachholen“; je 390 und 1280 px breit, dazu dessen Abschluss als `nachholen-ende-390.png` und die Wisch-Hilfe als `nachholen-hilfe-390.png`, dazu „Meine Dienste“ als `dienste-390.png`, die Story als `story-intro-390.png` und `story-390.png` und das Teilen-Bild als `share-ticket.png`) in `tests/screenshots/` ab. Ein Teil läuft mit eingeschaltetem Service Worker (App fürs Handy: Offline, Updates), alle anderen ohne.

## Technik

Reine statische Seite (HTML, CSS, JavaScript-Module) ohne Build-Schritt, ausgeliefert über GitHub Pages.

App fürs Handy: `manifest.webmanifest` und der Service Worker `sw.js` (mit `sw-core.js`) liegen im Root, damit der Scope `/WatchlistNils/` passt.

- **Neue Datei** unter `js/`, `css/` oder `img/`: in `SHELL` in `sw-core.js` eintragen. `npm test` meldet vergessene Dateien.
- **Wichtig: Nach jeder Änderung an der App (`js/`, `css/`, `img/`, `index.html`, Manifest, `sw*.js`) `node tools/sw-version.mjs` ausführen und die geänderte `sw-core.js` mit committen.** Sonst schlägt `npm test` fehl (auch in der GitHub Action), und die Nutzer bekommen die neue Version nicht.
- Hintergrund: Das setzt `VERSION` in `sw-core.js` auf einen Hash über alle Shell-Dateien; `npm test` schlägt fehl, wenn er nicht stimmt („Shell changed → run node tools/sw-version.mjs“). Die ganze App kommt immer aus einem Cache pro Version. Nur ein neuer Hash bringt die neue Version zu den Nutzern: Der neue Service Worker lädt alles neu herunter (klappt eine Datei nicht, bleibt die alte Version komplett), zeigt „Neue Version verfügbar“ oder wird beim nächsten Start aktiv. Kommt die App wieder in den Vordergrund, fragt sie höchstens einmal pro Stunde nach einer neuen Version.
- **Icons** neu erzeugen: `node tools/make-icons.mjs` (Playwright, wie die e2e-Tests).

## Quellen

- Diese Seite nutzt die TMDB-API, ist aber nicht von TMDB unterstützt oder zertifiziert. Filmdaten und Bilder stammen von [TMDB](https://www.themoviedb.org/).
- Streaming-Verfügbarkeit: Daten von [JustWatch](https://www.justwatch.com/).
