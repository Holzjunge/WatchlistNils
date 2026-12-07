// Szenen des Jahresrückblicks – gemeinsame Renderer für die Kartenreihe der Statistik-Seite (size "card")
// und die Story im Vollbild (size "story", Task C2). Jede Szene: scene(data, opts) → Element oder null (keine Daten).
//   data: { s: summarize()-Ergebnis, year: Zahl oder null (Alle Zeiten), busy: Text der Marke „wird berechnet …“ oder null }
//   opts: { size: "card" | "story", onOpen?(item) – nur "card": Poster wird zum Button (Detail), onShare?() – nur Ticket }
// "card" liefert <li class="scene scene-card recap-card"> (Kind der Leiste), "story" ein <section class="scene scene-story">.
// Markenzeichen ist das Duoton-Bild (.duo): Graustufen-Bild, Schatten im Gel-Tiefton, Licht in Creme. Text steht nie auf
// dem Bild, sondern auf dem einfarbigen Boden (.scene-body). Bilder nur von image.tmdb.org; ohne Bild Gel-Fläche mit Korn.
import { el } from "../ui.js";
import { num, fmtTime } from "./insightsCharts.js";

const TMDB_IMG = /^https:\/\/image\.tmdb\.org\/t\/p\/[a-z0-9]+\//;
const PROFILE = /^\/[\w.-]+$/;

/** TMDB-Bild-URL in der gewünschten Größe, sonst null (fremde oder fehlende URLs werden nie geladen). */
export function tmdbImage(url, size) {
  if (typeof url !== "string" || !TMDB_IMG.test(url)) return null;
  return size ? url.replace(TMDB_IMG, `https://image.tmdb.org/t/p/${size}/`) : url;
}
// Kacheln/Karten: w342 (wie überall in der App, vom Service Worker gecacht, offline da); Story im Vollbild: w780.
const posterUrl = (url, size) => tmdbImage(url, size === "story" ? "w780" : "w342");
const profileUrl = (path) => (typeof path === "string" && PROFILE.test(path) ? `https://image.tmdb.org/t/p/h632${path}` : null);

export const plural = (n, one, many) => `${num(n)} ${n === 1 ? one : many}`;
const inTitles = (n) => (n === 1 ? "in einem deiner Titel" : `in ${num(n)} deiner Titel`);
const pct = (share) => `${Math.round(share * 100).toLocaleString("de-DE")} %`;
const p = (cls, text) => el("p", { class: cls, text });
const figure = (text, cls = "") => p(`recap-figure ${cls}`.trim(), text);
const label = (text) => p("recap-label", text);
const name = (text) => p("recap-name", text);
const sub = (text) => p("recap-sub", text);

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
 * Gerüst einer Szene. media: Bild-URL oder null; button: {fid, label, onClick} macht das Bild zum Button (nur "card").
 * body: Kinder des Text-Bodens. gel: Farbe (= data-card, damit updateCard die Karte findet).
 */
function frame(sceneName, gel, size, { media = null, button = null, body = [], extra = [] } = {}) {
  const card = size !== "story";
  const root = el(card ? "li" : "section", {
    class: `scene scene-${size} scene-${sceneName} gel-${gel}${card ? " recap-card" : ""} ${media ? "has-media" : "no-media"}`,
    "data-card": gel, "data-scene": sceneName,
  });
  const fail = () => root.classList.replace("has-media", "no-media");
  // lazy: die Story lädt die nächsten Szenen gezielt vor
  const pic = media ? duo(media, { cls: "scene-media", onFail: fail }) : null;
  if (button && card) { // Detail-Button auch ohne Poster (leere Ebene über der Gel-Fläche)
    root.append(el("button", { type: "button", class: "recap-poster", "data-fid": button.fid, "aria-label": button.label, onclick: button.onClick },
      pic || el("span", { class: "scene-media", "aria-hidden": "true" })));
  } else if (pic) root.append(pic);
  root.append(...extra.filter(Boolean), el("div", { class: "scene-body" }, ...body));
  return root;
}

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

/** Eckdaten der Zusammenfassung (Eintrittskarte, Live-Region, Teilen-Bild in C3). Fehlendes ist null. */
export function facts(s) {
  const g = s.genres.all.hours[0];
  return { time: watched(s.minutes), movies: plural(s.movies, "Film", "Filme"), shows: plural(s.shows, "Serie", "Serien"),
    episodes: plural(s.episodes, "Folge", "Folgen"), genre: g?.value > 0 ? g.name : null,
    show: s.topShows[0]?.title ?? null, actor: s.actors[0]?.name ?? null };
}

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
      el("ul", { class: "recap-facts" },
        el("li", { text: plural(s.movies, "Film", "Filme") }),
        el("li", { text: plural(s.shows, "Serie", "Serien") }),
        el("li", { text: plural(s.episodes, "Folge", "Folgen") })),
    ],
    extra: [busy ? p("recap-busy", busy) : null],
  });
}

