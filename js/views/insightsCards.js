// Rückblick-Karten der Statistik-Seite („Jahresrückblick“): eine Karte je Aussage, Karten ohne Daten entfallen.
// Wischbar (scroll-snap) mit Punkte-Indikator; ab 900 px als Raster (CSS).
import { el, posterImg } from "../ui.js";
import { num, fmtTime, personThumb } from "./insightsCharts.js";

const plural = (n, one, many) => `${num(n)} ${n === 1 ? one : many}`;
const pct = (share) => `${Math.round(share * 100).toLocaleString("de-DE")} %`;

function card(gel, label, ...children) {
  return el("li", { class: `recap-card gel-${gel}`, "data-card": gel },
    el("p", { class: "recap-label", text: label }), ...children);
}
const figure = (text, cls = "") => el("p", { class: `recap-figure ${cls}`.trim(), text });
const name = (text) => el("p", { class: "recap-name", text });
const sub = (text) => el("p", { class: "recap-sub", text });

function posterButton(item, onOpen, card) {
  return el("button", { type: "button", class: "recap-poster", "data-fid": `card-${card}-${item.key}`, "aria-label": `Details zu ${item.title}`, onclick: () => onOpen(item) },
    posterImg(item.poster));
}

function hoursCard(s, { year, busy }) {
  const small = s.minutes < 60; // unter einer Stunde: Minuten statt „0 Stunden“
  const value = num(small ? s.minutes : s.minutes / 60);
  const unit = small ? (Math.round(s.minutes) === 1 ? "Minute" : "Minuten") : (value === "1" ? "Stunde" : "Stunden");
  const days = (s.minutes / 1440).toLocaleString("de-DE", { maximumFractionDigits: 1 });
  return card("amber", year != null ? `${year} hast du` : "Insgesamt hast du",
    figure(value, value.length > 3 ? "recap-figure-xl recap-figure-long" : "recap-figure-xl"),
    name(`${unit} geschaut`),
    s.minutes >= 1440 ? sub(`≈ ${days} ${days === "1" ? "Tag" : "Tage"} am Stück`) : null,
    el("ul", { class: "recap-facts" },
      el("li", { text: plural(s.movies, "Film", "Filme") }),
      el("li", { text: plural(s.shows, "Serie", "Serien") }),
      el("li", { text: plural(s.episodes, "Folge", "Folgen") })),
    busy ? el("p", { class: "recap-busy", text: busy }) : null);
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
    posterButton(top, onOpen, "show"),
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

export function actorCard(s) {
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
    posterButton(r, onOpen, "rewatch"),
    el("div", { class: "recap-bottom" },
      el("p", { class: "recap-figure recap-figure-sm", text: `${num(r.count)}×` }),
      name(r.title)));
}

const reduceMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

// Wird die Karten-Leiste gerade berührt oder gescrollt? Dann darf sie nicht ersetzt werden.
let touching = false;
let scrolledAt = 0;
export const trackBusy = () => touching || Date.now() - scrolledAt < 600;
for (const ev of ["pointerup", "pointercancel", "touchend", "touchcancel"]) {
  window.addEventListener(ev, () => { if (touching) { touching = false; scrolledAt = Date.now(); } }, { passive: true });
}

function dotsFor(track, dots, sync = true) {
  const cards = [...track.children];
  dots.replaceChildren(...cards.map((c, i) => el("button", {
    type: "button", "aria-label": `Karte ${i + 1} von ${cards.length}`, "data-fid": `dot-${i}`,
    onclick: () => track.scrollTo({ left: c.offsetLeft - track.offsetLeft - parseFloat(getComputedStyle(track).paddingLeft || 0), behavior: reduceMotion() ? "auto" : "smooth" }),
  })));
  dots.hidden = cards.length < 2;
  if (sync) syncDots(track, dots);
}

function syncDots(track, dots) {
  const cards = [...track.children];
  if (!cards.length) return;
  const stepW = cards[1] ? cards[1].offsetLeft - cards[0].offsetLeft : cards[0].offsetWidth;
  const atEnd = track.scrollLeft + track.clientWidth >= track.scrollWidth - 2;
  const i = atEnd ? cards.length - 1 : Math.round(track.scrollLeft / Math.max(1, stepW));
  [...dots.children].forEach((d, k) => d.setAttribute("aria-current", String(k === i)));
}

const ORDER = ["amber", "plum", "petrol", "violet", "rust", "green", "night", "wine"];

/** Ersetzt, ergänzt oder entfernt eine Karte (data-card = name) in der vorhandenen Leiste, ohne die Leiste neu zu bauen. */
export function updateCard(section, name, next) {
  const track = section?.querySelector(".recap-track");
  if (!track) return;
  const old = track.querySelector(`[data-card="${name}"]`);
  if (old && next) old.replaceWith(next);
  else if (old) old.remove();
  else if (next) {
    const after = ORDER.slice(ORDER.indexOf(name) + 1);
    const before = [...track.children].find((c) => after.includes(c.dataset.card));
    track.insertBefore(next, before || null);
  } else return;
  dotsFor(track, section.querySelector(".recap-dots"));
}

/** Karten-Leiste mit Punkten. scrollLeft: Position vor dem Neuzeichnen. busy: Text der Marke „wird berechnet …“ oder null. */
export function recap(s, { year, busy, onOpen, scrollLeft = 0 }) {
  const cards = [hoursCard(s, { year, busy }), genreCard(s), showCard(s, onOpen), monthCard(s, year),
    actorCard(s), decadeCard(s), countryCard(s), rewatchCard(s, onOpen)].filter(Boolean);
  const track = el("ol", { class: "recap-track", "aria-label": "Rückblick" }, ...cards);
  const dots = el("div", { class: "recap-dots" });
  let queued = false;
  track.addEventListener("scroll", () => {
    scrolledAt = Date.now();
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; syncDots(track, dots); });
  }, { passive: true });
  track.addEventListener("pointerdown", () => { touching = true; });
  track.addEventListener("touchstart", () => { touching = true; }, { passive: true });
  touching = false;
  dotsFor(track, dots, false); // sofort, damit der Fokus auf einem Punkt wiederhergestellt werden kann
  requestAnimationFrame(() => { track.scrollLeft = scrollLeft; syncDots(track, dots); });
  return el("section", { class: "recap", "aria-label": "Rückblick-Karten" }, track, dots);
}
