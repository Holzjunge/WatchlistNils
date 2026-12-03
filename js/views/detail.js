import { groupProviders } from "../logic.js";
import { state, onList, seenEntry } from "../state.js";
import { $, el, NO_POSTER, safeHttps, formatRuntime, formatSeasons, trailerUrl } from "../ui.js";
import { handleError, fetchDetails } from "../actions.js";

function providerGroup(title, list) {
  if (!list.length) return null;
  return el("div", { class: "provider-group" },
    el("h3", { text: title }),
    el("ul", { class: "provider-list" }, ...list.map((p) => el("li", {},
      p.logo ? el("img", { class: "logo", src: p.logo, alt: "" }) : null, p.name))));
}

export function syncDetailToggle() {
  const item = state.detailItem;
  if (!item) return;
  const seenBtn = $("detail-seen");
  const seenReady = state.seenLoaded || state.seenFailed;
  const entry = seenEntry(item);
  seenBtn.disabled = !seenReady;
  seenBtn.textContent = !seenReady ? "Gesehen lädt …"
    : entry ? `Gesehen ★ ${entry.userRating != null ? entry.userRating.toLocaleString("de-DE") : "–"} · ändern` : "Gesehen ✓";
  seenBtn.className = entry ? "btn btn-on" : "btn btn-primary";

  const btn = $("detail-toggle");
  btn.disabled = !state.loaded;
  if (!state.loaded) { btn.textContent = "Liste lädt …"; btn.className = "btn btn-ghost"; return; }
  const on = onList(item);
  btn.textContent = on ? "Von Liste entfernen" : "+ Watchlist";
  btn.className = "btn btn-ghost";
}

export async function openDetail(item) {
  state.detailItem = item;
  $("detail-title").textContent = item.title;
  const poster = $("detail-poster");
  poster.onerror = () => { poster.onerror = null; poster.src = NO_POSTER; };
  poster.src = item.poster || NO_POSTER;
  const type = item.mediaType === "tv" ? "Serie" : "Film";
  const baseFacts = [type, item.year, item.rating ? `★ ${item.rating.toLocaleString("de-DE")}` : null].filter(Boolean);
  $("detail-facts").textContent = baseFacts.join(", ");
  $("detail-genres").textContent = "";
  $("detail-overview").textContent = item.overview || "Lädt …";
  $("detail-providers").replaceChildren(el("div", { class: "skeleton skeleton-line" }));
  $("detail-trailer").hidden = true;
  syncDetailToggle();
  if (!$("detail").open) $("detail").showModal();

  let d;
  try {
    d = await fetchDetails(item);
  } catch (err) {
    if (state.detailItem !== item) return;
    $("detail-providers").replaceChildren();
    if (!item.overview) $("detail-overview").textContent = "";
    handleError(err, "Details laden");
    return;
  }
  if (state.detailItem !== item) return;

  const extra = item.mediaType === "tv" ? formatSeasons(d.number_of_seasons) : formatRuntime(d.runtime);
  $("detail-facts").textContent = [...baseFacts, extra].filter(Boolean).join(", ");
  $("detail-genres").textContent = (d.genres || []).map((g) => g.name).join(", ");
  $("detail-overview").textContent = d.overview || item.overview || "Keine Beschreibung vorhanden.";

  const p = groupProviders(d["watch/providers"]);
  const flatIds = new Set(p.flatrate.map((x) => x.id));
  const groups = [
    providerGroup("Abo", p.flatrate),
    providerGroup("Kostenlos", p.free.filter((x) => !flatIds.has(x.id))),
    providerGroup("Leihen", p.rent),
    providerGroup("Kaufen", p.buy),
  ].filter(Boolean);
  if (!groups.length) groups.push(el("p", { class: "status", text: "Derzeit in Deutschland nicht im Streaming." }));
  const link = safeHttps(p.link);
  if (link) groups.push(el("a", { href: link, target: "_blank", rel: "noopener", text: "Alle Angebote ansehen (JustWatch)" }));
  $("detail-providers").replaceChildren(...groups);

  const trailer = trailerUrl(d);
  if (trailer) {
    $("detail-trailer").href = trailer;
    $("detail-trailer").hidden = false;
  }
}
