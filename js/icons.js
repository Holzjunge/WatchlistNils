// Eigene Linien-Icons: 24er-Raster, Strichstärke 1,75, runde Enden, Farbe currentColor. Gebaut per createElementNS
// (kein innerHTML), immer aria-hidden – die Beschriftung trägt der Button (Text oder aria-label).
const NS = "http://www.w3.org/2000/svg";

// Je Icon eine Liste von Formen: [tag, Attribute]. fill: true = gefüllt statt Linie (Punkte, Play).
const SHAPES = {
  dice: [["rect", { x: 3.5, y: 3.5, width: 17, height: 17, rx: 4 }],
    ["circle", { cx: 8.5, cy: 8.5, r: 1.3, fill: true }], ["circle", { cx: 15.5, cy: 15.5, r: 1.3, fill: true }],
    ["circle", { cx: 12, cy: 12, r: 1.3, fill: true }], ["circle", { cx: 15.5, cy: 8.5, r: 1.3, fill: true }],
    ["circle", { cx: 8.5, cy: 15.5, r: 1.3, fill: true }]],
  sort: [["path", { d: "M7 4.5v15M3.5 8 7 4.5 10.5 8M17 19.5v-15M13.5 16l3.5 3.5 3.5-3.5" }]],
  more: [["circle", { cx: 5.5, cy: 12, r: 1.6, fill: true }], ["circle", { cx: 12, cy: 12, r: 1.6, fill: true }],
    ["circle", { cx: 18.5, cy: 12, r: 1.6, fill: true }]],
  trash: [["path", { d: "M4 7h16M9.5 7V4.5h5V7M6.5 7l.8 12.2A2 2 0 0 0 9.3 21h5.4a2 2 0 0 0 2-1.8L17.5 7M10 11v6M14 11v6" }]],
  share: [["path", { d: "M12 3.5v11M8 7.5l4-4 4 4M5.5 12v6.5a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V12" }]],
  plus: [["path", { d: "M12 5v14M5 12h14" }]],
  minus: [["path", { d: "M5 12h14" }]],
  check: [["path", { d: "M5 12.5l4.5 4.5L19 7.5" }]],
  close: [["path", { d: "M6.5 6.5l11 11M17.5 6.5l-11 11" }]],
  "chevron-down": [["path", { d: "M6 9.5l6 6 6-6" }]],
  "chevron-right": [["path", { d: "M9.5 6l6 6-6 6" }]],
  "chevron-left": [["path", { d: "M14.5 6l-6 6 6 6" }]],
  user: [["circle", { cx: 12, cy: 8.5, r: 4 }], ["path", { d: "M4.5 20.5a7.5 7.5 0 0 1 15 0" }]],
  undo: [["path", { d: "M8.5 14 4 9.5 8.5 5M4 9.5h10.25a5.25 5.25 0 0 1 0 10.5H10.5" }]],
  refresh: [["path", { d: "M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4.5v4.5H15" }]],
  play: [["path", { d: "M8 5.6v12.8a1 1 0 0 0 1.5.86l10.2-6.4a1 1 0 0 0 0-1.72L9.5 4.74A1 1 0 0 0 8 5.6z", fill: true }]],
  download: [["path", { d: "M12 4v11M7.5 10.5 12 15l4.5-4.5M5 20h14" }]],
  // Reiter der unteren Leiste (v12.1): Lesezeichen, Auge, Funkeln, zwei Personen
  list: [["path", { d: "M7.5 3.5h9a1.5 1.5 0 0 1 1.5 1.5v15.5l-6-4.25-6 4.25V5a1.5 1.5 0 0 1 1.5-1.5z" }]],
  "eye-off": [["path", { d: "M10.6 5.6A9.6 9.6 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-3.1 3.9M6.6 6.6C3.9 8.4 2.5 12 2.5 12S6 18.5 12 18.5a9.2 9.2 0 0 0 4.4-1.1M9.9 9.9a3 3 0 0 0 4.2 4.2M3.5 3.5l17 17" }]],
  eye: [["path", { d: "M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" }], ["circle", { cx: 12, cy: 12, r: 3 }]],
  sparkle: [["path", { d: "M11 5c.8 4.2 3 6.4 7.5 7.5-4.5 1.1-6.7 3.3-7.5 7.5-.8-4.2-3-6.4-7.5-7.5C8 11.4 10.2 9.2 11 5zM18.5 2.75v4M16.5 4.75h4" }]],
  users: [["circle", { cx: 9, cy: 8.25, r: 3.5 }], ["path", { d: "M2.75 19.75a6.25 6.25 0 0 1 12.5 0M15.75 4.9a3.5 3.5 0 0 1 0 6.7M17.75 13.9a6.25 6.25 0 0 1 3.5 5.85" }]],
  // Geräte der Nutzer-Übersicht (v15): Handy, Laptop
  phone: [["rect", { x: 6.75, y: 2.75, width: 10.5, height: 18.5, rx: 2.5 }], ["path", { d: "M10.75 18h2.5" }]],
  laptop: [["rect", { x: 4.75, y: 5, width: 14.5, height: 10.5, rx: 1.5 }], ["path", { d: "M2.5 19h19" }]],
};

export const ICON_NAMES = Object.keys(SHAPES);

/** Inline-SVG für name (unbekannt → leeres SVG); cls: zusätzliche Klasse. */
export function icon(name, cls = "") {
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  svg.setAttribute("class", `icon icon-${name}${cls ? ` ${cls}` : ""}`);
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.75");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  for (const [tag, attrs] of SHAPES[name] || []) {
    const node = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === "fill") { node.setAttribute("fill", "currentColor"); node.setAttribute("stroke", "none"); } else node.setAttribute(k, String(v));
    }
    svg.append(node);
  }
  return svg;
}

/**
 * Statisches HTML: Elemente mit data-icon="name" bekommen das Icon vorn (data-icon-end: hinten). Mehrfach-Aufruf
 * schadet nicht (vorhandenes Icon bleibt).
 */
export function applyIcons(root = document) {
  for (const node of root.querySelectorAll("[data-icon]")) {
    if (node.querySelector(":scope > svg.icon")) continue;
    const svg = icon(node.dataset.icon);
    if (node.hasAttribute("data-icon-end")) node.append(svg);
    else node.prepend(svg);
  }
}
