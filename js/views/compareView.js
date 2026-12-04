// Vergleichsansicht „Du vs. Name“: Stunden-Duell, Geschmacks-Match, Tipps, Freund entfernen.
// Alles vom Freund ist fremde Eingabe: nur über textContent (el(..., {text})) ausgeben.
import { duel, tasteMatch, tipsFrom } from "../compare.js";
import { formatDays } from "../stats.js";
import { state, keyOf } from "../state.js";
import { el, posterImg } from "../ui.js";
import { addCard, loadProviders, providerSlot } from "./cards.js";
import { openDetail } from "./detail.js";
import { currentTotals } from "./seen.js";

const GONE = "Dieses Profil ist nicht mehr freigegeben";
const CALC = "wird berechnet …";

const tipCards = new Map(); // key → {card, item}; Kacheln bleiben beim Neuzeichnen erhalten
const providersAsked = new WeakSet();

/** "2026-12-04" → "04.12.2026" (anything else → ""). */
export function formatDate(at) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(at || ""));
  return m ? `${m[3]}.${m[2]}.${m[1]}` : "";
}

const num = (v, unit) => `${Number(v || 0).toLocaleString("de-DE")}${unit === "h" ? " Std." : ""}`;

// ---------- Stunden-Duell ----------

function duelSection(rec, name) {
  const { totals, complete } = currentTotals();
  const mineReady = complete && state.loaded && !state.listFailed;
  const mine = { ...totals, watchCount: state.items.length };
  const theirs = rec.profile;
  const rows = duel(mine, theirs);
  const days = [formatDays(mine.minutes), formatDays(theirs.minutes)];

  const list = el("div", { class: "duel", id: "duel" });
  rows.forEach((r, i) => {
    const max = Math.max(r.mine, r.theirs) || 1;
    const side = (who, label, value, pct, extra) => {
      const win = mineReady && r.winner === who;
      const shown = who === "mine" && !mineReady;
      return el("div", { class: `duel-side${win ? " win" : ""}`, "data-side": who },
        el("span", { class: "duel-who", text: label }),
        el("span", { class: "duel-bar", "aria-hidden": "true" },
          el("span", { class: "duel-fill", style: `width:${shown ? 0 : Math.round(pct * 100)}%` })),
        el("span", { class: "duel-value" },
          el("span", { class: "duel-num", text: shown ? CALC : num(value, r.unit) }),
          extra && !shown ? el("span", { class: "duel-days", text: extra }) : null));
    };
    list.append(el("div", { class: "duel-row", "data-label": r.label },
      el("p", { class: "duel-label", text: r.label }),
      side("mine", "Du", r.mine, r.mine / max, i === 0 ? days[0] : null),
      side("theirs", name, r.theirs, r.theirs / max, i === 0 ? days[1] : null)));
  });
  const at = formatDate(theirs.at);
  return el("section", { class: "compare-box", "aria-labelledby": "duel-title" },
    el("h4", { class: "section-title", id: "duel-title", text: "Stunden-Duell" }),
    list,
    at ? el("p", { class: "hint", id: "duel-at", text: `Stand: ${at}` }) : null);
}

// ---------- Geschmacks-Match ----------

function matchRow(r, name) {
  const item = state.seen.find((s) => s.key === r.key) || r;
  const btn = el("button", { type: "button", class: "match-row" },
    posterImg(r.poster, "match-poster"),
    el("span", { class: "match-text" },
      el("span", { class: "match-title", text: r.title }),
      el("span", { class: "match-stars", text: `Du ★ ${r.mine} · ${name} ★ ${r.theirs}` })));
  btn.addEventListener("click", () => openDetail(item));
  return el("li", {}, btn);
}

function matchSection(rec, name) {
  const box = el("section", { class: "compare-box", "aria-labelledby": "match-title" },
    el("h4", { class: "section-title", id: "match-title", text: "Geschmacks-Match" }));
  if (!state.seenLoaded || state.seenFailed) {
    box.append(el("p", { class: "hint", text: state.seenFailed ? "Deine gesehenen Titel konnten nicht geladen werden." : CALC }));
    return box;
  }
  const m = tasteMatch(state.seen, rec.entries);
  box.append(
    el("p", { class: m.percent == null ? "match-none" : "match-percent", id: "match-percent",
      text: m.percent == null ? "Zu wenig gemeinsame Titel" : `${m.percent} %` }),
    el("p", { class: "hint", id: "match-common", text: `${m.common} gemeinsam gesehen` }));
  const sub = (title, rows, id) => rows.length
    ? el("div", { class: "match-group" }, el("h5", { class: "match-head", text: title }),
      el("ul", { class: "match-list", id }, ...rows.map((r) => matchRow(r, name))))
    : null;
  box.append(sub("Da seid ihr euch einig", m.agree, "match-agree"),
    sub("Da gehen die Meinungen auseinander", m.disagree, "match-disagree"));
  return box;
}

// ---------- Tipps ----------

function updateTip(item) {
  const c = tipCards.get(keyOf(item));
  if (c && c.item === item) c.card.querySelector(".card-providers").replaceWith(providerSlot(item));
}

function tipsSection(rec, name) {
  const box = el("section", { class: "compare-box compare-tips", "aria-labelledby": "tips-title" },
    el("h4", { class: "section-title", id: "tips-title", text: `Tipps von ${name}` }));
  if (!state.loaded || !state.seenLoaded || state.listFailed || state.seenFailed) {
    box.append(el("p", { class: "hint", text: state.listFailed || state.seenFailed ? "Deine Liste konnte nicht geladen werden." : "Tipps werden vorbereitet …" }));
    return box;
  }
  const tips = tipsFrom(rec.entries, new Set(state.seen.map((s) => s.key)), new Set(state.items.map(keyOf)));
  if (!tips.length) {
    box.append(el("p", { class: "hint", id: "tips-empty", text: `Gerade keine Tipps: Was ${name} mit 7 oder mehr Sternen gesehen hat, kennst du schon.` }));
    return box;
  }
  const grid = el("div", { class: "grid", id: "tips-grid" });
  for (const t of tips) {
    let c = tipCards.get(t.key);
    if (!c || c.item !== t.item) {
      c = { item: t.item, card: addCard(t.item, el("p", { class: "card-reason", text: `${name} ★ ${t.rating}` })) };
      tipCards.set(t.key, c);
    }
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
  if (root.dataset.friend !== id) { tipCards.clear(); root.dataset.friend = id; }
  const loading = !rec || rec.status === "loading";
  const hasData = !!rec?.profile && rec.status !== "gone" && rec.status !== "invalid";
  const shownName = hasData ? name : "Freund";
  const refresh = el("button", { type: "button", class: "btn btn-ghost", id: "compare-refresh",
    text: loading ? "Wird aktualisiert …" : "Aktualisieren", onclick: onRefresh });
  refresh.disabled = loading;
  const head = el("div", { class: "compare-head" },
    el("button", { type: "button", class: "btn btn-quiet compare-back", id: "compare-back", text: "← Zurück", onclick: onBack }),
    el("h3", { class: "compare-title", id: "compare-title" }, "Du vs. ", el("span", { class: "compare-name", text: shownName })),
    refresh);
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
    body.push(duelSection(rec, name), matchSection(rec, name), tipsSection(rec, name),
      el("div", { class: "compare-foot" }, remove));
  }
  root.replaceChildren(el("div", { class: "compare", id: "compare" }, head, ...body));
}
