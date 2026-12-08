// Vergleichsansicht „Du vs. Name“ im Rückblick-Look (v11): Kopf-Kachel, Duell „Kopf an Kopf“ mit Spielstand,
// Geschmacks-Match mit Poster-Reihen, gemeinsame Karten (compareScenes.js), Tipps, Freund entfernen.
// Alles vom Freund ist fremde Eingabe: nur über textContent (el(..., {text})) ausgeben, Poster nur über tmdbImage().
import { duel, tasteMatch, tipsFrom } from "../compare.js";
import { formatDays } from "../stats.js";
import { state, keyOf } from "../state.js";
import { el } from "../ui.js";
import { icon } from "../icons.js";
import { addCard, syncAddCard, loadProviders, providerSlot } from "./cards.js";
import { openDetail } from "./detail.js";
import { currentTotals } from "./seen.js";
import { headTile, matchSection, cardsRow, CALC } from "./compareScenes.js";

const GONE = "Dieses Profil ist nicht mehr freigegeben";

const tipCards = new Map(); // key → {card, item}; Kacheln bleiben beim Neuzeichnen erhalten
const tipsKept = new Set(); // hier auf die Watchlist gesetzt: bleiben mit Häkchen stehen (bis zum nächsten Freund)
const providersAsked = new WeakSet();

/** "2026-12-04" → "04.12.2026" (anything else → ""). */
export function formatDate(at) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(at || ""));
  return m ? `${m[3]}.${m[2]}.${m[1]}` : "";
}

const num = (v) => Number(v || 0).toLocaleString("de-DE");

// ---------- Stunden-Duell („Kopf an Kopf“) ----------

/** „Lena gewinnt 4:2“, „Du gewinnst 4:2“, „Unentschieden 3:3“ (Gewinner zuerst). */
export function scoreLine({ mine, theirs }, name) {
  if (mine === theirs) return `Unentschieden ${mine}:${theirs}`;
  return mine > theirs ? `Du gewinnst ${mine}:${theirs}` : `${name} gewinnt ${theirs}:${mine}`;
}

function duelSection(rec, name) {
  const { totals, complete } = currentTotals();
  const mineReady = complete && state.loaded && !state.listFailed;
  const mine = { ...totals, watchCount: state.items.length };
  const theirs = rec.profile;
  const rows = duel(mine, theirs);
  const days = [formatDays(mine.minutes), formatDays(theirs.minutes)];

  const list = el("ol", { class: "tape", id: "duel" });
  rows.forEach((r, i) => {
    const side = (who, value, extra) => {
      const calc = who === "mine" && !mineReady;
      const win = mineReady && r.winner === who;
      const lose = mineReady && r.winner !== who && r.winner !== "tie";
      return el("span", { class: `tape-side tape-${who}${win ? " win" : ""}${lose ? " lose" : ""}`, "data-side": who },
        calc ? el("span", { class: "duel-num tape-calc", text: CALC })
          : el("span", { class: "duel-num" }, num(value), r.unit === "h" ? el("span", { class: "tape-unit", text: " Std." }) : null),
        extra && !calc ? el("span", { class: "tape-days", text: extra }) : null);
    };
    list.append(el("li", { class: "duel-row tape-row", "data-label": r.label },
      side("mine", r.mine, i === 0 ? days[0] : null),
      el("span", { class: "tape-label", text: r.label }),
      side("theirs", r.theirs, i === 0 ? days[1] : null)));
  });
  const at = formatDate(theirs.at);
  return el("section", { class: "compare-duel scene gel-amber no-media", "aria-labelledby": "duel-title" },
    el("div", { class: "scene-body" },
      el("h4", { class: "recap-label", id: "duel-title", text: "Kopf an Kopf" }),
      el("p", { class: "tape-head" },
        el("span", { class: "tape-who tape-mine", text: "Du" }),
        el("span", { class: "tape-vs", text: "vs." }),
        el("span", { class: "tape-who tape-theirs", text: name })),
      list,
      mineReady ? el("p", { class: "tape-score", id: "duel-score", text: scoreLine(rows.score, name) }) : null,
      at ? el("p", { class: "tape-at", id: "duel-at", text: `Stand: ${at}` }) : null));
}

// ---------- Geschmacks-Match und gemeinsame Karten ----------

const openRow = (r) => openDetail(state.seen.find((s) => s.key === r.key) || r);
const seenReady = () => state.seenLoaded && !state.seenFailed;
const matchOf = (rec) => (seenReady() ? tasteMatch(state.seen, rec.entries) : null);

