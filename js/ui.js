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

/**
 * Kurzer Hinweis unten. opts: {action: {label, onClick}, ms}. Mit Aktion steht ein Button im Hinweis;
 * ein Klick ruft onClick genau einmal auf und schließt ihn. → {close(), el}
 */
export function toast(message, kind = "info", { action = null, ms = 4500 } = {}) {
  const role = kind === "error" ? "alert" : "status";
  const t = action
    ? el("div", { class: `toast ${kind} has-action`, role }, el("span", { class: "toast-text", text: message }))
    : el("div", { class: `toast ${kind}`, role, text: message });
  let closed = false;
  let timer = null;
  const close = () => {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    t.remove();
  };
  if (action) {
    t.append(el("button", { type: "button", class: "toast-action", text: action.label, onclick: () => {
      if (closed) return;
      close();
      action.onClick();
    } }));
  }
  $("toasts").append(t);
  timer = setTimeout(close, ms);
  return { close, el: t };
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
