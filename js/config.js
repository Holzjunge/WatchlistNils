// Feste Einstellungen der App (v15). USAGE_URL: Adresse des Cloudflare Workers der Nutzer-Übersicht
// (worker/usage-worker.js, Einrichtung: docs/nutzer-einrichten.md). Leer = aus: keine Meldung, „Nutzer“ zeigt einen Hinweis.
export const USAGE_URL = "https://watchlistusage.nils0balas.workers.dev";
// Nur dieser TMDB-Benutzer sieht im Konto-Menü „Nutzer“ (die Daten schützt zusätzlich der Admin-Schlüssel).
export const ADMIN_USER = "nils.bholz";
