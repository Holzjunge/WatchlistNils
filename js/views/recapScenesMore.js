// Szenen Lieblingsgenre, Lieblingsjahrzehnt und Top-Land des Jahresrückblicks (v9), gleicher frame()-Aufbau wie
// recapScenes.js, für Kartenreihe ("card") und Story ("story"). Text steht nie auf einem Bild:
//   Genre:     Wand aus bis zu 6 Duoton-Postern des Top-Genres, auf dem Boden Name + Anteil und ein 100-%-Streifen.
//   Jahrzehnt: Filmstreifen mit bis zu 3 Postern, auf dem Boden ein lückenloser Zeitstrahl und der älteste Titel.
//   Land:      Reisepass-Seite (Guilloche in CSS) mit bis zu 3 Stempeln als Text (Flagge, Name), darunter „+ N weitere“.
// Fällt ein Poster aus, wird das Raster neu verteilt; ohne Poster bleibt die Gel-Fläche. Nur textContent.
// Nur Funktionsdeklarationen auf oberster Ebene: recapScenes.js importiert diese Datei (zyklisch, siehe dort).
import { el } from "../ui.js";
import { num, fmtTime } from "./insightsCharts.js";
import { frame, duo, tmdbImage, plural, pct, label, name, sub, figure } from "./recapScenes.js";

/** Poster der Raster: w342 in Karten (wie überall, offline gecacht), w500 in der Story. Nur TMDB. */
function gridUrls(list, size, n) {
  return (list || []).map((u) => tmdbImage(u, size === "story" ? "w500" : "w342")).filter(Boolean).slice(0, n);
}

/**
 * Raster aus Duoton-Postern (lazy). data-n = Anzahl; fällt ein Poster aus, wird neu verteilt (wie spread() im Intro),
 * fällt das letzte aus, verschwindet das Raster und onEmpty() schaltet auf die Gel-Fläche.
 */
function mosaic(urls, cls, onEmpty) {
  if (!urls.length) return null;
  const box = el("div", { class: `mosaic ${cls}`, "aria-hidden": "true" });
  function spread() {
    box.dataset.n = String(box.children.length);
    [...box.children].forEach((d, i) => d.style.setProperty("--i", String(i)));
    if (!box.children.length) { box.remove(); onEmpty(); }
  }
  box.append(...urls.map((u) => {
    const d = duo(u, { cls: "mosaic-tile", onFail: () => { d.remove(); spread(); } });
    return d;
  }));
  spread();
  return box;
}

// ---------- Genre ----------

const SHARE_TOP = 4;
/** 100-%-Streifen der Top 4 + Rest, Legende der Top 3 (Text, für Screenreader lesbar). Unter 2 Genres: null. */
function shares(list) {
  const named = list.filter((g) => g.share > 0);
  if (named.length < 2) return null;
  const top = named.slice(0, SHARE_TOP);
  const rest = Math.max(0, 1 - top.reduce((a, g) => a + g.share, 0));
  const parts = top.map((g, i) => ({ k: i, w: g.share }));
  if (rest >= 0.005) parts.push({ k: SHARE_TOP, w: rest });
  return el("div", { class: "genre-shares" },
    el("div", { class: "share-bar", "aria-hidden": "true" },
      ...parts.map((x) => el("span", { class: `share-${x.k}`, style: `--w:${x.w.toFixed(4)}` }))),
    el("ul", { class: "share-legend" }, ...top.slice(0, 3).map((g, i) => el("li", { class: `share-${i}` },
      el("span", { class: "share-name", text: g.name }), " ", el("span", { class: "share-pct", text: pct(g.share) })))));
}

export function genre({ s }, { size = "card" } = {}) {
  const list = s.genres.all.hours;
  const top = list[0];
  if (!top || !(top.value > 0)) return null;
  const urls = gridUrls(top.posters, size, 6);
  return frame("genre", "plum", size, {
    art: (fail) => mosaic(urls, "genre-wall", fail),
    body: [
      label("Lieblingsgenre"),
      el("div", { class: "genre-head" }, name(top.name), el("p", { class: "genre-pct", text: pct(top.share) })),
      shares(list) ?? sub(`deiner Stunden – ${fmtTime(top.value)}`),
    ],
  });
}

export function sayGenre({ s }) {
  const [a, b] = s.genres.all.hours;
  return `Lieblingsgenre ${a.name}, ${pct(a.share)} deiner Stunden${b?.share > 0 ? `; danach ${b.name}, ${pct(b.share)}` : ""}`;
}

// ---------- Jahrzehnt ----------

