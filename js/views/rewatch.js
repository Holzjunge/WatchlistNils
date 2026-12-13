// Vorschläge-Seite, Bereich „Nochmal schauen“ (v14): Umschalter „Neu entdecken | Nochmal schauen“ (in localStorage
// gemerkt) und Themen-Reihen aus js/rewatch.js als waagerecht scrollende Kartenreihen. Nur Daten aus state.seen;
// angefragt werden allein die Anbieter der Karten, die in die Nähe des Bildschirms kommen (loadProviders).
// Je Karte: „+“ für die Watchlist (addCard) und „Gerade geschaut“ (Anzahl + 1, Datum heute, Rückgängig im Hinweis).
import { rewatchRows, rewatchReason, rewatchScore } from "../rewatch.js";
import { state, keyOf, onList, onSeenChanged, onWatchlistChanged, onStatsChanged } from "../state.js";
import { $, el, skeletonCards, emptyState, toast, syncChildren } from "../ui.js";
import { today, addToWatchlist, handleError } from "../actions.js";
import { getRuntimeInfo } from "../runtimeCache.js";
import { saveSeenEntry } from "../seenSave.js";
import { icon } from "../icons.js";
import { addCard, syncAddCard, loadProviders, providerSlot } from "./cards.js";
import { loadSeen } from "./seen.js";

// ---------- Umschalter ----------

const MODE_KEY = "watchlist.suggestMode";
const MODES = ["discover", "rewatch"];

function readMode() {
  try { return localStorage.getItem(MODE_KEY) === "rewatch" ? "rewatch" : "discover"; } catch { return "discover"; }
}
let mode = readMode();

export const suggestMode = () => mode;

/** Bereiche und Umschalter an den gewählten Modus angleichen. */
export function syncSuggestMode() {
  $("suggest-discover").hidden = mode !== "discover";
  $("suggest-rewatch").hidden = mode !== "rewatch";
  for (const b of document.querySelectorAll("#suggest-mode button")) b.setAttribute("aria-pressed", String(b.dataset.mode === mode));
}

/** onChange(): nach dem Umschalten die Seite neu zeichnen (renderSuggest). */
export function bindSuggestMode(onChange) {
  for (const b of document.querySelectorAll("#suggest-mode button")) {
    b.addEventListener("click", () => {
      const next = b.dataset.mode;
      if (!MODES.includes(next) || next === mode) return;
      mode = next;
      try { localStorage.setItem(MODE_KEY, mode); } catch { /* nur Komfort */ }
      syncSuggestMode();
      onChange();
    });
  }
}

// ---------- Reihen ----------

const visible = () => !$("suggest-view").hidden && !$("suggest-rewatch").hidden;
const sections = new Map(); // Reihen-ID → {section, track, prev, next}
const cards = new Map(); // key → {entry, card}
const providers = new Map(); // key → Anbieter (überdauert neu gebaute Karten)
const wanted = new Set(); // Anbieter schon angefragt
const busy = new Set(); // „Gerade geschaut“ wird gerade gespeichert
let observer = null;

/** Genres (Laufzeit-Statistik bzw. deren Cache) und bei Serien der Status („Ended“) aus dem Cache. */
function infoOf(key) {
  const slim = getRuntimeInfo(key);
  const genres = state.seenRuntime.get(key)?.info?.genres || slim?.genres || [];
  return { genres, status: slim?.status ?? null };
}

function requestProviders(card) {
  const key = card.dataset.key;
  const c = cards.get(key);
  if (!c || wanted.has(key) || providers.has(key)) return;
  wanted.add(key);
  loadProviders([c.item], (item) => {
    providers.set(key, { providers: item.providers, providersFailed: item.providersFailed });
    const cur = cards.get(key);
    if (cur?.item === item) cur.card.querySelector(".card-providers").replaceWith(providerSlot(item));
  });
}

