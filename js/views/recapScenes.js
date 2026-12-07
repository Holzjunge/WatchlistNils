// Szenen des Jahresrückblicks – gemeinsame Renderer für die Kartenreihe der Statistik-Seite (size "card")
// und die Story im Vollbild (size "story", Task C2). Jede Szene: scene(data, opts) → Element oder null (keine Daten).
//   data: { s: summarize()-Ergebnis, year: Zahl oder null (Alle Zeiten), busy: Text der Marke „wird berechnet …“ oder null }
//   opts: { size: "card" | "story", onOpen?(item) – nur "card": Poster wird zum Button (Detail), onShare?() – nur Ticket }
// "card" liefert <li class="scene scene-card recap-card"> (Kind der Leiste), "story" ein <section class="scene scene-story">.
// Markenzeichen ist das Duoton-Bild (.duo): Graustufen-Bild, Schatten im Gel-Tiefton, Licht in Creme. Text steht nie auf
// dem Bild, sondern auf dem einfarbigen Boden (.scene-body). Bilder nur von image.tmdb.org; ohne Bild Gel-Fläche mit Korn.
import { el } from "../ui.js";
import { num, fmtTime } from "./insightsCharts.js";
import { tmdbImage, plural, p, figure, label, name, sub, duo, frame, legend } from "./recapFrame.js";
// Genre (je Art), Jahrzehnt und Land stehen in recapScenesMore.js (Bausteine aus recapFrame.js, kein Zyklus).
import {
  genre, genreMovie, genreTv, decade, country, topGenreOf, sayGenre, sayGenreMovie, sayGenreTv, sayDecade, sayCountry,
} from "./recapScenesMore.js";

export { tmdbImage, plural, duo };

const PROFILE = /^\/[\w.-]+$/;
// Kacheln/Karten: w342 (wie überall in der App, vom Service Worker gecacht, offline da); Story im Vollbild: w780.
const posterUrl = (url, size) => tmdbImage(url, size === "story" ? "w780" : "w342");
const profileUrl = (path) => (typeof path === "string" && PROFILE.test(path) ? `https://image.tmdb.org/t/p/h632${path}` : null);
const inTitles = (n) => (n === 1 ? "in einem deiner Titel" : `in ${num(n)} deiner Titel`);

const posterButton = (item, kind, onOpen) => (onOpen
  ? { fid: `card-${kind}-${item.key}`, label: `Details zu ${item.title}`, onClick: () => onOpen(item) }
  : null);

// ---------- Szenen ----------

/** Vorspann: Titel des Zeitraums über einer gestaffelten Duoton-Collage der meistgeschauten Titel. */
export function intro({ s, year }, { size = "card" } = {}) {
  const posters = topPosters(s, 6).map((u) => posterUrl(u, size));
  if (!posters.length && !(s.minutes > 0)) return null;
  const collage = el("div", { class: "intro-collage", "aria-hidden": "true" });
  const spread = () => { // Staffelung neu verteilen (auch wenn ein Poster nicht lädt)
    collage.style.setProperty("--n", String(collage.children.length));
    [...collage.children].forEach((d, i) => d.style.setProperty("--i", String(i)));
  };
  collage.append(...posters.map((u) => {
    const d = duo(u, { cls: "intro-poster", eager: size !== "story", onFail: () => { d.remove(); spread(); } });
    return d;
  }));
  spread();
  return el(size === "story" ? "section" : "div", { class: `scene scene-${size} scene-intro`, "data-scene": "intro" },
    collage,
    el("div", { class: "scene-body" },
      el("h3", { class: "intro-title", text: introTitle(year) })));
}
export const introTitle = (year) => (year != null ? `Dein Jahr ${year}` : "Deine Watchlist-Geschichte");

/** Poster-URLs der Titel mit den meisten Stunden im Zeitraum (nur TMDB). */
export function topPosters(s, n) {
  return (s.topTitles || []).map((t) => tmdbImage(t.poster)).filter(Boolean).slice(0, n);
}

