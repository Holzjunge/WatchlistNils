// Jahresrückblick als Story im Vollbild („Die Vorstellung“): Vorfilm-Countdown 3-2-1, dann die Szenen aus
// recapScenes.js (size "story") in STORY_ORDER, zuletzt die Eintrittskarte. Modaler <dialog>, randlos auf 100dvh,
// ab 700 px eine zentrierte 9:16-Bühne. Segment-Balken füllen sich per CSS-Animation (6 s); ihr animationend
// schaltet weiter, Pause = animation-play-state. Bedienung: rechtes/mittleres Drittel weiter, linkes Drittel zurück,
// gedrückt halten pausiert, nach unten wischen schließt; Tasten ← → Leertaste Esc. Bei prefers-reduced-motion:
// kein Countdown, kein Hochzählen, kein Auto-Weiter, kein Überblenden. Die Story arbeitet auf einem Schnappschuss
// der Daten (Neuzeichnen der Seite ändert sie nicht). Fremde Texte nur über textContent.
import { el } from "../ui.js";
import { num } from "./insightsCharts.js";
import { ALL_SCENES, STORY_ORDER, SAY } from "./recapScenes.js";
import { shareStory } from "./storyShare.js";

const SCENE_MS = 6000;
const LEADER_MS = 1500; // muss zur CSS-Animation .story-leader passen
const COUNT_MS = 1200;
const FADE_MS = 320;
const HOLD_MS = 250;
const SWIPE_PX = 80;
const TAP_PX = 12;

const reduceMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
/** Nur für Tests: window.__storyTiming = { scene, leader } (ms) verkürzt die Zeiten; ohne das gelten die Standardwerte. */
const timing = () => ({ scene: SCENE_MS, leader: LEADER_MS, ...(window.__storyTiming || {}) });

const SVG = "http://www.w3.org/2000/svg";
const PATHS = {
  pause: "M7 5h3.6v14H7zM13.4 5H17v14h-3.6z",
  play: "M8 5.6v12.8a1 1 0 0 0 1.5.86l10.2-6.4a1 1 0 0 0 0-1.72L9.5 4.74A1 1 0 0 0 8 5.6z",
  close: "M6.4 5 12 10.6 17.6 5 19 6.4 13.4 12l5.6 5.6-1.4 1.4-5.6-5.6L6.4 19 5 17.6 10.6 12 5 6.4z",
  prev: "M15.4 5.4 14 4l-8 8 8 8 1.4-1.4L8.8 12z",
  next: "M8.6 5.4 10 4l8 8-8 8-1.4-1.4 6.6-6.6z",
};
function icon(name) {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", "story-icon");
  const path = document.createElementNS(SVG, "path");
  path.setAttribute("d", PATHS[name]);
  svg.append(path);
  return svg;
}

let active = null; // offene Story: { close }

/** Schließt eine offene Story (z. B. beim Abmelden). */
export function closeStory() {
  active?.close();
}

/** „Rückblick ansehen“ der Start-Kachel (Ereignis recap:play aus insightsCards.js) öffnet die Story. */
export function bindStory() {
  document.addEventListener("recap:play", (e) => {
    e.preventDefault();
    openStory(e.detail.data, e.detail.trigger);
  });
  // Zurück-Geste (iOS: vom Rand wischen) oder anderer Hash: Story schließen
  window.addEventListener("popstate", closeStory);
  window.addEventListener("hashchange", closeStory);
}

/**
 * Öffnet die Story für data = { s, year, busy } (Schnappschuss). trigger bekommt beim Schließen den Fokus zurück
 * (fehlt er inzwischen, weil die Seite neu gezeichnet wurde: der neue „Rückblick ansehen“-Button).
 */
