// Bausteine der Rückblick-Szenen (recapScenes.js, recapScenesMore.js): TMDB-Bildfilter, Textzeilen, Duoton-Bild und
// das Gerüst frame(). Eigene Datei, damit die Importe nur in eine Richtung laufen (Scenes → More → Frame).
import { el } from "../ui.js";
import { num } from "./insightsCharts.js";

const TMDB_IMG = /^https:\/\/image\.tmdb\.org\/t\/p\/[a-z0-9]+\//;

/** TMDB-Bild-URL in der gewünschten Größe, sonst null (fremde oder fehlende URLs werden nie geladen). */
export function tmdbImage(url, size) {
  if (typeof url !== "string" || !TMDB_IMG.test(url)) return null;
  return size ? url.replace(TMDB_IMG, `https://image.tmdb.org/t/p/${size}/`) : url;
}

export function plural(n, one, many) { return `${num(n)} ${n === 1 ? one : many}`; }
export function pct(share) { return `${Math.round(share * 100).toLocaleString("de-DE")} %`; }
export function p(cls, text) { return el("p", { class: cls, text }); }
export function figure(text, cls = "") { return p(`recap-figure ${cls}`.trim(), text); }
export function label(text) { return p("recap-label", text); }
export function name(text) { return p("recap-name", text); }
export function sub(text) { return p("recap-sub", text); }

/**
 * „4 Filme · 2 Serien“ (leere Teile fallen weg, z. B. nur „3 Serien“); sep: Trenner (Ansage: „ und “).
 * Ohne Aufteilung (movies und shows fehlen, ältere Daten): fallback, z. B. „6 Titel“; sonst "".
 */
export function typeCounts(movies, shows, { sep = " · ", fallback = "" } = {}) {
  if (movies == null && shows == null) return fallback;
  return [movies > 0 ? plural(movies, "Film", "Filme") : null, shows > 0 ? plural(shows, "Serie", "Serien") : null].filter(Boolean).join(sep);
}

/**
 * Legende als Liste: [{cls, text}] → <ul class="type-legend"> mit Farbfeld je Eintrag (Farbe über die Klasse,
 * type-movie / type-tv, recap.css). Text, damit Screenreader die Werte lesen.
 */
export function legend(items, cls = "") {
  return el("ul", { class: `type-legend ${cls}`.trim() }, ...items.map((x) => el("li", { class: x.cls, text: x.text })));
}

/**
 * Duoton-Bild. Bricht das Laden ab, wird es entfernt und onFail() gerufen (Karte fällt auf die Gel-Fläche zurück).
 * Festes Seitenverhältnis über CSS, damit nichts springt.
 */
export function duo(src, { cls = "", eager = false, onFail } = {}) {
  const img = el("img", { alt: "", decoding: "async", loading: eager ? "eager" : "lazy", draggable: "false" });
  img.addEventListener("error", () => { img.remove(); onFail?.(); }, { once: true });
  img.src = src;
  return el("span", { class: `duo ${cls}`.trim(), "aria-hidden": "true" }, img);
}

/**
 * Gerüst einer Szene. media: Bild-URL oder null; art(fail): eigenes Bild-Element (z. B. Poster-Raster) oder null,
 * fail() schaltet auf die Gel-Fläche zurück; button: {fid, label, onClick} macht das Bild zum Button (nur "card").
 * body: Kinder des Text-Bodens. gel: Farbe (= data-card, damit updateCard die Karte findet).
 */
export function frame(sceneName, gel, size, { media = null, art = null, button = null, body = [], extra = [] } = {}) {
  const card = size !== "story";
  let root = null;
  const fail = () => root?.classList.replace("has-media", "no-media");
  // lazy: die Story lädt die nächsten Szenen gezielt vor
  const pic = media ? duo(media, { cls: "scene-media", onFail: fail }) : (art?.(fail) ?? null);
  root = el(card ? "li" : "section", {
    class: `scene scene-${size} scene-${sceneName} gel-${gel}${card ? " recap-card" : ""} ${pic ? "has-media" : "no-media"}`,
    "data-card": gel, "data-scene": sceneName,
  });
  if (button && card) { // Detail-Button auch ohne Poster (leere Ebene über der Gel-Fläche)
    root.append(el("button", { type: "button", class: "recap-poster", "data-fid": button.fid, "aria-label": button.label, onclick: button.onClick },
      pic || el("span", { class: "scene-media", "aria-hidden": "true" })));
  } else if (pic) root.append(pic);
  root.append(...extra.filter(Boolean), el("div", { class: "scene-body" }, ...body));
  return root;
}
