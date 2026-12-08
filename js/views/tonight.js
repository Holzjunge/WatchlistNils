// „Was schaue ich heute?“ (Gel-Kachel auf Meine Liste): Vollbild-Szene wie die Story (css/tonight.css) – großes
// Duoton-Poster (w780), darunter auf festem Boden Titel, Eckdaten und TMDB-Bewertung; oben Filter-Chips (Zeit und Art
// als Menü, „Nur meine Dienste“ als Umschalter) und Schließen; unten „Noch einer“ und der Anbieter als Logo-Knopf.
// Ein Tipp aufs Poster öffnet die Details. Die Auswahl-Logik liegt in js/pick.js; die Filter merkt sich das Gerät
// (localStorage „watchlist.tonight“). Gezogene Titel gelten für die Sitzung des Kontos: kein Titel kommt doppelt,
// bis alle passenden dran waren.
import { state, keyOf, onDetailsLoaded, onWatchlistChanged, onMyProvidersChanged } from "../state.js";
import { $, el, safeHttps, streamable, formatRuntime, emptyState } from "../ui.js";
import { pick, matches, candidates, TIME_LIMITS, PICK_TYPES } from "../pick.js";
import { myProviders } from "../myProviders.js";
import { providerLink } from "../providerLinks.js";
import { watchlistRuntime } from "./sort.js";
import { openDetail } from "./detail.js";
import { duo, tmdbImage } from "./recapFrame.js";
import { bindMenu, closeMenus } from "./menu.js";

export const TONIGHT_STORAGE = "watchlist.tonight";
const EMPTY_TEXT = "Nichts passt – lockere die Filter.";
const LOADING_TEXT = "Lädt noch Anbieter …";

let prefs = readPrefs();
let seen = new Set();
let current = null; // gezeigter Titel (Eintrag aus state.items)
let justReset = false; // letzter Zug hat eine neue Runde begonnen
let account = null;
let queued = false;

// ---------- Filter (gemerkt auf dem Gerät) ----------

/** {time: 0|90|120|150, type: all|movie|tv, onlyMine: true|false|null (null = Standard: an, wenn Dienste gewählt)} */
export function readPrefs() {
  const out = { time: 0, type: "all", onlyMine: null };
  try {
    const raw = JSON.parse(localStorage.getItem(TONIGHT_STORAGE) || "null");
    if (raw && typeof raw === "object") {
      if (TIME_LIMITS.includes(raw.time) && raw.time) out.time = raw.time;
      if (PICK_TYPES.includes(raw.type)) out.type = raw.type;
      if (typeof raw.onlyMine === "boolean") out.onlyMine = raw.onlyMine;
    }
  } catch { /* gesperrt oder kaputt: Standard */ }
  return out;
}

function writePrefs() {
  try { localStorage.setItem(TONIGHT_STORAGE, JSON.stringify(prefs)); } catch { /* gilt nur bis zum Neuladen */ }
}

const onlyMine = () => prefs.onlyMine ?? (myProviders() != null);
const filtersNow = () => ({ maxMinutes: prefs.time || null, type: prefs.type, onlyMine: onlyMine(), mine: myProviders() });
const opts = () => ({ runtimeOf: watchlistRuntime });
const stillLoading = (it) => it.providers == null && !it.providersFailed;

/** Titel, die erst mit noch ladenden Details/Anbietern entschieden werden können. */
function pendingCount(filters) {
  return state.items.filter((it) => stillLoading(it) && matches(it, filters, opts()) === "unknown").length;
}

const TIME_TEXT = { 0: "Jede Länge", 90: "bis 1,5 Std.", 120: "bis 2 Std.", 150: "bis 2,5 Std." };
const TYPE_TEXT = { all: "Filme und Serien", movie: "Filme", tv: "Serien" };

/**
 * Chip-Beschriftung: ohne Filter kurz („Länge“, „Art“), sonst die Wahl („bis 2 Std.“). Der Name nennt beides
 * („Zeit: Jede Länge“) und enthält den sichtbaren Text.
 */
function setChip(btn, label, value, shown) {
  const svg = btn.querySelector("svg");
  if (btn.firstChild?.nodeType !== Node.TEXT_NODE) btn.prepend("");
  if (btn.firstChild.textContent !== shown) btn.firstChild.textContent = shown;
  if (svg && btn.lastChild !== svg) btn.append(svg);
  btn.setAttribute("aria-label", `${label}: ${value}`);
}

