import { createClient } from "./tmdb.js";
import { loadSettings, saveSettings, clearSession } from "./store.js";
import { groupProviders, normalizeResult, searchResults, applyFilters, providerOptions } from "./logic.js";

const NO_POSTER = "./img/no-poster.svg";
const PENDING_KEY = "watchlist.pendingToken";
const DETAIL_CONCURRENCY = 6;

const $ = (id) => document.getElementById(id);

const state = {
  settings: loadSettings(),
  client: null,
  items: [], // Watchlist-Einträge (normalisiert, mit providers sobald geladen)
  loaded: false,
  filter: { type: "all", provider: null },
  details: new Map(), // key → Details-Antwort
  cards: new Map(), // key → Kachel-Element der Liste
  searchSeq: 0,
  searchSyncs: [], // aktualisieren die Buttons der Suchkacheln
  detailItem: null,
};

const keyOf = (it) => `${it.mediaType}:${it.id}`;
const onList = (it) => state.items.some((x) => keyOf(x) === keyOf(it));

// ---------- kleine DOM-Helfer ----------

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null) continue;
    if (k === "class") node.className = v;
    else if (k === "text") node.textContent = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v);
  }
  for (const c of children) if (c != null) node.append(c);
  return node;
}

function posterImg(src, cls) {
  const img = el("img", { class: cls, alt: "", loading: "lazy", decoding: "async" });
  img.addEventListener("error", () => { if (!img.src.endsWith("no-poster.svg")) img.src = NO_POSTER; }, { once: true });
  img.src = src || NO_POSTER;
  return img;
}

function safeHttps(url) {
  return typeof url === "string" && url.startsWith("https://") ? url : null;
}

function toast(message, kind = "info") {
  const t = el("div", { class: `toast ${kind}`, role: kind === "error" ? "alert" : "status", text: message });
  $("toasts").append(t);
  setTimeout(() => t.remove(), 4500);
}

function handleError(err, context) {
  console.warn(context, err);
  if (err?.status === 401) {
    clearSession();
    state.settings = loadSettings();
    showSetup("Deine Anmeldung ist abgelaufen oder der API-Schlüssel ist ungültig. Bitte melde dich neu an.");
    return;
  }
  const detail = err?.status ? err.message : "Keine Verbindung zu TMDB.";
  toast(`${context}: ${detail}`, "error");
}

// ---------- Formatierung ----------

function formatRuntime(min) {
  if (!min) return null;
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (!h) return `${m} Min.`;
  return m ? `${h} Std. ${m} Min.` : `${h} Std.`;
}

function formatSeasons(n) {
  if (!n) return null;
  return n === 1 ? "1 Staffel" : `${n} Staffeln`;
}

function trailerUrl(details) {
  const vids = (details?.videos?.results || []).filter(
    (v) => v.type === "Trailer" && v.site === "YouTube" && /^[\w-]+$/.test(v.key || "")
  );
  const pick = vids.find((v) => v.iso_639_1 === "de") || vids[0];
  return pick ? `https://www.youtube.com/watch?v=${pick.key}` : null;
}

// Abo zuerst; was auch kostenlos ist, nur einmal zeigen.
function streamable(p) {
  const ids = new Set(p.flatrate.map((x) => x.id));
  return [...p.flatrate, ...p.free.filter((x) => !ids.has(x.id))];
}

// ---------- Ansichten ----------

function showSetup(message, kind = "error") {
  $("app").hidden = true;
  $("setup").hidden = false;
  if ($("detail").open) $("detail").close();
  $("api-key").value = state.settings.apiKey || "";
  const msg = $("setup-message");
  msg.hidden = !message;
  msg.textContent = message || "";
  msg.className = kind === "info" ? "notice info" : "notice";
  setLoginBusy(false);
}

function setLoginBusy(busy, label = "Mit TMDB anmelden") {
  const btn = $("login-btn");
  btn.disabled = busy;
  btn.textContent = label;
}

function showApp() {
  $("setup").hidden = true;
  $("app").hidden = false;
  showListView();
  loadWatchlist();
}

function showListView() {
  $("search-view").hidden = true;
  $("list-view").hidden = false;
  renderList();
}

function showSearchView() {
  $("list-view").hidden = true;
  $("search-view").hidden = false;
}

function skeletonCards(n) {
  return Array.from({ length: n }, () =>
    el("div", { class: "card", "aria-hidden": "true" },
      el("div", { class: "skeleton skeleton-poster" }),
      el("div", { class: "skeleton skeleton-line" }),
      el("div", { class: "skeleton skeleton-line", style: "width:40%" }))
  );
}

