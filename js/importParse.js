// Reine Import-Logik für Seh-Verläufe (kein DOM, kein fetch).
// Dateiinhalte sind fremde Eingaben: tolerant parsen, nie werfen.

// ---------- CSV ----------

function detectDelimiter(text) {
  const counts = { ",": 0, ";": 0, "\t": 0 };
  let inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') inQ = !inQ;
    else if (!inQ && (c === "\n" || c === "\r")) break;
    else if (!inQ && c in counts) counts[c]++;
  }
  let best = ",";
  for (const d of [";", "\t"]) if (counts[d] > counts[best]) best = d;
  return best;
}

/** CSV-Text → Zeilen. Trennzeichen (, ; Tab) aus der ersten Zeile, BOM weg, leere Zeilen weg. */
export function parseCsv(text) {
  if (typeof text !== "string") return [];
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  if (!text) return [];
  const delim = detectDelimiter(text);
  const rows = [];
  let row = [];
  let field = "";
  let inQ = false;
  let qStart = -1; // Position des offenen Anführungszeichens
  let qRows = 0;
  let qRow = null;
  const endRow = () => {
    row.push(field);
    field = "";
    if (row.some((f) => f.trim() !== "")) rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else inQ = false;
      } else field += c;
      if (inQ && i === text.length - 1) {
        // Nie geschlossen: danach kommt kein '"' mehr. Zurück und als Zeichen lesen.
        rows.length = qRows;
        row = qRow;
        field = '"';
        inQ = false;
        i = qStart;
      }
    } else if (c === '"' && field === "") {
      inQ = true;
      qStart = i;
      qRows = rows.length;
      qRow = row.slice();
      if (i === text.length - 1) { field = '"'; inQ = false; }
    } else if (c === delim) { row.push(field); field = ""; }
    else if (c === "\r") { if (text[i + 1] === "\n") i++; endRow(); }
    else if (c === "\n") endRow();
    else field += c;
  }
  if (field !== "" || row.length) endRow();
  return rows;
}

// ---------- Formaterkennung ----------

const TITLE_CANDIDATES = ["title", "titel", "program title", "content title", "series title", "show title", "video title"];
const SEASON_CANDIDATES = ["season", "staffel", "season number"];
const EPISODE_CANDIDATES = ["episode title", "episode", "folge", "episode name"];
const DATE_CANDIDATES = [
  "date", "datum", "playback start datetime", "start time", "date watched", "watched at",
  "watched on", "viewed at", "gesehen am", "last watched",
];

function findCol(heads, candidates) {
  for (const c of candidates) {
    const i = heads.indexOf(c);
    if (i >= 0) return i;
  }
  return null;
}

function findDateCol(heads) {
  const i = findCol(heads, DATE_CANDIDATES);
  if (i != null) return i;
  const j = heads.findIndex((h) => h.includes("date") || h.includes("datum"));
  return j >= 0 ? j : null;
}

/** Kopfzeile → {kind, titleCol, seasonCol, episodeCol, dateCol} (Indizes oder null). */
export function detectFormat(headers) {
  const heads = (Array.isArray(headers) ? headers : []).map((h) => String(h ?? "").trim().toLowerCase());
  while (heads.length && heads[heads.length - 1] === "") heads.pop(); // Excel: „Titel;Datum;“
  const base = { seasonCol: null, episodeCol: null, skipCol: null, profileCol: null };
  const pair = (a, b) => heads.length === 2 && heads.includes(a) && heads.includes(b);
  if (pair("title", "date") || pair("titel", "datum")) {
    const t = heads.indexOf("title") >= 0 ? heads.indexOf("title") : heads.indexOf("titel");
    return { kind: "netflix", titleCol: t, ...base, dateCol: 1 - t };
  }
  if (heads.includes("supplemental video type")) { // Netflix ViewingActivity.csv
    const idx = (h) => (heads.indexOf(h) >= 0 ? heads.indexOf(h) : null);
    return {
      kind: "netflix", titleCol: idx("title"), ...base, dateCol: idx("start time"),
      skipCol: idx("supplemental video type"), profileCol: idx("profile name"),
    };
  }
  const has = (words) => heads.some((h) => words.some((w) => h.includes(w)));
  let kind = "generic";
  if (has(["asin", "playback", "prime"])) kind = "prime";
  else if (has(["disney", "program", "content id"])) kind = "disney";
  return {
    kind,
    titleCol: findCol(heads, TITLE_CANDIDATES),
    seasonCol: findCol(heads, SEASON_CANDIDATES),
    episodeCol: findCol(heads, EPISODE_CANDIDATES),
    dateCol: findDateCol(heads),
    skipCol: null,
    profileCol: null,
  };
}

