// Diagramme und Listen der Statistik-Seite: Säulen (SVG, selbst gezeichnet), Balkenlisten, Top-Listen.
// Fremde Texte (Titel, Namen) nur über textContent.
import { el, posterImg } from "../ui.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const PROFILE_BASE = "https://image.tmdb.org/t/p/w185";

export const num = (n) => Math.round(n).toLocaleString("de-DE");

/** Minuten lesbar: unter einer Stunde in Minuten, sonst ganze Stunden. */
export function fmtTime(minutes) {
  const m = Math.round(minutes || 0);
  return m < 60 ? `${m} Min.` : `${num(m / 60)} Std.`;
}

export function profileUrl(path) {
  return typeof path === "string" && /^\/[\w.-]+$/.test(path) ? PROFILE_BASE + path : null;
}

function svg(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

/** Saubere Achsenschritte (1, 2, 5 × 10^n) für maximal ~4 Linien. */
function niceStep(max) {
  if (!(max > 0)) return 1;
  const raw = max / 4;
  const p = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map((f) => f * p).find((s) => s >= raw);
}

/** Säule mit 4px runder Oberkante, unten eckig (an der Grundlinie). */
function columnPath(x, y, w, h) {
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

/**
 * Säulendiagramm einer Reihe (Stunden je Monat bzw. Jahr). data: [{key, label, long, minutes}].
 * Zeichnet bei jeder Größenänderung neu (Text bleibt in Pixelgröße lesbar). Tooltip bei Hover; die Werte
 * stehen für Tastatur und Screenreader in der Tabelle darunter (open/onToggle: ob sie aufgeklappt ist).
 */
export function columnChart(data, { caption, id, open = false, onToggle }) {
  const plot = el("div", { class: "chart-plot" });
  const tip = el("div", { class: "chart-tip", role: "presentation", hidden: "" });
  const wrap = el("div", { class: "chart" }, plot, tip);
  const hours = data.map((d) => d.minutes / 60);
  const max = Math.max(0, ...hours);
  const step = niceStep(max);
  const top = Math.max(step, Math.ceil(max / step) * step);
  const peak = hours.indexOf(max);

  function showTip(i, bandX, bandW, barY) {
    const d = data[i];
    tip.replaceChildren(el("strong", { text: d.long || d.label }), el("span", { text: fmtTime(d.minutes) }));
    tip.hidden = false;
    const w = plot.clientWidth;
    const tw = tip.offsetWidth;
    tip.style.left = `${Math.max(0, Math.min(w - tw, bandX + bandW / 2 - tw / 2))}px`;
    tip.style.top = `${Math.max(0, barY - tip.offsetHeight - 8)}px`;
  }

  function draw() {
    const W = plot.clientWidth;
    if (!W) return;
    const H = 200;
    const padT = 22;
    const padB = 26;
    const axisW = 34;
    const plotW = W - axisW;
    const plotH = H - padT - padB;
    const band = plotW / data.length;
    const barW = Math.max(4, Math.min(24, band * 0.62));
    const y = (h) => padT + plotH - (h / top) * plotH;
    const root = svg("svg", { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": caption });
    // Gitter und y-Achse
    for (let v = 0; v <= top + 1e-9; v += step) {
      const yy = Math.round(y(v)) + 0.5;
      root.append(svg("line", { x1: axisW, x2: W, y1: yy, y2: yy, class: v === 0 ? "chart-base" : "chart-grid" }));
      const t = svg("text", { x: axisW - 8, y: yy + 4, "text-anchor": "end", class: "chart-tick" });
      t.textContent = num(v);
      root.append(t);
    }
    const unit = svg("text", { x: 0, y: 12, class: "chart-tick" });
    unit.textContent = "Std.";
    root.append(unit);
    // x-Beschriftung: bei engen Monaten nur der Anfangsbuchstabe; bei vielen Jahren nur jede k-te
    const short = band < 30;
    const every = Math.max(1, Math.ceil((short && !/^\d+$/.test(data[0]?.label) ? 13 : 34) / band));
    const bars = [];
    data.forEach((d, i) => {
      const bx = axisW + i * band;
      const h = hours[i];
      const by = y(h);
      const bar = h > 0 ? svg("path", { d: columnPath(bx + (band - barW) / 2, by, barW, padT + plotH - by), class: "chart-bar" }) : null;
      if (bar) { root.append(bar); bars.push(bar); }
      if (i % every === 0 || i === data.length - 1) {
        const t = svg("text", { x: bx + band / 2, y: H - 8, "text-anchor": "middle", class: "chart-tick" });
        t.textContent = short && d.label.length > 2 && !/^\d+$/.test(d.label) ? d.label[0] : d.label;
        root.append(t);
      }
      if (i === peak && max > 0) {
        const t = svg("text", { x: bx + band / 2, y: by - 7, "text-anchor": "middle", class: "chart-peak" });
        t.textContent = fmtTime(d.minutes);
        root.append(t);
      }
      const hit = svg("rect", { x: bx, y: padT, width: band, height: plotH, class: "chart-hit" });
      const on = () => { root.classList.add("hovering"); bar?.classList.add("on"); showTip(i, bx, band, Math.min(by, padT + plotH - 4)); };
      const off = () => { root.classList.remove("hovering"); bar?.classList.remove("on"); tip.hidden = true; };
      hit.addEventListener("pointerenter", on);
      hit.addEventListener("pointerleave", off);
      root.append(hit);
    });
    plot.replaceChildren(root);
  }

  let lastW = 0;
  const ro = new ResizeObserver(() => {
    if (plot.clientWidth === lastW) return;
    lastW = plot.clientWidth;
    draw();
  });
  ro.observe(plot);

  const table = el("details", { class: "chart-table", open: open ? "" : null },
    el("summary", { text: "Als Tabelle", "data-fid": `${id}-table` }),
    el("table", {},
      el("thead", {}, el("tr", {}, el("th", { text: caption.startsWith("Stunden pro Jahr") ? "Jahr" : "Monat" }), el("th", { text: "Zeit" }))),
      el("tbody", {}, ...data.map((d) => el("tr", {}, el("td", { text: d.long || d.label }), el("td", { text: fmtTime(d.minutes) }))))));
  table.addEventListener("toggle", () => onToggle?.(table.open));
  const out = el("div", { class: "chart-box" }, wrap, table);
  out.disconnect = () => ro.disconnect(); // beim Neuzeichnen der Seite aufrufen
  return out;
}

/**
 * Waagerechte Balken, nach Rang. rows: [{name, flag?, value, display, title?}]; Balkenlänge relativ zum Maximum.
 * Der Wert steht an der Balkenspitze.
 */
export function barList(rows, { label }) {
  const max = Math.max(0, ...rows.map((r) => r.value));
  return el("ul", { class: "bars", "aria-label": label }, ...rows.map((r) => {
    const share = max > 0 ? r.value / max : 0;
    return el("li", { class: "bars-row", title: r.title || null },
      el("span", { class: "bars-name" },
        r.flag ? el("span", { class: "bars-flag", "aria-hidden": "true", text: r.flag }) : null,
        el("span", { class: "bars-label", text: r.name })),
      el("span", { class: "bars-track" },
        el("span", { class: "bars-bar", style: `--p:${share.toFixed(4)}` }),
        el("span", { class: "bars-value", text: r.display })));
  }));
}

/**
 * Zeigt von rows (li-Elementen in list) nur die ersten limit, mit Knopf „Alle N … zeigen“ / „Weniger zeigen“.
 * expanded/onToggle halten den Zustand außerhalb (überlebt das Neuzeichnen); id ergibt die stabile data-fid.
 */
export function expandable(list, rows, { id, limit, noun = "", expanded = false, onToggle }) {
  if (rows.length <= limit) return list;
  const all = `Alle ${rows.length}${noun ? ` ${noun}` : ""} zeigen`;
  const more = el("button", { type: "button", class: "btn btn-quiet toplist-more", "data-fid": `${id}-more` });
  const apply = (open) => {
    rows.forEach((r, i) => { if (i >= limit) r.hidden = !open; });
    more.textContent = open ? "Weniger zeigen" : all;
    more.setAttribute("aria-expanded", String(open));
  };
  apply(expanded);
  more.addEventListener("click", () => {
    const open = more.getAttribute("aria-expanded") !== "true";
    apply(open);
    onToggle?.(open);
  });
  return el("div", {}, list, more);
}

/** Rang-Liste mit Postern (Titel, anklickbar) oder Profilbildern (Personen). */
export function topList(items, { kind, value, meta, onOpen, limit = 5, id, expanded, onToggle }) {
  const list = el("ol", { class: "toplist" });
  const rows = items.map((it, i) => {
    const isPerson = kind === "person";
    const thumb = isPerson
      ? personThumb(it)
      : posterImg(it.poster, "toplist-poster");
    const text = el("span", { class: "toplist-text" },
      el("span", { class: "toplist-title", text: isPerson ? it.name : it.title }),
      el("span", { class: "toplist-meta", text: meta(it) }));
    const inner = [el("span", { class: "toplist-rank", "aria-hidden": "true", text: String(i + 1) }), thumb, text,
      el("span", { class: "toplist-value", text: value(it) })];
    const body = !isPerson && onOpen
      ? el("button", { type: "button", class: "toplist-item", "data-fid": `${id}-${it.key}`,
        "aria-label": `${i + 1}. ${it.title}, ${value(it)} – Details`, onclick: () => onOpen(it) }, ...inner)
      : el("div", { class: "toplist-item" }, ...inner);
    return el("li", {}, body);
  });
  list.append(...rows);
  return expandable(list, rows, { id, limit, expanded, onToggle });
}

export function personThumb(p, cls = "toplist-face") {
  const url = profileUrl(p.profile_path);
  if (url) {
    const img = el("img", { class: cls, alt: "", loading: "lazy", decoding: "async", src: url });
    img.addEventListener("error", () => img.replaceWith(initials(p.name, cls)), { once: true });
    return img;
  }
  return initials(p.name, cls);
}

function initials(name, cls) {
  const t = String(name || "?").split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  return el("span", { class: `${cls} face-initials`, "aria-hidden": "true", text: t || "?" });
}
