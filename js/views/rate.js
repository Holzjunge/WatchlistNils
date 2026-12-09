// „Bewertungen nachholen“ (v13): Titel mit der Import-6 als Stapel im Vollbild wie „Was schaue ich heute?“
// (css/tonight.css als Grundgerüst, css/rate.css). Oben „12 von 42“ mit dünnem Bernstein-Balken und Schließen, in der
// Mitte die Karte (js/views/rateCard.js), darunter die Sterne-Leiste 1–10, die Rewatch-Chips und die Knöpfe
// Entfernen, Überspringen, Speichern. Wischen: rechts speichert, links entfernt (mit Rückgängig), hoch/runter
// überspringt. Am Ende eine Abschluss-Szene (Gel Plum). Einstieg ist eine Gel-Kachel auf Gesehen (#rate-btn).
import { state, onSeenChanged } from "../state.js";
import { $, el, toast } from "../ui.js";
import { handleError, fetchDetails } from "../actions.js";
import { getRuntimeInfo } from "../runtimeCache.js";
import { openDetail } from "./detail.js";
import { leaveSelection } from "./selection.js";
import { loggedOut } from "./cardRemove.js";
import { tonightFan } from "./tiles.js";
import { rateCard, updateCard, setCardRating, flyOut, bindSwipe } from "./rateCard.js";
import { removeSeen, restoreSeen } from "../seenRemove.js";
import { saveSeenEntry } from "../seenSave.js";
import {
  rateQueue, createRateStack, countChips, chipFor, clampCount, ratingAverage, formatAverage, QUEUE_RATING, MAX_COUNT, MORE_AT,
} from "../rateQueue.js";

const UNDO_MS = 6000;
const KEY_DIR = { ArrowRight: "right", ArrowLeft: "left", ArrowUp: "up", ArrowDown: "down" };

let stack = null;
let total = 0;
let run = 0; // Sitzung (Öffnen): spätere Antworten früherer Sitzungen ändern die Szene nicht mehr
let ui = { rating: QUEUE_RATING, count: 1 };
let shownKey = null; // Karte, für die ui gilt
let ending = false;
let savedList = []; // in dieser Sitzung gespeichert (Poster-Fächer der Abschluss-Szene)
const pending = new Map(); // key → Bewertung, solange das Speichern läuft
let toastsHome = null;

const dialog = () => $("rate-dialog");
const isOpen = () => dialog().open;
const deck = () => $("rate-deck");
const topCard = () => deck().querySelector(".rate-card.is-top:not(.is-gone)");
const stars = () => [...$("rate-stars").children];
const chips = () => [...$("rate-chips").children];
const sterne = (n) => `${n} ${n === 1 ? "Stern" : "Sterne"}`;
const liveEntry = (key) => state.seen.find((s) => s.key === key) || null;
/** Offen = 6 ohne Bestätigung und nicht gerade im Speichern. */
const queueNow = () => rateQueue(state.seen).filter((e) => !pending.has(e.key));

function announce(text) {
  const live = $("rate-live");
  live.textContent = "";
  requestAnimationFrame(() => { live.textContent = text; });
}

// ---------- Sterne und Rewatches ----------

function setRating(n, focus = false) {
  ui.rating = Math.min(10, Math.max(1, n));
  stars().forEach((b, i) => {
    const on = i + 1 === ui.rating;
    b.setAttribute("aria-checked", String(on));
    b.classList.toggle("is-filled", i < ui.rating);
    b.tabIndex = on ? 0 : -1;
  });
  if (focus) stars()[ui.rating - 1].focus();
  setCardRating(topCard(), ui.rating);
}

