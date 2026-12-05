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

/**
 * Puts removed entries back where they were. pairs: [{index, item, order}] – index and order (the keys of the whole
 * list before the removal) come from the moment of removal. Anchor: right after the nearest earlier key from order
 * that is in the list now, else right before the nearest later one, else at index. So undo works in any order and
 * survives titles added or removed in between.
 */
export function reinsertAt(list, pairs, keyOf) {
  const out = [...list];
  for (const p of [...pairs].sort((a, b) => a.index - b.index)) {
    const pos = new Map(out.map((x, i) => [keyOf(x), i]));
    const order = p.order || [];
    let at = -1;
    for (let i = Math.min(p.index, order.length) - 1; i >= 0 && at < 0; i--) if (pos.has(order[i])) at = pos.get(order[i]) + 1;
    for (let i = p.index + 1; i < order.length && at < 0; i++) if (pos.has(order[i])) at = pos.get(order[i]);
    if (at < 0) at = Math.min(Math.max(0, p.index), out.length);
    out.splice(at, 0, p.item);
  }
  return out;
}

/** Runs async jobs per key one after another: run(keys, fn) waits for every earlier job on any of these keys. */
export function createKeyChain() {
  const tails = new Map();
  return function run(keys, fn) {
    const uniq = [...new Set(keys)];
    const prev = uniq.map((k) => tails.get(k)).filter(Boolean);
    const p = Promise.allSettled(prev).then(() => fn());
    const tail = p.then(() => {}, () => {});
    for (const k of uniq) tails.set(k, tail);
    tail.then(() => { for (const k of uniq) if (tails.get(k) === tail) tails.delete(k); });
    return p;
  };
}
