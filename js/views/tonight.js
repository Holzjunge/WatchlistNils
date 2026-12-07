// „Was schaue ich heute?“ (Button in der Kopfzeile der Watchlist): Dialog mit Filtern (Zeit, Art, nur eigene Dienste),
// einer großen Karte mit Zufallsvorschlag und „Noch einer“ / „Anschauen“ / „Details“. Die Auswahl-Logik liegt in
// js/pick.js; die Filter merkt sich das Gerät (localStorage „watchlist.tonight“). Gezogene Titel gelten für die Sitzung
// des Kontos: kein Titel kommt doppelt, bis alle passenden dran waren.
import { state, keyOf, onDetailsLoaded, onWatchlistChanged, onMyProvidersChanged } from "../state.js";
import { $, el, posterImg, safeHttps, streamable, formatRuntime, emptyState } from "../ui.js";
import { pick, matches, candidates, TIME_LIMITS, PICK_TYPES } from "../pick.js";
import { myProviders } from "../myProviders.js";
import { providerLink } from "../providerLinks.js";
import { watchlistRuntime } from "./sort.js";
import { openDetail } from "./detail.js";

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

function syncFilters() {
  for (const b of $("tonight-time").children) b.setAttribute("aria-pressed", String(Number(b.dataset.value) === prefs.time));
  for (const b of $("tonight-type").children) b.setAttribute("aria-pressed", String(b.dataset.value === prefs.type));
  $("tonight-mine").checked = onlyMine();
  $("tonight-mine-label").textContent = myProviders() ? "nur bei meinen Diensten" : "nur Streaming-Flatrate";
}

// ---------- Karte ----------

function factsOf(item) {
  const rt = watchlistRuntime(item);
  const tv = item.mediaType === "tv";
  const runtime = rt ? (tv ? `Folgen ca. ${rt} Min.` : formatRuntime(rt)) : null;
  return [tv ? "Serie" : "Film", item.year, runtime].filter(Boolean).join(" · ");
}