// ---------- Titel-Zerlegung ----------

// Nur Ziffern zählen: „Teil eins“ / „Part Two“ sind keine Marker.
// Stark (Staffel/Season/Miniserie): immer Serie. Schwach (Teil, Volume, …): nur mit Folgentext,
// sonst bleibt z. B. „Kill Bill: Volume 1“ oder „John Wick: Kapitel 4“ ein Film.
const STRONG_MARKER = /^(?:(?:staffel|season)\s*(\d{1,3})\b.*|(\d{1,3})\.\s*staffel)$/i;
const WEAK_MARKER = /^(?:teil|part|book|buch|volume|vol\.?|kapitel|chapter)\s*(\d{1,3})$/i;
const MINI_MARKER = /^(?:miniserie|mini-serie|limited series)$/i;

/** Wie splitTitle, zusätzlich `rest` (Text nach dem Marker), `marker` und `strong`. */
function splitParts(str) {
  const s = typeof str === "string" ? str.trim() : "";
  const parts = s.split(": ");
  for (let i = 1; i < parts.length; i++) {
    const seg = parts[i].trim();
    const strong = STRONG_MARKER.exec(seg);
    const m = strong || WEAK_MARKER.exec(seg);
    const mini = !m && MINI_MARKER.test(seg);
    if (!m && !mini) continue;
    const name = parts.slice(0, i).join(": ").trim();
    if (!name) break;
    return {
      name,
      season: m ? Number(m[1] ?? m[2]) : null,
      episodeLike: mini,
      marker: true,
      strong: !!strong || mini,
      rest: parts.slice(i + 1).join(": ").trim(),
    };
  }
  return { name: s, season: null, episodeLike: false, marker: false, strong: false, rest: "" };
}

/** „Serie: Staffel N: Folge“ → {name, season, episodeLike}. */
export function splitTitle(str) {
  const { name, season, episodeLike } = splitParts(str);
  return { name, season, episodeLike };
}

// ---------- Normalisierung, Datum, Hash ----------

/** Vergleichsform: klein, ohne Akzente/Satzzeichen, & = und = and. */
export function normTitle(s) {
  if (s == null) return "";
  return String(s)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/ß/g, "ss")
    .replace(/['’`´]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\bund\b/g, "and")
    .replace(/\s+/g, " ")
    .trim();
}

function isoDate(y, m, d) {
  if (y < 100) y += y < 70 ? 2000 : 1900;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** TT.MM.JJ(JJ), M/D/YY(YY) oder ISO → "JJJJ-MM-TT", sonst null. */
export function parseDate(s) {
  const t = typeof s === "string" ? s.trim() : "";
  let m = /^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})\b/.exec(t);
  if (m) return isoDate(+m[3], +m[2], +m[1]);
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})\b/.exec(t);
  if (m) return isoDate(+m[3], +m[1], +m[2]);
  m = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T\s])/.exec(t);
  if (m) return isoDate(+m[1], +m[2], +m[3]);
  return null;
}

