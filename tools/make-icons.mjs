// Erzeugt die App-Icons (PNG) aus der SVG-Vorlage. Start: node tools/make-icons.mjs
// Nutzt das global installierte Playwright/Chromium wie die e2e-Tests (keine npm-Abhängigkeit).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { execSync } from "node:child_process";

const require = createRequire(import.meta.url);
function loadPlaywright() {
  try { return require("playwright"); } catch { /* weiter */ }
  return require(path.join(execSync("npm root -g").toString().trim(), "playwright"));
}
const { chromium } = loadPlaywright();
const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "img", "icons");

// Lesezeichen in Bernstein mit ausgestanztem Play-Dreieck auf dunklem Grund (Farben aus css/style.css).
// round: abgerundete Kachel mit transparenten Ecken („any“); sonst vollflächig (maskable, Apple).
// scale: Motiv verkleinern (maskable: innerhalb des sicheren Kreises von 40 %).
function svg({ round = true, scale = 1 } = {}) {
  const t = `translate(256 256) scale(${scale}) translate(-256 -256)`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <radialGradient id="glow" cx="50%" cy="0%" r="85%">
      <stop offset="0" stop-color="#f2b452" stop-opacity="0.28"/>
      <stop offset="1" stop-color="#f2b452" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="512" height="512" rx="${round ? 112 : 0}" fill="#15111d"/>
  <rect width="512" height="512" rx="${round ? 112 : 0}" fill="url(#glow)"/>
  <g transform="${t}">
    <path d="M180 104h152a28 28 0 0 1 28 28v280l-104-66-104 66V132a28 28 0 0 1 28-28z" fill="#f2b452"/>
    <path d="M232 168l72 44-72 44z" fill="#15111d" stroke="#15111d" stroke-width="14" stroke-linejoin="round"/>
  </g>
</svg>
`;
}

const targets = [
  { file: "icon-192.png", size: 192, opts: { round: true } },
  { file: "icon-512.png", size: 512, opts: { round: true } },
  { file: "icon-maskable-512.png", size: 512, opts: { round: false, scale: 0.82 } },
  { file: "icon-180.png", size: 180, opts: { round: false, scale: 0.9 } }, // Apple rundet selbst, keine Transparenz
];

fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, "icon.svg"), svg({ round: true }));
const browser = await chromium.launch();
try {
  for (const { file, size, opts } of targets) {
    const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
    const markup = svg(opts).replace("<svg ", `<svg width="${size}" height="${size}" `);
    await page.setContent(`<!doctype html><html><body style="margin:0;background:transparent">${markup}</body></html>`);
    await page.screenshot({ path: path.join(OUT, file), omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
    await page.close();
    console.log(`img/icons/${file} (${size}×${size})`);
  }
} finally {
  await browser.close();
}
