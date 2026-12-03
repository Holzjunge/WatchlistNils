// Reine Empfehlungs-Logik (kein DOM, kein fetch).

const keyOf = (it) => `${it.mediaType}:${it.id}`;

export function scoreRecommendations(seeds, recLists, trending, excludeKeys) {
  const cands = new Map();
  for (const seed of seeds) {
    if (!(seed.weight > 0)) continue;
    for (const item of recLists[seed.key] || []) {
      const k = keyOf(item);
      if (excludeKeys.has(k)) continue;
      let c = cands.get(k);
      if (!c) {
        c = { ...item, score: 0, because: seed.title, _top: -Infinity };
        cands.set(k, c);
      }
      c.score += seed.weight;
      if (seed.weight > c._top) {
        c._top = seed.weight;
        c.because = seed.title;
      }
    }
  }
  const trendKeys = new Set((trending || []).map(keyOf));
  for (const [k, c] of cands) if (trendKeys.has(k)) c.score += 1;
  const forYou = [...cands.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, 40)
    .map(({ _top, ...c }) => c);
  const inForYou = new Set(forYou.map(keyOf));
  const trendOut = (trending || [])
    .filter((it) => !excludeKeys.has(keyOf(it)) && !inForYou.has(keyOf(it)))
    .slice(0, 20)
    .map((it) => ({ ...it, score: 1, because: null }));
  return { forYou, trending: trendOut };
}

/**
 * seen: [{...normalizedItem, key, userRating}] (neueste zuerst); userRating ist
 * die eigene TMDB-Bewertung (nicht vote_average). watchlist: [{key, title}].
 */
export function pickSeeds(seen, watchlist) {
  const liked = seen
    .map((s, i) => ({ s, i }))
    .filter(({ s }) => s.userRating >= 7)
    .sort((a, b) => b.s.userRating - a.s.userRating || a.i - b.i)
    .slice(0, 12)
    .map(({ s }) => ({ key: s.key, title: s.title, weight: s.userRating - 5 }));
  const wl = watchlist.slice(0, 6).map((w) => ({ key: w.key, title: w.title, weight: 1 }));
  return [...liked, ...wl];
}