/** FNV-1a 32 Bit über UTF-8, als 8-stelliges Hex. */
export function hashText(text) {
  const bytes = new TextEncoder().encode(String(text ?? ""));
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

// ---------- Gruppierung ----------

const cell = (row, col) => (col != null && Array.isArray(row) ? String(row[col] ?? "").trim() : "");
const PLACEHOLDER = /^(?:[-–—]?|n\/?a)$/i;
const realCell = (row, col) => {
  const v = cell(row, col);
  return PLACEHOLDER.test(v) ? "" : v;
};
const VIA_RANK = { single: 0, prefix: 1, column: 2, marker: 2 };

/** Profilnamen (ViewingActivity.csv) in Reihenfolge des ersten Auftretens. */
export function profilesOf(rows, fmt) {
  if (!fmt || fmt.profileCol == null || !Array.isArray(rows)) return [];
  const out = [];
  for (const row of rows) {
    const p = cell(row, fmt.profileCol);
    if (p && !out.includes(p)) out.push(p);
  }
  return out;
}

/**
 * Zeilen (ohne Kopfzeile) → Gruppen je Titel. opts.profile filtert nach Profil (falls profileCol).
 * Group = {name, kind: "tv"|"movie"|"unknown", maxSeason, episodes, lastDate ("JJJJ-MM-TT"|null),
 *          sourceTitles (max. 3), via: "marker"|"prefix"|"column"|"single", members (alle Original-
 *          titel), memberInfo ([{lastDate, episodes}] parallel zu members), singleKind (für splitGroup)}
 */
export function groupEntries(rows, fmt, opts = {}) {
  if (!fmt || fmt.titleCol == null || !Array.isArray(rows)) return [];
  const single = fmt.kind === "netflix" ? "movie" : "unknown";
  const byColumns = fmt.seasonCol != null || fmt.episodeCol != null;
  const profile = fmt.profileCol != null && opts?.profile ? opts.profile : null;
  const entries = [];
  for (const row of rows) {
    const title = cell(row, fmt.titleCol);
    if (!title) continue;
    if (fmt.skipCol != null && cell(row, fmt.skipCol)) continue; // Trailer, Vorschauen …
    if (profile && cell(row, fmt.profileCol) !== profile) continue;
    entries.push({ title, row, date: parseDate(cell(row, fmt.dateCol)), sp: splitParts(title) });
  }

  // Starker Marker, Folgentext oder Miniserie = sichere Serie. Schwacher Marker ganz am Ende
  // („Kill Bill: Volume 1“) zählt nur, wenn die Serie auch so vorkommt.
  const isEpisode = (sp) => sp.marker && (sp.strong || sp.rest !== "");
  const seriesNames = new Set();
  for (const e of entries) if (isEpisode(e.sp)) seriesNames.add(normTitle(e.sp.name));

  const prefixSeries = new Set();
  if (!byColumns) {
    const prefixRests = new Map();
    for (const e of entries) {
      if (e.sp.marker) continue;
      const i = e.title.indexOf(": ");
      if (i <= 0) continue;
      const p = normTitle(e.title.slice(0, i));
      if (!p || seriesNames.has(p)) continue;
      if (!prefixRests.has(p)) prefixRests.set(p, new Set());
      prefixRests.get(p).add(normTitle(e.title.slice(i + 2)));
    }
    for (const [p, rests] of prefixRests) {
      // „Mission: Impossible“ + „Mission: Impossible – …“: gleiches erstes Wort → Filmreihe, keine Serie.
      if (rests.size >= 2 && new Set([...rests].map((r) => r.split(" ")[0])).size >= 2) prefixSeries.add(p);
    }
  }

  const groups = new Map();
  const memberIdx = new Map(); // Gruppen-Schlüssel → (Originaltitel → Index), statt indexOf
  for (const e of entries) {
    const { sp, title } = e;
    const markerSeries = sp.marker && (isEpisode(sp) || seriesNames.has(normTitle(sp.name)));
    let name = title;
    let kind = single;
    let season = null;
    let source = title;
    let via = "single";
    if (byColumns) {
      const sCell = realCell(e.row, fmt.seasonCol);
      const epCell = realCell(e.row, fmt.episodeCol);
      const sNum = /\d+/.exec(sCell);
      if (markerSeries) name = sp.name;
      season = sNum && +sNum[0] > 0 ? +sNum[0] : markerSeries ? sp.season : null;
      if (sCell || epCell || markerSeries) { kind = "tv"; via = "column"; }
      if (epCell) source = `${title}: ${epCell}`;
    } else if (markerSeries) {
      name = sp.name;
      season = sp.season;
      kind = "tv";
      via = "marker";
    } else if (!sp.marker) {
      const i = title.indexOf(": ");
      const p = i > 0 ? normTitle(title.slice(0, i)) : "";
      if (p && (seriesNames.has(p) || prefixSeries.has(p))) {
        name = title.slice(0, i).trim();
        kind = "tv";
        via = seriesNames.has(p) ? "marker" : "prefix";
      }
    }
    const key = normTitle(name) || name;
    let g = groups.get(key);
    if (!g) {
      g = {
        name, kind, maxSeason: null, episodes: 0, lastDate: null, sourceTitles: [],
        via, members: [], memberInfo: [], singleKind: single,
      };
      groups.set(key, g);
      memberIdx.set(key, new Map());
    }
    if (kind === "tv") g.kind = "tv";
    if (VIA_RANK[via] > VIA_RANK[g.via]) g.via = via;
    if (season != null && (g.maxSeason == null || season > g.maxSeason)) g.maxSeason = season;
    g.episodes++;
    if (e.date && (!g.lastDate || e.date > g.lastDate)) g.lastDate = e.date;
    if (g.sourceTitles.length < 3 && !g.sourceTitles.includes(source)) g.sourceTitles.push(source);
    let mi = memberIdx.get(key).get(title);
    if (mi === undefined) {
      mi = g.members.push(title) - 1;
      memberIdx.get(key).set(title, mi);
      g.memberInfo.push({ lastDate: null, episodes: 0 });
    }
    const info = g.memberInfo[mi];
    info.episodes++;
    if (e.date && (!info.lastDate || e.date > info.lastDate)) info.lastDate = e.date;
  }
  return sortGroups([...groups.values()]);
}

// Stabil: mit Datum neueste zuerst, ohne Datum danach in Reihenfolge des Auftretens.
function sortGroups(list) {
  return list.sort((a, b) => {
    if (a.lastDate && b.lastDate) return a.lastDate < b.lastDate ? 1 : a.lastDate > b.lastDate ? -1 : 0;
    if (a.lastDate) return -1;
    if (b.lastDate) return 1;
    return 0;
  });
}

/** Gruppe wieder auflösen: ein Film (bzw. „unknown“) je Originaltitel. */
export function splitGroup(group) {
  const members = Array.isArray(group?.members) && group.members.length ? group.members : [group?.name ?? ""];
  const kind = group?.singleKind === "movie" ? "movie" : "unknown";
  return members.map((title, i) => {
    const info = group?.memberInfo?.[i] || {};
    return {
      name: title, kind, maxSeason: null,
      episodes: info.episodes || 1, lastDate: info.lastDate ?? null,
      sourceTitles: [title], via: "single", members: [title],
      memberInfo: [{ lastDate: info.lastDate ?? null, episodes: info.episodes || 1 }], singleKind: kind,
    };
  });
}

// ---------- Treffer-Auswahl ----------

/** TMDB-Multi-Suchergebnisse → {item, confident, alternatives (max. 5)}. Präfix-Gruppen nie sicher. */
export function pickMatch(results, group) {
  const list = (Array.isArray(results) ? results : [])
    .filter((r) => r && (r.media_type === "movie" || r.media_type === "tv"));
  if (!list.length) return { item: null, confident: false, alternatives: [] };
  const kind = group?.kind;
  const want = normTitle(group?.name);
  const typeOk = (r) => kind !== "tv" && kind !== "movie" ? true : r.media_type === kind;
  const exact = (r) => !!want && [r.title, r.name, r.original_title, r.original_name]
    .some((t) => t != null && normTitle(t) === want);
  const pop = (r) => (Number.isFinite(Number(r.popularity)) ? Number(r.popularity) : 0);
  const scored = list.map((r, i) => ({ r, i, t: typeOk(r) ? 1 : 0, x: exact(r) ? 1 : 0, p: pop(r) }));
  scored.sort((a, b) => b.t - a.t || b.x - a.x || b.p - a.p || a.i - b.i);
  const [best, ...rest] = scored;
  return {
    item: best.r,
    confident: best.t === 1 && best.x === 1 && group?.via !== "prefix",
    alternatives: rest.slice(0, 5).map((s) => s.r),
  };
}
