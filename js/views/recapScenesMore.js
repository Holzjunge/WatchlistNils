// Szenen Lieblingsgenre, Lieblingsjahrzehnt und Top-Land des Jahresrückblicks (v9, v10), gleicher frame()-Aufbau wie
// recapScenes.js, für Kartenreihe ("card") und Story ("story"). Text steht nie auf einem Bild:
//   Genre:     je Art eine Szene (Filme plum, Serien violet), ab 2 Titeln mit Genre; sonst entfällt sie. Haben beide
//              Arten keine Szene, zeigt „genre“ das Gesamt-Genre (Rückfall). Wand aus bis zu 6 Duoton-Postern des
//              Top-Genres, auf dem Boden Name + Anteil und ein 100-%-Streifen.
//   Jahrzehnt: Filmstreifen mit bis zu 3 Postern, auf dem Boden „4 Filme · 2 Serien“ des Gewinners, ein lückenloser
//              Zeitstrahl mit gestapelten Säulen (Filme creme, Serien gedämpft) und der älteste Titel.
//   Land:      Reisepass-Seite (Guilloche in CSS) mit bis zu 3 Stempeln als Text (Flagge, Name, „4 Filme · 2 Serien“),
//              der große auch mit Stunden; darunter „+ N weitere“.
// Fällt ein Poster aus, wird das Raster neu verteilt; ohne Poster bleibt die Gel-Fläche. Nur textContent.
import { el } from "../ui.js";
import { num, fmtTime } from "./insightsCharts.js";
import { frame, duo, tmdbImage, plural, pct, label, name, sub, figure, typeCounts, legend } from "./recapFrame.js";

/** Poster der Raster: w342 in Karten (wie überall, offline gecacht), w500 in der Story. Nur TMDB. */
function gridUrls(list, size, n) {
  return (list || []).map((u) => tmdbImage(u, size === "story" ? "w500" : "w342")).filter(Boolean).slice(0, n);
}

/**
 * Raster aus Duoton-Postern (lazy, eager: sofort; auch für „Gemeinsam gesehen“ im Freunde-Vergleich). data-n = Anzahl; fällt ein Poster aus, wird neu verteilt (wie spread() im Intro),
 * fällt das letzte aus, verschwindet das Raster und onEmpty() schaltet auf die Gel-Fläche.
 */
