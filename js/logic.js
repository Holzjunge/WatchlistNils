const LOGO_BASE = "https://image.tmdb.org/t/p/w92";
const POSTER_BASE = "https://image.tmdb.org/t/p/w342";

function toProviders(list) {
  const seen = new Set();
  const out = [];
  const sorted = [...(list || [])].sort(
    (a, b) => (a.display_priority ?? 9999) - (b.display_priority ?? 9999)
  );
  for (const p of sorted) {
    if (seen.has(p.provider_id)) continue;
    seen.add(p.provider_id);
    out.push({
      id: p.provider_id,
      name: p.provider_name,
      logo: p.logo_path ? LOGO_BASE + p.logo_path : null,
    });
  }
  return out;
}

export function groupProviders(watchProviders, region = "DE") {
  const r = watchProviders?.results?.[region];
  if (!r) return { flatrate: [], free: [], rent: [], buy: [], link: null };
  const flatrate = toProviders(r.flatrate);
  const flatIds = new Set(flatrate.map((p) => p.id));
  const notFlat = (p) => !flatIds.has(p.id);
  return {
    flatrate,
    free: toProviders([...(r.free || []), ...(r.ads || [])]),
    rent: toProviders(r.rent).filter(notFlat),
    buy: toProviders(r.buy).filter(notFlat),
    link: r.link || null,
  };
}

export function normalizeResult(r) {
  const date = r.release_date || r.first_air_date || "";
  const year = /^\d{4}/.test(date) ? date.slice(0, 4) : null;
  const rating = r.vote_average ? Math.round(r.vote_average * 10) / 10 : null;
  return {
    id: r.id,
    mediaType: r.media_type,
    title: r.title || r.name || "",
    year,
    poster: r.poster_path ? POSTER_BASE + r.poster_path : null,
    rating,
    overview: r.overview || "",
  };
}

export function searchResults(raw) {
  return (raw || []).filter((r) => r.media_type !== "person").map(normalizeResult);
}

export function applyFilters(items, { type = "all", provider = null } = {}) {
  return items.filter((it) => {
    if (type !== "all" && it.mediaType !== type) return false;
    if (provider == null) return true;
    const p = it.providers;
    if (!p) return false;
    return [...p.flatrate, ...p.free].some((x) => x.id === provider);
  });
}

export function providerOptions(items) {
  const map = new Map();
  for (const it of items) {
    if (!it.providers) continue;
    for (const p of [...it.providers.flatrate, ...it.providers.free]) {
      if (!map.has(p.id)) map.set(p.id, { id: p.id, name: p.name });
    }
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
}