/** Anbieter erst laden, wenn eine Karte in die Nähe des Bildschirms kommt (nicht für alle 80 auf einmal). */
function watchProviders(card) {
  if (!globalThis.IntersectionObserver) { requestProviders(card); return; }
  observer ||= new IntersectionObserver((list) => {
    for (const e of list) if (e.isIntersecting) { observer.unobserve(e.target); requestProviders(e.target); }
  }, { rootMargin: "200px 400px" });
  observer.observe(card);
}

function rewatchCard(entry, now) {
  const key = entry.key;
  const old = cards.get(key);
  if (old && old.entry === entry) { syncAddCard(old.card); return old.card; }
  const item = { ...entry, ...providers.get(key) };
  const done = el("button", { type: "button", class: "btn btn-ghost rewatch-done", "aria-label": `Gerade geschaut: ${entry.title}` },
    icon("check"), "Gerade geschaut");
  // „Vor 6 Jahren gesehen · ★ 9“; auf der schmalen Karte stehen die Sterne in einer eigenen Zeile (ohne Trennpunkt)
  const [when, stars] = rewatchReason(entry, now).split(" · ");
  const card = addCard(item, el("p", { class: "card-reason" }, `${when} `, el("span", { class: "rewatch-sep", text: "· " }),
    el("span", { class: "rewatch-stars", text: stars })));
  card.append(done);
  done.addEventListener("click", () => justWatched(key, card));
  cards.set(key, { entry, item, card });
  if (!item.providers && !item.providersFailed) watchProviders(card);
  return card;
}

function rowSection(row) {
  let s = sections.get(row.id);
  if (!s) {
    const id = `rewatch-${row.id}-title`;
    const prev = el("button", { type: "button", class: "icon-btn rewatch-nav", "aria-label": `${row.title}: zurück` }, icon("chevron-left"));
    const next = el("button", { type: "button", class: "icon-btn rewatch-nav", "aria-label": `${row.title}: weiter` }, icon("chevron-right"));
    const track = el("div", { class: "rewatch-track" });
    const section = el("section", { class: "rewatch-row", "data-row": row.id, "aria-labelledby": id },
      el("div", { class: "rewatch-head" }, el("h3", { id, class: "section-title", text: row.title }),
        el("div", { class: "rewatch-navs" }, prev, next)),
      track);
    s = { section, track, prev, next };
    const page = (dir) => {
      const reduce = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      track.scrollBy({ left: dir * Math.max(track.clientWidth * 0.85, 160), behavior: reduce ? "auto" : "smooth" });
    };
    prev.addEventListener("click", () => page(-1));
    next.addEventListener("click", () => page(1));
    track.addEventListener("scroll", () => syncNav(s), { passive: true });
    sections.set(row.id, s);
  }
  return s;
}

/** Blätter-Knöpfe: nur sichtbar, wenn die Reihe überläuft; am Anfang/Ende gesperrt. */
function syncNav(s) {
  const { track, prev, next } = s;
  const max = track.scrollWidth - track.clientWidth;
  s.section.querySelector(".rewatch-navs").hidden = max <= 2;
  prev.disabled = track.scrollLeft <= 2;
  next.disabled = track.scrollLeft >= max - 2;
}

function syncAllNav() {
  for (const s of sections.values()) if (s.section.isConnected) syncNav(s);
}

export function renderRewatch() {
  if (!visible()) return;
  const box = $("rewatch-rows");
  if (state.seenFailed) {
    box.replaceChildren(emptyState("Nochmal schauen braucht deine gesehenen Titel", "Gesehen konnte nicht geladen werden.",
      el("button", { type: "button", class: "btn btn-ghost", text: "Erneut laden", onclick: () => { loadSeen(); renderRewatch(); } })));
    return;
  }
  if (!state.seenLoaded) { box.replaceChildren(el("div", { class: "grid" }, ...skeletonCards(4))); return; }
  const now = Date.now();
  const rows = rewatchRows(state.seen, { info: infoOf, now });
  if (!rows.length) {
    const some = state.seen.some((e) => rewatchScore(e, now) != null);
    box.replaceChildren(emptyState("Noch keine Rewatch-Tipps", some
      ? "Bewerte Titel mit 8 oder mehr. Was du im letzten Jahr gesehen hast, taucht erst später wieder auf."
      : "Bewerte Titel mit 8 oder mehr, dann findest du hier Titel zum Wiedersehen."));
    return;
  }
  const shown = new Set();
  const nodes = rows.map((row) => {
    const s = rowSection(row);
    syncChildren(s.track, row.items.map(({ entry }) => { shown.add(entry.key); return rewatchCard(entry, now); }));
    return s.section;
  });
  for (const [key, c] of cards) if (!shown.has(key)) { observer?.unobserve(c.card); cards.delete(key); }
  syncChildren(box, nodes);
  requestAnimationFrame(syncAllNav);
}