/** Eigene Dienste zuerst (ohne Auswahl: alle Streaming-Dienste in TMDB-Reihenfolge). */
function servicesOf(item) {
  if (!item.providers) return [];
  const list = streamable(item.providers);
  const mine = myProviders();
  return mine ? [...list.filter((p) => mine.has(p.id)), ...list.filter((p) => !mine.has(p.id))] : list;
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

function providerRow(item) {
  const box = el("div", { class: "tonight-providers card-providers" });
  if (item.providersFailed || !item.providers) {
    box.append(el("span", { class: "status", text: item.providersFailed ? "Anbieter nicht geladen" : LOADING_TEXT }));
    return box;
  }
  const list = servicesOf(item);
  if (!list.length) {
    box.append(el("span", { class: "status", text: item.providers.rent.length || item.providers.buy.length ? "Leihen/Kaufen" : "Derzeit nicht im Streaming" }));
    return box;
  }
  for (const p of list.slice(0, 6)) {
    const logo = safeHttps(p.logo);
    const face = logo ? el("img", { class: "logo", src: logo, alt: p.name, title: p.name, loading: "lazy" })
      : el("span", { class: "status status-rent", text: p.name });
    const link = providerLink(p, item.title, item.providers.link);
    box.append(link ? el("a", { class: "provider-link", href: link.href, target: "_blank", rel: "noopener noreferrer",
      "aria-label": link.label, title: link.label }, face) : face);
  }
  if (list.length > 6) box.append(el("span", { class: "more", text: `+${list.length - 6}` }));
  return box;
}

function card(item, fresh) {
  const overview = item.overview || state.details.get(keyOf(item))?.overview || "";
  return el("article", { class: `tonight-card${fresh ? " tonight-pop" : ""}`, "data-key": keyOf(item) },
    posterImg(item.poster, "tonight-poster"),
    el("div", { class: "tonight-info" },
      el("h3", { class: "tonight-name", text: item.title }),
      el("p", { class: "tonight-facts", text: factsOf(item) }),
      item.rating ? el("p", { class: "tonight-rating", text: `★ ${item.rating.toLocaleString("de-DE")} bei TMDB` }) : null,
      overview ? el("p", { class: "tonight-overview", text: overview }) : null,
      providerRow(item)));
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
  const watch = $("tonight-watch");
  if (fresh) shownSig = null; // neu gezogen: Karte immer neu (auch derselbe Titel nach einer neuen Runde)
  if (!current) {
    const loading = pending > 0;
    setResult(loading ? "loading" : "empty", () => (loading
      ? el("div", { class: "empty tonight-empty" }, el("div", { class: "skeleton tonight-skeleton", "aria-hidden": "true" }), el("p", { text: LOADING_TEXT }))
      : emptyState(EMPTY_TEXT, "Probier eine andere Zeit oder Art oder schalte den Dienste-Filter aus.")));
    setStatus(loading ? LOADING_TEXT : EMPTY_TEXT, true);
    watch.hidden = true;
    $("tonight-next").disabled = true;
    $("tonight-details").disabled = true;
    justReset = false;
    return;
  }
  const item = current;
  setResult(`card:${keyOf(item)}:${!!item.providers}:${!!item.providersFailed}`, () => card(item, fresh));
  const poolKeys = new Set(pool.map(keyOf));
  const round = [...seen].filter((k) => poolKeys.has(k)).length;
  setStatus([justReset ? "Alle durch – es geht von vorn los." : null,
    `Vorschlag ${Math.max(1, round)} von ${pool.length}`, pending ? LOADING_TEXT : null].filter(Boolean).join(" · "), false);
  justReset = false; // nur beim Zug selbst ansagen
  const link = watchLinkFor(item);
  watch.hidden = !link;
  if (link) {
    if (watch.getAttribute("href") !== link.href) watch.href = link.href;
    const text = `Anschauen bei ${link.provider.name}`;
    if (watch.textContent !== text) watch.textContent = text;
  } else watch.removeAttribute("href");
  $("tonight-next").disabled = pool.length < 2 && !pending;
  $("tonight-details").disabled = false;
}

/** Fokus ging verloren (Button gesperrt/versteckt, Element ersetzt): auf den aktiven Zeit-Filter. */
function keepFocus() {
  const dialog = $("tonight-dialog");
  const a = document.activeElement;
  if (a && a !== document.body && dialog.contains(a) && !a.disabled && !a.hidden) return;
  if (a && a !== document.body && !dialog.contains(a)) return; // Fokus woanders (nicht unsere Sache)
  $("tonight-time").querySelector("[aria-pressed=true]")?.focus();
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
  if (!$("tonight-dialog").open) $("tonight-dialog").showModal();
  draw();
  // Fokus auf die Hauptaktion; ohne Vorschlag auf den ersten Filter (Schließen bleibt per Esc/Tab erreichbar).
  ($("tonight-next").disabled ? $("tonight-time").querySelector("[aria-pressed=true]") : $("tonight-next")).focus();
}

/** Abmelden/Kontowechsel: Dialog zu, gezogene Titel vergessen. */
export function resetTonight() {
  if ($("tonight-dialog").open) $("tonight-dialog").close();
  seen = new Set();
  current = null;
  shownSig = null;
  account = null;
}

export function bindTonight() {
  const dialog = $("tonight-dialog");
  $("tonight-btn").addEventListener("click", openTonight);
  $("tonight-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (e) => { if (e.target === dialog) dialog.close(); });
  for (const b of $("tonight-time").children) b.addEventListener("click", () => setPref({ time: Number(b.dataset.value) }));
  for (const b of $("tonight-type").children) b.addEventListener("click", () => setPref({ type: b.dataset.value }));
  $("tonight-mine").addEventListener("change", () => setPref({ onlyMine: $("tonight-mine").checked }));
  $("tonight-next").addEventListener("click", draw);
  $("tonight-details").addEventListener("click", () => {
    const item = current;
    if (!item) return;
    dialog.close();
    openDetail(item);
    // Nach den Details zurück zum Button (das Ziel im geschlossenen Dialog ist nicht mehr fokussierbar).
    $("detail").addEventListener("close", () => {
      if (!$("tonight-btn").hidden && (document.activeElement === document.body || !document.activeElement)) $("tonight-btn").focus();
    }, { once: true });
  });
  onDetailsLoaded(refresh);
  onWatchlistChanged(refresh);
  onMyProvidersChanged(refresh);
}
