// Karte im Stapel „Bewertungen nachholen“ (js/views/rate.js): Duoton-Poster (w780) als Button für die Details,
// darunter auf festem Boden Titel, große gewählte Zahl, Eckdaten, „★ 8,2 bei TMDB“ und zwei Zeilen Beschreibung.
// Dazu die Wisch-Geste (Pointer-Events nach dem Muster der Story): die Karte folgt dem Finger mit leichter Drehung,
// ein Stempel blendet ein, ab 90 px wird ausgelöst; unter 12 px Bewegung bleibt es ein Tipp. Außerdem Pfeiltasten
// für die Radio-Gruppen und das Wischen über die Sterne-Leiste.
import { el, formatRuntime, formatSeasons } from "../ui.js";
import { icon } from "../icons.js";
import { duo, tmdbImage } from "./recapFrame.js";
import { swipeDirection, SWIPE_PX, TAP_PX } from "../rateQueue.js";

const STAMPS = [["right", "save", "check", "Speichern"], ["left", "remove", "trash", "Entfernen"], ["up", "skip", "refresh", "Überspringen"]];
const MAX_TURN = 14; // Grad
const FLY_MS = 280;

const reduced = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** „Film · 2024 · 2 Std. 46 Min.“ bzw. „Serie · 2019 · 3 Staffeln“ (Laufzeit/Staffeln, sobald die Details da sind). */
export function factsOf(entry, info) {
  const tv = entry.mediaType === "tv";
  const extra = tv ? formatSeasons(info?.number_of_seasons) : formatRuntime(info?.runtime > 0 ? info.runtime : 0);
  return [tv ? "Serie" : "Film", entry.year, extra].filter(Boolean).join(" · ");
}

/** Karte für entry; onDetails() beim Tipp auf die Karte. info: Details (Laufzeit, Staffeln, Beschreibung) oder null. */
export function rateCard(entry, { info = null, rating = 6, onDetails }) {
  const src = tmdbImage(entry.poster, "w780");
  const root = el("article", { class: `rate-card ${src ? "has-media" : "no-media"}`, "data-key": entry.key });
  const art = el("button", { type: "button", class: "rate-art", "aria-label": `Details zu ${entry.title}`, onclick: onDetails },
    src ? duo(src, { cls: "rate-duo", eager: true, onFail: () => root.classList.replace("has-media", "no-media") }) : null);
  const stamps = STAMPS.map(([dir, cls, ic, text]) =>
    el("span", { class: `rate-stamp rate-stamp-${cls}`, "data-dir": dir, "aria-hidden": "true" }, icon(ic), text));
  root.append(art, ...stamps, el("div", { class: "rate-info" },
    el("div", { class: "rate-head" },
      el("h3", { class: "rate-name", text: entry.title }),
      el("p", { class: "rate-big", "aria-hidden": "true" }, el("span", { class: "rate-big-star", text: "★" }), el("span", { class: "rate-big-num", text: String(rating) }))),
    el("p", { class: "rate-facts", text: factsOf(entry, info) }),
    entry.rating ? el("p", { class: "rate-tmdb", text: `★ ${entry.rating.toLocaleString("de-DE")} bei TMDB` }) : null,
    el("p", { class: "rate-overview" })));
  updateCard(root, entry, info);
  return root;
}

/** Details nachgeladen: Eckdaten und Beschreibung auffrischen. */
export function updateCard(root, entry, info) {
  const facts = factsOf(entry, info);
  const f = root.querySelector(".rate-facts");
  if (f.textContent !== facts) f.textContent = facts;
  const text = (info?.overview || entry.overview || "").trim();
  const o = root.querySelector(".rate-overview");
  if (o.textContent !== text) o.textContent = text;
  o.hidden = !text;
}

export function setCardRating(root, n) {
  const num = root?.querySelector(".rate-big-num");
  if (num && num.textContent !== String(n)) num.textContent = String(n);
}

const STAMP_OF = { right: "right", left: "left", up: "up", down: "up" };

function paint(root, dx, dy) {
  const turn = Math.max(-MAX_TURN, Math.min(MAX_TURN, dx / 14));
  root.style.transform = `translate(${dx}px, ${dy}px) rotate(${turn}deg)`;
  const dir = swipeDirection(dx, dy, 1);
  const p = Math.min(1, Math.hypot(dx, dy) / SWIPE_PX);
  for (const s of root.querySelectorAll(".rate-stamp")) s.style.opacity = dir && STAMP_OF[dir] === s.dataset.dir ? String(p) : "0";
}

