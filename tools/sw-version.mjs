// Setzt VERSION in sw-core.js auf einen Inhalts-Hash der App-Shell (SHELL-Dateien + sw.js + sw-core.js ohne die
// VERSION-Zeile). Start: node tools/sw-version.mjs – nach jeder Änderung an js/, css/, img/, index.html, Manifest
// oder SW. tests/sw.test.js prüft, dass der Hash stimmt; nur ein neuer Hash bringt die neue Version zu den Nutzern.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const VERSION_LINE = /const VERSION = "[^"]*";/;

/** sha256 (12 Hex-Zeichen) über alle Shell-Dateien, sw.js und sw-core.js (VERSION-Zeile neutralisiert). */
export function computeVersion(root = DEFAULT_ROOT) {
  const core = fs.readFileSync(path.join(root, "sw-core.js"), "utf8");
  const ctx = { URL };
  vm.runInNewContext(core, ctx);
  const h = crypto.createHash("sha256");
  const add = (name, buf) => { h.update(name); h.update("\0"); h.update(buf); h.update("\0"); };
  add("sw-core.js", core.replace(VERSION_LINE, 'const VERSION = "";'));
  add("sw.js", fs.readFileSync(path.join(root, "sw.js")));
  for (const p of ctx.WLSW.SHELL) add(p, fs.readFileSync(path.join(root, p)));
  return h.digest("hex").slice(0, 12);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const file = path.join(DEFAULT_ROOT, "sw-core.js");
  const src = fs.readFileSync(file, "utf8");
  if (!VERSION_LINE.test(src)) throw new Error("VERSION-Zeile in sw-core.js nicht gefunden");
  const v = computeVersion();
  fs.writeFileSync(file, src.replace(VERSION_LINE, `const VERSION = "${v}";`));
  console.log(`sw-core.js: VERSION = "${v}"`);
}
