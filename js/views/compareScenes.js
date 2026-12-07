// Freunde-Vergleich im Rückblick-Look (v11): Kopf-Kachel „Du vs. Lena“ mit Duoton-Collage, Geschmacks-Match mit
// großer Zahl und Poster-Reihen, Kartenreihe „Euer gemeinsamer Favorit“, „Größter Streitfall“, „Gemeinsam gesehen“.
// Bausteine aus dem Rückblick (recapFrame.js, recapScenesMore.js). Alles vom Freund ist fremde Eingabe: nur textContent
// (el(..., {text})), Poster nur über tmdbImage() (fremde URLs werden nie geladen). Karten ohne Daten entfallen.
import { el } from "../ui.js";
import { num } from "./insightsCharts.js";
import { frame, duo, tmdbImage, label, name, sub, figure } from "./recapFrame.js";
import { mosaic } from "./recapScenesMore.js";

export const CALC = "wird berechnet …";

/** Poster-URLs (w342, nur TMDB) aus Zeilen mit poster. */
const posters = (rows, n) => rows.map((r) => tmdbImage(r.poster, "w342")).filter(Boolean).slice(0, n);
const stars = (r, who) => `${who} ★ ${r}`;
const parts = (r, friend) => [r.mine ? stars(r.mine, "Du") : null, r.theirs ? stars(r.theirs, friend) : null].filter(Boolean);
/** „Du ★ 9 · Lena ★ 8“ (fehlende Sterne fallen weg). */
export const bothStars = (r, friend) => parts(r, friend).join(" · ");
/** Dasselbe als Spans, die nur am Trenner umbrechen (textContent bleibt „Du ★ 9 · Lena ★ 8“). */
const starParts = (r, friend) => parts(r, friend).flatMap((t, i) => [i ? " · " : null, el("span", { class: "nowrap", text: t })]).filter(Boolean);

// ---------- Kopf-Kachel ----------

/**
 * Kopf-Kachel wie die Rückblick-Start-Kachel. m: tasteMatch()-Ergebnis oder null (noch nicht berechnet);
 * entries: Einträge des Freundes (Rückfall der Collage: seine bestbewerteten Titel). Ohne Daten nur Titel auf Plum.
 */
export function headTile({ friend, m, entries = [] }) {
  const rows = m?.shared.length ? m.shared : [...entries].filter((e) => e.rating).sort((a, b) => b.rating - a.rating)
    .map((e) => ({ poster: e.item?.poster }));
  const urls = posters(rows, 6);
  const collage = el("div", { class: "intro-collage", "aria-hidden": "true" });
  const spread = () => {
    collage.style.setProperty("--n", String(collage.children.length));
    collage.dataset.n = String(collage.children.length); // ein Poster: mittig (CSS)
    [...collage.children].forEach((d, i) => d.style.setProperty("--i", String(i)));
  };
  collage.append(...urls.map((u) => {
    const d = duo(u, { cls: "intro-poster", eager: true, onFail: () => { d.remove(); spread(); } });
    return d;
  }));
  spread();
  const facts = m ? [m.percent != null ? `${m.percent} % Match` : null, m.shared.length ? `${num(m.shared.length)} gemeinsam` : null]
    .filter(Boolean).join(" · ") : "";
  return el("section", { class: `compare-start${urls.length ? "" : " compare-start-plain"}`, "aria-labelledby": "compare-title" },
    el("div", { class: "scene scene-intro compare-intro", "data-scene": "compare" },
      urls.length ? collage : null,
      el("div", { class: "scene-body" },
        el("h3", { class: `intro-title compare-title${friend.length > 12 ? " compare-title-long" : ""}`, id: "compare-title" }, "Du vs. ", el("span", { class: "compare-name", text: friend })),
        facts ? el("p", { class: "compare-sub", id: "compare-sub", text: facts }) : null)));
}

// ---------- Geschmacks-Match ----------

/** Poster-Paar: Duoton-Poster, Titel, beide Sterne; Button öffnet die Details. */
function pair(r, friend, onOpen, kind) {
  const url = tmdbImage(r.poster, "w342");
  return el("li", { class: "pair-item" },
    el("button", { type: "button", class: "pair", "data-fid": `pair-${kind}-${r.key}`, onclick: () => onOpen(r) },
      url ? duo(url, { cls: "pair-poster", eager: true }) : el("span", { class: "pair-poster duo-none", "aria-hidden": "true" }),
      el("span", { class: "pair-text" },
        el("span", { class: "pair-title", text: r.title }),
        el("span", { class: "pair-stars" }, ...starParts(r, friend)))));
}

