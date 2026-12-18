// Impressum & Datenschutz (v15.2): reine Helfer ohne DOM. legalModel() säubert die Angaben aus js/config.js
// (IMPRESSUM) und entscheidet, was angezeigt wird; privacySections() liefert den Datenschutztext als Daten
// (Abschnitte mit Absätzen und Links), die js/views/legal.js nur noch als Text in Elemente schreibt.
import { usageBase } from "./usage.js";

const MAX_FIELD = 200;
// Steuerzeichen und Richtungs-Steuerzeichen (könnten die Anzeige verdrehen)
const STRIP_RE = /[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;
// Bewusst streng: nur übliche Zeichen, damit der mailto-Link keine Parameter (?, &, #) oder Leerzeichen enthält.
const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)*\.[A-Za-z]{2,}$/;

export const GITHUB_PRIVACY = "https://docs.github.com/de/site-policy/privacy-policies/github-general-privacy-statement";
export const TMDB_PRIVACY = "https://www.themoviedb.org/privacy-policy";

/** Text-Feld säubern: nur Strings, Steuerzeichen raus, Leerraum zusammengefasst, getrimmt, gekürzt. */
export function cleanField(v) {
  if (typeof v !== "string") return "";
  const s = v.replace(STRIP_RE, " ").replace(/\s+/g, " ").trim();
  return [...s].slice(0, MAX_FIELD).join("");
}

/** Plausible E-Mail-Adresse (eine Zeile, ein @, Domain mit Endung)? */
export function isEmail(v) {
  return typeof v === "string" && v.length <= 254 && EMAIL_RE.test(v);
}

/**
 * impressum: {name, street, city, email} aus js/config.js; usageUrl: USAGE_URL.
 * → {showImpressum, name, lines, email, mailto, responsible, usage}
 * lines: Name, Straße, PLZ/Ort ohne leere Zeilen; mailto nur bei plausibler E-Mail (sonst null).
 */
export function legalModel(impressum, { usageUrl = "" } = {}) {
  const src = impressum && typeof impressum === "object" ? impressum : {};
  const name = cleanField(src.name);
  const street = cleanField(src.street);
  const city = cleanField(src.city);
  const email = cleanField(src.email);
  const valid = isEmail(email);
  return {
    showImpressum: !!name,
    name,
    lines: name ? [name, street, city].filter(Boolean) : [],
    email,
    mailto: valid ? `mailto:${email}` : null,
    responsible: name || "der Betreiber dieser App",
    usage: !!usageBase(usageUrl),
  };
}

const link = (href, text) => ({ href, text });

/**
 * Datenschutztext als Daten: [{id, title, paras: [string | {href, text}]}]. Ein Absatz ist entweder Text oder ein
 * eigener Link (externe Seite). Der Abschnitt zur Nutzungsübersicht fehlt, wenn keine USAGE_URL gesetzt ist.
 */
export function privacySections(model) {
  const m = model || legalModel({});
  const contact = m.showImpressum ? " Die Kontaktdaten stehen oben im Impressum." : "";
  const sections = [
    { id: "verantwortlich", title: "Verantwortlich", paras: [`Verantwortlich für die Datenverarbeitung in dieser App ist ${m.responsible}.${contact}`] },
    { id: "hosting", title: "Hosting", paras: [
      "Die App liegt bei GitHub Pages, einem Dienst der GitHub Inc. (USA). Beim Aufruf verarbeitet GitHub technisch bedingt deine IP-Adresse und speichert sie in Server-Protokollen (Logs), um die Seite auszuliefern und vor Missbrauch zu schützen. Rechtsgrundlage ist das berechtigte Interesse an einer sicheren und stabilen Bereitstellung der App (Art. 6 Abs. 1 lit. f DSGVO).",
      link(GITHUB_PRIVACY, "Datenschutzerklärung von GitHub"),
    ] },
    { id: "tmdb", title: "TMDB", paras: [
      "Du meldest dich mit deinem eigenen Zugang bei TMDB (The Movie Database) an. Deine Watchlist, deine Bewertungen und die Listen, die die App anlegt, liegen in deinem TMDB-Konto. Die App spricht dafür direkt von deinem Gerät aus mit TMDB, auch Poster und Bilder kommen von dort. Dabei sieht TMDB deine IP-Adresse. Gibst du dein Profil für Freunde frei, ist deine Profil-Liste bei TMDB öffentlich.",
      link(TMDB_PRIVACY, "Datenschutzerklärung von TMDB"),
    ] },
  ];
  if (m.usage) {
    const del = m.email
      ? `Auf Anfrage per E-Mail an ${m.email} löscht er deinen Eintrag.`
      : "Auf Anfrage löscht er deinen Eintrag.";
    sections.push({ id: "nutzung", title: "Nutzungsübersicht", paras: [
      "Höchstens einmal am Tag meldet die App an einen eigenen kleinen Dienst bei Cloudflare (Cloudflare Inc., USA), dass dein Konto aktiv war. Gesendet werden deine TMDB-Konto-ID, dein TMDB-Benutzername und der Gerätetyp (iPhone bzw. iPad, Android oder Computer). Gespeichert werden diese Angaben zusammen mit dem Zeitpunkt der ersten Meldung (erste Anmeldung) und der letzten Meldung (zuletzt aktiv). Deine IP-Adresse verarbeitet Cloudflare dabei technisch bedingt, in der Übersicht wird sie nicht gespeichert. Rechtsgrundlage ist das berechtigte Interesse des Betreibers, zu wissen, wer die App nutzt (Art. 6 Abs. 1 lit. f DSGVO).",
      `Die Liste sieht nur der Betreiber. ${del} Öffnest du die App danach wieder, entsteht der Eintrag neu.`,
    ] });
  }
  sections.push(
    { id: "geraet", title: "Auf deinem Gerät", paras: [
      "Deinen API-Lesezugriffstoken, die Anmeldung bei TMDB und Einstellungen wie die Sortierung speichert die App im lokalen Speicher deines Browsers. App-Dateien, TMDB-Antworten und Bilder liegen im Cache des Browsers, damit die App schnell und auch offline läuft. Das alles bleibt auf deinem Gerät.",
      "Beim Abmelden löscht die App die Anmeldung sowie die TMDB-Antworten und Bilder im Cache. Im lokalen Speicher bleiben der Lesezugriffstoken, deine Einstellungen und kleine Zwischenspeicher (etwa Laufzeiten und Besetzung von Titeln oder ein angefangener Import) erhalten, bis du die Websitedaten im Browser löschst.",
      "Eine importierte Seh-Verlauf-Datei liest die App nur im Browser, die Datei selbst wird nicht hochgeladen. An TMDB gehen die Titelnamen für die Suche und danach die Titel, die du übernimmst, mit Bewertung sowie Staffel und Datum, soweit die Datei sie enthält.",
    ] },
    { id: "tracking", title: "Kein Tracking", paras: [
      "Die App zeigt keine Werbung und nutzt weder Tracking noch Analyse-Dienste. Die Schrift liegt in der App selbst, es gibt keine Anfragen an Google Fonts. Links zu anderen Seiten, etwa zu Streamingdiensten, Trailern bei YouTube oder JustWatch, öffnen diese erst, wenn du sie antippst.",
    ] },
    { id: "rechte", title: "Deine Rechte", paras: [
      "Du hast das Recht auf Auskunft, Berichtigung, Löschung, Einschränkung der Verarbeitung, Datenübertragbarkeit und Widerspruch (Art. 15 bis 21 DSGVO) sowie das Recht, dich bei einer Datenschutz-Aufsichtsbehörde zu beschweren.",
    ] },
  );
  return sections;
}