function emptyState(title, text, action) {
  return el("div", { class: "empty" }, el("h3", { text: title }), el("p", { text }), action);
}

// ---------- Kacheln ----------

function cardPoster(item) {
  const btn = el("button", { type: "button", class: "card-poster", "aria-label": `Details zu ${item.title}` },
    posterImg(item.poster));
  if (item.rating) btn.append(el("span", { class: "rating", text: `★ ${item.rating.toLocaleString("de-DE")}` }));
  btn.addEventListener("click", () => openDetail(item));
  return btn;
}

function cardMeta(item) {
  const type = item.mediaType === "tv" ? "Serie" : "Film";
  return el("p", { class: "card-meta", text: item.year ? `${type}, ${item.year}` : type });
}

function providerSlot(item) {
  const slot = el("div", { class: "card-providers" });
  const p = item.providers;
  if (item.providersFailed) {
    slot.append(el("span", { class: "status", text: "Anbieter nicht geladen" }));
  } else if (!p) {
    slot.append(el("span", { class: "skeleton skeleton-logo", "aria-label": "Anbieter werden geladen" }));
  } else {
    const list = streamable(p);
    if (list.length) {
      for (const prov of list.slice(0, 4)) {
        if (prov.logo) slot.append(el("img", { class: "logo", src: prov.logo, alt: prov.name, title: prov.name, loading: "lazy" }));
        else slot.append(el("span", { class: "status status-rent", text: prov.name }));
      }
      if (list.length > 4) slot.append(el("span", { class: "more", text: `+${list.length - 4}` }));
    } else if (p.rent.length || p.buy.length) {
      slot.append(el("span", { class: "status status-rent", text: "Leihen/Kaufen" }));
    } else {
      slot.append(el("span", { class: "status", text: "Derzeit nicht im Streaming" }));
    }
  }
  return slot;
}

function listCard(item) {
  const card = el("article", { class: "card" },
    cardPoster(item), el("h3", { class: "card-title", text: item.title }), cardMeta(item), providerSlot(item));
  state.cards.set(keyOf(item), card);
  return card;
}

function updateCard(item) {
  const card = state.cards.get(keyOf(item));
  if (card) card.querySelector(".card-providers").replaceWith(providerSlot(item));
}

function searchCard(item) {
  const btn = el("button", { type: "button", class: "btn" });
  let busy = false;
  const sync = () => {
    btn.disabled = busy || !state.loaded;
    if (!state.loaded) {
      btn.textContent = "Lädt …";
      btn.className = "btn btn-ghost";
      btn.removeAttribute("aria-pressed");
      return;
    }
    const on = onList(item);
    btn.textContent = on ? "✓ Auf der Liste" : "+ Watchlist";
    btn.className = on ? "btn btn-on" : "btn btn-primary";
    btn.setAttribute("aria-pressed", String(on));
  };
  sync();
  state.searchSyncs.push(sync);
  btn.addEventListener("click", async () => {
    if (!state.loaded) return;
    busy = true;
    sync();
    await toggleWatchlist(item, !onList(item));
    busy = false;
    sync();
  });
  return el("article", { class: "card" },
    cardPoster(item), el("h3", { class: "card-title", text: item.title }), cardMeta(item), btn);
}

// ---------- Liste ----------

async function loadWatchlist() {
  state.loaded = false;
  state.items = [];
  state.cards.clear();
  $("list-grid").replaceChildren(...skeletonCards(6));
  $("list-count").textContent = "";
  try {
    const raw = await state.client.getWatchlist(state.settings.accountId);
    state.items = raw.map((r) => ({ ...normalizeResult(r), providers: null }));
    state.loaded = true;
    renderList();
    state.searchSyncs.forEach((fn) => fn());
    syncDetailToggle();
    loadAllDetails(state.items);
  } catch (err) {
    $("list-grid").replaceChildren(emptyState("Liste konnte nicht geladen werden", "Prüfe deine Verbindung und versuche es noch einmal.",
      el("button", { type: "button", class: "btn btn-ghost", text: "Erneut laden", onclick: loadWatchlist })));
    handleError(err, "Liste laden");
  }
}