/** Geschaute Zeit als Zahl mit Einheit; unter einer Stunde Minuten statt „0 Stunden“. */
export function watched(minutes) {
  const small = minutes < 60;
  const n = Math.round(small ? minutes : minutes / 60);
  return { n, value: num(n), unit: small ? (n === 1 ? "Minute" : "Minuten") : (n === 1 ? "Stunde" : "Stunden") };
}

/**
 * Eckdaten der Zusammenfassung (Eintrittskarte, Live-Region, Teilen-Bild). Fehlendes ist null.
 * genre: Gesamt (Live-Region, Rückfall); genreMovie/genreTv: je Art erst ab 2 Titeln mit Genre (wie die Szenen).
 */
export function facts(s) {
  const g = s.genres.all.hours[0];
  return { time: watched(s.minutes), movies: plural(s.movies, "Film", "Filme"), shows: plural(s.shows, "Serie", "Serien"),
    episodes: plural(s.episodes, "Folge", "Folgen"), genre: g?.value > 0 ? g.name : null,
    genreMovie: topGenreOf(s, "movie")?.name ?? null, genreTv: topGenreOf(s, "tv")?.name ?? null,
    movie: s.favoriteMovie?.title ?? null, show: s.topShows[0]?.title ?? null, actor: s.actors[0]?.name ?? null };
}

/**
 * Geteilter Balken unter „Stunden geschaut“: Filme (Tinte) und Serien (gedämpft) mit Legende „16 Std. Filme · 37 Std.
 * Serien“. Ohne Aufteilung oder wenn eine Art 0 Minuten hat: null.
 */
function hoursSplit(s) {
  const m = s.minutesByType?.movie || 0;
  const t = s.minutesByType?.tv || 0;
  if (!(m > 0 && t > 0)) return null;
  return el("div", { class: "hours-split" },
    el("div", { class: "split-bar", "aria-hidden": "true" },
      el("span", { class: "type-movie", style: `--w:${(m / (m + t)).toFixed(4)}` }),
      el("span", { class: "type-tv", style: `--w:${(t / (m + t)).toFixed(4)}` })),
    legend([{ cls: "type-movie", text: `${fmtTime(m)} Filme` }, { cls: "type-tv", text: `${fmtTime(t)} Serien` }]));
}
const sayHoursSplit = (s) => (hoursSplit(s) ? `, davon ${fmtTime(s.minutesByType.movie)} Filme und ${fmtTime(s.minutesByType.tv)} Serien` : "");

export function hours({ s, year, busy }, { size = "card" } = {}) {
  const { n, value, unit } = watched(s.minutes);
  const days = (s.minutes / 1440).toLocaleString("de-DE", { maximumFractionDigits: 1 });
  const fig = figure(value, value.length > 3 ? "recap-figure-xl recap-figure-long" : "recap-figure-xl");
  fig.dataset.count = String(n); // Story: zählt einmal hoch
  return frame("hours", "amber", size, {
    body: [
      label(year != null ? `${year} hast du` : "Insgesamt hast du"),
      fig,
      name(`${unit} geschaut`),
      s.minutes >= 1440 ? sub(`≈ ${days} ${days === "1" ? "Tag" : "Tage"} am Stück`) : null,
      hoursSplit(s),
      el("ul", { class: "recap-facts" },
        el("li", { text: plural(s.movies, "Film", "Filme") }),
        el("li", { text: plural(s.shows, "Serie", "Serien") }),
        el("li", { text: plural(s.episodes, "Folge", "Folgen") })),
    ],
    extra: [busy ? p("recap-busy", busy) : null],
  });
}

export function show({ s }, { size = "card", onOpen } = {}) {
  const top = s.topShows[0];
  if (!top) return null;
  return frame("show", "petrol", size, {
    media: posterUrl(top.poster, size),
    button: posterButton(top, "show", onOpen),
    body: [label("Meistgeschaute Serie"), name(top.title),
      sub(`${fmtTime(top.minutes)}${top.episodes ? ` · ${plural(top.episodes, "Folge", "Folgen")}` : ""}`)],
  });
}

