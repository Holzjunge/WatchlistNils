// „Bewertungen nachholen“ (v13.1): Titel mit der Import-6 als Stapel im Vollbild wie „Was schaue ich heute?“
// (css/tonight.css als Grundgerüst, css/rate.css). Oben Rückgängig, „12 von 42“ mit Bernstein-Balken und Schließen,
// in der Mitte die Karte (js/views/rateCard.js), darunter die Sterne-Leiste 1–10 (vorgewählt: gerundete TMDB-Wertung),
// die Rewatch-Chips und die Knöpfe Entfernen, Nochmal schauen, Überspringen, Speichern. Wischen: rechts speichert,
// links „Nochmal schauen“ (aus Gesehen auf die Watchlist), hoch/runter überspringt. Jede Aktion lässt sich
// zurücknehmen (Verlauf: js/views/rateHistory.js). Am Ende eine Abschluss-Szene (Gel Plum); Einstieg ist eine
// Gel-Kachel auf Gesehen (#rate-btn).
import { state, onSeenChanged } from "../state.js";
import { $ } from "../ui.js";
import { handleError, fetchDetails } from "../actions.js";
import { getRuntimeInfo } from "../runtimeCache.js";
import { openDetail } from "./detail.js";
import { leaveSelection } from "./selection.js";
import { loggedOut } from "./cardRemove.js";
import { tonightFan } from "./tiles.js";
import { rateCard, updateCard, setCardRating, flyOut, bindSwipe, takeFirstHint } from "./rateCard.js";
import { ui, setRating, buildControls, showFor, infoArrived, showHint, stopHintMotion, hideHint } from "./rateControls.js";
import {
  rewatchEntry, bindRateHistory, syncUndo, recordStep, dropStep, clearHistory, undoToast, undoLast,
} from "./rateHistory.js";
import { removeSeen } from "../seenRemove.js";
import { saveSeenEntry } from "../seenSave.js";
import { rateQueue, createRateStack, ratingAverage, formatAverage, presetRating, QUEUE_RATING } from "../rateQueue.js";

const KEY_DIR = { ArrowRight: "right", ArrowLeft: "left", ArrowUp: "up", ArrowDown: "down", Delete: "delete" };

let stack = null;
let total = 0;
let run = 0; // Sitzung (Öffnen): spätere Antworten früherer Sitzungen ändern die Szene nicht mehr
let shownKey = null; // Karte, für die ui gilt
let restoreUi = null; // Rückgängig: Leiste und Chips der Karte wie damals
let ending = false;
let savedList = []; // in dieser Sitzung gespeichert (Poster-Fächer der Abschluss-Szene)
const pending = new Map(); // key → Bewertung, solange das Speichern läuft
let toastsHome = null;

const dialog = () => $("rate-dialog");
const isOpen = () => dialog().open;
const deck = () => $("rate-deck");
const topCard = () => deck().querySelector(".rate-card.is-top:not(.is-gone)");
const sterne = (n) => `${n} ${n === 1 ? "Stern" : "Sterne"}`;
const liveEntry = (key) => state.seen.find((s) => s.key === key) || null;
/** Offen = 6 ohne Bestätigung und nicht gerade im Speichern. Ohne Gesehen-Details ist „r“ unbekannt: kein Stapel. */
const queueNow = () => (state.seenCommentsFailed ? [] : rateQueue(state.seen).filter((e) => !pending.has(e.key)));
const homeFocus = () => (ending ? $("rate-done") : $("rate-save"));

function announce(text) {
  const live = $("rate-live");
  live.textContent = "";
  requestAnimationFrame(() => { live.textContent = text; });
}

// ---------- Stapel ----------

const infoOf = (key) => state.details.get(key) ?? getRuntimeInfo(key) ?? null;

