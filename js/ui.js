export const NO_POSTER = "./img/no-poster.svg";

export const $ = (id) => document.getElementById(id);

export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null) continue;
    if (k === "class") node.className = v;
    else if (k === "text") node.textContent = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v);
  }
  for (const c of children) if (c != null) node.append(c);
  return node;
}

export function posterImg(src, cls) {
  const img = el("img", { class: cls, alt: "", loading: "lazy", decoding: "async" });
  img.addEventListener("error", () => { if (!img.src.endsWith("no-poster.svg")) img.src = NO_POSTER; }, { once: true });
  img.src = src || NO_POSTER;
  return img;
}

export function safeHttps(url) {
  return typeof url === "string" && url.startsWith("https://") ? url : null;
}

const actionToasts = new Set(); // offene Hinweise mit Button (z. B. „Rückgängig“)

/** Fokus nach dem Schließen eines Hinweises, dessen Button ihn hatte: Überschrift der sichtbaren Ansicht. */
function fallbackFocus() {
  const h = document.querySelector?.("main.content > section:not([hidden]) h2");
  if (!h) return null;
  if (!h.hasAttribute("tabindex")) h.setAttribute("tabindex", "-1");
  return h;
}

/**
 * Kurzer Hinweis unten. opts: {action: {label, onClick}, ms, returnFocus}. Mit Aktion steht ein Button im Hinweis;
 * ein Klick ruft onClick genau einmal auf und schließt ihn. Hatte der Button den Fokus, geht er an returnFocus
 * (Element oder Funktion → Element), sonst an die Überschrift der sichtbaren Ansicht. → {close(), el}
 */
export function toast(message, kind = "info", { action = null, ms = 4500, returnFocus = null } = {}) {
  const role = kind === "error" ? "alert" : "status";
  const t = action
    ? el("div", { class: `toast ${kind} has-action`, role }, el("span", { class: "toast-text", text: message }))
    : el("div", { class: `toast ${kind}`, role, text: message });
  let closed = false;
  let timer = null;
  const handle = { el: t, close };
  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    actionToasts.delete(handle);
    const active = document.activeElement;
    const hadFocus = !!active && typeof t.contains === "function" && t.contains(active);
    t.remove();
    if (hadFocus) {
      const target = (typeof returnFocus === "function" ? returnFocus() : returnFocus) || fallbackFocus();
      target?.focus?.();
    }
  }
  if (action) {
    t.append(el("button", { type: "button", class: "toast-action", text: action.label, onclick: () => {
      if (closed) return;
      close();
      action.onClick();
    } }));
    actionToasts.add(handle);
  }
  $("toasts").append(t);
  timer = setTimeout(close, ms);
  return handle;
}

/** Abmelden/Konto gewechselt: alle offenen Hinweise mit Button schließen (ohne ihre Aktion). */
export function closeActionToasts() {
  for (const h of [...actionToasts]) h.close();
}

export function formatRuntime(min) {
  if (!min) return null;
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (!h) return `${m} Min.`;
  return m ? `${h} Std. ${m} Min.` : `${h} Std.`;
}

export function formatSeasons(n) {
  if (!n) return null;
  return n === 1 ? "1 Staffel" : `${n} Staffeln`;
}

export function trailerUrl(details) {
  const vids = (details?.videos?.results || []).filter(
    (v) => v.type === "Trailer" && v.site === "YouTube" && /^[\w-]+$/.test(v.key || "")
  );
  const pick = vids.find((v) => v.iso_639_1 === "de") || vids[0];
  return pick ? `https://www.youtube.com/watch?v=${pick.key}` : null;
}

// Abo zuerst; was auch kostenlos ist, nur einmal zeigen.
export function streamable(p) {
  const ids = new Set(p.flatrate.map((x) => x.id));
  return [...p.flatrate, ...p.free.filter((x) => !ids.has(x.id))];
}


export function skeletonCards(n) {
  return Array.from({ length: n }, () =>
    el("div", { class: "card", "aria-hidden": "true" },
      el("div", { class: "skeleton skeleton-poster" }),
      el("div", { class: "skeleton skeleton-line" }),
      el("div", { class: "skeleton skeleton-line", style: "width:40%" }))
  );
}

export function emptyState(title, text, action) {
  return el("div", { class: "empty" }, el("h3", { text: title }), el("p", { text }), action);
}

/**
 * Kinder von box auf nodes setzen, aber nur wenn sich etwas ändert (vorhandene Kacheln werden wiederverwendet).
 * Beim Umordnen bleibt der Fokus auf dem Element, das ihn hatte (ohne Scrollen).
 */
export function syncChildren(box, nodes) {
  const current = box.children;
  if (current.length === nodes.length && nodes.every((n, i) => n === current[i])) return;
  const focused = box.contains(document.activeElement) ? document.activeElement : null;
  box.replaceChildren(...nodes);
  if (focused && focused.isConnected && document.activeElement !== focused) focused.focus({ preventScroll: true });
}