/** Bewertung lesbar: 9 → „9“, 8.5 → „8,5“. */
const stars = (r) => Number(r).toLocaleString("de-DE", { maximumFractionDigits: 1 });

/** Lieblingsfilm: Film mit der höchsten eigenen Bewertung (summarize().favoriteMovie), großes Duoton-Poster. */
export function movie({ s }, { size = "card", onOpen } = {}) {
  const m = s.favoriteMovie;
  if (!m) return null;
  const info = [m.year, m.count > 1 ? `${num(m.count)}× gesehen` : null].filter(Boolean).join(" · ");
  return frame("movie", "gold", size, {
    media: posterUrl(m.poster, size),
    button: posterButton(m, "movie", onOpen),
    body: [label("Lieblingsfilm"), name(m.title),
      el("p", { class: "movie-meta" },
        el("span", { class: "movie-stars", text: `★ ${stars(m.rating)}/10` }),
        info ? el("span", { class: "movie-info", text: info }) : null)],
  });
}
const sayMovie = ({ s }) => {
  const m = s.favoriteMovie;
  return `Lieblingsfilm: ${m.title}, deine Bewertung ${stars(m.rating)} von 10${m.year ? `, ${m.year}` : ""}${m.count > 1 ? `, ${num(m.count)}-mal gesehen` : ""}`;
};

export function month({ s, year }, { size = "card" } = {}) {
  if (!s.topMonth) return null;
  const max = Math.max(...s.monthly.map((m) => m.minutes));
  const strip = year != null ? el("div", { class: "recap-strip", "aria-hidden": "true" },
    ...s.monthly.map((m) => el("span", {
      class: m.key === s.topMonth.key ? "on" : null,
      style: `--h:${max > 0 ? Math.max(0.04, m.minutes / max).toFixed(3) : 0.04}`,
    }))) : null;
  return frame("month", "olive", size, {
    body: [label("Stärkster Monat"), strip, figure(s.topMonth.label, "recap-figure-word"), sub(`${fmtTime(s.topMonth.minutes)} in einem Monat`)],
  });
}

export function actor({ s }, { size = "card" } = {}) {
  const a = s.actors[0];
  if (!a) return null;
  const photo = profileUrl(a.profile_path);
  const initials = String(a.name || "?").split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  return frame("actor", "rust", size, {
    media: photo,
    extra: [el("span", { class: "scene-initials", "aria-hidden": "true", text: initials || "?" })],
    body: [label("Lieblingsschauspieler"), name(a.name), sub(`${inTitles(a.titles)} · ${fmtTime(a.minutes)}`)],
  });
}

export function rewatch({ s }, { size = "card", onOpen } = {}) {
  const r = s.rewatchChamps[0];
  if (!r) return null;
  return frame("rewatch", "wine", size, {
    media: posterUrl(r.poster, size),
    button: posterButton(r, "rewatch", onOpen),
    body: [label("Rewatch-Champion"), figure(`${num(r.count)}×`, "recap-figure-sm"), name(r.title)],
  });
}

/**
 * Favoriten der Eintrittskarte (und des Teilen-Bilds): Genre Filme, Genre Serien, Lieblingsfilm, Serie, Schauspieler,
 * jeweils nur wenn vorhanden. Ohne Genre je Art (zu wenige Titel) das Gesamt-Genre, wie die Szenen.
 * long: ausführliche Beschriftung (Teilen-Bild). → [[Beschriftung, Wert], …]
 */
export function favRows(f, long = false) {
  const genres = f.genreMovie || f.genreTv
    ? [[long ? "Lieblingsgenre Filme" : "Genre Filme", f.genreMovie], [long ? "Lieblingsgenre Serien" : "Genre Serien", f.genreTv]]
    : [[long ? "Lieblingsgenre" : "Genre", f.genre]];
  return [...genres, ["Lieblingsfilm", f.movie], [long ? "Top-Serie" : "Serie", f.show], [long ? "Lieblingsschauspieler" : "Schauspieler", f.actor]]
    .filter(([, v]) => v);
}

