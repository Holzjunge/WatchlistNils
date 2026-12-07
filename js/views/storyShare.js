// Jahresrückblick als Bild teilen (Task C3): die Eintrittskarte der Story als PNG 1080×1920 im selben Look.
// Oben ein Fächer aus Duoton-Postern der meistgeschauten Titel (Graustufen, Schatten im Plum-Tiefton, Licht in Bernstein,
// Verlauf nach unten), darunter die Karte: Bernstein-Abriss mit Jahr und Stunden, Creme-Teil mit Zahlen und Favoriten,
// ausgestanzte Halbkreise an der Perforation. Nur Statistikwerte und Titelnamen, kein Kontoname.
// Poster nur von image.tmdb.org (w342, per CORS, je ca. 4 s); scheitert das oder ist das Canvas „tainted“,
// entsteht das Bild ohne Poster. Weitergabe: navigator.share mit Datei, sonst Download.
// Reine Layout-Helfer (Umbruch, Größen, Fächer, Favoriten-Zeilen) stehen in storyShareLayout.js.
import { el, toast } from "../ui.js";
import { topPosters, tmdbImage } from "./recapScenes.js";
import { yearLabel, shareFilename, footerText, fitSize, coverCrop, fanSlots, shareRows, favLayout, FAV } from "./storyShareLayout.js";

const W = 1080;
const H = 1920;
const POSTER_MS = 4000;
const FONT_MS = 3000;
const C = {
  bg: "#15111d", floor: "#3f1936", gel: "#57234b", dark: "#301329", light: "#dca051",
  cream: "#f1ebdf", amber: "#f2b452", ink: "#2a1a05", soft: "rgba(42, 26, 5, 0.72)", line: "rgba(42, 26, 5, 0.28)",
};
const DISPLAY = '"Bricolage Grotesque", system-ui, sans-serif';
const BODY = 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const BUSY_TEXT = "Bild wird erstellt …";

// ---------- Laden ----------

async function fontsReady() {
  const fonts = document.fonts;
  const all = Promise.all([fonts?.ready, fonts?.load('800 80px "Bricolage Grotesque"'), fonts?.load(`700 40px ${BODY}`)]);
  try { await Promise.race([all, new Promise((r) => setTimeout(r, FONT_MS))]); } catch { /* ohne Bricolage: System-Schrift */ }
}

/** Poster per CORS laden (nur image.tmdb.org, w342); null bei Fehler oder nach POSTER_MS. */
function loadPoster(url) {
  return new Promise((resolve) => {
    if (!url) { resolve(null); return; }
    const img = new Image();
    let done = false;
    const end = (v) => { if (done) return; done = true; clearTimeout(timer); img.onload = img.onerror = null; resolve(v); };
    const timer = setTimeout(() => end(null), POSTER_MS);
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    img.onload = () => end(img.naturalWidth > 0 ? img : null);
    img.onerror = () => end(null);
    img.src = url;
  });
}

// ---------- Zeichnen ----------

const canvasOf = (w, h) => Object.assign(document.createElement("canvas"), { width: w, height: h });
const font = (ctx, weight, size, family) => { ctx.font = `${weight} ${size}px ${family}`; };
const tight = (ctx, px) => { if ("letterSpacing" in ctx) ctx.letterSpacing = `${px}px`; };

/** Duoton ohne Pixelzugriff: Graustufen (saturation), Schatten anheben (screen), Licht begrenzen (multiply). */
function duotone(img, w, h) {
  const c = canvasOf(w, h);
  const x = c.getContext("2d");
  const { sx, sy, sw, sh } = coverCrop(img.naturalWidth, img.naturalHeight, w, h);
  x.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
  for (const [op, color] of [["saturation", "#808080"], ["screen", C.dark], ["multiply", C.light]]) {
    x.globalCompositeOperation = op;
    x.fillStyle = color;
    x.fillRect(0, 0, w, h);
  }
  return c;
}

/** Umriss der Karte mit ausgestanzten Halbkreisen links und rechts auf Höhe cut. */
function ticketPath(ctx, x, y, w, h, r, cut, cr) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.lineTo(x + w, cut - cr);
  ctx.arc(x + w, cut, cr, -Math.PI / 2, Math.PI / 2, true);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.lineTo(x, cut + cr);
  ctx.arc(x, cut, cr, Math.PI / 2, -Math.PI / 2, true);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawBackground(ctx, hasPosters) {
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W / 2, hasPosters ? 420 : 760, 0, W / 2, hasPosters ? 420 : 760, 1100);
  glow.addColorStop(0, C.floor);
  glow.addColorStop(1, "rgba(63, 25, 54, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
}