function matchPart(m, name) {
  const hint = m ? null : state.seenFailed ? "Deine gesehenen Titel konnten nicht geladen werden." : CALC;
  return matchSection({ m, hint, friend: name, onOpen: openRow });
}

// ---------- Tipps ----------

function updateTip(item) {
  const c = tipCards.get(keyOf(item));
  if (c && c.item === item) c.card.querySelector(".card-providers").replaceWith(providerSlot(item));
}

function tipsSection(rec, name) {
  const box = el("section", { class: "compare-tips", "aria-labelledby": "tips-title" },
    el("h4", { class: "compare-h", id: "tips-title", text: `Tipps von ${name}` }));
  if (!state.loaded || !state.seenLoaded || state.listFailed || state.seenFailed) {
    box.append(el("p", { class: "hint", text: state.listFailed || state.seenFailed ? "Deine Liste konnte nicht geladen werden." : "Tipps werden vorbereitet …" }));
    return box;
  }
  const watchKeys = new Set(state.items.map(keyOf).filter((k) => !tipsKept.has(k)));
  const tips = tipsFrom(rec.entries, new Set(state.seen.map((s) => s.key)), watchKeys);
  if (!tips.length) {
    box.append(el("p", { class: "hint", id: "tips-empty", text: `Gerade keine Tipps: Was ${name} mit 7 oder mehr Sternen gesehen hat, kennst du schon.` }));
    return box;
  }
  const grid = el("div", { class: "grid", id: "tips-grid" });
  for (const t of tips) {
    let c = tipCards.get(t.key);
    if (!c || c.item !== t.item) {
      c = { item: t.item, card: addCard(t.item, el("p", { class: "card-reason", text: `${name} ★ ${t.rating}` }), tipsKept) };
      tipCards.set(t.key, c);
    } else syncAddCard(c.card);
    grid.append(c.card);
  }
  const ask = tips.map((t) => t.item).filter((it) => !it.providers && !providersAsked.has(it));
  ask.forEach((it) => providersAsked.add(it));
  if (ask.length) loadProviders(ask, updateTip);
  box.append(grid);
  return box;
}

// ---------- Gesamt ----------

/** Renders the comparison into root. ctx: {id, rec, name, removing, onBack, onRefresh, onRemove}. */
export function renderCompare(root, { id, rec, name, removing, onBack, onRefresh, onRemove }) {
  if (root.dataset.friend !== id) { tipCards.clear(); tipsKept.clear(); root.dataset.friend = id; }
  const loading = !rec || rec.status === "loading";
  const hasData = !!rec?.profile && rec.status !== "gone" && rec.status !== "invalid";
  const shownName = hasData ? name : "Freund";
  const refresh = el("button", { type: "button", class: "btn btn-ghost", id: "compare-refresh",
    text: loading ? "Wird aktualisiert …" : "Aktualisieren", onclick: onRefresh });
  refresh.disabled = loading;
  const head = el("div", { class: "compare-head" },
    el("button", { type: "button", class: "btn btn-quiet compare-back", id: "compare-back", onclick: onBack }, icon("chevron-left"), "Zurück"),
    refresh);
  const m = hasData ? matchOf(rec) : null;
  const tile = headTile({ friend: shownName, m, entries: hasData ? rec.entries : [] });
  const remove = el("button", { type: "button", class: "btn btn-ghost btn-danger", id: "compare-remove",
    text: removing ? "Wird entfernt …" : rec?.status === "gone" || rec?.status === "invalid" ? "Entfernen" : "Freund entfernen",
    disabled: removing ? "" : null, onclick: onRemove });

  const body = [];
  if (rec?.status === "gone" || rec?.status === "invalid") {
    body.push(el("div", { class: "notice", id: "compare-gone" },
      el("p", { text: rec.status === "gone" ? GONE : "Das ist kein Watchlist-App-Profil" }), remove));
  } else if (!hasData && rec?.status === "error") {
    body.push(el("div", { class: "notice", id: "compare-error" },
      el("p", { text: "Das Profil konnte nicht geladen werden." }),
      el("button", { type: "button", class: "btn btn-ghost", text: "Erneut laden", onclick: onRefresh })));
  } else if (!hasData) {
    body.push(el("p", { class: "hint", text: "Profil wird geladen …" }), el("div", { class: "skeleton compare-skeleton" }));
  } else {
    body.push(duelSection(rec, name), matchPart(m, name), m ? cardsRow(m, name, openRow) : null, tipsSection(rec, name),
      el("div", { class: "compare-foot" }, remove));
  }
  root.replaceChildren(el("div", { class: "compare", id: "compare" }, head, tile, ...body.filter(Boolean)));
}
