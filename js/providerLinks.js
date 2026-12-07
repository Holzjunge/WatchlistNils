// Links zu den Streaming-Diensten: TMDB-Provider-ID (Region DE) → Such-URL des Dienstes mit dem Titel.
// Unbekannte Dienste nutzen den JustWatch-Link aus der TMDB-Antwort (results.DE.link). Kein DOM.
import { safeHttps } from "./ui.js";

const q = (title) => encodeURIComponent(String(title ?? "").trim());

// Such-URLs. Sicher: Netflix, Prime Video, Apple TV+, ZDF, ARD (Pfad /suche/<Begriff>).
// Unsicher (Pfad/Parameter können sich ändern, landen aber auf dem Dienst): Disney+, WOW, RTL+, Joyn, Paramount+, MagentaTV.
const netflix = (t) => `https://www.netflix.com/search?q=${q(t)}`;
const prime = (t) => `https://www.amazon.de/s?k=${q(t)}&i=instant-video`;
const SEARCH = new Map([
  [8, netflix], // Netflix
  [1796, netflix], // Netflix basic with Ads (ID laut TMDB, nicht sicher in DE gelistet)
  [9, prime], // Amazon Prime Video
  [119, prime], // Amazon Prime Video (zweite ID, je nach Region)
  [2100, prime], // Amazon Prime Video with Ads (ID nicht ganz sicher)
  [337, (t) => `https://www.disneyplus.com/search?q=${q(t)}`], // Disney Plus
  [350, (t) => `https://tv.apple.com/de/search?term=${q(t)}`], // Apple TV+ (ID 2 ist der Apple-TV-Store zum Leihen/Kaufen)
  [30, (t) => `https://www.wowtv.de/suche?q=${q(t)}`], // WOW (früher Sky Ticket)
  [298, (t) => `https://plus.rtl.de/suche?q=${q(t)}`], // RTL+
  [304, (t) => `https://www.joyn.de/suche?q=${q(t)}`], // Joyn
  [421, (t) => `https://www.joyn.de/suche?q=${q(t)}`], // Joyn Plus+
  [531, (t) => `https://www.paramountplus.com/de/search/?q=${q(t)}`], // Paramount Plus
  [178, (t) => `https://web.magentatv.de/suche?q=${q(t)}`], // MagentaTV
  [219, (t) => `https://www.ardmediathek.de/suche/${q(t)}`], // ARD Mediathek
  [537, (t) => `https://www.zdf.de/suche?q=${q(t)}`], // ZDF (Mediathek)
  // Sky Go (29) hat keine öffentliche Web-Suche → JustWatch-Link.
]);

export const hasSearch = (providerId) => SEARCH.has(Number(providerId));

/**
 * Link für einen Dienst: Such-URL des Dienstes, sonst der JustWatch-Link (nur https), sonst null.
 * → {href, label, direct} (direct = Suche beim Dienst statt JustWatch).
 */
export function providerLink(provider, title, justWatchLink = null) {
  const name = String(provider?.name || "Anbieter");
  const label = `${title} bei ${name} suchen`;
  const build = SEARCH.get(Number(provider?.id));
  const direct = build && q(title) ? safeHttps(build(title)) : null;
  if (direct) return { href: direct, label, direct: true };
  const jw = safeHttps(justWatchLink);
  return jw ? { href: jw, label: `${title}: Angebote bei JustWatch ansehen (${name})`, direct: false } : null;
}
