# Nutzer-Übersicht einrichten (Cloudflare Worker)

Diese Anleitung richtet die kleine Server-Stelle ein, an die jede App einmal am Tag meldet, dass sie benutzt wird. Danach siehst du in der App unter **Konto → Nutzer**, wer die App nutzt. Alles passiert im Browser, du musst nichts installieren. Das dauert etwa 15 Minuten und ist kostenlos (Cloudflare-Gratis-Tarif).

> Cloudflare ändert seine Oberfläche ab und zu. Wenn ein Menüpunkt bei dir etwas anders heißt oder an einer anderen Stelle steht, such nach dem ähnlichsten Namen. Die Schritte bleiben dieselben.

Gespeichert wird pro Konto nur: TMDB-Benutzername, erste Anmeldung, zuletzt aktiv (Tag) und Gerätetyp (iPhone, Android oder Computer).

## 1. Cloudflare-Konto anlegen

1. Öffne [dash.cloudflare.com/sign-up](https://dash.cloudflare.com/sign-up).
2. Gib E-Mail und Passwort ein und bestätige die E-Mail.
3. Eine eigene Domain brauchst du nicht. Fragt Cloudflare danach, überspringe den Schritt.

## 2. Worker erstellen und den Code einfügen

1. Links im Menü: **Workers & Pages** (manchmal unter **Compute (Workers)**).
2. Oben rechts **Create** (bzw. **Create application**) klicken.
3. Bei **Worker** die Vorlage **„Hello World“** wählen (**Start with Hello World!**).
4. Einen Namen vergeben, zum Beispiel `watchlist-usage`, dann **Deploy** klicken.
5. Auf der nächsten Seite **Edit code** klicken. Es öffnet sich ein Editor mit Beispielcode.
6. Im Editor den gesamten Beispielcode markieren (Strg+A bzw. Cmd+A) und löschen.
7. Den kompletten Inhalt der Datei [`worker/usage-worker.js`](../worker/usage-worker.js) aus diesem Projekt einfügen. Auf GitHub geht das am einfachsten mit dem Knopf **„Copy raw file“** über der Datei.
8. Oben rechts **Deploy** klicken.

## 3. Speicher (KV) anlegen und verbinden

1. Links im Menü: **Storage & Databases** → **KV** (früher **Workers KV**).
2. **Create** (bzw. **Create namespace**) klicken, als Namen `watchlist-users` eingeben und bestätigen.
3. Zurück zu **Workers & Pages** und deinen Worker `watchlist-usage` öffnen.
4. Reiter **Settings** → Abschnitt **Bindings** → **Add** klicken.
5. **KV namespace** wählen.
6. Bei **Variable name** genau `USERS` eintragen (Großbuchstaben), bei **KV namespace** `watchlist-users` auswählen.
7. **Add Binding** bzw. **Deploy** klicken.

## 4. Admin-Schlüssel und erlaubte Adresse eintragen

Erst einen langen Zufallswert als Admin-Schlüssel erzeugen. Er schützt die Liste, nur wer ihn kennt, sieht die Nutzer.

- **Mit einem Passwort-Manager** (z. B. iCloud-Schlüsselbund, 1Password, Bitwarden): ein neues Passwort mit mindestens 32 Zeichen erzeugen lassen und dort unter „Watchlist Admin-Schlüssel“ speichern.
- **Ohne Passwort-Manager:** In Chrome, Edge oder Firefox eine beliebige Seite öffnen, die Entwicklerkonsole öffnen (F12 bzw. Cmd+Option+J, Reiter **Console**) und das hier eingeben, dann Enter:
  ```js
  [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, "0")).join("")
  ```
  Das ergibt 48 Zeichen Zufall. Kopieren und sicher aufheben (z. B. in einer Notiz, die nur du siehst).

Der Schlüssel muss mindestens 24 Zeichen lang sein, sonst lehnt der Worker jeden Admin-Zugriff ab.

Dann im Worker:

1. Reiter **Settings** → Abschnitt **Variables and Secrets** → **Add** klicken.
2. **Type:** **Secret**, **Variable name:** `ADMIN_KEY`, **Value:** den eben erzeugten Schlüssel einfügen.
3. Noch einmal **Add**: **Type:** **Text**, **Variable name:** `ALLOWED_ORIGIN`, **Value:** `https://holzjunge.github.io`. Diese Variable ist optional: Fehlt sie, erlaubt der Worker automatisch diese Adresse.
4. **Deploy** klicken.

## 5. Worker-Adresse an Claude schicken

1. Im Worker oben (oder unter **Settings** → **Domains & Routes**) steht die Adresse, etwa `https://watchlist-usage.DEIN-NAME.workers.dev`.
2. Optional zum Prüfen: die Adresse mit `/users` dahinter im Browser öffnen. Es sollte `{"error":"unauthorized"}` erscheinen. Das ist richtig, denn ohne Schlüssel gibt es keine Daten.
3. Schick die Adresse an Claude. Claude trägt sie in `js/config.js` ein (`USAGE_URL`) und veröffentlicht die neue App-Version.

Den Admin-Schlüssel schickst du **nicht** mit.

## 6. Admin-Schlüssel in der App eingeben

1. Nach dem Update die App öffnen (angemeldet als `nils.bholz`).
2. Oben rechts auf den runden Konto-Knopf → **Nutzer**.
3. Den Admin-Schlüssel einfügen und **Speichern** tippen. Er bleibt nur auf diesem Gerät gespeichert.
4. Steht dort „Schlüssel stimmt nicht“, wurde beim Kopieren etwas abgeschnitten. Prüfe den Wert von `ADMIN_KEY` in Cloudflare (du kannst ihn dort jederzeit neu setzen).

Neue Konten erscheinen, sobald jemand die App mit der neuen Version öffnet. Testeinträge löschst du in der Liste über **„…“ → Eintrag löschen**. Mit **„…“ oben → Admin-Schlüssel entfernen** vergisst das Gerät den Schlüssel wieder.

## Impressum ausfüllen

Die App hat unter **Konto → Impressum & Datenschutz** (und unten auf dem Anmeldebildschirm) eine Seite mit Impressum und Datenschutzerklärung. Den Datenschutzteil gibt es immer. Das Impressum erscheint erst, wenn du deinen Namen einträgst.

1. Öffne im Repository auf GitHub die Datei [`js/config.js`](../js/config.js).
2. Oben rechts über der Datei auf den **Stift** („Edit this file“) klicken.
3. In der Zeile `export const IMPRESSUM = …` die vier Felder zwischen den Anführungszeichen ausfüllen, zum Beispiel:
   `export const IMPRESSUM = { name: "Max Muster", street: "Beispielweg 1", city: "12345 Musterstadt", email: "max@example.org" };`
4. Oben rechts **Commit changes …** klicken und mit **Commit changes** bestätigen. Nach ein bis zwei Minuten ist die neue Version online.

Bei der Anschrift muss es eine ladungsfähige Adresse sein, an die Post zugestellt werden kann. Ein Postfach reicht nicht. Willst du deine Wohnadresse nicht veröffentlichen, kannst du stattdessen die Anschrift eines Impressum-Service eintragen (Anbieter, die gegen eine kleine Gebühr eine Adresse für Impressum und Post stellen).

**Wichtig:** `js/config.js` gehört zur App-Shell. Nach der Änderung muss einmal `node tools/sw-version.mjs` laufen und die geänderte `sw-core.js` mit committet werden. Sonst schlägt der Test in der GitHub Action fehl, und Handys mit installierter App zeigen weiter die alte Seite. Am einfachsten: Claude Bescheid geben, Claude erledigt das.