function drawPosters(ctx, imgs) {
  for (const slot of fanSlots(imgs.length)) {
    const img = imgs[slot.i];
    ctx.save();
    ctx.translate(slot.cx, slot.cy);
    ctx.rotate((slot.rot * Math.PI) / 180);
    ctx.shadowColor = "rgba(0, 0, 0, 0.55)";
    ctx.shadowBlur = 50;
    ctx.shadowOffsetY = 24;
    ticketPath(ctx, -slot.w / 2, -slot.h / 2, slot.w, slot.h, 14, 0, 0); // ohne Ausstanzung: abgerundetes Rechteck
    ctx.fillStyle = C.dark;
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.clip();
    try { ctx.drawImage(duotone(img, slot.w, slot.h), -slot.w / 2, -slot.h / 2); } catch { /* Bild kaputt: Gel-Fläche bleibt */ }
    ctx.restore();
  }
  const fade = ctx.createLinearGradient(0, 420, 0, H);
  fade.addColorStop(0, "rgba(21, 17, 29, 0)");
  fade.addColorStop((780 - 420) / (H - 420), C.bg);
  fade.addColorStop(1, C.bg);
  ctx.fillStyle = fade;
  ctx.fillRect(0, 420, W, H - 420);
}

/** Zeichnet das ganze Bild auf ein neues Canvas (imgs: geladene Poster, evtl. leer). */
export function drawShare({ s, year }, imgs = []) {
  const canvas = canvasOf(W, H);
  const ctx = canvas.getContext("2d");
  const rows = shareRows(s);
  drawBackground(ctx, imgs.length > 0);
  if (imgs.length) drawPosters(ctx, imgs);

  const X = 96, TW = W - 2 * X, PAD = 64, IW = TW - 2 * PAD;
  const measureWith = (spec) => (t) => { ctx.font = spec; return ctx.measureText(t).width; };
  // Favoriten vorab setzen (Höhe der Karte hängt davon ab): bis zu 5 Werte in 4 Zeilen, Schrift und Umbruch passen sich
  // an, damit die Karte mit Postern nicht über MIN_Y hinaus nach oben wächst (der Fächer bleibt sichtbar).
  const STUB = 520, COUNTS = 214, MIN_Y = imgs.length ? 380 : 90;
  const fav = favLayout(rows.favs, (sz) => measureWith(`700 ${sz}px ${BODY}`), IW, H - 150 - MIN_Y - STUB - COUNTS - 70);
  const TH = STUB + COUNTS + (fav.rows.length ? 36 + fav.height : 0) + 34;
  const Y = imgs.length ? Math.min(680, H - 150 - TH) : Math.round((H - 60 - TH) / 2);
  const cut = Y + STUB;

  // Karte: Schatten, Bernstein-Abriss, Creme-Teil
  ctx.save();
  ticketPath(ctx, X, Y, TW, TH, 28, cut, 38);
  ctx.shadowColor = "rgba(0, 0, 0, 0.5)";
  ctx.shadowBlur = 70;
  ctx.shadowOffsetY = 30;
  ctx.fillStyle = C.cream;
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.clip();
  ctx.fillStyle = C.amber;
  ctx.fillRect(X, Y, TW, STUB);
  ctx.restore();
  // Perforation
  ctx.save();
  ctx.setLineDash([16, 14]);
  ctx.lineWidth = 4;
  ctx.strokeStyle = C.line;
  ctx.beginPath();
  ctx.moveTo(X + 58, cut);
  ctx.lineTo(X + TW - 58, cut);
  ctx.stroke();
  ctx.restore();

  const L = X + PAD;
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  // Abriss: Kicker, Jahr, Stunden
  ctx.fillStyle = C.soft;
  font(ctx, 600, 38, BODY);
  tight(ctx, 0);
  ctx.fillText("Eintrittskarte · Mein Rückblick", L, Y + 96);
  ctx.fillStyle = C.ink;
  const yl = yearLabel(year);
  tight(ctx, -8);
  const ys = fitSize((sz) => measureWith(`800 ${sz}px ${DISPLAY}`)(yl), IW, 220, 90);
  font(ctx, 800, ys, DISPLAY);
  ctx.fillText(yl, L - 6, Y + 126 + ys * 0.74);
  const unit = `${rows.time.unit} geschaut`;
  font(ctx, 700, 50, BODY);
  tight(ctx, 0);
  const uw = ctx.measureText(unit).width;
  tight(ctx, -6);
  const hs = fitSize((sz) => measureWith(`800 ${sz}px ${DISPLAY}`)(rows.time.value), IW - uw - 24, 150, 70);
  font(ctx, 800, hs, DISPLAY);
  const nw = ctx.measureText(rows.time.value).width;
  ctx.fillText(rows.time.value, L - 4, cut - 58);
  tight(ctx, 0);
  font(ctx, 700, 50, BODY);
  ctx.fillText(unit, L + nw + 20, cut - 58);

  // Zahlenblock: Filme · Serien · Folgen
  const colW = IW / 3;
  rows.counts.forEach((c, k) => {
    const cx = L + k * colW;
    ctx.fillStyle = C.ink;
    tight(ctx, -5);
    const cs = fitSize((sz) => measureWith(`800 ${sz}px ${DISPLAY}`)(c.n), colW - 20, 104, 56);
    font(ctx, 800, cs, DISPLAY);
    ctx.fillText(c.n, cx, cut + 138);
    tight(ctx, 0);
    ctx.fillStyle = C.soft;
    font(ctx, 600, 36, BODY);
    ctx.fillText(c.word, cx, cut + 186);
  });

  // Favoriten
  let y = cut + COUNTS;
  if (fav.rows.length) {
    ctx.fillStyle = C.line;
    ctx.fillRect(L, y, IW, 3);
    y += 36;
  }
  for (const row of fav.rows) {
    for (const c of row.cells) {
      ctx.fillStyle = C.soft;
      font(ctx, 600, 32, BODY);
      ctx.fillText(c.label, L + c.x, y + 34);
      ctx.fillStyle = C.ink;
      font(ctx, 700, fav.size, BODY);
      c.lines.forEach((line, k) => ctx.fillText(line, L + c.x, y + FAV.label + Math.round(fav.size * 0.67) + k * fav.lineH));
    }
    y += row.h;
  }

  // Fußzeile
  ctx.textAlign = "center";
  ctx.fillStyle = "rgba(241, 235, 223, 0.62)";
  font(ctx, 600, 34, BODY);
  ctx.fillText(footerText(year), W / 2, H - 64);
  return canvas;
}

