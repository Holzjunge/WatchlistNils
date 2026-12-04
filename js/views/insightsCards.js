// Rückblick-Karten der Statistik-Seite („Jahresrückblick“): eine Karte je Aussage, Karten ohne Daten entfallen.
// Wischbar (scroll-snap) mit Punkte-Indikator; ab 900 px als Raster (CSS).
import { el, posterImg } from "../ui.js";
import { num, fmtTime, personThumb } from "./insightsCharts.js";

const plural = (n, one, many) => `${num(n)} ${n === 1 ? one : many}`;
const pct = (share) => `${Math.round(share * 100).toLocaleString("de-DE")} %`;

function card(gel, label, ...children) {
  return el("li", { class: `recap-card gel-${gel}` },
    el("p", { class: "recap-label", text: label }), ...children);
}
const figure = (text, cls = "") => el("p", { class: `recap-figure ${cls}`.trim(), text });
const name = (text) => el("p", { class: "recap-name", text });
const sub = (text) => el("p", { class: "recap-sub", text });

function posterButton(item, onOpen) {
  return el("button", { type: "button", class: "recap-poster", "aria-label": `Details zu ${item.title}`, onclick: () => onOpen(item) },
    posterImg(item.poster));
}

function hoursCard(s, { year, complete }) {
  const days = s.minutes / 1440;
  const daysText = days >= 1 ? `≈ ${days.toLocaleString("de-DE", { maximumFractionDigits: 1 })} Tage am Stück` : "";
  return card("amber", year != null ? `${year} hast du` : "Insgesamt hast du",
    figure(num(s.minutes / 60), num(s.minutes / 60).length > 3 ? "recap-figure-xl recap-figure-long" : "recap-figure-xl"),
    name(s.minutes / 60 >= 1.5 || s.minutes === 0 ? "Stunden geschaut" : "Stunde geschaut"),
    daysText ? sub(daysText) : null,
    el("ul", { class: "recap-facts" },
      el("li", { text: plural(s.movies, "Film", "Filme") }),
      el("li", { text: plural(s.shows, "Serie", "Serien") }),
      el("li", { text: plural(s.episodes, "Folge", "Folgen") })),
    complete ? null : el("p", { class: "recap-busy", text: "wird berechnet …" }));
}

function genreCard(s) {
  const top = s.genres.all.hours[0];
  if (!top || !(top.value > 0)) return null;
  return card("plum", "Lieblingsgenre",
    figure(pct(top.share)),
    name(top.name),
    sub(`deiner Stunden – ${fmtTime(top.value)}`));
}

function showCard(s, onOpen) {
  const top = s.topShows[0];
  if (!top) return null;
  return card("petrol", "Meistgeschaute Serie",
    posterButton(top, onOpen),
    el("div", { class: "recap-bottom" },
      name(top.title),
      sub(`${fmtTime(top.minutes)}${top.episodes ? ` · ${plural(top.episodes, "Folge", "Folgen")}` : ""}`)));
}

function monthCard(s, year) {
  if (!s.topMonth) return null;
  const strip = year != null ? el("div", { class: "recap-strip", "aria-hidden": "true" }, ...(() => {
    const max = Math.max(...s.monthly.map((m) => m.minutes));
    return s.monthly.map((m) => el("span", {
      class: m.key === s.topMonth.key ? "on" : null,
      style: `--h:${max > 0 ? Math.max(0.04, m.minutes / max).toFixed(3) : 0.04}`,
    }));
  })()) : null;
  return card("violet", "Stärkster Monat",
    figure(s.topMonth.label, "recap-figure-word"),
    sub(`${fmtTime(s.topMonth.minutes)} in einem Monat`),
    strip);
}

function actorCard(s) {
  const a = s.actors[0];
  if (!a) return null;
  return card("rust", "Lieblingsschauspieler",
    personThumb(a, "recap-face"),
    el("div", { class: "recap-bottom" },
      name(a.name),
      sub(`in ${plural(a.titles, "deiner Titel", "deiner Titel")} · ${fmtTime(a.minutes)}`)));
}

function decadeCard(s) {
  const d = [...s.decades].sort((a, b) => b.minutes - a.minutes || b.titles - a.titles)[0];
  if (!d || !(d.minutes > 0)) return null;
  return card("green", "Lieblingsjahrzehnt",
    figure(d.label, "recap-figure-word"),
    sub(`${plural(d.titles, "Titel", "Titel")} · ${fmtTime(d.minutes)}`));
}

function countryCard(s) {
  const c = s.countries[0];
  if (!c || !(c.minutes > 0)) return null;
  return card("night", "Top-Land",
    c.flag ? el("p", { class: "recap-flag", "aria-hidden": "true", text: c.flag }) : null,
    el("div", { class: "recap-bottom" },
      name(c.name),
      sub(`${plural(c.titles, "Titel", "Titel")} · ${fmtTime(c.minutes)}`)));
}

function rewatchCard(s, onOpen) {
  const r = s.rewatchChamps[0];
  if (!r) return null;
  return card("wine", "Rewatch-Champion",
    posterButton(r, onOpen),
    el("div", { class: "recap-bottom" },
      el("p", { class: "recap-figure recap-figure-sm", text: `${num(r.count)}×` }),
      name(r.title)));
}

/** Karten-Leiste mit Punkten. scrollLeft: Position vor dem Neuzeichnen (bleibt beim Nachladen erhalten). */
export function recap(s, { year, complete, onOpen, scrollLeft = 0 }) {
  const cards = [hoursCard(s, { year, complete }), genreCard(s), showCard(s, onOpen), monthCard(s, year),
    actorCard(s), decadeCard(s), countryCard(s), rewatchCard(s, onOpen)].filter(Boolean);
  const track = el("ol", { class: "recap-track", "aria-label": "Rückblick" }, ...cards);
  const dots = el("div", { class: "recap-dots" }, ...cards.map((c, i) => el("button", {
    type: "button", "aria-label": `Karte ${i + 1} von ${cards.length}`,
    onclick: () => track.scrollTo({ left: c.offsetLeft - track.offsetLeft - parseFloat(getComputedStyle(track).paddingLeft || 0), behavior: "smooth" }),
  })));
  const syncDots = () => {
    const first = cards[0];
    const stepW = cards[1] ? cards[1].offsetLeft - first.offsetLeft : first.offsetWidth;
    const atEnd = track.scrollLeft + track.clientWidth >= track.scrollWidth - 2;
    const i = atEnd ? cards.length - 1 : Math.round(track.scrollLeft / Math.max(1, stepW));
    [...dots.children].forEach((d, k) => d.setAttribute("aria-current", String(k === i)));
  };
  let queued = false;
  track.addEventListener("scroll", () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; syncDots(); });
  }, { passive: true });
  requestAnimationFrame(() => { track.scrollLeft = scrollLeft; syncDots(); });
  if (cards.length < 2) dots.hidden = true;
  return el("section", { class: "recap", "aria-label": "Rückblick-Karten" }, track, dots);
}
