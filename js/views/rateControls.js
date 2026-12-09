// Bedienleiste von „Bewertungen nachholen“ (js/views/rate.js) unter der Karte: Sterne-Leiste 1–10 mit der
// TMDB-Vorauswahl („Vorschlag nach TMDB: 8“), Rewatch-Chips 1×–5×+ mit Zähler bis 99 und die Wisch-Hilfe.
// Hält die Auswahl der obersten Karte (ui) und ob die Leiste schon angefasst wurde (dann keine Vorauswahl mehr).
import { state } from "../state.js";
import { $, el } from "../ui.js";
import { radioKeys, bindScrub, playHint } from "./rateCard.js";
import { countChips, chipFor, clampCount, presetRating, tmdbScore, QUEUE_RATING, MAX_COUNT, MORE_AT } from "../rateQueue.js";

/** Auswahl für die oberste Karte; touched: Leiste vom Nutzer gesetzt. */
export const ui = { rating: QUEUE_RATING, count: 1, touched: false };
let onRating = () => {};
let stopHint = null;

const stars = () => [...$("rate-stars").children];
const chips = () => [...$("rate-chips").children];

/** user: vom Nutzer gewählt (danach überschreibt die TMDB-Vorauswahl nichts mehr). */
export function setRating(n, focus = false, user = true) {
  ui.rating = Math.min(10, Math.max(1, n));
  if (user) ui.touched = true;
  stars().forEach((b, i) => {
    const on = i + 1 === ui.rating;
    b.setAttribute("aria-checked", String(on));
    b.classList.toggle("is-filled", i < ui.rating);
    b.tabIndex = on ? 0 : -1;
  });
  if (focus) stars()[ui.rating - 1].focus();
  onRating(ui.rating);
}

export function setCount(n, focus = false) {
  ui.count = clampCount(n);
  const chip = chipFor(ui.count);
  const locked = state.seenCommentsFailed; // Details nicht geladen: Anzahl nicht überschreiben
  chips().forEach((b) => {
    const on = Number(b.dataset.value) === chip;
    b.setAttribute("aria-checked", String(on));
    b.tabIndex = on ? 0 : -1;
    b.disabled = locked;
  });
  const more = ui.count >= MORE_AT && !locked;
  $("rate-stepper").hidden = !more;
  $("rate-count-value").textContent = `${ui.count}×`;
  $("rate-minus").disabled = ui.count <= MORE_AT;
  $("rate-plus").disabled = ui.count >= MAX_COUNT;
  $("rate-count-note").hidden = !locked;
  if (focus) chips().find((b) => b.getAttribute("aria-checked") === "true")?.focus();
}

/** „Vorschlag nach TMDB: 8“ neben „Deine Bewertung“; ohne TMDB-Wertung leer (dann gilt die 6). */
function renderSuggest(entry, info) {
  const text = entry && tmdbScore(entry, info) != null ? `Vorschlag nach TMDB: ${presetRating(entry, info)}` : "";
  const p = $("rate-suggest");
  if (p.textContent !== text) p.textContent = text;
  p.hidden = !text;
}

/**
 * Neue Karte oben: Leiste und Chips setzen. was = {rating, count, touched} von damals (Rückgängig), sonst die
 * TMDB-Vorauswahl und die bisherige Anzahl.
 */
export function showFor(entry, info, was = null) {
  ui.touched = !!was?.touched;
  setRating(was ? was.rating : presetRating(entry, info), false, false);
  setCount(was ? was.count : entry?.count ?? 1);
  renderSuggest(entry, info);
}

/** Details (TMDB-Wertung) nachgeladen: Vorauswahl nachziehen, solange die Leiste unberührt ist. */
export function infoArrived(entry, info) {
  if (!ui.touched) setRating(presetRating(entry, info), false, false);
  renderSuggest(entry, info);
}

/** onRatingChange(n): große Zahl auf der Karte nachziehen. */
export function buildControls(onRatingChange) {
  onRating = onRatingChange;
  $("rate-stars").replaceChildren(...Array.from({ length: 10 }, (_, i) => el("button", {
    type: "button", role: "radio", class: "rate-star", "aria-checked": "false", "aria-label": `${i + 1} von 10 Sternen`,
    "data-value": String(i + 1), text: String(i + 1), onclick: () => setRating(i + 1),
  })));
  $("rate-chips").replaceChildren(...countChips().map((c) => el("button", {
    type: "button", role: "radio", class: "chip rate-chip", "aria-checked": "false", "data-value": String(c.value),
    "aria-label": c.more ? "5-mal oder öfter" : `${c.value}-mal`, text: c.label,
    onclick: () => setCount(c.more ? Math.max(MORE_AT, ui.count) : c.value),
  })));
  radioKeys($("rate-stars"), () => ui.rating, 10, (n) => setRating(n, true));
  radioKeys($("rate-chips"), () => chipFor(ui.count), MORE_AT, (n) => setCount(n === MORE_AT ? Math.max(MORE_AT, ui.count) : n, true));
  bindScrub($("rate-stars"), 10, (n) => setRating(n));
  $("rate-minus").addEventListener("click", () => setCount(ui.count - 1));
  $("rate-plus").addEventListener("click", () => setCount(ui.count + 1));
}

// ---------- Wisch-Hilfe (nur beim ersten Öffnen, rateCard.takeFirstHint) ----------

/** Hinweis über der Karte; mit Bewegung zeigt die Karte links/rechts, ohne Bewegung steht alles im Text. */
export function showHint(card) {
  const motion = !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  $("rate-hint").textContent = motion ? "Hoch oder runter: überspringen"
    : "Rechts wischen: speichern. Links: nochmal schauen. Hoch oder runter: überspringen.";
  $("rate-hint").hidden = false;
  stopHint = playHint(card);
}

/** Bewegung anhalten (Ziehen beginnt); der Text bleibt bis zur ersten Aktion. */
export function stopHintMotion() {
  stopHint?.();
  stopHint = null;
}

export function hideHint() {
  stopHintMotion();
  $("rate-hint").hidden = true;
}
