export const shareKey = (type, id) => `${type}:${id}`;

const MAX_STAT = 1e7; // fremde Profile: unsinnig große Werte kappen (Layout, Vergleich)
const toNum = (v) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.min(Number(v), MAX_STAT) : 0);

export function buildShareEntries(seen, seenDetails = {}, watchlist = []) {
  const wl = new Set(watchlist.map((w) => w.key));
  const out = new Map();
  for (const s of seen) {
    const d = seenDetails[s.key] || {};
    const c = {};
    const r = Math.round(Number(s.userRating));
    if (r >= 1 && r <= 10) c.r = r;
    if (d.seasons) c.s = d.seasons;
    if (d.count > 1) c.n = d.count;
    if (wl.has(s.key)) c.w = 1;
    out.set(s.key, JSON.stringify(c));
  }
  for (const k of wl) if (!out.has(k)) out.set(k, '{"w":1}');
  return out;
}

export function parseShareComment(str) {
  let o;
  try { o = JSON.parse(str); } catch { return null; }
  if (!o || typeof o !== "object" || Array.isArray(o)) return null;
  const r = Number(o.r);
  const n = Number(o.n);
  const s = Number(o.s);
  return {
    rating: Number.isInteger(r) && r >= 1 && r <= 10 ? r : null,
    seasons: Number.isInteger(s) && s > 0 ? s : null,
    count: Number.isInteger(n) && n >= 1 && n <= 99 ? n : 1,
    onWatchlist: o.w === 1,
  };
}

export function diffShare(currentComments, wanted) {
  const add = [];
  const update = [];
  for (const [k, c] of wanted) {
    if (!(k in currentComments)) add.push(k);
    else if (currentComments[k] !== c) update.push(k);
  }
  const remove = Object.keys(currentComments).filter((k) => !wanted.has(k));
  return { add, update, remove };
}

export function buildProfileDescription({ name, totals, watchCount, today }) {
  return JSON.stringify({
    v: 1,
    name: String(name || "").slice(0, 40),
    min: totals.minutes,
    rw: totals.rewatchMinutes,
    mov: totals.movies,
    tv: totals.shows,
    ep: totals.episodes,
    wl: watchCount,
    at: today,
  });
}

export function parseProfileDescription(str) {
  let o;
  try { o = JSON.parse(str); } catch { return null; }
  if (!o || typeof o !== "object" || o.v !== 1 || !o.name || typeof o.name !== "string") return null;
  return {
    name: o.name,
    minutes: toNum(o.min),
    rewatchMinutes: toNum(o.rw),
    movies: toNum(o.mov),
    shows: toNum(o.tv),
    episodes: toNum(o.ep),
    watchCount: toNum(o.wl),
    at: typeof o.at === "string" ? o.at : "",
  };
}

export function parseFriendInput(str) {
  const s = String(str ?? "").trim();
  let m = s.match(/#freund=(\d+)/);
  if (m) return m[1];
  m = s.match(/themoviedb\.org\/list\/(\d+)/);
  if (m) return m[1];
  return /^\d+$/.test(s) ? s : null;
}

export const buildFriendsDescription = (ids) => JSON.stringify({ friends: ids });

export function parseFriendsDescription(str) {
  try {
    const o = JSON.parse(str);
    return Array.isArray(o?.friends) ? o.friends.map(String) : [];
  } catch { return []; }
}
