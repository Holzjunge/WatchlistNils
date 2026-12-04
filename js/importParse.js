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
    } else if (c === '"') inQ = true;
    else if (c === delim) { row.push(field); field = ""; }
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
  const pair = (a, b) => heads.length === 2 && heads.includes(a) && heads.includes(b);
  if (pair("title", "date") || pair("titel", "datum")) {
    const t = heads.indexOf("title") >= 0 ? heads.indexOf("title") : heads.indexOf("titel");
    return { kind: "netflix", titleCol: t, seasonCol: null, episodeCol: null, dateCol: 1 - t };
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
  };
}

// ---------- Titel-Zerlegung ----------

// Nur Ziffern zählen: „Teil eins“ / „Part Two“ sind keine Marker.
const SEASON_MARKER = /^(?:staffel|season|teil|part|book|buch|volume|vol\.?|kapitel|chapter)\s*(\d{1,3})$/i;
const MINI_MARKER = /^(?:miniserie|mini-serie|limited series)$/i;

/** Wie splitTitle, zusätzlich `rest` (Text nach dem Marker, z. B. Folgentitel) und `marker`. */
function splitParts(str) {
  const s = typeof str === "string" ? str.trim() : "";
  const parts = s.split(": ");
  for (let i = 1; i < parts.length; i++) {
    const seg = parts[i].trim();
    const m = SEASON_MARKER.exec(seg);
    const mini = !m && MINI_MARKER.test(seg);
    if (!m && !mini) continue;
    const name = parts.slice(0, i).join(": ").trim();
    if (!name) break;
    return {
      name,
      season: m ? Number(m[1]) : null,
      episodeLike: mini,
      marker: true,
      rest: parts.slice(i + 1).join(": ").trim(),
    };
  }
  return { name: s, season: null, episodeLike: false, marker: false, rest: "" };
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

/**
 * Zeilen (ohne Kopfzeile) → Gruppen je Titel.
 * Group = {name, kind: "tv"|"movie"|"unknown", maxSeason, episodes, lastDate ("JJJJ-MM-TT"|null), sourceTitles}
 */
export function groupEntries(rows, fmt) {
  if (!fmt || fmt.titleCol == null || !Array.isArray(rows)) return [];
  const single = fmt.kind === "netflix" ? "movie" : "unknown";
  const byColumns = fmt.seasonCol != null || fmt.episodeCol != null;
  const entries = [];
  for (const row of rows) {
    const title = cell(row, fmt.titleCol);
    if (!title) continue;
    entries.push({ title, row, date: parseDate(cell(row, fmt.dateCol)), sp: splitParts(title) });
  }

  // Marker mit Folgentext (oder Miniserie) = sichere Serie. Marker ganz am Ende
  // („Kill Bill: Volume 1“) zählt nur, wenn die Serie auch mit Folgen vorkommt.
  const isEpisode = (sp) => sp.marker && (sp.rest !== "" || sp.episodeLike);
  const seriesNames = new Set();
  for (const e of entries) if (isEpisode(e.sp)) seriesNames.add(normTitle(e.sp.name));

  const seriesPrefixes = new Set(seriesNames);
  if (!byColumns) {
    const prefixRests = new Map();
    for (const e of entries) {
      if (e.sp.marker) continue;
      const i = e.title.indexOf(": ");
      if (i <= 0) continue;
      const p = normTitle(e.title.slice(0, i));
      if (!p) continue;
      if (!prefixRests.has(p)) prefixRests.set(p, new Set());
      prefixRests.get(p).add(normTitle(e.title.slice(i + 2)));
    }
    for (const [p, rests] of prefixRests) if (rests.size >= 2) seriesPrefixes.add(p);
  }

  const groups = new Map();
  for (const e of entries) {
    const { sp, title } = e;
    const markerSeries = sp.marker && (isEpisode(sp) || seriesNames.has(normTitle(sp.name)));
    let name = title;
    let kind = single;
    let season = null;
    let source = title;
    if (byColumns) {
      const sCell = cell(e.row, fmt.seasonCol);
      const epCell = cell(e.row, fmt.episodeCol);
      const sNum = /\d+/.exec(sCell);
      if (markerSeries) name = sp.name;
      season = sNum && +sNum[0] > 0 ? +sNum[0] : markerSeries ? sp.season : null;
      if (sCell || epCell || markerSeries) kind = "tv";
      if (epCell) source = `${title}: ${epCell}`;
    } else if (markerSeries) {
      name = sp.name;
      season = sp.season;
      kind = "tv";
    } else if (!sp.marker) {
      const i = title.indexOf(": ");
      if (i > 0 && seriesPrefixes.has(normTitle(title.slice(0, i)))) {
        name = title.slice(0, i).trim();
        kind = "tv";
      }
    }
    const key = normTitle(name) || name;
    let g = groups.get(key);
    if (!g) {
      g = { name, kind, maxSeason: null, episodes: 0, lastDate: null, sourceTitles: [] };
      groups.set(key, g);
    }
    if (kind === "tv") g.kind = "tv";
    if (season != null && (g.maxSeason == null || season > g.maxSeason)) g.maxSeason = season;
    g.episodes++;
    if (e.date && (!g.lastDate || e.date > g.lastDate)) g.lastDate = e.date;
    if (g.sourceTitles.length < 3 && !g.sourceTitles.includes(source)) g.sourceTitles.push(source);
  }

  // Stabil: mit Datum neueste zuerst, ohne Datum danach in Reihenfolge des Auftretens.
  return [...groups.values()].sort((a, b) => {
    if (a.lastDate && b.lastDate) return a.lastDate < b.lastDate ? 1 : a.lastDate > b.lastDate ? -1 : 0;
    if (a.lastDate) return -1;
    if (b.lastDate) return 1;
    return 0;
  });
}

// ---------- Treffer-Auswahl ----------

/** TMDB-Multi-Suchergebnisse → {item, confident, alternatives (max. 5)}. */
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
    confident: best.t === 1 && best.x === 1,
    alternatives: rest.slice(0, 5).map((s) => s.r),
  };
}