function renderList() {
  if (!state.loaded) return;
  renderChips();
  const grid = $("list-grid");
  const n = state.items.length;
  $("list-count").textContent = n === 1 ? "1 Titel" : `${n} Titel`;
  $("filters").hidden = n === 0;
  if (!n) {
    grid.replaceChildren(emptyState("Deine Liste ist leer", "Suche oben nach einem Film oder einer Serie und tippe auf „+ Watchlist“.",
      el("button", { type: "button", class: "btn btn-primary", text: "Titel suchen", onclick: () => $("search-input").focus() })));
    return;
  }
  const shown = applyFilters(state.items, state.filter);
  if (!shown.length) {
    grid.replaceChildren(emptyState("Nichts gefunden", "Kein Titel auf deiner Liste passt zu diesem Filter.",
      el("button", { type: "button", class: "btn btn-ghost", text: "Filter zurücksetzen", onclick: () => setFilter({ type: "all", provider: null }) })));
    return;
  }
  const next = shown.map((it) => state.cards.get(keyOf(it)) || listCard(it));
  const current = [...grid.children];
  // Nur umbauen, wenn sich die sichtbaren Kacheln wirklich ändern (Fokus bleibt erhalten).
  if (current.length !== next.length || next.some((c, i) => c !== current[i])) grid.replaceChildren(...next);
}

function renderChips() {
  const options = providerOptions(state.items);
  if (state.filter.provider != null && !options.some((o) => o.id === state.filter.provider)) {
    state.filter.provider = null;
  }
  const box = $("provider-chips");
  const signature = options.map((o) => o.id).join(",");
  if (box.dataset.signature !== signature) {
    box.dataset.signature = signature;
    const chip = (id, name) => {
      const b = el("button", { type: "button", class: "chip", text: name,
        onclick: () => setFilter({ provider: state.filter.provider === id ? null : id }) });
      b.chipId = id;
      return b;
    };
    box.replaceChildren(...(options.length ? [chip(null, "Alle Anbieter"), ...options.map((o) => chip(o.id, o.name))] : []));
  }
  for (const b of box.children) b.setAttribute("aria-pressed", String(state.filter.provider === b.chipId));
  for (const b of document.querySelectorAll(".segmented button")) {
    b.setAttribute("aria-pressed", String(b.dataset.type === state.filter.type));
  }
}

function setFilter(partial) {
  state.filter = { ...state.filter, ...partial };
  renderList();
}

let renderQueued = false;
function scheduleRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    if ($("list-view").hidden) return;
    // Anbieter-Bereiche werden in updateCard direkt aktualisiert; das Raster nur bei aktivem Anbieter-Filter neu ordnen.
    if (state.filter.provider != null) renderList();
    else renderChips();
  });
}

async function fetchDetails(item) {
  const key = keyOf(item);
  if (!state.details.has(key)) {
    state.details.set(key, await state.client.getDetails(item.mediaType, item.id));
  }
  return state.details.get(key);
}

async function loadAllDetails(items) {
  const queue = [...items];
  let failed = 0;
  let authFailed = false;
  async function worker() {
    while (queue.length && !authFailed) {
      const item = queue.shift();
      try {
        const d = await fetchDetails(item);
        item.providers = groupProviders(d["watch/providers"]);
      } catch (err) {
        if (err?.status === 401) { authFailed = true; handleError(err, "Details laden"); return; }
        item.providersFailed = true;
        failed++;
      }
      updateCard(item);
      scheduleRender();
    }
  }
  await Promise.all(Array.from({ length: Math.min(DETAIL_CONCURRENCY, queue.length) }, worker));
  if (failed) toast(`Für ${failed} Titel konnten die Anbieter nicht geladen werden.`, "error");
}

// ---------- Hinzufügen / Entfernen ----------

async function toggleWatchlist(item, add) {
  try {
    await state.client.setWatchlist(state.settings.accountId, item.mediaType, item.id, add);
  } catch (err) {
    handleError(err, add ? "Hinzufügen" : "Entfernen");
    return false;
  }
  if (add) {
    if (!onList(item)) {
      const entry = { ...item, providers: null };
      state.items.unshift(entry);
      loadAllDetails([entry]);
    }
    toast(`„${item.title}“ ist jetzt auf deiner Liste.`);
  } else {
    state.items = state.items.filter((x) => keyOf(x) !== keyOf(item));
    state.cards.delete(keyOf(item));
    toast(`„${item.title}“ von der Liste entfernt.`);
  }
  if (!$("list-view").hidden) renderList();
  return true;
}

// ---------- Suche ----------

let searchTimer = null;