function syncFilters() {
  setChip($("tonight-time-btn"), "Zeit", TIME_TEXT[prefs.time], prefs.time ? TIME_TEXT[prefs.time] : "Länge");
  setChip($("tonight-type-btn"), "Art", TYPE_TEXT[prefs.type], prefs.type === "all" ? "Art" : TYPE_TEXT[prefs.type]);
  for (const b of $("tonight-time").children) b.setAttribute("aria-checked", String(Number(b.dataset.value) === prefs.time));
  for (const b of $("tonight-type").children) b.setAttribute("aria-checked", String(b.dataset.value === prefs.type));
  $("tonight-time-btn").classList.toggle("is-set", prefs.time !== 0);
  $("tonight-type-btn").classList.toggle("is-set", prefs.type !== "all");
  const mine = $("tonight-mine");
  mine.setAttribute("aria-pressed", String(onlyMine()));
  const text = myProviders() ? "Nur meine Dienste" : "Nur Flatrate";
  if (mine.textContent !== text) mine.textContent = text;
}

// ---------- Karte ----------

function factsOf(item) {
  const rt = watchlistRuntime(item);
  const tv = item.mediaType === "tv";
  const runtime = rt ? (tv ? `Folgen ca. ${rt} Min.` : formatRuntime(rt)) : null;
  return [tv ? "Serie" : "Film", item.year, runtime].filter(Boolean).join(" · ");
}

/** Link „Anschauen“: erster eigener Dienst (ohne Auswahl: erster Streaming-Dienst), sonst null. */
export function watchLinkFor(item) {
  if (!item?.providers) return null;
  const mine = myProviders();
  const own = streamable(item.providers).filter((p) => !mine || mine.has(p.id));
  for (const p of own) {
    const link = providerLink(p, item.title, item.providers.link);
    if (link) return { ...link, provider: p };
  }
  return null;
}

/** Szene: Duoton-Poster (Button: Details), darunter auf dem Boden Titel, Eckdaten und Bewertung. */
function card(item, fresh) {
  const src = tmdbImage(item.poster, "w780");
  const root = el("article", { class: `tonight-card ${src ? "has-media" : "no-media"}${fresh ? " tonight-pop" : ""}`, "data-key": keyOf(item) });
  const art = el("button", { type: "button", class: "tonight-art", id: "tonight-poster", "aria-label": `Details zu ${item.title}`, onclick: showDetails },
    src ? duo(src, { cls: "tonight-duo", eager: true, onFail: () => root.classList.replace("has-media", "no-media") }) : null);
  root.append(art, el("div", { class: "tonight-info" },
    el("h3", { class: "tonight-name", text: item.title }),
    el("p", { class: "tonight-facts", text: factsOf(item) }),
    item.rating ? el("p", { class: "tonight-rating", text: `★ ${item.rating.toLocaleString("de-DE")} bei TMDB` }) : null));
  return root;
}

/** Anbieter-Knopf: Logo und „Ansehen“; Name „Bei Netflix ansehen“ (ohne Logo steht der Dienst als Text da). */
function syncWatch(link) {
  const watch = $("tonight-watch");
  watch.hidden = !link;
  if (!link) { watch.removeAttribute("href"); watch.dataset.sig = ""; return; }
  const sig = `${link.href}|${link.provider.id}`;
  if (watch.dataset.sig === sig) return;
  watch.dataset.sig = sig;
  watch.href = link.href;
  const logo = safeHttps(link.provider.logo);
  watch.setAttribute("aria-label", `Bei ${link.provider.name} ansehen`);
  watch.title = `Bei ${link.provider.name} ansehen`;
  watch.replaceChildren(logo ? el("img", { class: "tonight-watch-logo", src: logo, alt: "" }) : null,
    el("span", { text: logo ? "Ansehen" : `Bei ${link.provider.name} ansehen` }));
}

// ---------- Anzeige ----------

let shownSig = null; // was im Ergebnis steht: nur bei Änderung neu aufbauen (Fokus, Poster, Vorlesen bleiben ruhig)

function setStatus(text, hidden) {
  const status = $("tonight-status");
  if (status.textContent !== text) status.textContent = text;
  status.classList.toggle("visually-hidden", hidden); // leer/lädt: steht schon sichtbar im Ergebnis
}

function setResult(sig, build) {
  if (sig === shownSig) return;
  shownSig = sig;
  $("tonight-result").replaceChildren(build());
}

