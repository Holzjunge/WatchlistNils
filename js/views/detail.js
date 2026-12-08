import { groupProviders } from "../logic.js";
import { state, onList, seenEntry } from "../state.js";
import { $, el, NO_POSTER, safeHttps, formatRuntime, formatSeasons, trailerUrl } from "../ui.js";
import { handleError, fetchDetails } from "../actions.js";
import { providerLink } from "../providerLinks.js";
import { icon } from "../icons.js";

// Abo/Kostenlos: Logo und Name verlinken auf die Suche beim Dienst (sonst JustWatch); Leihen/Kaufen bleibt Text.
function providerGroup(title, list, { linkTo = null } = {}) {
  if (!list.length) return null;
  const entry = (p) => {
    const logo = safeHttps(p.logo);
    const parts = [logo ? el("img", { class: "logo", src: logo, alt: "" }) : null, p.name];
    const link = linkTo ? providerLink(p, linkTo.title, linkTo.justWatch) : null;
    return el("li", {}, link
      ? el("a", { class: "provider-link", href: link.href, target: "_blank", rel: "noopener noreferrer", "aria-label": link.label }, ...parts)
      : el("span", { class: "provider-text" }, ...parts));
  };
  return el("div", { class: "provider-group" },
    el("h3", { text: title }),
    el("ul", { class: "provider-list" }, ...list.map(entry)));
}

export function syncDetailToggle() {
  const item = state.detailItem;
  if (!item) return;
  const seenBtn = $("detail-seen");
  const seenReady = state.seenLoaded || state.seenFailed;
  const entry = seenEntry(item);
  seenBtn.disabled = !seenReady;
  if (seenReady && !entry) seenBtn.replaceChildren(icon("check"), "Gesehen");
  else seenBtn.textContent = !seenReady ? "Gesehen lädt …"
    : `Gesehen ★ ${entry.userRating != null ? entry.userRating.toLocaleString("de-DE") : "–"} · ändern`;
  seenBtn.className = entry ? "btn btn-on" : "btn btn-primary";
  $("detail-unseen").hidden = !entry || !state.seenLoaded; // Entfernen nur mit geladenem Eintrag (Rückgängig braucht ihn)

  const btn = $("detail-toggle");
  btn.disabled = !state.loaded;
  if (!state.loaded) { btn.textContent = "Liste lädt …"; btn.className = "btn btn-ghost"; return; }
  const on = onList(item);
  if (on) btn.replaceChildren(icon("trash"), "Von der Liste entfernen");
  else btn.textContent = "+ Watchlist";
  btn.className = on ? "btn btn-ghost btn-danger" : "btn btn-ghost";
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
  const linkTo = { title: item.title, justWatch: p.link };
  const groups = [
    providerGroup("Abo", p.flatrate, { linkTo }),
    providerGroup("Kostenlos", p.free.filter((x) => !flatIds.has(x.id)), { linkTo }),
    providerGroup("Leihen", p.rent),
    providerGroup("Kaufen", p.buy),
  ].filter(Boolean);
  if (!groups.length) groups.push(el("p", { class: "status", text: "Derzeit in Deutschland nicht im Streaming." }));
  const link = safeHttps(p.link);
  if (link) groups.push(el("a", { href: link, target: "_blank", rel: "noopener noreferrer", text: "Alle Angebote ansehen (JustWatch)" }));
  $("detail-providers").replaceChildren(...groups);

  const trailer = trailerUrl(d);
  if (trailer) {
    $("detail-trailer").href = trailer;
    $("detail-trailer").hidden = false;
  }
}