async function runSearch(query) {
  const q = query.trim();
  if (!q) { showListView(); return; }
  const seq = ++state.searchSeq;
  showSearchView();
  $("search-title").textContent = `Suche: ${q}`;
  state.searchSyncs = [];
  $("search-grid").replaceChildren(...skeletonCards(6));
  try {
    const results = searchResults(await state.client.search(q));
    if (seq !== state.searchSeq) return;
    $("search-grid").replaceChildren(...(results.length
      ? results.map(searchCard)
      : [emptyState("Keine Treffer", `Zu „${q}“ gibt es keine Filme oder Serien. Versuch einen anderen Titel.`)]));
  } catch (err) {
    if (seq !== state.searchSeq) return;
    $("search-grid").replaceChildren();
    handleError(err, "Suche");
  }
}

// ---------- Detail-Dialog ----------

function providerGroup(title, list) {
  if (!list.length) return null;
  return el("div", { class: "provider-group" },
    el("h3", { text: title }),
    el("ul", { class: "provider-list" }, ...list.map((p) => el("li", {},
      p.logo ? el("img", { class: "logo", src: p.logo, alt: "" }) : null, p.name))));
}

function syncDetailToggle() {
  const item = state.detailItem;
  if (!item) return;
  const btn = $("detail-toggle");
  btn.disabled = !state.loaded;
  if (!state.loaded) { btn.textContent = "Liste lädt …"; btn.className = "btn btn-ghost"; return; }
  const on = onList(item);
  btn.textContent = on ? "Gesehen ✓ – von Liste entfernen" : "+ Watchlist";
  btn.className = on ? "btn btn-primary" : "btn btn-ghost";
}

async function openDetail(item) {
  state.detailItem = item;
  $("detail-title").textContent = item.title;
  const poster = $("detail-poster");
  poster.onerror = () => { poster.onerror = null; poster.src = NO_POSTER; };
  poster.src = item.poster || NO_POSTER;
  const type = item.mediaType === "tv" ? "Serie" : "Film";
  const baseFacts = [type, item.year, item.rating ? `★ ${item.rating.toLocaleString("de-DE")}` : null].filter(Boolean);
  $("detail-facts").textContent = baseFacts.join(", ");
  $("detail-genres").textContent = "";
  $("detail-overview").textContent = item.overview || "Lädt …";
  $("detail-providers").replaceChildren(el("div", { class: "skeleton skeleton-line" }));
  $("detail-trailer").hidden = true;
  syncDetailToggle();
  if (!$("detail").open) $("detail").showModal();

  let d;
  try {
    d = await fetchDetails(item);
  } catch (err) {
    if (state.detailItem !== item) return;
    $("detail-providers").replaceChildren();
    if (!item.overview) $("detail-overview").textContent = "";
    handleError(err, "Details laden");
    return;
  }
  if (state.detailItem !== item) return;

  const extra = item.mediaType === "tv" ? formatSeasons(d.number_of_seasons) : formatRuntime(d.runtime);
  $("detail-facts").textContent = [...baseFacts, extra].filter(Boolean).join(", ");
  $("detail-genres").textContent = (d.genres || []).map((g) => g.name).join(", ");
  $("detail-overview").textContent = d.overview || item.overview || "Keine Beschreibung vorhanden.";

  const p = groupProviders(d["watch/providers"]);
  const flatIds = new Set(p.flatrate.map((x) => x.id));
  const groups = [
    providerGroup("Abo", p.flatrate),
    providerGroup("Kostenlos", p.free.filter((x) => !flatIds.has(x.id))),
    providerGroup("Leihen", p.rent),
    providerGroup("Kaufen", p.buy),
  ].filter(Boolean);
  if (!groups.length) groups.push(el("p", { class: "status", text: "Derzeit in Deutschland nicht im Streaming." }));
  const link = safeHttps(p.link);
  if (link) groups.push(el("a", { href: link, target: "_blank", rel: "noopener", text: "Alle Angebote ansehen (JustWatch)" }));
  $("detail-providers").replaceChildren(...groups);

  const trailer = trailerUrl(d);
  if (trailer) {
    $("detail-trailer").href = trailer;
    $("detail-trailer").hidden = false;
  }
}

// ---------- Anmeldung ----------

async function startLogin(apiKey) {
  saveSettings({ apiKey });
  state.settings = loadSettings();
  setLoginBusy(true, "Weiterleitung zu TMDB …");
  const client = createClient({ apiKey });
  try {
    const token = await client.createRequestToken();
    try { sessionStorage.setItem(PENDING_KEY, token); } catch { /* egal */ }
    location.href = client.authUrl(token, location.origin + location.pathname);
  } catch (err) {
    const msg = err?.status === 401
      ? "Dieser API-Schlüssel wird von TMDB nicht akzeptiert. Prüfe, ob du den „API-Schlüssel“ (v3) kopiert hast."
      : "TMDB ist gerade nicht erreichbar. Versuche es gleich noch einmal.";
    showSetup(msg);
  }
}