export function genre({ s }, { size = "card" } = {}) {
  const top = s.genres.all.hours[0];
  if (!top || !(top.value > 0)) return null;
  return frame("genre", "plum", size, {
    body: [label("Lieblingsgenre"), figure(pct(top.share)), name(top.name), sub(`deiner Stunden – ${fmtTime(top.value)}`)],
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

export function month({ s, year }, { size = "card" } = {}) {
  if (!s.topMonth) return null;
  const max = Math.max(...s.monthly.map((m) => m.minutes));
  const strip = year != null ? el("div", { class: "recap-strip", "aria-hidden": "true" },
    ...s.monthly.map((m) => el("span", {
      class: m.key === s.topMonth.key ? "on" : null,
      style: `--h:${max > 0 ? Math.max(0.04, m.minutes / max).toFixed(3) : 0.04}`,
    }))) : null;
  return frame("month", "violet", size, {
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

const topDecade = (s) => [...s.decades].sort((a, b) => b.minutes - a.minutes || b.titles - a.titles)[0];
export function decade({ s }, { size = "card" } = {}) {
  const d = topDecade(s);
  if (!d || !(d.minutes > 0)) return null;
  return frame("decade", "green", size, {
    body: [label("Lieblingsjahrzehnt"), figure(d.label, "recap-figure-word"), sub(`${plural(d.titles, "Titel", "Titel")} · ${fmtTime(d.minutes)}`)],
  });
}

export function country({ s }, { size = "card" } = {}) {
  const c = s.countries[0];
  if (!c || !(c.minutes > 0)) return null;
  return frame("country", "night", size, {
    body: [label("Top-Land"), c.flag ? el("p", { class: "recap-flag", "aria-hidden": "true", text: c.flag }) : null,
      name(c.name), sub(`${plural(c.titles, "Titel", "Titel")} · ${fmtTime(c.minutes)}`)],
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

/** Zusammenfassung als Eintrittskarte. onShare: Button „Als Bild teilen“ (Task C3). */
export function ticket({ s, year }, { size = "card", onShare } = {}) {
  if (!(s.minutes > 0)) return null;
  const row = (k, v) => (v ? el("div", { class: "ticket-row" }, el("dt", { text: k }), el("dd", { text: v })) : null);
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
        row("Genre", f.genre), row("Serie", f.show), row("Schauspieler", f.actor))),
    onShare ? el("button", { type: "button", class: "btn btn-primary ticket-share", text: "Als Bild teilen", onclick: onShare }) : null);
}

/** Szenen der Kartenreihe bzw. Story in fester Reihenfolge (ohne Intro und Ticket). Name → Renderer. */
export const SCENES = { hours, genre, show, month, actor, decade, country, rewatch };
/** Reihenfolge der Story: Vorspann, Szenen, Eintrittskarte. */
export const STORY_ORDER = ["intro", "hours", "genre", "show", "month", "actor", "decade", "country", "rewatch", "ticket"];
export const ALL_SCENES = { intro, ...SCENES, ticket };

/**
 * Ein deutscher Satz je Szene (Live-Region der Story: „Szene 2 von 9: 53 Stunden geschaut“), aus den Daten gebaut.
 * Nur für Szenen, deren Renderer ein Element liefert.
 */
export const SAY = {
  intro: ({ year }) => introTitle(year),
  hours: ({ s }) => { const t = watched(s.minutes); return `${t.value} ${t.unit} geschaut`; },
  genre: ({ s }) => `Lieblingsgenre ${s.genres.all.hours[0].name}, ${pct(s.genres.all.hours[0].share)} deiner Stunden`,
  show: ({ s }) => `Meistgeschaute Serie: ${s.topShows[0].title}, ${fmtTime(s.topShows[0].minutes)}`,
  month: ({ s }) => `Stärkster Monat: ${s.topMonth.label}, ${fmtTime(s.topMonth.minutes)}`,
  actor: ({ s }) => `Lieblingsschauspieler: ${s.actors[0].name}, ${inTitles(s.actors[0].titles)}`,
  decade: ({ s }) => `Lieblingsjahrzehnt: ${topDecade(s).label}, ${fmtTime(topDecade(s).minutes)}`,
  country: ({ s }) => `Top-Land: ${s.countries[0].name}, ${fmtTime(s.countries[0].minutes)}`,
  rewatch: ({ s }) => `Rewatch-Champion: ${s.rewatchChamps[0].title}, ${num(s.rewatchChamps[0].count)}-mal gesehen`,
  ticket: ({ s, year }) => { const f = facts(s); return `Eintrittskarte ${year ?? "Alle Zeiten"}: ${f.time.value} ${f.time.unit}, ${f.movies}, ${f.shows}, ${f.episodes}`; },
};