export function mosaic(urls, cls, onEmpty, eager = false) {
  if (!urls.length) return null;
  const box = el("div", { class: `mosaic ${cls}`, "aria-hidden": "true" });
  function spread() {
    box.dataset.n = String(box.children.length);
    [...box.children].forEach((d, i) => d.style.setProperty("--i", String(i)));
    if (!box.children.length) { box.remove(); onEmpty(); }
  }
  box.append(...urls.map((u) => {
    const d = duo(u, { cls: "mosaic-tile", eager, onFail: () => { d.remove(); spread(); } });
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

const MIN_GENRE_TITLES = 2;
const GENRE = {
  all: { scene: "genre", gel: "plum", label: "Lieblingsgenre", of: "deiner Stunden" },
  movie: { scene: "genreMovie", gel: "plum", label: "Lieblingsgenre bei Filmen", of: "deiner Film-Stunden" },
  tv: { scene: "genreTv", gel: "violet", label: "Lieblingsgenre bei Serien", of: "deiner Serien-Stunden" },
};

/** Top-Genre einer Art (movie/tv), erst ab 2 Titeln mit Genre (genreKnown), sonst null. Auch für facts(). */
export function topGenreOf(s, type) {
  if (!((s.genreKnown?.[type] ?? 0) >= MIN_GENRE_TITLES)) return null;
  const top = s.genres?.[type]?.hours?.[0];
  return top?.value > 0 ? top : null;
}
/** Hat keine Art eine eigene Genre-Szene? Dann zeigt „genre“ das Gesamt-Genre. */
const noTypeGenre = (s) => !topGenreOf(s, "movie") && !topGenreOf(s, "tv");

function genreFrame(type, list, size) {
  const g = GENRE[type];
  const top = list[0];
  const urls = gridUrls(top.posters, size, 6);
  const root = frame(g.scene, g.gel, size, {
    art: (fail) => mosaic(urls, "genre-wall", fail),
    body: [
      label(g.label),
      el("div", { class: "genre-head" }, name(top.name), el("p", { class: "genre-pct", text: pct(top.share) })),
      shares(list) ?? sub(`${g.of} – ${fmtTime(top.value)}`),
    ],
  });
  root.classList.add("scene-genre"); // gemeinsames CSS der Genre-Szenen
  return root;
}

/** Szene „Lieblingsgenre bei Filmen“ bzw. „… bei Serien“ (type movie/tv), null unter 2 Titeln mit Genre. */
export function genreScene(type) {
  return ({ s }, { size = "card" } = {}) => (topGenreOf(s, type) ? genreFrame(type, s.genres[type].hours, size) : null);
}
export const genreMovie = genreScene("movie");
export const genreTv = genreScene("tv");

/** Rückfall: Gesamt-Genre, nur wenn weder Filme noch Serien eine eigene Szene haben (z. B. 1 Film und 1 Serie). */
export function genre({ s }, { size = "card" } = {}) {
  const top = s.genres.all.hours[0];
  if (!noTypeGenre(s) || !top || !(top.value > 0)) return null;
  return genreFrame("all", s.genres.all.hours, size);
}

function sayGenreList(type, list) {
  const [a, b] = list;
  const g = GENRE[type];
  const head = type === "all" ? `${g.label} ${a.name}` : `${g.label}: ${a.name}`;
  return `${head}, ${pct(a.share)} ${g.of}${b?.share > 0 ? `; danach ${b.name}, ${pct(b.share)}` : ""}`;
}
export const sayGenre = ({ s }) => sayGenreList("all", s.genres.all.hours);
export const sayGenreMovie = ({ s }) => sayGenreList("movie", s.genres.movie.hours);
export const sayGenreTv = ({ s }) => sayGenreList("tv", s.genres.tv.hours);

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
/** Minuten je Art eines Jahrzehnts; ältere Daten ohne Aufteilung zählen als Filme (eine Farbe). */
const split = (d) => ({ m: d.movieMinutes ?? d.minutes, t: d.tvMinutes ?? 0 });
/**
 * Zeitstrahl: eine Säule je Jahrzehnt vom ältesten bis zum jüngsten, lückenlos (fehlende mit 0), Höhe nach Minuten,
 * gestapelt aus Filmen (unten, creme) und Serien (oben, gedämpft); das Top-Jahrzehnt voll, die anderen blasser.
 * Achse zweistellig („70 80 90 00“), über 8 Jahrzehnten nur jedes zweite (Top immer). Legende „Filme · Serien“,
 * wenn beide Arten vorkommen. Unter 2 Jahrzehnten: null.
 */
function timeline(list, top) {
  const known = list.filter((x) => x.minutes > 0 || x.titles > 0);
  if (known.length < 2) return null;
  const by = new Map(known.map((x) => [x.decade, x]));
  const cols = [];
  for (let y = known[0].decade; y <= known[known.length - 1].decade; y += 10) {
    const d = by.get(y);
    cols.push({ decade: y, minutes: d?.minutes || 0, ...(d ? split(d) : { m: 0, t: 0 }) });
  }
  const max = Math.max(...cols.map((c) => c.minutes));
  const sparse = cols.length > MAX_LABELS;
  const h = (m) => (max > 0 && m > 0 ? Math.max(0.06, m / max) : 0).toFixed(3);
  const seg = (cls, v) => (v > 0 ? el("i", { class: cls, style: `--f:${v.toFixed(1)}` }) : null);
  const both = cols.some((c) => c.m > 0) && cols.some((c) => c.t > 0);
  return el("div", { class: "decade-line", style: `--n:${cols.length}` },
    el("div", { class: "decade-cols", "aria-hidden": "true" }, ...cols.map((c) => el("span", { class: c.decade === top.decade ? "on" : null, style: `--h:${h(c.minutes)}` },
      seg("type-movie", c.m), seg("type-tv", c.t)))),
    el("div", { class: "decade-axis", "aria-hidden": "true" }, ...cols.map((c, i) => el("span", {
      class: c.decade === top.decade ? "on" : null,
      text: !sparse || i % 2 === 0 || c.decade === top.decade ? String(c.decade).slice(-2) : "",
    }))),
    both ? legend([{ cls: "type-movie", text: "Filme" }, { cls: "type-tv", text: "Serien" }], "decade-legend") : null);
}

export function decade({ s }, { size = "card" } = {}) {
  const d = topDecade(s);
  if (!d || !(d.minutes > 0)) return null;
  const o = olderTitle(s, d);
  const counts = typeCounts(d.movies, d.shows);
  return frame("decade", "green", size, {
    art: (fail) => mosaic(gridUrls(d.posters, size, 3), "decade-film", fail),
    body: [
      label("Lieblingsjahrzehnt"),
      el("div", { class: "decade-head" }, figure(d.label, "recap-figure-word"), counts ? el("p", { class: "decade-count", text: counts }) : null),
      timeline(s.decades, d),
      sub(o ? `Dein ältester Titel: ${o.title} (${o.year})` : `${plural(d.titles, "Titel", "Titel")} · ${fmtTime(d.minutes)}`),
    ],
  });
}

export function sayDecade({ s }) {
  const d = topDecade(s);
  const o = olderTitle(s, d);
  const counts = typeCounts(d.movies, d.shows, { sep: " und " });
  return `Lieblingsjahrzehnt: ${d.label}, ${fmtTime(d.minutes)}${counts ? `, ${counts}` : ""}${o ? `; dein ältester Titel: ${o.title} (${o.year})` : ""}`;
}

// ---------- Land ----------

const STAMPS = 3;
const moreLands = (n) => (n === 1 ? "1 weiteres Land" : `${num(n)} weitere Länder`);

/** „4 Filme · 2 Serien“ eines Landes; ältere Daten ohne Aufteilung: „6 Titel“. */
const landCounts = (c, sep) => typeCounts(c.movies, c.shows, { sep, fallback: plural(c.titles, "Titel", "Titel") });

/** Pass-Stempel als Listeneintrag: Flagge (historische Codes: der Code), Name, Filme/Serien; der erste auch Stunden. */
function stamp(c, i) {
  return el("li", { class: `stamp stamp-${i + 1}`, style: `--k:${i}` },
    el("span", { class: c.flag ? "stamp-flag" : "stamp-code", "aria-hidden": "true", text: c.flag || c.iso }),
    el("span", { class: "stamp-name", text: c.name }),
    i === 0 ? el("span", { class: "stamp-hours", text: fmtTime(c.minutes) }) : null,
    el("span", { class: "stamp-meta", text: landCounts(c, " · ") }));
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
  return `Top-Land: ${c.name}, ${fmtTime(c.minutes)}, ${landCounts(c, " und ")}${more > 0 ? `, dazu ${moreLands(more)}` : ""}`;
}
