// Statistik-Seite: Hinweis „Titel ohne Datum“ als aufklappbare Liste. Ein Titel öffnet den Gesehen-Dialog mit
// dem Fokus im Datumsfeld; nach dem Speichern zeichnet seenChanged die Seite neu (Zustand in ui.expanded, Fokus
// über data-fid bzw. data-fid-group/-index, siehe keepFocus in insights.js). Fremde Texte nur über textContent.
import { undatedEntries } from "../insights.js";
import { $, el, posterImg } from "../ui.js";
import { icon } from "../icons.js";
import { openSeenDialog } from "./seenDialog.js";
import { expandable, num } from "./insightsCharts.js";

const LIMIT = 20; // mehr Titel erst nach „Alle … zeigen“
const OPEN = "undated-open"; // in ui.expanded: Liste aufgeklappt
const LIST_ID = "insights-undated";
/** Poster nur von TMDB (sonst Platzhalter). */
const poster = (url) => (typeof url === "string" && url.startsWith("https://image.tmdb.org/") ? url : null);

function openDated(entry) {
  openSeenDialog(entry);
  const from = $("seen-from");
  if ($("seen-dialog").open && !from.disabled) from.focus();
}

function row(entry, i) {
  const kind = entry.mediaType === "tv" ? "Serie" : "Film";
  const meta = [kind, entry.year].filter(Boolean).join(" · ");
  return el("li", {},
    el("button", {
      type: "button", class: "undated-item", "data-fid": `undated-${entry.key}`, "data-fid-group": "undated",
      "data-fid-index": String(i), "aria-label": `${entry.title}, ${meta} – Datum nachtragen`, onclick: () => openDated(entry),
    },
    posterImg(poster(entry.poster), "toplist-poster"),
    el("span", { class: "toplist-text" },
      el("span", { class: "toplist-title", text: entry.title }),
      el("span", { class: "toplist-meta", text: meta })),
    el("span", { class: "undated-add", "aria-hidden": "true", text: "Datum +" })));
}

/**
 * Füllt den Hinweis-Kasten (#insights-note) mit Knopf, Erklärung und Liste der Titel ohne Datum
 * oder blendet ihn aus, wenn alle Titel ein Datum haben. ui: {year, expanded} der Statistik-Seite.
 */
export function renderUndated(box, entries, ui) {
  const list = undatedEntries(entries);
  box.hidden = !list.length;
  if (!list.length) { box.replaceChildren(); return; }
  const n = list.length;
  const open = ui.expanded.has(OPEN);
  const ul = el("ul", { class: "undated-list" });
  const rows = list.map(row);
  ul.append(...rows);
  const more = expandable(ul, rows, {
    id: "undated", limit: LIMIT, noun: "Titel", expanded: ui.expanded.has("undated"),
    onToggle: (o) => (o ? ui.expanded.add("undated") : ui.expanded.delete("undated")),
  });
  const panel = el("div", { class: "undated-panel", id: LIST_ID }, more);
  panel.hidden = !open;
  const toggle = el("button", {
    type: "button", class: "undated-toggle", "data-fid": "undated-toggle",
    "aria-expanded": String(open), "aria-controls": LIST_ID,
    onclick: () => {
      const now = toggle.getAttribute("aria-expanded") !== "true";
      if (now) ui.expanded.add(OPEN); else ui.expanded.delete(OPEN);
      toggle.setAttribute("aria-expanded", String(now));
      panel.hidden = !now;
      label(now);
    },
  });
  /** Beschriftung je Zustand: „… anzeigen“ mit Pfeil nach unten bzw. aufgeklappt „… ausblenden“ (Pfeil per CSS gedreht). */
  const label = (isOpen) => toggle.replaceChildren(el("span", { text: `${num(n)} Titel ohne Datum ${isOpen ? "ausblenden" : "anzeigen"}` }),
    el("span", { class: "undated-arrow", "aria-hidden": "true" }, icon("chevron-down")));
  label(open);
  const why = ui.year != null
    ? `${n === 1 ? "Er zählt" : "Sie zählen"} hier nicht mit, nur unter „Alle Zeiten“.`
    : `In den einzelnen Jahren ${n === 1 ? "fehlt er" : "fehlen sie"}.`;
  box.replaceChildren(toggle,
    el("p", { class: "undated-why", text: `${why} Titel antippen und Datum nachtragen – oder über Import.` }),
    panel);
}
