// End-to-End-Checks fürs Layout (v12.1): gleicher Innenabstand der Gel-Kacheln (unten so viel Luft wie links) und
// die untere Tab-Leiste auf dem Handy (Icon über dem Wort, aktiv ohne Pille, im Viewport, kein seitliches Scrollen).
// Wird von den Teil-Tests aufgerufen, die die jeweilige Seite ohnehin offen haben.

/**
 * Abstände in der Kachel tile: links = kleinster linker Rand, unten = Abstand des tiefsten Inhalts zum Kachelrand.
 * items: Selektor der Inhalte innerhalb der Kachel (nur sichtbare zählen).
 */
export function tileGaps(page, tile, items) {
  return page.evaluate(({ tile, items }) => {
    const t = document.querySelector(tile);
    if (!t) return null;
    const r = t.getBoundingClientRect();
    const els = [...t.querySelectorAll(items)].map((e) => e.getBoundingClientRect()).filter((b) => b.width > 0 && b.height > 0);
    if (!els.length) return null;
    return { left: Math.round(Math.min(...els.map((b) => b.left)) - r.left), bottom: Math.round(r.bottom - Math.max(...els.map((b) => b.bottom))) };
  }, { tile, items });
}

/** Check: unten mindestens min px und etwa so viel wie links (±4 px). */
export async function checkTilePad({ page, check, label, tile, items, min = 20 }) {
  const g = await tileGaps(page, tile, items);
  check(`${label}: unten so viel Luft wie links (≥ ${min} px, ±4 px)`, !!g && g.bottom >= min && Math.abs(g.bottom - g.left) <= 4, JSON.stringify(g));
}

/** Untere Leiste auf dem Handy: SVG je Reiter, aktiv ohne Rahmen/Fläche, Ziele ≥ 44 px, im Viewport bei 360 px. */
export async function checkTabBar({ page, check }) {
  const size = page.viewportSize();
  const read = () => page.evaluate(() => {
    const bar = document.getElementById("tabs").getBoundingClientRect();
    const tabs = [...document.querySelectorAll("#tabs [data-view]")].map((b) => {
      const cs = getComputedStyle(b);
      const r = b.getBoundingClientRect();
      const svg = b.querySelector("svg.icon");
      return {
        view: b.dataset.view, current: b.getAttribute("aria-current") === "page", svg: !!svg && svg.getBoundingClientRect().width >= 20,
        name: b.getAttribute("aria-label") || b.textContent.trim(), word: [...b.querySelectorAll(".tab-word span")].filter((s) => s.offsetWidth > 0).map((s) => s.textContent).join(""),
        border: ["Top", "Right", "Bottom", "Left"].some((s) => parseFloat(cs[`border${s}Width`]) > 0 && cs[`border${s}Color`] !== "rgba(0, 0, 0, 0)"),
        bg: cs.backgroundColor !== "rgba(0, 0, 0, 0)" || cs.backgroundImage !== "none",
        color: cs.color, w: r.width, h: r.height, left: r.left, right: r.right,
      };
    });
    return { tabs, bar: { top: bar.top, bottom: bar.bottom, left: bar.left, right: bar.right }, vw: window.innerWidth, vh: window.innerHeight, scrollW: document.documentElement.scrollWidth, accent: getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() };
  });
  await page.setViewportSize({ width: 390, height: 844 });
  let s = await read();
  check("Leiste: jeder Reiter hat ein Icon (SVG)", s.tabs.length === 4 && s.tabs.every((t) => t.svg), JSON.stringify(s.tabs.map((t) => t.view + ":" + t.svg)));
  const active = s.tabs.find((t) => t.current);
  check("Leiste: aktiver Reiter ohne Rahmen und ohne Fläche, Farbe Bernstein", !!active && !active.border && !active.bg && active.color === "rgb(242, 180, 82)", JSON.stringify(active));
  check("Leiste: kein Reiter hat Rahmen oder Fläche", s.tabs.every((t) => !t.border && !t.bg));
  check("Leiste: „Liste“ als Wort, voller Name „Meine Liste“", s.tabs[0].word === "Liste" && s.tabs[0].name === "Meine Liste"
    && s.tabs.slice(1).map((t) => t.word).join("|") === "Gesehen|Vorschläge|Freunde", JSON.stringify(s.tabs.map((t) => [t.word, t.name])));
  check("Leiste: Touch-Ziele mindestens 44 px", s.tabs.every((t) => t.w >= 44 && t.h >= 44), JSON.stringify(s.tabs.map((t) => [t.w, t.h])));
  await page.setViewportSize({ width: 360, height: 740 });
  s = await read();
  check("Leiste bei 360 px im Viewport, unten bündig, Reiter mit Abstand zu den Ecken", s.bar.left >= 0 && s.bar.right <= s.vw && Math.abs(s.bar.bottom - s.vh) <= 1
    && s.tabs[0].left >= 12 && s.tabs.at(-1).right <= s.vw - 12, JSON.stringify({ bar: s.bar, vw: s.vw, first: s.tabs[0].left, last: s.tabs.at(-1).right }));
  check("Leiste bei 360 px: kein horizontales Scrollen", s.scrollW <= s.vw, `${s.scrollW} > ${s.vw}`);
  await page.setViewportSize({ width: 1280, height: 800 });
  s = await read();
  check("Desktop: Reiter oben als Text (Icon aus), aktiv ohne Pille", s.tabs.every((t) => !t.svg && !t.border && !t.bg) && s.tabs[0].word === "Meine Liste",
    JSON.stringify(s.tabs.map((t) => [t.word, t.svg, t.bg])));
  check("Desktop: kurzer Strich unter dem aktiven Reiter", await page.evaluate(() => {
    const a = document.querySelector('#tabs [aria-current="page"]');
    const cs = getComputedStyle(a, "::after");
    return cs.content !== "none" && parseFloat(cs.width) <= 24 && parseFloat(cs.height) >= 2;
  }));
  await page.setViewportSize(size);
}