/** Karte hinausfliegen lassen (reduced-motion: sofort weg); danach entfernt sie sich selbst. */
export function flyOut(root, dir) {
  root.classList.add("is-gone");
  root.inert = true;
  root.setAttribute("aria-hidden", "true");
  if (reduced() || !root.isConnected) { root.remove(); return; }
  const r = root.getBoundingClientRect();
  const far = { right: [r.width * 1.4, 0], left: [-r.width * 1.4, 0], up: [0, -r.height * 1.3], down: [0, r.height * 1.3] }[dir];
  const cur = new DOMMatrixReadOnly(getComputedStyle(root).transform === "none" ? undefined : getComputedStyle(root).transform);
  const dx = cur.m41 + far[0];
  const dy = cur.m42 + far[1];
  for (const s of root.querySelectorAll(".rate-stamp")) s.style.opacity = STAMP_OF[dir] === s.dataset.dir ? "1" : "0";
  root.classList.add("is-flying");
  requestAnimationFrame(() => {
    root.style.transform = `translate(${dx}px, ${dy}px) rotate(${dir === "right" ? 18 : dir === "left" ? -18 : 0}deg)`;
    root.style.opacity = "0";
  });
  setTimeout(() => root.remove(), FLY_MS + 60);
}

/**
 * Wisch-Geste auf der obersten Karte. onSwipe(dir) bei genug Bewegung; sonst springt die Karte zurück.
 * Ein Tipp (unter 12 px) bleibt ein Klick auf den Button darunter; nach einem Ziehen wird der Klick verschluckt.
 */
export function bindSwipe(root, { onSwipe }) {
  let press = null;
  let swallow = false;
  const reset = () => {
    root.classList.remove("is-dragging");
    root.style.transform = "";
    for (const s of root.querySelectorAll(".rate-stamp")) s.style.opacity = "0";
  };
  root.addEventListener("pointerdown", (e) => {
    if (e.button > 0 || !root.classList.contains("is-top")) return;
    press = { id: e.pointerId, x: e.clientX, y: e.clientY, dragging: false };
    swallow = false;
  });
  root.addEventListener("pointermove", (e) => {
    if (!press || e.pointerId !== press.id) return;
    const dx = e.clientX - press.x;
    const dy = e.clientY - press.y;
    if (!press.dragging) {
      if (Math.hypot(dx, dy) <= TAP_PX) return;
      press.dragging = true;
      root.classList.add("is-dragging");
      root.setPointerCapture?.(e.pointerId); // erst jetzt: ein Tipp bleibt ein Klick auf den Poster-Button
    }
    paint(root, dx, dy);
  });
  const end = (e, cancelled) => {
    if (!press || e.pointerId !== press.id) return;
    const { dragging, x, y } = press;
    press = null;
    if (!dragging) return;
    swallow = true;
    setTimeout(() => { swallow = false; }, 0);
    const dir = cancelled ? null : swipeDirection(e.clientX - x, e.clientY - y);
    root.classList.remove("is-dragging");
    if (dir) onSwipe(dir);
    else reset();
  };
  root.addEventListener("pointerup", (e) => end(e, false));
  root.addEventListener("pointercancel", (e) => end(e, true));
  root.addEventListener("click", (e) => { if (swallow) { e.preventDefault(); e.stopPropagation(); swallow = false; } }, true);
  root.addEventListener("contextmenu", (e) => e.preventDefault());
  root.addEventListener("dragstart", (e) => e.preventDefault());
}

/** Radio-Gruppe per Pfeiltasten, Pos1, Ende (Fokus wandert mit der Auswahl): set(n) mit n in 1…max. */
export function radioKeys(group, value, max, set) {
  group.addEventListener("keydown", (e) => {
    const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
    let n = null;
    if (step) n = Math.min(max, Math.max(1, value() + step));
    else if (e.key === "Home") n = 1;
    else if (e.key === "End") n = max;
    if (n == null) return;
    e.preventDefault();
    e.stopPropagation(); // keine Wisch-Taste des Dialogs
    set(n);
  });
}

/** Wischen über die Sterne-Leiste wählt die Zahl unter dem Finger (die Knöpfe sind auf dem Handy schmaler als 44 px). */
export function bindScrub(bar, max, set) {
  let scrub = null;
  const at = (x) => {
    const r = bar.getBoundingClientRect();
    return Math.min(max, Math.max(1, Math.ceil(((x - r.left) / r.width) * max)));
  };
  bar.addEventListener("pointerdown", (e) => {
    if (e.button > 0) return;
    scrub = e.pointerId;
    bar.setPointerCapture?.(e.pointerId);
    set(at(e.clientX));
  });
  bar.addEventListener("pointermove", (e) => { if (scrub === e.pointerId) set(at(e.clientX)); });
  const stop = (e) => { if (scrub === e.pointerId) scrub = null; };
  bar.addEventListener("pointerup", stop);
  bar.addEventListener("pointercancel", stop);
}