export function openStory(data, trigger = null) {
  if (active) return;
  // Teilen-Button der Eintrittskarte („Als Bild teilen“, storyShare.js); während das Bild entsteht, pausiert die Story.
  const opts = { size: "story", onShare: (e) => shareStory(data, { button: e.currentTarget, onBusy: (b) => { sharing = b; sync(); } }) };
  const items = STORY_ORDER.map((name) => ({ name, node: ALL_SCENES[name](data, opts) })).filter((it) => it.node);
  if (!items.length) return;
  const n = items.length;
  const t = timing();
  const still = reduceMotion();
  let idx = -1;
  let paused = false; // vom Nutzer (Button, Leertaste)
  let holding = false; // gedrückt halten
  let leader = false; // Vorfilm läuft
  let sharing = false; // Bild wird erstellt/geteilt
  let press = null;
  const timers = new Set();
  const later = (fn, ms) => { const id = setTimeout(() => { timers.delete(id); fn(); }, ms); timers.add(id); return id; };

  const live = el("p", { class: "visually-hidden", role: "status", "aria-live": "polite" });
  const bars = el("div", { class: "story-bars", "aria-hidden": "true" }, ...items.map(() => el("span", { class: "story-bar" }, el("i"))));
  const pauseBtn = el("button", { type: "button", class: "story-btn story-pause", "data-fid": "story-pause" });
  const closeBtn = el("button", { type: "button", class: "story-btn story-close", "aria-label": "Schließen", "data-fid": "story-close" }, icon("close"));
  const prevBtn = el("button", { type: "button", class: "story-nav story-prev", "aria-label": "Zurück", "data-fid": "story-prev" }, icon("prev"));
  const nextBtn = el("button", { type: "button", class: "story-nav story-next", "aria-label": "Weiter", "data-fid": "story-next" }, icon("next"));
  const scenes = el("div", { class: "story-scenes" }, ...items.map((it) => { it.node.hidden = true; return it.node; }));
  const stage = el("div", { class: "story-stage" }, scenes,
    el("div", { class: "story-head" }, bars, pauseBtn, closeBtn), prevBtn, nextBtn, live);
  const dlg = el("dialog", { class: "story", "aria-label": "Jahresrückblick", tabindex: "-1" }, stage);
  dlg.style.setProperty("--story-ms", `${t.scene}ms`);
  if (still) dlg.classList.add("is-still");

  // ---------- Zustand ----------
  function sync() {
    const stop = paused || holding || leader || sharing || document.hidden;
    dlg.classList.toggle("is-paused", stop);
    dlg.classList.toggle("is-holding", holding);
    pauseBtn.setAttribute("aria-label", paused ? "Fortsetzen" : "Pausieren");
    pauseBtn.replaceChildren(icon(paused ? "play" : "pause"));
    if (!stop && items[idx]?.name === "hours") countUp(items[idx].node); // erst zählen, wenn es auch zu sehen ist
  }
  const togglePause = () => { paused = !paused; sync(); };
  const announce = (i) => { live.textContent = `Szene ${i + 1} von ${n}: ${SAY[items[i].name](data)}`; };
  /** Bilder dieser Szene jetzt laden (die Szenen-Bilder sind lazy, versteckte Szenen laden sonst nichts). */
  const load = (i) => items[i]?.node.querySelectorAll("img").forEach((img) => { img.loading = "eager"; });

  function show(i) {
    if (i < 0 || i >= n) return;
    const prev = items[idx]?.node;
    const node = items[i].node;
    idx = i;
    [...bars.children].forEach((bar, k) => {
      bar.classList.toggle("done", k < i);
      bar.classList.toggle("now", k === i);
      if (k === i) bar.replaceChildren(el("i")); // Füll-Animation neu starten
    });
    for (const it of items) if (it.node !== node && it.node !== prev) it.node.hidden = true;
    for (const it of items) it.node.classList.remove("is-current", "is-entering");
    node.hidden = false;
    node.classList.add("is-current");
    dlg.classList.toggle("is-light", node.classList.contains("gel-amber")); // Kopfzeile in dunkler Tinte
    if (prev && prev !== node) {
      if (still) prev.hidden = true;
      else {
        node.classList.add("is-entering"); // schlichtes Überblenden über der vorigen Szene
        later(() => { if (items[idx].node !== prev) prev.hidden = true; node.classList.remove("is-entering"); }, FADE_MS);
      }
    }
    load(i); load(i + 1); load(i + 2);
    nextBtn.setAttribute("aria-disabled", String(i === n - 1));
    if (!leader) announce(i);
    sync();
  }
  function next() {
    if (leader) { endLeader(); return; } // erst den Vorspann zeigen, nicht überspringen
    if (idx < n - 1) show(idx + 1);
  }
  function prev() {
    if (leader) endLeader();
    show(Math.max(0, idx - 1)); // auf der ersten Szene: Szene neu starten
  }

  /** Die Stundenzahl zählt einmal hoch (rAF, ca. 1,2 s); bei reduced-motion steht sie sofort. */
  function countUp(node) {
    const fig = node.querySelector("[data-count]");
    if (!fig || fig.dataset.counted || still) return;
    fig.dataset.counted = "1";
    const target = Number(fig.dataset.count);
    const final = fig.textContent;
    if (!(target > 1)) return;
    const t0 = performance.now();
    const step = (now) => {
      if (active?.dlg !== dlg) return;
      const k = Math.min(1, (now - t0) / COUNT_MS);
      fig.textContent = k < 1 ? num(target * (1 - (1 - k) ** 3)) : final;
      if (k < 1) requestAnimationFrame(step);
    };
    fig.textContent = num(0);
    requestAnimationFrame(step);
  }

  // ---------- Vorfilm: Countdown-Kreis 3-2-1 (nur CSS), danach „Dein Jahr …“ ----------
  let leaderEl = null;
  function startLeader() {
    leader = true;
    leaderEl = el("div", { class: "story-leader", "aria-hidden": "true" },
      el("div", { class: "leader-dial" }, ...["3", "2", "1"].map((d) => el("span", { class: "leader-num", text: d }))));
    leaderEl.addEventListener("pointerup", endLeader); // Tippen beendet den Countdown
    stage.append(leaderEl);
    later(endLeader, t.leader);
  }
  function endLeader() {
    if (!leader) return;
    leader = false;
    leaderEl?.remove();
    leaderEl = null;
    announce(idx);
    sync();
  }

  // ---------- Bedienung ----------
  bars.addEventListener("animationend", (e) => {
    if (e.target.parentElement?.classList.contains("now") && idx < n - 1) show(idx + 1); // letzte Szene: bleibt stehen
  });
  pauseBtn.addEventListener("click", togglePause);
  closeBtn.addEventListener("click", () => close());
  prevBtn.addEventListener("click", prev);
  nextBtn.addEventListener("click", next);

  const endPress = () => { if (press) clearTimeout(press.timer); press = null; stage.style.transform = ""; };
  scenes.addEventListener("pointerdown", (e) => {
    if (e.button > 0 || e.target.closest("button, a")) return;
    endPress();
    press = { x: e.clientX, y: e.clientY, dx: 0, dy: 0, held: false, idx };
    press.timer = setTimeout(() => { if (press) { press.held = true; holding = true; sync(); } }, HOLD_MS);
    scenes.setPointerCapture?.(e.pointerId);
  });
  scenes.addEventListener("pointermove", (e) => {
    if (!press) return;
    press.dx = e.clientX - press.x;
    press.dy = e.clientY - press.y;
    if (Math.hypot(press.dx, press.dy) > TAP_PX && !press.held) clearTimeout(press.timer); // Wischen ist kein Halten
    if (press.dy > TAP_PX && press.dy > Math.abs(press.dx)) stage.style.transform = `translateY(${Math.round(press.dy * 0.4)}px)`;
  });
  scenes.addEventListener("pointerup", (e) => {
    if (!press) return;
    const { dx, dy, held, idx: at } = press;
    endPress();
    if (dy > SWIPE_PX && dy > Math.abs(dx)) { close(); return; } // auch nach dem Halten
    if (held) { holding = false; sync(); return; } // Halten ist kein Tippen
    if (Math.abs(dx) > TAP_PX || Math.abs(dy) > TAP_PX) return;
    if (at !== idx) return; // inzwischen automatisch weiter: nicht noch eine Szene springen
    const r = scenes.getBoundingClientRect();
    if (e.clientX - r.left < r.width / 3) prev(); else next();
  });
  scenes.addEventListener("pointercancel", () => { const held = press?.held; endPress(); if (held) { holding = false; sync(); } });
  scenes.addEventListener("contextmenu", (e) => e.preventDefault()); // langes Drücken: kein Bild-Menü

  dlg.addEventListener("keydown", (e) => {
    if (e.key === "ArrowRight") { e.preventDefault(); next(); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); prev(); }
    else if (e.key === " " && !e.target.closest("button")) { e.preventDefault(); togglePause(); }
    else if (e.key === "Escape") { e.preventDefault(); close(); }
  });
  dlg.addEventListener("cancel", (e) => { e.preventDefault(); close(); });
  const onVisibility = () => sync(); // Tab im Hintergrund: pausiert, danach weiter (außer vom Nutzer pausiert)
  document.addEventListener("visibilitychange", onVisibility);

  function close() {
    if (active?.dlg !== dlg) return;
    active = null;
    for (const id of timers) clearTimeout(id);
    endPress();
    document.removeEventListener("visibilitychange", onVisibility);
    if (dlg.open) dlg.close();
    dlg.remove();
    document.documentElement.classList.remove("story-lock");
    const back = trigger?.isConnected ? trigger : document.querySelector('[data-fid="recap-play"]') || document.getElementById("insights-heading");
    back?.focus({ preventScroll: true });
  }

  active = { dlg, close };
  document.body.append(dlg);
  document.documentElement.classList.add("story-lock");
  dlg.showModal();
  dlg.focus({ preventScroll: true });
  if (!still && t.leader > 0) startLeader();
  show(0);
  if (!leader) { live.textContent = ""; later(() => announce(idx), 120); } // frisch eingefügte Live-Region: kurz warten
}