function pairRow(title, rows, id, friend, onOpen) {
  if (!rows.length) return null;
  return el("div", { class: "pair-group" },
    el("h5", { class: "pair-head", text: title }),
    el("ol", { class: "pair-row", id }, ...rows.map((r) => pair(r, friend, onOpen, id))));
}

/** „5 gemeinsam gesehen“; zählt die Prozentzahl weniger Titel (nur von beiden bewertete), steht das dabei. */
export const commonText = (m) => `${num(m.shared.length)} gemeinsam gesehen`
  + (m.common < m.shared.length ? ` · ${num(m.common)} davon von beiden bewertet` : "");

/** Match-Bereich. m: tasteMatch()-Ergebnis; hint: Text statt Zahl (lädt noch, Fehler) oder null. */
export function matchSection({ m, hint, friend, onOpen }) {
  const hero = el("div", { class: "scene gel-violet no-media match-hero" },
    el("div", { class: "scene-body" },
      hint ? null : figure(m.percent == null ? "Zu wenig gemeinsame Titel" : `${m.percent} %`,
        m.percent == null ? "match-none" : "recap-figure-xl match-percent"),
      el("h4", { class: "recap-name match-name", id: "match-title", text: "Geschmacks-Match" }),
      hint ? sub(hint) : el("p", { class: "recap-sub", id: "match-common", text: commonText(m) })));
  if (!hint) hero.querySelector(".recap-figure").id = "match-percent";
  return el("section", { class: "compare-match", "aria-labelledby": "match-title" },
    hero,
    hint ? null : pairRow("Da seid ihr euch einig", m.agree, "match-agree", friend, onOpen),
    hint ? null : pairRow("Da gehen die Meinungen auseinander", m.disagree, "match-disagree", friend, onOpen));
}

// ---------- Kartenreihe ----------

const art = (url) => (url ? (fail) => duo(url, { cls: "scene-media", eager: true, onFail: fail }) : null);
const detail = (r, kind, onOpen) => ({ fid: `card-${kind}-${r.key}`, label: `Details zu ${r.title}`, onClick: () => onOpen(r) });

function favoriteCard(r, friend, onOpen) {
  const root = frame("fav", "gold", "card", {
    art: art(tmdbImage(r.poster, "w342")),
    button: detail(r, "fav", onOpen),
    body: [label("Euer gemeinsamer Favorit"), name(r.title), el("p", { class: "movie-stars fav-stars" }, ...starParts(r, friend))],
  });
  root.id = "compare-fav";
  return root;
}

function fightCard(r, friend, onOpen) {
  const side = (who, v, cls) => el("span", { class: `fight-side ${cls}` },
    el("span", { class: "fight-who", text: who }), el("span", { class: "fight-num", text: `★ ${v}` }));
  const root = frame("fight", "rust", "card", {
    art: art(tmdbImage(r.poster, "w342")),
    button: detail(r, "fight", onOpen),
    body: [label("Größter Streitfall"), name(r.title),
      el("p", { class: "fight-stars" }, side("Du", r.mine, "fight-mine"), el("span", { class: "fight-vs", text: "vs." }),
        side(friend, r.theirs, "fight-theirs"))],
  });
  root.id = "compare-fight";
  return root;
}

function sharedCard(shared) {
  const urls = posters(shared, 6);
  const root = frame("shared", "petrol", "card", {
    art: urls.length ? (fail) => mosaic(urls, "genre-wall", fail, true) : null,
    body: [label("Gemeinsam gesehen"), figure(num(shared.length), "recap-figure-sm"),
      sub("Titel habt ihr beide gesehen")],
  });
  root.id = "compare-shared";
  return root;
}

/** Kartenreihe (mobil seitlich, ab 900 px Raster); ohne Karten null. */
export function cardsRow(m, friend, onOpen) {
  const cards = [
    m.favorite ? favoriteCard(m.favorite, friend, onOpen) : null,
    m.fight ? fightCard(m.fight, friend, onOpen) : null,
    m.shared.length ? sharedCard(m.shared) : null,
  ].filter(Boolean);
  if (!cards.length) return null;
  return el("section", { class: "compare-together", "aria-labelledby": "together-title" },
    el("h4", { class: "compare-h", id: "together-title", text: "Ihr beide" }),
    el("ol", { class: "recap-track compare-cards", id: "compare-cards" }, ...cards));
}