function toBlob(canvas) {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Leeres Bild"))), "image/png");
    } catch (e) { reject(e); }
  });
}

/** Erstellt das PNG (Blob). Mit Postern, sofern sie laden und das Canvas nicht „tainted“ ist, sonst ohne. */
export async function makeShareImage(data) {
  await fontsReady();
  const urls = topPosters(data.s, 5).map((u) => tmdbImage(u, "w342"));
  const imgs = (await Promise.all(urls.map(loadPoster))).filter(Boolean);
  try {
    return await toBlob(drawShare(data, imgs));
  } catch (e) {
    if (!imgs.length || e?.name !== "SecurityError") throw e;
    return toBlob(drawShare(data, []));
  }
}

// ---------- Weitergabe ----------

/** Hinweis; in der offenen Story (modaler Dialog) im Dialog selbst, sonst läge er unsichtbar dahinter. */
function notify(button, message, kind = "info") {
  const h = toast(message, kind);
  const dlg = button?.isConnected ? button.closest("dialog[open]") : null;
  if (!dlg) return;
  let box = dlg.querySelector(":scope > .story-toasts");
  if (!box) { box = el("div", { class: "toasts story-toasts" }); dlg.append(box); }
  box.append(h.el);
}

function download(blob, name, host) {
  const url = URL.createObjectURL(blob);
  const a = el("a", { href: url, download: name, hidden: "" });
  (host || document.body).append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

function setBusy(button, busy, label) {
  if (!button) return;
  const hadFocus = document.activeElement === button;
  button.disabled = busy;
  button.textContent = busy ? BUSY_TEXT : label;
  if (busy) button.setAttribute("aria-busy", "true"); else button.removeAttribute("aria-busy");
  if (!busy && button.isConnected && (hadFocus || document.activeElement === document.body || !document.activeElement)) button.focus({ preventScroll: true });
}

let running = false;

/**
 * „Als Bild teilen“: Bild erstellen, dann teilen (navigator.share mit Datei) oder herunterladen.
 * opts: { button: der Teilen-Button (Busy-Zustand), onBusy(busy): z. B. Story pausieren }.
 */
export async function shareStory(data, { button = null, onBusy = null } = {}) {
  if (running) return;
  running = true;
  const label = button?.textContent || "Als Bild teilen";
  setBusy(button, true);
  onBusy?.(true);
  try {
    const blob = await makeShareImage(data);
    const name = shareFilename(data.year);
    const file = new File([blob], name, { type: "image/png" });
    let shared = false;
    if (typeof navigator.share === "function" && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: "Mein Watchlist-Rückblick" });
        shared = true;
      } catch (e) {
        if (e?.name === "AbortError") return; // abgebrochen: kein Fehler
        if (e?.name !== "NotAllowedError") throw e; // z. B. Nutzer-Geste abgelaufen: dann herunterladen
      }
    }
    if (!shared) download(blob, name, button?.isConnected ? button.closest("dialog") : null);
    notify(button, shared ? "Bild geteilt" : "Bild gespeichert");
  } catch (e) {
    console.error("Rückblick-Bild:", e);
    notify(button, "Das Bild konnte nicht erstellt werden.", "error");
  } finally {
    running = false;
    setBusy(button, false, label);
    onBusy?.(false);
  }
}
