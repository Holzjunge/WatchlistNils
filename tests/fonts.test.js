// Lokale Schrift (css/fonts.css, fonts/): keine Google-Fonts-Einbindung mehr, Schriftdateien in der App-Shell
// vorhanden und echte WOFF2-Dateien, css/fonts.css verweist nur auf vorhandene Dateien.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const ctx = { URL };
vm.runInNewContext(read("sw-core.js"), ctx);
const SHELL = ctx.WLSW.SHELL;

test("index.html: keine Google Fonts, fonts.css als erstes Stylesheet", () => {
  const html = read("index.html");
  assert.ok(!html.includes("fonts.googleapis"), "fonts.googleapis in index.html");
  assert.ok(!html.includes("fonts.gstatic"), "fonts.gstatic in index.html");
  const sheets = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)">/g)].map((m) => m[1]);
  assert.equal(sheets[0], "./css/fonts.css");
});

test("SHELL: jede Schriftdatei existiert und ist WOFF2 (Signatur wOF2)", () => {
  const fonts = SHELL.filter((p) => p.startsWith("./fonts/"));
  assert.ok(fonts.length >= 2, "latin und latin-ext");
  for (const p of fonts) {
    const file = path.join(ROOT, p);
    assert.ok(fs.existsSync(file), `fehlt: ${p}`);
    const head = fs.readFileSync(file).subarray(0, 4).toString("latin1");
    assert.equal(head, "wOF2", p);
  }
  assert.ok(SHELL.includes("./css/fonts.css"));
  assert.ok(fs.existsSync(path.join(ROOT, "fonts/OFL.txt")), "Lizenz liegt bei");
});

test("css/fonts.css: nur vorhandene Dateien, alle in der Shell, Familie wie in style.css", () => {
  const css = read("css/fonts.css");
  const urls = [...css.matchAll(/url\("([^"]+)"\)/g)].map((m) => m[1]);
  assert.ok(urls.length >= 2);
  for (const u of urls) {
    assert.ok(!/^[a-z]+:|^\/\//i.test(u), `nur relativ: ${u}`);
    const rel = path.posix.normalize(path.posix.join("css", u));
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `fehlt: ${rel}`);
    assert.ok(SHELL.includes(`./${rel}`), `nicht in SHELL: ${rel}`);
  }
  const faces = css.match(/@font-face\s*\{[^}]*\}/g) || [];
  assert.equal(faces.length, 2);
  for (const f of faces) {
    assert.match(f, /font-family: "Bricolage Grotesque";/);
    assert.match(f, /font-display: swap;/);
    assert.match(f, /font-weight: 200 800;/);
    assert.match(f, /unicode-range: U\+/);
  }
  assert.match(read("css/style.css"), /--font-display: "Bricolage Grotesque"/);
});
