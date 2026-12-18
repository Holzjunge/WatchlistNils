// Feste Einstellungen der App (v15). USAGE_URL: Adresse des Cloudflare Workers der Nutzer-Übersicht
// (worker/usage-worker.js, Einrichtung: docs/nutzer-einrichten.md). Leer = aus: keine Meldung, „Nutzer“ zeigt einen Hinweis.
export const USAGE_URL = "https://watchlistusage.nils0balas.workers.dev";
// Nur dieser TMDB-Benutzer sieht im Konto-Menü „Nutzer“ (die Daten schützt zusätzlich der Admin-Schlüssel).
export const ADMIN_USER = "nils.bholz";
// Impressum (v15.2): selbst ausfüllen, z. B. direkt auf GitHub. Bleibt name leer, zeigt die Seite nur den Datenschutzteil.
// Statt der Wohnadresse geht eine ladungsfähige Anschrift eines Impressum-Service (kein Postfach).
export const IMPRESSUM = { name: "", street: "", city: "", email: "" };
