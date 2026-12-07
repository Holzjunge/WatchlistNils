// Vergleich mit einem Freund (rein, ohne DOM): Stunden-Duell mit Spielstand, Geschmacks-Match mit gemeinsam
// gesehenen Titeln, gemeinsamem Favoriten und größtem Streitfall, Tipps. Freundesdaten sind fremde Eingabe.
const hours = (m) => Math.round(((m || 0) / 60) * 10) / 10;

/** Zeilen je Kategorie; das Array trägt zusätzlich score = {mine, theirs} (gewonnene Kategorien, ohne Unentschieden). */
export function duel(mine, theirs) {
  const rows = [
    ["Stunden", mine.minutes, theirs.minutes, "h", hours],
    ["Filme", mine.movies, theirs.movies, ""],
    ["Serien", mine.shows, theirs.shows, ""],
    ["Folgen", mine.episodes, theirs.episodes, ""],
    ["Rewatch-Stunden", mine.rewatchMinutes, theirs.rewatchMinutes, "h", hours],
    ["Auf der Watchlist", mine.watchCount, theirs.watchCount, ""],
  ];
  const out = rows.map(([label, a, b, unit, fmt = (x) => x || 0]) => ({
    label,
    mine: fmt(a),
    theirs: fmt(b),
    unit,
    winner: (a || 0) > (b || 0) ? "mine" : (a || 0) < (b || 0) ? "theirs" : "tie",
  }));
  out.score = {
    mine: out.filter((r) => r.winner === "mine").length,
    theirs: out.filter((r) => r.winner === "theirs").length,
  };
  return out;
}

/** Hat der Freund den Titel gesehen? Ein reiner Watchlist-Eintrag ({"w":1}) zählt nicht. */
const theySaw = (e) => e.rating != null || !e.onWatchlist || e.seasons != null || (e.count ?? 1) > 1;
const sum = (r) => (r.mine || 0) + (r.theirs || 0);
const byTitle = (a, b) => String(a.title).localeCompare(String(b.title), "de");

/**
 * Geschmacks-Match. → {percent, common, agree, disagree, shared, favorite, fight}
 *   agree:    Unterschied ≤ 1 (kleinster zuerst), disagree: Unterschied ≥ 2 (größter zuerst); je max. 10, nie überlappend.
 *   common:   Zahl der von beiden bewerteten Titel (Basis von percent, ab 3 Titeln).
 *   shared:   alle Titel, die beide gesehen haben (Sterne nicht nötig), nach Summe beider Sterne; ohne beide Sterne ans Ende.
 *   fight:    größter Unterschied ab 3 Sternen, bei Gleichstand höhere Summe, dann Titel; sonst null.
 *   favorite: höchste Summe, bei Gleichstand kleinerer Unterschied, dann Titel; nie derselbe Titel wie fight; sonst null.
 */
export function tasteMatch(mySeen, theirEntries) {
  const theirs = new Map(theirEntries.map((e) => [e.key, e]));
  const shared = [];
  for (const m of mySeen) {
    const t = theirs.get(m.key);
    if (!t || !theySaw(t)) continue;
    const a = m.userRating || null;
    const b = t.rating || null;
    shared.push({
      key: m.key, title: m.title, poster: m.poster, mediaType: m.mediaType, id: m.id,
      mine: a, theirs: b, diff: a && b ? Math.abs(a - b) : null,
    });
  }
  const rows = shared.filter((r) => r.diff != null);
  shared.sort((a, b) => (a.diff == null) - (b.diff == null) || sum(b) - sum(a) || byTitle(a, b));
  const common = rows.length;
  const percent = common < 3
    ? null
    : Math.round(100 * (1 - rows.reduce((s, r) => s + r.diff, 0) / common / 9));
  // getrennte Reihen: einig ab höchstens 1 Stern Unterschied, auseinander ab 2
  const agree = rows.filter((r) => r.diff <= 1)
    .sort((a, b) => a.diff - b.diff || sum(b) - sum(a))
    .slice(0, 10);
  const disagree = rows.filter((r) => r.diff >= 2).sort((a, b) => b.diff - a.diff).slice(0, 10);
  const fight = rows.filter((r) => r.diff >= 3)
    .sort((a, b) => b.diff - a.diff || sum(b) - sum(a) || byTitle(a, b))[0] || null;
  const favorite = rows.filter((r) => r !== fight)
    .sort((a, b) => sum(b) - sum(a) || a.diff - b.diff || byTitle(a, b))[0] || null;
  return { percent, common, agree, disagree, shared, favorite, fight };
}

export function tipsFrom(theirEntries, mySeenKeys, myWatchKeys) {
  return theirEntries
    .filter((e) => e.rating >= 7 && !mySeenKeys.has(e.key) && !myWatchKeys.has(e.key))
    .sort((a, b) => b.rating - a.rating)
    .slice(0, 30);
}