function render({ fresh = false } = {}) {
  syncFilters();
  const filters = filtersNow();
  const pool = candidates(state.items, filters, opts());
  const pending = pendingCount(filters);
  if (fresh) shownSig = null; // neu gezogen: Karte immer neu (auch derselbe Titel nach einer neuen Runde)
  if (!current) {
    const loading = pending > 0;
    setResult(loading ? "loading" : "empty", () => (loading
      ? el("div", { class: "empty tonight-empty" }, el("div", { class: "skeleton tonight-skeleton", "aria-hidden": "true" }), el("p", { text: LOADING_TEXT }))
      : emptyState(EMPTY_TEXT, "Probier eine andere Zeit oder Art oder schalte den Dienste-Filter aus.")));
    setStatus(loading ? LOADING_TEXT : EMPTY_TEXT, true);
    syncWatch(null);
    $("tonight-next").disabled = true;
    justReset = false;
    return;
  }
  const item = current;
  setResult(`card:${keyOf(item)}`, () => card(item, fresh));
  const poolKeys = new Set(pool.map(keyOf));
  const round = [...seen].filter((k) => poolKeys.has(k)).length;
  setStatus([justReset ? "Alle durch – es geht von vorn los." : null,
    `Vorschlag ${Math.max(1, round)} von ${pool.length}`, pending ? LOADING_TEXT : null].filter(Boolean).join(" · "), false);
  justReset = false; // nur beim Zug selbst ansagen
  syncWatch(watchLinkFor(item));
  $("tonight-next").disabled = pool.length < 2 && !pending;
}

/** Fokus ging verloren (Button gesperrt/versteckt, Element ersetzt): auf den Zeit-Chip. */
function keepFocus() {
  const dialog = $("tonight-dialog");
  const a = document.activeElement;
  if (a && a !== document.body && dialog.contains(a) && !a.disabled && !a.hidden) return;
  if (a && a !== document.body && !dialog.contains(a)) return; // Fokus woanders (nicht unsere Sache)
  $("tonight-time-btn").focus();
}

function draw() {
  const res = pick(state.items, filtersNow(), { seen, runtimeOf: watchlistRuntime, last: current ? keyOf(current) : null });
  current = res ? res.item : null;
  if (res) seen = res.seen;
  justReset = !!res?.reset;
  render({ fresh: !!res });
}

/** Daten kamen nach (Anbieter, Laufzeit, Liste, Dienste): Karte/Zähler auffrischen, ohne Treffer neu ziehen. */
function refresh() {
  if (!$("tonight-dialog").open) return;
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    if (!$("tonight-dialog").open) return;
    const live = current && state.items.find((it) => keyOf(it) === keyOf(current));
    if (!live || matches(live, filtersNow(), opts()) !== true) { current = null; draw(); } else { current = live; render(); }
    keepFocus();
  });
}

function setPref(partial) {
  prefs = { ...prefs, ...partial };
  writePrefs();
  draw();
}

// ---------- Öffnen / Schließen ----------

export function openTonight() {
  if (account !== state.settings.accountId) { account = state.settings.accountId; seen = new Set(); current = null; }
  shownSig = null;
  prefs = readPrefs();
  if (!$("tonight-dialog").open) { $("tonight-dialog").showModal(); document.documentElement.classList.add("story-lock"); }
  draw();
  // Fokus auf die Hauptaktion; ohne Vorschlag auf den ersten Filter (Schließen bleibt per Esc/Tab erreichbar).
  ($("tonight-next").disabled ? $("tonight-time-btn") : $("tonight-next")).focus();
}

/** Abmelden/Kontowechsel: Dialog zu, gezogene Titel vergessen. */
export function resetTonight() {
  if ($("tonight-dialog").open) $("tonight-dialog").close();
  seen = new Set();
  current = null;
  shownSig = null;
  account = null;
}

/** Poster angetippt: Szene schließen, Details öffnen; danach Fokus zurück auf die Kachel. */
function showDetails() {
  const item = current;
  if (!item) return;
  $("tonight-dialog").close();
  openDetail(item);
  // Nach den Details zurück zur Kachel (das Ziel im geschlossenen Dialog ist nicht mehr fokussierbar).
  $("detail").addEventListener("close", () => {
    if (!$("tonight-btn").hidden && (document.activeElement === document.body || !document.activeElement)) $("tonight-btn").focus();
  }, { once: true });
}

export function bindTonight() {
  const dialog = $("tonight-dialog");
  $("tonight-btn").addEventListener("click", openTonight);
  $("tonight-close").addEventListener("click", () => dialog.close());
  // Desktop: Klick neben die Bühne (auf den Dialog selbst) schließt
  dialog.addEventListener("click", (e) => { if (e.target === dialog) dialog.close(); });
  dialog.addEventListener("close", () => { closeMenus(); document.documentElement.classList.remove("story-lock"); });
  bindMenu($("tonight-time-btn"), $("tonight-time"));
  bindMenu($("tonight-type-btn"), $("tonight-type"));
  for (const b of $("tonight-time").children) b.addEventListener("click", () => setPref({ time: Number(b.dataset.value) }));
  for (const b of $("tonight-type").children) b.addEventListener("click", () => setPref({ type: b.dataset.value }));
  $("tonight-mine").addEventListener("click", () => setPref({ onlyMine: !onlyMine() }));
  $("tonight-next").addEventListener("click", draw);
  onDetailsLoaded(refresh);
  onWatchlistChanged(refresh);
  onMyProvidersChanged(refresh);
}
