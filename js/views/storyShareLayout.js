// Reine Layout-Helfer des Teilen-Bilds (js/views/storyShare.js): Texte, Umbruch, Schriftgrößen, Poster-Fächer und die
// Favoriten-Zeilen der Karte (bis zu 5: Genre Filme und Serien nebeneinander, Lieblingsfilm, Top-Serie, Schauspieler).
// Kein DOM, Messen über eine übergebene Funktion (tests/storyShare.test.js).
import { facts, favRows } from "./recapScenes.js";

const W = 1080;

export const yearLabel = (year) => (year != null ? String(year) : "Alle Zeiten");
/** Dateiname des Bildes: watchlist-rueckblick-2026.png bzw. watchlist-rueckblick-alle-zeiten.png */
export const shareFilename = (year) => `watchlist-rueckblick-${year != null ? year : "alle-zeiten"}.png`;
export const footerText = (year) => `Watchlist · Rückblick ${yearLabel(year)}`;

/** „5 Filme“ → { n: "5", word: "Filme" } (Zahl und Wort aus facts() getrennt setzen). */
export function splitCount(text) {
  const i = String(text).indexOf(" ");
  return i < 0 ? { n: String(text), word: "" } : { n: text.slice(0, i), word: text.slice(i + 1) };
}

/** Kürzt text mit „…“, bis measure(text) ≤ maxWidth. */
export function ellipsize(text, maxWidth, measure) {
  if (measure(text) <= maxWidth) return text;
  const chars = [...text];
  while (chars.length && measure(`${chars.join("").trimEnd()}…`) > maxWidth) chars.pop();
  return `${chars.join("").trimEnd()}…`;
}

/** Zeilenumbruch an Leerzeichen, höchstens maxLines Zeilen; was nicht passt, endet mit „…“. */
export function wrapText(text, maxWidth, measure, maxLines = 2) {
  const words = String(text ?? "").trim().split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = "";
  for (let i = 0; i < words.length; i++) {
    const next = cur ? `${cur} ${words[i]}` : words[i];
    if (!cur || measure(next) <= maxWidth) { cur = next; continue; }
    if (lines.length === maxLines - 1) { cur = [cur, ...words.slice(i)].join(" "); break; }
    lines.push(cur);
    cur = words[i];
  }
  if (cur) lines.push(cur);
  return lines.map((l) => ellipsize(l, maxWidth, measure));
}

/** Größte Schriftgröße zwischen max und min (Schritt 2), bei der measureAt(size) ≤ maxWidth. */
export function fitSize(measureAt, maxWidth, max, min) {
  for (let s = max; s > min; s -= 2) if (measureAt(s) <= maxWidth) return s;
  return min;
}

/** Ausschnitt (object-fit: cover) eines Bildes iw×ih für eine Fläche w×h. */
export function coverCrop(iw, ih, w, h) {
  const k = Math.max(w / iw, h / ih);
  const sw = w / k, sh = h / k;
  return { sx: (iw - sw) / 2, sy: (ih - sh) / 2, sw, sh };
}

/**
 * Plätze im Poster-Fächer für n Poster (höchstens 5), in Zeichenreihenfolge (außen zuerst, Mitte oben drauf).
 * Jeder Platz: { i (Rang), cx, cy (Mitte), w, h, rot (Grad) }.
 */
export function fanSlots(n, { width = W, w = 340, h = 510, top = 96, step = 172 } = {}) {
  const k = Math.min(Math.max(0, n), 5);
  const mid = (k - 1) / 2;
  const slots = Array.from({ length: k }, (_, j) => {
    const d = j - mid;
    return { cx: width / 2 + d * step, cy: top + h / 2 + Math.abs(d) * 46, w, h, rot: d * 5, depth: Math.abs(d) };
  });
  // Rang: Platz 1 in der Mitte, dann abwechselnd links/rechts
  const order = [...slots.keys()].sort((a, b) => slots[a].depth - slots[b].depth || a - b);
  order.forEach((s, r) => { slots[s].i = r; });
  return slots.sort((a, b) => b.depth - a.depth || a.cx - b.cx);
}

/**
 * Zeilen der Karte aus facts(s): Zahlenblock (Filme/Serien/Folgen) und Favoriten (fehlende entfallen).
 * favs: Zeilen aus 1 oder 2 Zellen {label, value}; Genre Filme und Genre Serien teilen sich eine Zeile.
 */
export function shareRows(s) {
  const f = facts(s);
  const cells = favRows(f, true).map(([label, value]) => ({ label, value: String(value) }));
  const pair = cells.filter((c) => c.label.startsWith("Lieblingsgenre "));
  const favs = cells.filter((c) => !pair.includes(c)).map((c) => [c]);
  if (pair.length) favs.unshift(pair);
  return { time: f.time, counts: [f.movies, f.shows, f.episodes].map(splitCount), favs };
}

// Favoriten: Beschriftung (32 px) über dem Wert; Größe und Zeilen je Versuch, bis die Höhe ins Budget passt.
export const FAV = { label: 58, gap: 18, col: 40 };
const TRIES = [{ size: 48, max: 2 }, { size: 44, max: 2 }, { size: 44, max: 1 }, { size: 40, max: 1 }, { size: 36, max: 1 }];

/**
 * Layout der Favoriten-Zeilen: rows aus shareRows().favs, measureAt(size) → (text) → Breite, width = Innenbreite,
 * budget = höchstens erlaubte Höhe. Zwei Zellen teilen sich die Breite (je eine Zeile, sonst „…“), eine Zelle bricht
 * auf bis zu max Zeilen um. Erster passender Versuch (große Schrift, 2 Zeilen zuerst), sonst der kleinste.
 * → { size, lineH, height, rows: [{ h, cells: [{ label, lines, x }] }] }
 */
export function favLayout(rows, measureAt, width, budget) {
  let out = null;
  for (const t of TRIES) {
    const measure = measureAt(t.size);
    const lineH = Math.round(t.size * 1.17);
    const laid = rows.map((cells) => {
      const w = cells.length > 1 ? (width - FAV.col * (cells.length - 1)) / cells.length : width;
      const cs = cells.map((c, k) => ({ label: c.label, x: k * (w + FAV.col),
        lines: cells.length > 1 ? [ellipsize(c.value, w, measure)] : wrapText(c.value, w, measure, t.max) }));
      return { cells: cs, h: FAV.label + Math.max(...cs.map((c) => c.lines.length)) * lineH + FAV.gap };
    });
    out = { size: t.size, lineH, rows: laid, height: laid.reduce((h, r) => h + r.h, 0) };
    if (out.height <= budget) break;
  }
  return out;
}