/** Laufzeit/Staffeln, Beschreibung und TMDB-Wertung laden (auch für die nächste Karte vorab). */
function ensureInfo(entry) {
  if (!entry || state.details.has(entry.key) || getRuntimeInfo(entry.key)) return;
  const mine = run;
  fetchDetails(entry).then(() => {
    if (mine !== run) return;
    for (const c of deck().querySelectorAll(`.rate-card[data-key="${CSS.escape(entry.key)}"]`)) updateCard(c, entry, infoOf(entry.key));
    if (entry.key === shownKey) infoArrived(entry, infoOf(entry.key)); // Vorauswahl nur, solange unberührt
  }).catch((err) => {
    if (err?.status === 401) handleError(err, "Details laden");
    else console.warn("Details", entry.key, err);
  });
}

function newCard(entry) {
  const info = infoOf(entry.key);
  const card = rateCard(entry, { info, rating: presetRating(entry, info), onDetails: () => openDetail(liveEntry(entry.key) || entry) });
  bindSwipe(card, { onSwipe: act, onStart: stopHintMotion });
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
  const { saved, removed, rewatch } = stack.stats();
  const done = saved + removed + rewatch;
  $("rate-progress-text").textContent = `${Math.min(done + 1, Math.max(total, 1))} von ${total}`;
  $("rate-progress-fill").style.setProperty("--p", total ? (Math.min(done + 1, total) / total).toFixed(4) : "0"); // wie der Text
}