// ---------- „Gerade geschaut“ ----------

/** Fokus danach: „Gerade geschaut“ der Nachbarkarte (erst rechts, dann links), sonst die erste Reihe, sonst der Umschalter. */
function focusAfter(card) {
  const sib = [card.nextElementSibling, card.previousElementSibling].filter(Boolean).map((c) => c.dataset.key);
  return () => {
    const box = $("rewatch-rows");
    for (const k of sib) {
      const b = box.querySelector(`.card[data-key="${CSS.escape(k)}"] .rewatch-done`);
      if (b) { b.focus(); return; }
    }
    (box.querySelector(".rewatch-done") || document.querySelector('#suggest-mode [aria-pressed="true"]'))?.focus();
  };
}

async function justWatched(key, card) {
  const entry = state.seen.find((s) => s.key === key);
  if (!entry || busy.has(key)) return;
  const btn = card.querySelector(".rewatch-done");
  const hadFocus = card.contains(document.activeElement);
  const refocus = focusAfter(card);
  const old = { count: entry.count ?? 1, from: entry.from ?? null, to: entry.to ?? null };
  // Speichern nimmt den Titel von der Watchlist; Rückgängig setzt ihn wieder darauf
  const listed = onList(entry) ? state.items.find((x) => keyOf(x) === key) : null;
  const sid = state.settings.sessionId;
  busy.add(key);
  btn.disabled = true;
  btn.setAttribute("aria-busy", "true");
  const res = await saveSeenEntry(entry, { rating: entry.userRating, count: Math.min(99, old.count + 1), date: today(), detailsOnly: true });
  busy.delete(key);
  btn.disabled = false;
  btn.removeAttribute("aria-busy");
  if (!res.ok || state.settings.sessionId !== sid) return;
  // seenChanged hat die Reihen schon neu gezeichnet: die Karte ist weg (unter 1 Jahr gesehen).
  if (hadFocus && !card.isConnected) refocus();
  toast(`„${entry.title}“ als wieder geschaut gespeichert`, "info", {
    ms: 6000,
    returnFocus: () => $("rewatch-rows").querySelector(".rewatch-done"),
    action: { label: "Rückgängig", onClick: () => undo(key, old, sid, listed && !onList(listed) ? listed : null) },
  });
}

/** listed: der Watchlist-Eintrag, den „Gerade geschaut“ entfernt hat (sonst null). */
async function undo(key, old, sid, listed) {
  const cur = state.seen.find((s) => s.key === key);
  if (!cur || state.settings.sessionId !== sid) return;
  const res = await saveSeenEntry(cur, { rating: cur.userRating, count: old.count, from: old.from, to: old.to, detailsOnly: true });
  if (!res.ok) return;
  if (listed && !onList(listed) && state.settings.sessionId === sid) {
    try { await addToWatchlist(listed); } catch (err) { handleError(err, "Zurück auf die Watchlist"); }
  }
  cards.get(key)?.card.querySelector(".rewatch-done")?.focus();
}

// ---------- Ereignisse ----------

function syncAll() {
  for (const c of cards.values()) syncAddCard(c.card);
}

onSeenChanged(renderRewatch);
onStatsChanged(renderRewatch); // Genres und Serien-Status sind da: Jahreszeit- und Serien-Reihe können sich ändern
onWatchlistChanged(syncAll);
globalThis.addEventListener?.("resize", () => { if (visible()) syncAllNav(); });

