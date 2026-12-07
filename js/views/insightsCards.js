// Rückblick auf der Statistik-Seite: Start-Kachel („Dein Jahr 2026“ mit Poster-Collage und „Rückblick ansehen“) und
// Kartenreihe, eine Karte je Aussage (Karten ohne Daten entfallen). Die Karten kommen aus recapScenes.js (size "card"),
// dieselben Renderer nutzt die Story. Wischbar (scroll-snap) mit Punkte-Indikator; ab 900 px als Raster (CSS).
import { el } from "../ui.js";
import { SCENES, intro, actor } from "./recapScenes.js";

const SVG = "http://www.w3.org/2000/svg";
function playIcon() {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", "play-icon");
  const path = document.createElementNS(SVG, "path");
  path.setAttribute("d", "M8 5.6v12.8a1 1 0 0 0 1.5.86l10.2-6.4a1 1 0 0 0 0-1.72L9.5 4.74A1 1 0 0 0 8 5.6z");
  svg.append(path);
  return svg;
}

/**
 * Start-Kachel über der Kartenreihe. „Rückblick ansehen“ löst auf der Kachel das Ereignis `recap:play` aus
 * (bubbles, cancelable; detail = { data, trigger }). Platzhalter bis zur Story (Task C2): Ruft niemand
 * preventDefault() auf, wird die Kartenreihe ins Bild gescrollt und fokussiert. C2 hängt sich mit
 * document.addEventListener("recap:play", (e) => { e.preventDefault(); openStory(e.detail.data, e.detail.trigger); }) ein.
 */
export function startTile(data) {
  const scene = intro(data, { size: "card" });
  if (!scene) return null;
  const tile = el("section", { class: "recap-start", "aria-labelledby": "recap-start-title" }, scene);
  scene.querySelector(".intro-title").id = "recap-start-title";
  const button = el("button", {
    type: "button", class: "recap-play", "data-fid": "recap-play",
    onclick: () => {
      const ev = new CustomEvent("recap:play", { bubbles: true, cancelable: true, detail: { data, trigger: button } });
      if (!tile.dispatchEvent(ev)) return;
      const row = tile.parentElement?.querySelector(".recap");
      row?.scrollIntoView({ behavior: reduceMotion() ? "auto" : "smooth", block: "start" });
      row?.focus({ preventScroll: true });
    },
  }, playIcon(), el("span", { text: "Rückblick ansehen" }));
  scene.querySelector(".scene-body").append(button);
  return tile;
}

/** Schauspieler-Karte allein (Teil-Neuzeichnen nach geladener Besetzung). */
export const actorCard = (s) => actor({ s }, { size: "card" });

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
  const data = { s, year, busy };
  const cards = Object.values(SCENES).map((scene) => scene(data, { size: "card", onOpen })).filter(Boolean);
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
  return el("section", { class: "recap", "aria-label": "Rückblick-Karten", tabindex: "-1" }, track, dots);
}