async function finishLogin(token) {
  showSetup("Anmeldung wird abgeschlossen …", "info");
  setLoginBusy(true, "Anmeldung läuft …");
  const client = createClient({ apiKey: state.settings.apiKey });
  try {
    const sessionId = await client.createSession(token);
    const accountId = await createClient({ apiKey: state.settings.apiKey, sessionId }).getAccountId();
    saveSettings({ sessionId, accountId });
    state.settings = loadSettings();
    return true;
  } catch (err) {
    showSetup(err?.status === 401
      ? "Die Anmeldung ist abgelaufen oder der API-Schlüssel ist ungültig. Bitte versuche es noch einmal."
      : "Die Anmeldung konnte nicht abgeschlossen werden. Bitte versuche es noch einmal.");
    return false;
  }
}

// ---------- Ereignisse ----------

function bindEvents() {
  $("setup-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const key = $("api-key").value.trim();
    if (!key) { $("api-key").focus(); return; }
    startLogin(key);
  });

  $("search-form").addEventListener("submit", (e) => {
    e.preventDefault();
    clearTimeout(searchTimer);
    $("search-input").blur();
    runSearch($("search-input").value);
  });
  $("search-input").addEventListener("input", () => {
    clearTimeout(searchTimer);
    const q = $("search-input").value.trim();
    if (!q) { state.searchSeq++; showListView(); return; }
    if (q.length >= 2) searchTimer = setTimeout(() => runSearch(q), 400);
  });

  const backToList = () => {
    clearTimeout(searchTimer);
    state.searchSeq++;
    $("search-input").value = "";
    showListView();
  };
  $("back-btn").addEventListener("click", backToList);
  $("home-btn").addEventListener("click", backToList);

  $("logout-btn").addEventListener("click", () => {
    clearSession();
    state.settings = loadSettings();
    showSetup("Du bist abgemeldet.", "info");
  });

  for (const b of document.querySelectorAll(".segmented button")) {
    b.addEventListener("click", () => setFilter({ type: b.dataset.type }));
  }

  const dialog = $("detail");
  $("detail-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (e) => { if (e.target === dialog) dialog.close(); });
  dialog.addEventListener("close", () => { state.detailItem = null; });
  $("detail-toggle").addEventListener("click", async () => {
    const item = state.detailItem;
    if (!item || !state.loaded) return;
    const btn = $("detail-toggle");
    const removing = onList(item);
    btn.disabled = true;
    const ok = await toggleWatchlist(item, !removing);
    btn.disabled = false;
    if (ok && removing) dialog.close();
    else syncDetailToggle();
    if (ok) state.searchSyncs.forEach((fn) => fn());
  });
}

// ---------- Start ----------

async function init() {
  bindEvents();
  const params = new URLSearchParams(location.search);
  const token = params.get("request_token");
  const cleanUrl = () => history.replaceState(null, "", location.pathname);

  if (params.get("denied") === "true") {
    cleanUrl();
    try { sessionStorage.removeItem(PENDING_KEY); } catch { /* egal */ }
    showSetup("Du hast die Anmeldung bei TMDB abgelehnt. Ohne Freigabe kann die Seite deine Liste nicht lesen.");
    return;
  }
  if (token && params.get("approved") === "true") {
    cleanUrl();
    let pending = null;
    try { pending = sessionStorage.getItem(PENDING_KEY); sessionStorage.removeItem(PENDING_KEY); } catch { /* egal */ }
    // Nur eine Anmeldung abschließen, die auf diesem Gerät gestartet wurde (Schutz vor untergeschobenen Links).
    if (!pending || pending !== token) {
      showSetup("Diese Anmeldung wurde nicht hier gestartet. Bitte melde dich über den Button neu an.");
      return;
    }
    if (!state.settings.apiKey) { showSetup("Bitte gib zuerst deinen API-Schlüssel ein."); return; }
    if (!(await finishLogin(token))) return;
  }

  const { apiKey, sessionId, accountId } = state.settings;
  if (!apiKey || !sessionId || accountId == null) { showSetup(); return; }
  state.client = createClient({ apiKey, sessionId });
  showApp();
}

init();