/** Zusammenfassung als Eintrittskarte. onShare: Button „Als Bild teilen“ (Task C3). */
export function ticket({ s, year }, { size = "card", onShare } = {}) {
  if (!(s.minutes > 0)) return null;
  const row = (k, v, cls = "") => (v ? el("div", { class: `ticket-row ${cls}`.trim() }, el("dt", { text: k }), el("dd", { text: v })) : null);
  const f = facts(s);
  const poster = topPosters(s, 1).map((u) => posterUrl(u, size))[0];
  return el(size === "story" ? "section" : "div", { class: `scene scene-${size} scene-ticket`, "data-scene": "ticket" },
    el("div", { class: "ticket" },
      poster ? duo(poster, { cls: "ticket-media" }) : el("span", { class: "ticket-media duo-none", "aria-hidden": "true" }),
      el("div", { class: "ticket-stub" },
        p("ticket-kicker", "Eintrittskarte"),
        p("ticket-year", year != null ? String(year) : "Alle Zeiten"),
        el("p", { class: "ticket-hours" }, el("span", { class: "ticket-num", text: f.time.value }), ` ${f.time.unit}`)),
      el("dl", { class: "ticket-list" },
        row("Filme", num(s.movies)), row("Serien", num(s.shows)), row("Folgen", num(s.episodes)),
        ...favRows(f).map(([k, v]) => row(k, v, "ticket-fav")))),
    onShare ? el("button", { type: "button", class: "btn btn-primary ticket-share", text: "Als Bild teilen", onclick: onShare }) : null);
}

/** Szenen der Kartenreihe bzw. Story in fester Reihenfolge (ohne Intro und Ticket). Name → Renderer. */
// genre ist nur der Rückfall, wenn weder Filme noch Serien eine eigene Genre-Szene haben (sonst null).
export const SCENES = { hours, genre, genreMovie, genreTv, movie, show, month, actor, decade, country, rewatch };
/** Reihenfolge der Story: Vorspann, Szenen, Eintrittskarte. */
export const STORY_ORDER = ["intro", "hours", "genre", "genreMovie", "genreTv", "movie", "show", "month", "actor", "decade", "country", "rewatch", "ticket"];
export const ALL_SCENES = { intro, ...SCENES, ticket };

/**
 * Ein deutscher Satz je Szene (Live-Region der Story: „Szene 2 von 9: 53 Stunden geschaut“), aus den Daten gebaut.
 * Nur für Szenen, deren Renderer ein Element liefert.
 */
export const SAY = {
  intro: ({ year }) => introTitle(year),
  hours: ({ s }) => { const t = watched(s.minutes); return `${t.value} ${t.unit} geschaut${sayHoursSplit(s)}`; },
  genre: sayGenre,
  genreMovie: sayGenreMovie,
  genreTv: sayGenreTv,
  movie: sayMovie,
  show: ({ s }) => `Meistgeschaute Serie: ${s.topShows[0].title}, ${fmtTime(s.topShows[0].minutes)}`,
  month: ({ s }) => `Stärkster Monat: ${s.topMonth.label}, ${fmtTime(s.topMonth.minutes)}`,
  actor: ({ s }) => `Lieblingsschauspieler: ${s.actors[0].name}, ${inTitles(s.actors[0].titles)}`,
  decade: sayDecade,
  country: sayCountry,
  rewatch: ({ s }) => `Rewatch-Champion: ${s.rewatchChamps[0].title}, ${num(s.rewatchChamps[0].count)}-mal gesehen`,
  ticket: ({ s, year }) => { const f = facts(s); return `Eintrittskarte ${year ?? "Alle Zeiten"}: ${f.time.value} ${f.time.unit}, ${f.movies}, ${f.shows}, ${f.episodes}`; },
};
