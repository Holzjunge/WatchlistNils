import { state, keyOf, onList } from "../state.js";
import { el, posterImg, streamable } from "../ui.js";
import { toggleWatchlist } from "../actions.js";
import { openDetail } from "./detail.js";

export function cardPoster(item) {
  const btn = el("button", { type: "button", class: "card-poster", "aria-label": `Details zu ${item.title}` },
    posterImg(item.poster));
  if (item.rating) btn.append(el("span", { class: "rating", text: `★ ${item.rating.toLocaleString("de-DE")}` }));
  btn.addEventListener("click", () => openDetail(item));
  return btn;
}

export function cardMeta(item) {
  const type = item.mediaType === "tv" ? "Serie" : "Film";
  return el("p", { class: "card-meta", text: item.year ? `${type}, ${item.year}` : type });
}

export function providerSlot(item) {
  const slot = el("div", { class: "card-providers" });
  const p = item.providers;
  if (item.providersFailed) {
    slot.append(el("span", { class: "status", text: "Anbieter nicht geladen" }));
  } else if (!p) {
    slot.append(el("span", { class: "skeleton skeleton-logo", "aria-label": "Anbieter werden geladen" }));
  } else {
    const list = streamable(p);
    if (list.length) {
      for (const prov of list.slice(0, 4)) {
        if (prov.logo) slot.append(el("img", { class: "logo", src: prov.logo, alt: prov.name, title: prov.name, loading: "lazy" }));
        else slot.append(el("span", { class: "status status-rent", text: prov.name }));
      }
      if (list.length > 4) slot.append(el("span", { class: "more", text: `+${list.length - 4}` }));
    } else if (p.rent.length || p.buy.length) {
      slot.append(el("span", { class: "status status-rent", text: "Leihen/Kaufen" }));
    } else {
      slot.append(el("span", { class: "status", text: "Derzeit nicht im Streaming" }));
    }
  }
  return slot;
}

export function listCard(item) {
  const card = el("article", { class: "card" },
    cardPoster(item), el("h3", { class: "card-title", text: item.title }), cardMeta(item), providerSlot(item));
  state.cards.set(keyOf(item), card);
  return card;
}

export function updateCard(item) {
  const card = state.cards.get(keyOf(item));
  if (card) card.querySelector(".card-providers").replaceWith(providerSlot(item));
}

export function searchCard(item) {
  const btn = el("button", { type: "button", class: "btn" });
  let busy = false;
  const sync = () => {
    btn.disabled = busy || !state.loaded;
    if (!state.loaded) {
      btn.textContent = "Lädt …";
      btn.className = "btn btn-ghost";
      btn.removeAttribute("aria-pressed");
      return;
    }
    const on = onList(item);
    btn.textContent = on ? "✓ Auf der Liste" : "+ Watchlist";
    btn.className = on ? "btn btn-on" : "btn btn-primary";
    btn.setAttribute("aria-pressed", String(on));
  };
  sync();
  state.searchSyncs.push(sync);
  btn.addEventListener("click", async () => {
    if (!state.loaded) return;
    busy = true;
    sync();
    await toggleWatchlist(item, !onList(item));
    busy = false;
    sync();
  });
  return el("article", { class: "card" },
    cardPoster(item), el("h3", { class: "card-title", text: item.title }), cardMeta(item), btn);
}
