const hours = (m) => Math.round(((m || 0) / 60) * 10) / 10;

export function duel(mine, theirs) {
  const rows = [
    ["Stunden", mine.minutes, theirs.minutes, "h", hours],
    ["Filme", mine.movies, theirs.movies, ""],
    ["Serien", mine.shows, theirs.shows, ""],
    ["Folgen", mine.episodes, theirs.episodes, ""],
    ["Rewatch-Stunden", mine.rewatchMinutes, theirs.rewatchMinutes, "h", hours],
    ["Auf der Watchlist", mine.watchCount, theirs.watchCount, ""],
  ];
  return rows.map(([label, a, b, unit, fmt = (x) => x || 0]) => ({
    label,
    mine: fmt(a),
    theirs: fmt(b),
    unit,
    winner: (a || 0) > (b || 0) ? "mine" : (a || 0) < (b || 0) ? "theirs" : "tie",
  }));
}

export function tasteMatch(mySeen, theirEntries) {
  const theirs = new Map(theirEntries.map((e) => [e.key, e]));
  const rows = [];
  for (const m of mySeen) {
    const t = theirs.get(m.key);
    if (!t || !m.userRating || !t.rating) continue;
    rows.push({
      key: m.key, title: m.title, poster: m.poster, mediaType: m.mediaType, id: m.id,
      mine: m.userRating, theirs: t.rating, diff: Math.abs(m.userRating - t.rating),
    });
  }
  const common = rows.length;
  const percent = common < 3
    ? null
    : Math.round(100 * (1 - rows.reduce((s, r) => s + r.diff, 0) / common / 9));
  const agree = [...rows]
    .sort((a, b) => a.diff - b.diff || (b.mine + b.theirs) - (a.mine + a.theirs))
    .slice(0, 10);
  const disagree = rows.filter((r) => r.diff >= 2).sort((a, b) => b.diff - a.diff).slice(0, 10);
  return { percent, common, agree, disagree };
}

export function tipsFrom(theirEntries, mySeenKeys, myWatchKeys) {
  return theirEntries
    .filter((e) => e.rating >= 7 && !mySeenKeys.has(e.key) && !myWatchKeys.has(e.key))
    .sort((a, b) => b.rating - a.rating)
    .slice(0, 30);
}