export function topDecade(s) {
  return [...s.decades].sort((a, b) => b.minutes - a.minutes || b.titles - a.titles)[0];
}
const decadeOf = (year) => Math.floor(year / 10) * 10;
/** Ältester Titel, wenn er aus einem anderen Jahrzehnt als dem Top-Jahrzehnt stammt, sonst null. */
function olderTitle(s, d) {
  const o = s.oldest;
  return o && Number.isFinite(o.year) && decadeOf(o.year) !== d.decade ? o : null;
}

const MAX_LABELS = 8;
/**
 * Zeitstrahl: eine Säule je Jahrzehnt vom ältesten bis zum jüngsten, lückenlos (fehlende mit 0), Höhe nach Minuten,
 * Top-Jahrzehnt creme. Achse zweistellig („70 80 90 00“), über 8 Jahrzehnten nur jedes zweite (Top immer). Unter 2: null.
 */
function timeline(list, top) {
  const known = list.filter((x) => x.minutes > 0 || x.titles > 0);
  if (known.length < 2) return null;
  const by = new Map(known.map((x) => [x.decade, x.minutes]));
  const cols = [];
  for (let y = known[0].decade; y <= known[known.length - 1].decade; y += 10) cols.push({ decade: y, minutes: by.get(y) || 0 });
  const max = Math.max(...cols.map((c) => c.minutes));
  const sparse = cols.length > MAX_LABELS;
  const h = (m) => (max > 0 && m > 0 ? Math.max(0.06, m / max) : 0).toFixed(3);
  return el("div", { class: "decade-line", "aria-hidden": "true", style: `--n:${cols.length}` },
    el("div", { class: "decade-cols" }, ...cols.map((c) => el("span", { class: c.decade === top.decade ? "on" : null, style: `--h:${h(c.minutes)}` }))),
    el("div", { class: "decade-axis" }, ...cols.map((c, i) => el("span", {
      class: c.decade === top.decade ? "on" : null,
      text: !sparse || i % 2 === 0 || c.decade === top.decade ? String(c.decade).slice(-2) : "",
    }))));
}

export function decade({ s }, { size = "card" } = {}) {
  const d = topDecade(s);
  if (!d || !(d.minutes > 0)) return null;
  const o = olderTitle(s, d);
  return frame("decade", "green", size, {
    art: (fail) => mosaic(gridUrls(d.posters, size, 3), "decade-film", fail),
    body: [
      label("Lieblingsjahrzehnt"),
      figure(d.label, "recap-figure-word"),
      timeline(s.decades, d),
      sub(o ? `Dein ältester Titel: ${o.title} (${o.year})` : `${plural(d.titles, "Titel", "Titel")} · ${fmtTime(d.minutes)}`),
    ],
  });
}

export function sayDecade({ s }) {
  const d = topDecade(s);
  const o = olderTitle(s, d);
  return `Lieblingsjahrzehnt: ${d.label}, ${fmtTime(d.minutes)}${o ? `; dein ältester Titel: ${o.title} (${o.year})` : ""}`;
}

// ---------- Land ----------

const STAMPS = 3;
const moreLands = (n) => (n === 1 ? "1 weiteres Land" : `${num(n)} weitere Länder`);

/** Pass-Stempel als Listeneintrag: Flagge (historische Codes: der Code), Name; der erste auch Stunden und Titel. */
function stamp(c, i) {
  return el("li", { class: `stamp stamp-${i + 1}`, style: `--k:${i}` },
    el("span", { class: c.flag ? "stamp-flag" : "stamp-code", "aria-hidden": "true", text: c.flag || c.iso }),
    el("span", { class: "stamp-name", text: c.name }),
    i === 0 ? el("span", { class: "stamp-meta", text: `${fmtTime(c.minutes)} · ${plural(c.titles, "Titel", "Titel")}` }) : null);
}

export function country({ s }, { size = "card" } = {}) {
  const list = s.countries;
  const c = list[0];
  if (!c || !(c.minutes > 0)) return null;
  const shown = list.slice(0, STAMPS);
  const more = list.length - shown.length;
  return frame("country", "night", size, {
    extra: [el("ul", { class: "stamps", "data-n": String(shown.length), "aria-label": "Länder" }, ...shown.map(stamp))],
    body: [label("Top-Land"), name(c.name), more > 0 ? sub(`+ ${moreLands(more)}`) : null],
  });
}

export function sayCountry({ s }) {
  const c = s.countries[0];
  const more = s.countries.length - 1;
  return `Top-Land: ${c.name}, ${fmtTime(c.minutes)}${more > 0 ? `, dazu ${moreLands(more)}` : ""}`;
}