function renderDeck() {
  const top = stack.current();
  const back = stack.next();
  if ((top?.key ?? null) !== shownKey) { // neue Karte oben: TMDB-Vorauswahl und die bisherige Anzahl (Rückgängig: wie damals)
    shownKey = top?.key ?? null;
    showFor(top, top && infoOf(top.key), restoreUi?.key === shownKey ? restoreUi : null);
  }
  restoreUi = null;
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

/** Fokus ging mit der Karte verloren (oder sitzt auf dem gesperrten Rückgängig): auf „Speichern“ bzw. „Fertig“. */
function keepFocus() {
  const a = document.activeElement;
  if (ending) { $("rate-done").focus(); return; }
  if (!a || a === document.body || !a.isConnected || a.disabled || a.closest(".is-gone, [hidden]") || !dialog().contains(a)) $("rate-save").focus();
}

function next({ focus = true } = {}) {
  if (stack.finished()) showEnd();
  else renderDeck();
  syncUndo();
  if (focus) keepFocus();
}

// ---------- Aktionen ----------

/** Aktion auf der obersten Karte: right = speichern, left = nochmal schauen, delete = entfernen, up/down = überspringen. */
function act(dir) {
  if (!stack || ending || !isOpen()) return;
  const entry = stack.current();
  if (!entry) return;
  hideHint();
  const card = topCard();
  if (dir === "right") save(entry);
  else if (dir === "left") rewatch(entry);
  else if (dir === "delete") remove(entry);
  else { stack.skip(entry.key); recordStep("skip", entry, ui); announce(`Übersprungen: ${entry.title}`); }
  if (card) flyOut(card, dir);
  next();
}

function save(entry) {
  const { rating, count } = ui;
  const mine = run;
  const sid = state.settings.sessionId;
  stack.saved(entry.key);
  pending.set(entry.key, rating);
  savedList.push(entry);
  announce(`Gespeichert: ${sterne(rating)}`);
  const step = recordStep("save", entry, ui, { done: saveSeenEntry(entry, { rating, count, confirm: true }) });
  step.done.then((res) => {
    pending.delete(entry.key);
    if (!res.ok && !res.aborted && sid === state.settings.sessionId) syncTile(); // Titel ist wieder offen
    if (mine !== run || !isOpen()) return;
    if (res.ok) { if (ending) renderEnd(); return; }
    if (res.aborted) return; // 401: Abmeldung folgt
    if (!dropStep(step)) return; // Rückgängig läuft schon und legt die Karte selbst zurück
    savedList = savedList.filter((e) => e.key !== entry.key);
    const live = liveEntry(entry.key);
    if (!live) return;
    stack.saveFailed(live); // ans Ende, der Hinweis kam von handleError
    const wasEnding = ending;
    if (ending) leaveEnd();
    renderDeck();
    if (wasEnding) keepFocus(); // „Fertig“ ist weg
  });
}

/** Papierkorb (und Entf): nur aus Gesehen entfernen. */
function remove(entry) {
  const sid = state.settings.sessionId;
  const p = removeSeen([entry]); // sofort weg (optimistisch), Rückgängig wie auf den Karten
  stack.removed(entry.key);
  announce(`Entfernt: ${entry.title}`);
  if (!p.snapshots.length) return;
  const step = recordStep("delete", entry, ui, {
    snaps: p.snapshots,
    done: p.then((res) => ({ ok: !res.aborted && !res.failed.length, aborted: res.aborted })),
  });
  undoToast(step, `„${entry.title}“ aus Gesehen entfernt`);
  p.then((res) => {
    if (loggedOut(res, sid) || !res.failed.length) return;
    step.toast.close();
    handleError(res.error, "Aus Gesehen entfernen");
    failed(step);
  });
}

/** Links: „Nochmal schauen“, aus Gesehen auf die Watchlist (alles oder nichts, js/views/rateHistory.js). */
function rewatch(entry) {
  const { snaps, wasOnList, done } = rewatchEntry(entry);
  stack.rewatched(entry.key);
  announce(`Nochmal schauen: ${entry.title}`);
  if (!snaps.length) return;
  const step = recordStep("rewatch", entry, ui, { snaps, wasOnList, done });
  undoToast(step, wasOnList ? `„${entry.title}“ aus Gesehen entfernt, steht schon auf deiner Watchlist`
    : `„${entry.title}“ ist wieder auf deiner Watchlist`);
  done.then((res) => {
    if (res.ok || res.aborted) return;
    step.toast.close();
    failed(step);
  });
}

/** Aktion gescheitert (Gesehen ist wieder wie vorher): Schritt aus dem Verlauf, Karte wieder oben. */
function failed(step) {
  if (dropStep(step)) putBack(liveEntry(step.entry.key), step.type === "delete" ? "removed" : step.type, step.ui); // sonst: Rückgängig läuft schon
}

// ---------- Rückgängig ----------

/** Wieder oben auf den Stapel (Rückgängig oder Aktion gescheitert), mit Leiste und Chips von damals. */
function putBack(entry, kind, uiThen, say) {
  if (!entry || !stack || !isOpen()) return;
  stack.back(entry, kind);
  restoreUi = uiThen?.key === entry.key ? uiThen : null;
  shownKey = null; // Leiste neu setzen, auch wenn dieselbe Karte schon oben lag
  if (ending) leaveEnd();
  renderDeck();
  if (say) announce(say);
  keepFocus();
}

// ---------- Abschluss ----------

function renderEnd() {
  const { saved, removed, rewatch, skipped } = stack.stats();
  const avg = ratingAverage(state.seen.map((e) => (pending.has(e.key) ? { ...e, userRating: pending.get(e.key) } : e)));
  $("rate-end-figure").textContent = saved.toLocaleString("de-DE");
  $("rate-end-avg").textContent = avg != null ? `Dein Schnitt jetzt: ${formatAverage(avg)}` : "";
  $("rate-end-avg").hidden = avg == null;
  const more = [rewatch ? `${rewatch} wieder auf der Watchlist` : null, removed ? `${removed} entfernt` : null,
    skipped ? `${skipped} übersprungen` : null].filter(Boolean).join(" · ");
  $("rate-end-more").textContent = more;
  $("rate-end-more").hidden = !more;
  tonightFan($("rate-end"), [...savedList].reverse());
}

function showEnd() {
  ending = true;
  hideHint();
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
  clearHistory();
  leaveEnd();
  deck().replaceChildren();
  const toasts = $("toasts"); // Hinweise (Rückgängig, Fehler) im modalen Dialog, sonst lägen sie unsichtbar dahinter
  toastsHome = { parent: toasts.parentNode, next: toasts.nextSibling };
  dialog().append(toasts);
  dialog().showModal();
  document.documentElement.classList.add("story-lock");
  hideHint();
  next({ focus: false });
  if (!ending && takeFirstHint()) showHint(topCard());
  homeFocus().focus();
}

/** Szene abbauen; sofort (resetRate) oder beim close-Ereignis, das erst später kommt. → false, wenn schon geschehen */
function teardown() {
  if (!stack) return false;
  document.documentElement.classList.remove("story-lock");
  if (toastsHome) { toastsHome.parent.insertBefore($("toasts"), toastsHome.next); toastsHome = null; }
  run++;
  hideHint();
  clearHistory(); // kein Rückgängig mehr nach dem Schließen oder Abmelden
  restoreUi = null;
  deck().replaceChildren();
  stack = null;
  return true;
}

function onClose() {
  if (!teardown()) return; // resetRate hat schon abgebaut: Kachel bleibt weg, kein Fokus
  syncTile(); // laufende Speicherungen zählen schon nicht mehr mit
  const tile = $("rate-btn");
  const target = !tile.hidden && !tile.closest("[hidden]") ? tile : $("seen-heading");
  if (target === $("seen-heading") && !target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
  target?.focus({ preventScroll: true });
}

/** Abmelden/Kontowechsel: Szene zu, Kachel weg. */
export function resetRate() {
  if (isOpen()) dialog().close();
  teardown(); // nicht auf das close-Ereignis warten (es käme nach dem Verstecken der Kachel)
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

/** Strg/⌘+Z oder Rücktaste (nicht in Eingabefeldern). */
const isUndoKey = (e) => !e.altKey && !e.target.closest?.("input, textarea, select, [contenteditable]")
  && ((e.key === "Backspace" && !e.ctrlKey && !e.metaKey) || (e.key.toLowerCase() === "z" && (e.ctrlKey || e.metaKey) && !e.shiftKey));

export function bindRate() {
  buildControls((n) => setCardRating(topCard(), n));
  bindRateHistory({
    restore: (step, entry, kind) => {
      if (!stack || !isOpen()) return;
      if (step.type === "save") savedList = savedList.filter((e) => e.key !== entry.key);
      putBack(entry, kind, step.ui, `Rückgängig: ${entry.title}`);
    },
    returnFocus: () => (isOpen() ? homeFocus() : null),
    before: hideHint,
  });
  $("rate-btn").addEventListener("click", openRate);
  $("rate-close").addEventListener("click", () => dialog().close());
  $("rate-done").addEventListener("click", () => dialog().close());
  $("rate-save").addEventListener("click", () => act("right"));
  $("rate-rewatch").addEventListener("click", () => act("left"));
  $("rate-remove").addEventListener("click", () => act("delete"));
  $("rate-skip").addEventListener("click", () => act("up"));
  const dlg = dialog();
  dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); }); // Desktop: neben die Bühne
  dlg.addEventListener("close", onClose);
  dlg.addEventListener("keydown", (e) => {
    if (isUndoKey(e)) {
      e.preventDefault();
      if (!e.repeat && stack) undoLast();
      return;
    }
    if (e.altKey || e.ctrlKey || e.metaKey || ending || !stack?.current()) return;
    if (/^[0-9]$/.test(e.key)) {
      e.preventDefault();
      setRating(e.key === "0" ? 10 : Number(e.key), $("rate-stars").contains(e.target)); // Fokus wandert in der Leiste mit
      return;
    }
    const dir = KEY_DIR[e.key];
    if (!dir || e.target.closest?.("[role=radiogroup], .toast")) return;
    e.preventDefault();
    if (!e.repeat) act(dir); // gehaltene Taste: nicht den ganzen Stapel auf einmal
  });
  onSeenChanged(onSeen);
}