function setCount(n, focus = false) {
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

/** Radio-Gruppe per Pfeiltasten, Pos1, Ende (Fokus wandert mit der Auswahl). */
function groupKeys(e, value, max, set) {
  const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
  let n = null;
  if (step) n = Math.min(max, Math.max(1, value + step));
  else if (e.key === "Home") n = 1;
  else if (e.key === "End") n = max;
  if (n == null) return;
  e.preventDefault();
  e.stopPropagation();
  set(n);
}

function buildControls() {
  $("rate-stars").replaceChildren(...Array.from({ length: 10 }, (_, i) => el("button", {
    type: "button", role: "radio", class: "rate-star", "aria-checked": "false", "aria-label": `${i + 1} von 10 Sternen`,
    "data-value": String(i + 1), text: String(i + 1), onclick: () => setRating(i + 1),
  })));
  $("rate-chips").replaceChildren(...countChips().map((c) => el("button", {
    type: "button", role: "radio", class: "chip rate-chip", "aria-checked": "false", "data-value": String(c.value),
    "aria-label": c.more ? "5-mal oder öfter" : `${c.value}-mal`, text: c.label,
    onclick: () => setCount(c.more ? Math.max(MORE_AT, ui.count) : c.value),
  })));
  const bar = $("rate-stars");
  bar.addEventListener("keydown", (e) => groupKeys(e, ui.rating, 10, (n) => setRating(n, true)));
  $("rate-chips").addEventListener("keydown", (e) => groupKeys(e, chipFor(ui.count), MORE_AT, (n) => {
    setCount(n === MORE_AT ? Math.max(MORE_AT, ui.count) : n, true);
  }));
  // Wischen über die Leiste wählt die Zahl unter dem Finger (die Knöpfe sind auf dem Handy schmaler als 44 px)
  let scrub = null;
  const at = (x) => {
    const r = bar.getBoundingClientRect();
    return Math.min(10, Math.max(1, Math.ceil(((x - r.left) / r.width) * 10)));
  };
  bar.addEventListener("pointerdown", (e) => {
    if (e.button > 0) return;
    scrub = e.pointerId;
    bar.setPointerCapture?.(e.pointerId);
    setRating(at(e.clientX));
  });
  bar.addEventListener("pointermove", (e) => { if (scrub === e.pointerId) setRating(at(e.clientX)); });
  const stop = (e) => { if (scrub === e.pointerId) scrub = null; };
  bar.addEventListener("pointerup", stop);
  bar.addEventListener("pointercancel", stop);
  $("rate-minus").addEventListener("click", () => setCount(ui.count - 1));
  $("rate-plus").addEventListener("click", () => setCount(ui.count + 1));
}

// ---------- Stapel ----------

const infoOf = (key) => state.details.get(key) ?? getRuntimeInfo(key) ?? null;

/** Laufzeit/Staffeln und Beschreibung laden (auch für die nächste Karte vorab). */
function ensureInfo(entry) {
  if (!entry || state.details.has(entry.key) || getRuntimeInfo(entry.key)) return;
  const mine = run;
  fetchDetails(entry).then(() => {
    if (mine !== run) return;
    for (const c of deck().querySelectorAll(`.rate-card[data-key="${CSS.escape(entry.key)}"]`)) updateCard(c, entry, infoOf(entry.key));
  }).catch((err) => {
    if (err?.status === 401) handleError(err, "Details laden");
    else console.warn("Details", entry.key, err);
  });
}

function newCard(entry) {
  const card = rateCard(entry, { info: infoOf(entry.key), rating: QUEUE_RATING, onDetails: () => openDetail(liveEntry(entry.key) || entry) });
  bindSwipe(card, { onSwipe: act });
  return card;
}

function place(card, top) {
  card.classList.toggle("is-top", top);
  card.classList.toggle("is-back", !top);
  card.inert = !top;
  if (top) card.removeAttribute("aria-hidden");
  else card.setAttribute("aria-hidden", "true");
}

function renderProgress() {
  const { saved, removed } = stack.stats();
  const done = saved + removed;
  $("rate-progress-text").textContent = `${Math.min(done + 1, Math.max(total, 1))} von ${total}`;
  $("rate-progress-fill").style.setProperty("--p", total ? (Math.min(done + 1, total) / total).toFixed(4) : "0"); // wie der Text
}

function renderDeck() {
  const top = stack.current();
  const back = stack.next();
  if ((top?.key ?? null) !== shownKey) { // neue Karte oben: Vorauswahl 6 und die bisherige Anzahl
    shownKey = top?.key ?? null;
    setRating(QUEUE_RATING);
    setCount(top?.count ?? 1);
  }
  const live = new Map();
  for (const c of deck().querySelectorAll(".rate-card:not(.is-gone)")) if (!live.has(c.dataset.key)) live.set(c.dataset.key, c);
  const take = (e) => {
    if (!e) return null;
    const c = live.get(e.key) || deck().appendChild(newCard(e));
    live.delete(e.key);
    return c;
  };
  const topEl = take(top);
  const backEl = take(back);
  for (const c of live.values()) c.remove();
  if (backEl) place(backEl, false);
  if (topEl) { place(topEl, true); setCardRating(topEl, ui.rating); }
  ensureInfo(top);
  ensureInfo(back);
  renderProgress();
}

/** Fokus ging mit der Karte verloren: auf „Speichern“. */
function keepFocus() {
  const a = document.activeElement;
  if (ending) { $("rate-done").focus(); return; }
  if (!a || a === document.body || !a.isConnected || a.closest(".is-gone, [hidden]") || !dialog().contains(a)) $("rate-save").focus();
}

function next({ focus = true } = {}) {
  if (stack.finished()) showEnd();
  else renderDeck();
  if (focus) keepFocus();
}

/** Aktion auf der obersten Karte: right = speichern, left = entfernen, up/down = überspringen. */
function act(dir) {
  if (!stack || ending || !isOpen()) return;
  const entry = stack.current();
  if (!entry) return;
  const card = topCard();
  if (dir === "right") save(entry);
  else if (dir === "left") remove(entry);
  else { stack.skip(entry.key); announce(`Übersprungen: ${entry.title}`); }
  if (card) flyOut(card, dir);
  next();
}

function save(entry) {
  const { rating, count } = ui;
  const mine = run;
  stack.saved(entry.key);
  pending.set(entry.key, rating);
  savedList.push(entry);
  announce(`Gespeichert: ${sterne(rating)}`);
  saveSeenEntry(entry, { rating, count, confirm: true }).then((res) => {
    pending.delete(entry.key);
    if (mine !== run || !isOpen()) return;
    if (res.ok) { if (ending) renderEnd(); return; }
    if (res.aborted) return; // 401: Abmeldung folgt
    savedList = savedList.filter((e) => e.key !== entry.key);
    const live = liveEntry(entry.key);
    if (!live) return;
    stack.saveFailed(live); // ans Ende, der Hinweis kam von handleError
    if (ending) leaveEnd();
    renderDeck();
  });
}

function remove(entry) {
  const sid = state.settings.sessionId;
  const p = removeSeen([entry]); // sofort weg (optimistisch), Rückgängig wie auf den Karten
  stack.removed(entry.key);
  announce(`Entfernt: ${entry.title}`);
  const snaps = p.snapshots;
  if (!snaps.length) return;
  const t = toast(`„${entry.title}“ aus Gesehen entfernt`, "info", {
    ms: UNDO_MS,
    returnFocus: () => (isOpen() ? (ending ? $("rate-done") : $("rate-save")) : null),
    action: { label: "Rückgängig", onClick: () => undo(snaps) },
  });
  p.then((res) => {
    if (loggedOut(res, sid)) return;
    if (!res.failed.length) return;
    t.close();
    handleError(res.error, "Aus Gesehen entfernen");
    putBack(liveEntry(entry.key));
  });
}

async function undo(snaps) {
  const res = await restoreSeen(snaps);
  if (res.aborted) return;
  if (res.error) { handleError(res.error, "Wiederherstellen"); return; }
  if (res.ok[0]) putBack(res.ok[0], `Zurück im Stapel: ${res.ok[0].title}`);
}

/** Wieder oben auf den Stapel (Rückgängig oder Entfernen gescheitert). */
function putBack(entry, say) {
  if (!entry || !stack || !isOpen()) return;
  stack.restored(entry);
  if (ending) leaveEnd();
  renderDeck();
  if (say) announce(say);
  keepFocus();
}

// ---------- Abschluss ----------

function renderEnd() {
  const { saved, removed, skipped } = stack.stats();
  const avg = ratingAverage(state.seen.map((e) => (pending.has(e.key) ? { ...e, userRating: pending.get(e.key) } : e)));
  $("rate-end-figure").textContent = saved.toLocaleString("de-DE");
  $("rate-end-avg").textContent = avg != null ? `Dein Schnitt jetzt: ${formatAverage(avg)}` : "";
  $("rate-end-avg").hidden = avg == null;
  const more = [removed ? `${removed} entfernt` : null, skipped ? `${skipped} übersprungen` : null].filter(Boolean).join(" · ");
  $("rate-end-more").textContent = more;
  $("rate-end-more").hidden = !more;
  tonightFan($("rate-end"), [...savedList].reverse());
}

function showEnd() {
  ending = true;
  deck().replaceChildren();
  shownKey = null;
  for (const id of ["rate-deck", "rate-controls", "rate-progress"]) $(id).hidden = true;
  $("rate-end").hidden = false;
  renderEnd();
  const { saved } = stack.stats();
  announce(`Geschafft: ${saved} Titel neu bewertet. ${$("rate-end-avg").textContent}`);
}

function leaveEnd() {
  ending = false;
  for (const id of ["rate-deck", "rate-controls", "rate-progress"]) $(id).hidden = false;
  $("rate-end").hidden = true;
}

// ---------- Öffnen / Schließen ----------

export function openRate() {
  if (isOpen() || !state.seenLoaded) return;
  leaveSelection({ focus: false });
  run++;
  const queue = queueNow();
  stack = createRateStack(queue);
  total = queue.length;
  savedList = [];
  shownKey = null;
  leaveEnd();
  deck().replaceChildren();
  const toasts = $("toasts"); // Hinweise (Rückgängig, Fehler) im modalen Dialog, sonst lägen sie unsichtbar dahinter
  toastsHome = { parent: toasts.parentNode, next: toasts.nextSibling };
  dialog().append(toasts);
  dialog().showModal();
  document.documentElement.classList.add("story-lock");
  if (stack.finished()) showEnd();
  else renderDeck();
  (ending ? $("rate-done") : $("rate-save")).focus();
}

function onClose() {
  document.documentElement.classList.remove("story-lock");
  if (toastsHome) { toastsHome.parent.insertBefore($("toasts"), toastsHome.next); toastsHome = null; }
  run++;
  deck().replaceChildren();
  stack = null;
  syncTile(); // laufende Speicherungen zählen schon nicht mehr mit
  const tile = $("rate-btn");
  const target = !tile.hidden && !tile.closest("[hidden]") ? tile : $("seen-heading");
  if (target === $("seen-heading") && !target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
  target?.focus({ preventScroll: true });
}

/** Abmelden/Kontowechsel: Szene zu, Kachel weg. */
export function resetRate() {
  if (isOpen()) dialog().close();
  run++;
  pending.clear();
  $("rate-btn").hidden = true;
}

// ---------- Kachel auf Gesehen ----------

function syncTile() {
  const tile = $("rate-btn");
  const queue = state.seenLoaded && !state.seenFailed ? queueNow() : [];
  const n = queue.length;
  tile.hidden = n === 0;
  if (!n) return;
  const text = `${n.toLocaleString("de-DE")} Titel ${n === 1 ? "wartet" : "warten"} auf deine Bewertung`;
  if ($("rate-tile-title").textContent !== text) $("rate-tile-title").textContent = text;
  tonightFan(tile, queue);
}

/** Gesehen hat sich geändert (Detail-Fenster, Laden): Stapel abgleichen, Abschluss auffrischen. */
function onSeen() {
  syncTile();
  if (!isOpen() || !stack) return;
  stack.sync((e) => {
    const live = liveEntry(e.key);
    return live && live.userRating === QUEUE_RATING && !live.confirmed ? live : null;
  });
  if (ending) { renderEnd(); return; }
  const a = document.activeElement;
  next({ focus: !a || a === document.body || !a.isConnected }); // Detail-Fenster darüber behält den Fokus
}

export function bindRate() {
  buildControls();
  $("rate-btn").addEventListener("click", openRate);
  $("rate-close").addEventListener("click", () => dialog().close());
  $("rate-done").addEventListener("click", () => dialog().close());
  $("rate-save").addEventListener("click", () => act("right"));
  $("rate-remove").addEventListener("click", () => act("left"));
  $("rate-skip").addEventListener("click", () => act("up"));
  const dlg = dialog();
  dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); }); // Desktop: neben die Bühne
  dlg.addEventListener("close", onClose);
  dlg.addEventListener("keydown", (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey || ending || !stack?.current()) return;
    if (/^[0-9]$/.test(e.key)) { e.preventDefault(); setRating(e.key === "0" ? 10 : Number(e.key)); return; }
    const dir = KEY_DIR[e.key];
    if (!dir || e.target.closest?.("[role=radiogroup], .toast")) return;
    e.preventDefault();
    act(dir);
  });
  onSeenChanged(onSeen);
}
