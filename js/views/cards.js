import { state, keyOf, onList } from "../state.js";
import { el, posterImg, streamable, safeHttps } from "../ui.js";
import { providerLink } from "../providerLinks.js";
import { toggleWatchlist, pooled, fetchDetails, handleError, today } from "../actions.js";
import { groupProviders, releaseLabel } from "../logic.js";
import { openDetail } from "./detail.js";
import { decorateNew } from "./newAvail.js";
import { icon } from "../icons.js";

export function cardPoster(item) {
  const btn = el("button", { type: "button", class: "card-poster", "aria-label": `Details zu ${item.title}` },
    posterImg(item.poster));
  if (item.rating) btn.append(el("span", { class: "rating", text: `★ ${item.rating.toLocaleString("de-DE")}` }));
  btn.addEventListener("click", () => openDetail(item));
  return btn;
}

/** „Film, 2024“; noch nicht erschienen: „Film, ab 14.03.2027“. */
export function metaText(item) {
  const type = item.mediaType === "tv" ? "Serie" : "Film";
  const when = releaseLabel(item, today());
  return when ? `${type}, ${when}` : type;
}

export function cardMeta(item) {
  return el("p", { class: "card-meta", text: metaText(item) });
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
        const logo = safeHttps(prov.logo);
        const face = logo ? el("img", { class: "logo", src: logo, alt: prov.name, title: prov.name, loading: "lazy" })
          : el("span", { class: "status status-rent", text: prov.name });
        const link = providerLink(prov, item.title, p.link);
        slot.append(link ? el("a", { class: "provider-link", href: link.href, target: "_blank", rel: "noopener noreferrer",
          "aria-label": link.label, title: link.label }, face) : face);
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
  const key = keyOf(item);
  const card = el("article", { class: "card", "data-key": key },
    cardPoster(item),
    el("h3", { class: "card-title", text: item.title }), cardMeta(item), providerSlot(item));
  decorateNew(card, item);
  state.cards.set(key, card);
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
    if (on) btn.replaceChildren(icon("check"), "Auf der Liste");
    else btn.textContent = "+ Watchlist";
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

/**
 * Kachel mit rundem „+“ unten rechts auf dem Poster (Vorschläge, Tipps von Freunden); mit onDislike(item, card)
 * zusätzlich „Kein Interesse“ oben rechts (nur Vorschläge). Nach dem Hinzufügen wird er zum
 * Häkchen (aria-pressed="true"); erneut tippen nimmt den Titel wieder von der Liste. kept: Set der Schlüssel, die hier
 * hinzugefügt wurden – der Aufrufer zeigt sie weiter (mit Häkchen), bis er neu lädt. syncAddCard(card) gleicht den
 * Knopf nach Änderungen an der Watchlist ab.
 */
export function addCard(item, extra = [], kept = null, { onDislike = null } = {}) {
  const btn = el("button", { type: "button", class: "add-btn", "aria-label": `${item.title} auf die Watchlist` });
  let busy = false;
  let shown = null;
  const sync = () => {
    const on = state.loaded && onList(item);
    btn.disabled = busy || !state.loaded;
    btn.setAttribute("aria-pressed", String(on));
    btn.classList.toggle("is-on", on);
    if (shown !== on) { shown = on; btn.replaceChildren(icon(on ? "check" : "plus")); }
  };
  sync();
  btn.addEventListener("click", async () => {
    if (!state.loaded || busy) return;
    const add = !onList(item);
    busy = true;
    btn.setAttribute("aria-busy", "true");
    sync();
    const key = keyOf(item);
    const had = kept?.has(key);
    if (add) kept?.add(key); // vor dem Hinzufügen: watchlistChanged zeichnet sofort neu, die Kachel soll bleiben
    const ok = await toggleWatchlist(item, add);
    if (!ok && add && !had) kept?.delete(key);
    busy = false;
    btn.removeAttribute("aria-busy");
    sync();
  });
  // „Kein Interesse“ (nur Vorschläge): runder Knopf oben rechts auf dem Poster
  const nope = onDislike && el("button", { type: "button", class: "dislike-btn", "aria-label": `Kein Interesse an „${item.title}“`,
    title: "Kein Interesse" }, icon("eye-off"));
  const card = el("article", { class: "card", "data-key": keyOf(item) },
    el("div", { class: "card-art" }, cardPoster(item), btn, nope),
    el("h3", { class: "card-title", text: item.title }), cardMeta(item), ...[extra].flat().filter(Boolean), providerSlot(item));
  nope?.addEventListener("click", () => onDislike(item, card));
  addSyncs.set(card, sync);
  return card;
}

const addSyncs = new WeakMap(); // Kachel → Abgleich ihres „+“-Knopfs

/** Knopf einer addCard-Kachel an die Watchlist angleichen (nach watchlistChanged, beim Neuzeichnen). */
export function syncAddCard(card) {
  addSyncs.get(card)?.();
}

/** Loads providers lazily through the shared pool; onLoaded(item) after each one (also on failure). */
export async function loadProviders(items, onLoaded) {
  let authFailed = false;
  await Promise.all(items.map(async (item) => {
    if (item.providers) return;
    try {
      const d = await pooled(() => (authFailed ? null : fetchDetails(item)));
      if (!d) return;
      item.providers = groupProviders(d["watch/providers"]);
      item.providersFailed = false;
    } catch (err) {
      if (err?.status === 401) {
        if (!authFailed) { authFailed = true; handleError(err, "Anbieter laden"); }
        return;
      }
      item.providersFailed = true;
    }
    onLoaded(item);
  }));
}
