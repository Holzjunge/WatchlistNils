// Import-Vorschau: Einträge (Gruppe + gewählter Treffer + Sterne), Duplikate zusammenführen und
// der Entwurf im localStorage. Kein DOM; localStorage nur in readDraft/writeDraft/clearDraft.
import { isoDate } from "./stats.js";

export const DRAFT_KEY = "watchlist.importDraft"; // + ".<Konto>"; ohne Zusatz: alter gemeinsamer Platz
const draftKey = (account) => `${DRAFT_KEY}.${account ?? "none"}`;
const CORE_FIELDS = ["title", "name", "original_title", "original_name", "poster_path", "release_date", "first_air_date", "vote_average"];

/** Nur die Kerndaten eines TMDB-Treffers (für Anzeige, Entwurf und später normalizeResult). */
export function coreItem(r) {
  if (!r || !Number.isFinite(Number(r.id)) || (r.media_type !== "movie" && r.media_type !== "tv")) return null;
  const out = { id: Number(r.id), media_type: r.media_type };
  for (const k of CORE_FIELDS) if (r[k] != null && r[k] !== "") out[k] = r[k];
  return out;
}

export const itemKey = (r) => `${r.media_type}:${r.id}`;

let nextId = 1;
/** Gruppe + pickMatch-Ergebnis → Eintrag. include: null = Standard (übernehmen, außer schon gesehen). */
export function makeEntry(group, match = {}, failed = false) {
  const item = coreItem(match.item);
  return {
    id: nextId++,
    group,
    item,
    confident: !!(item && match.confident),
    alternatives: (match.alternatives || []).map(coreItem).filter(Boolean),
    rating: 0,
    include: null,
    failed: !!failed && !item,
  };
}

function mergeGroups(a, b) {
  const members = [...(a.members || [])];
  const memberInfo = [...(a.memberInfo || [])];
  (b.members || []).forEach((m, i) => {
    if (members.includes(m)) return;
    members.push(m);
    memberInfo.push(b.memberInfo?.[i] || { firstDate: null, lastDate: null, episodes: 1 });
  });
  const sourceTitles = [...(a.sourceTitles || [])];
  for (const t of b.sourceTitles || []) if (sourceTitles.length < 3 && !sourceTitles.includes(t)) sourceTitles.push(t);
  const seasons = [a.maxSeason, b.maxSeason].filter((s) => s != null);
  const dates = [a.firstDate, a.lastDate, b.firstDate, b.lastDate].filter(Boolean).sort();
  return {
    ...a,
    kind: a.kind === "tv" || b.kind === "tv" ? "tv" : a.kind,
    maxSeason: seasons.length ? Math.max(...seasons) : null,
    episodes: (a.episodes || 0) + (b.episodes || 0),
    firstDate: dates.length ? dates[0] : null,
    lastDate: dates.length ? dates[dates.length - 1] : null,
    sourceTitles,
    members,
    memberInfo,
  };
}

/**
 * Datum aus der Datei für den Kommentar: Serie a = erstes, b = letztes Datum; Film a = letztes Datum.
 * Ältere Entwürfe ohne firstDate: Serie beginnt am letzten Datum. → {from, to} (ISO oder null).
 */
function localToday() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function fileDates(group, mediaType, now = localToday()) {
  // Netflix-Zeiten sind UTC: abends im Westen kann „morgen“ drinstehen → auf heute kappen; vor 1900 = ohne Datum.
  const clean = (s) => {
    const d = isoDate(s);
    if (!d || d < "1900-01-01") return null;
    return d > now ? now : d;
  };
  const last = clean(group?.lastDate);
  if (!last) return { from: null, to: null };
  if (mediaType !== "tv") return { from: last, to: null };
  const first = clean(group?.firstDate) || last;
  return first < last ? { from: first, to: last } : { from: last, to: null };
}

/** b in a: höchste Staffel, Summe der Folgen; gesetzte Sterne/Häkchen bleiben erhalten. */
export function mergeEntry(a, b) {
  const seen = new Set([itemKey(a.item)]);
  const alternatives = [];
  for (const r of [...a.alternatives, b.item, ...b.alternatives]) {
    if (!r || seen.has(itemKey(r))) continue;
    seen.add(itemKey(r));
    alternatives.push(r);
  }
  const include = a.include === true || b.include === true ? true : a.include ?? b.include;
  return {
    ...a,
    group: mergeGroups(a.group, b.group),
    confident: a.confident || b.confident,
    alternatives: alternatives.slice(0, 5),
    rating: a.rating || b.rating,
    include,
  };
}

/** Einträge mit demselben TMDB-Titel zusammenführen (Reihenfolge des ersten Auftretens). */
export function mergeDuplicates(entries) {
  const out = [];
  const byKey = new Map();
  for (const e of entries) {
    if (!e.item) { out.push(e); continue; }
    const k = itemKey(e.item);
    if (!byKey.has(k)) { byKey.set(k, out.length); out.push(e); continue; }
    const i = byKey.get(k);
    out[i] = mergeEntry(out[i], e);
  }
  return out;
}

/**
 * Vom Nutzer gewählter Treffer r für entry (gilt als bestätigt). Eine manuelle Wahl gewinnt gegen automatische
 * (unsichere) Treffer: Andere unsichere Einträge mit demselben Titel verlieren ihn und fallen auf ihre nächste noch
 * freie Alternative zurück, sonst auf „nicht gefunden“. Nur bestätigte Einträge werden zusammengeführt.
 * Ändert die Einträge an Ort und Stelle. → {entries, kept (Eintrag mit dem Treffer), bumped: [Eintrag], merged}
 */
export function chooseMatch(entries, entry, r) {
  const item = coreItem(r);
  if (!item) return { entries, kept: entry, bumped: [], merged: false };
  const key = itemKey(item);
  const old = entry.item;
  Object.assign(entry, {
    item, confident: true, failed: false, include: null,
    alternatives: [old, ...entry.alternatives].filter((x) => x && itemKey(x) !== key).slice(0, 5),
  });
  const bumped = yieldToConfident(entries);
  const out = mergeDuplicates(entries);
  const kept = out.find((x) => x.item && itemKey(x.item) === key) || entry;
  return { entries: out, kept, bumped, merged: out.length < entries.length };
}

/**
 * Vor mergeDuplicates: Hat ein bestätigter Eintrag (manuell gewählt oder sicher erkannt) denselben Treffer wie ein
 * unsicherer, gewinnt der bestätigte. Der unsichere fällt auf seine nächste noch freie Alternative zurück, sonst auf
 * „nicht gefunden“; ein abgewähltes Häkchen bleibt dabei abgewählt. Ändert an Ort und Stelle. → [zurückgefallene Einträge]
 */
export function yieldToConfident(entries) {
  const sure = new Set(entries.filter((x) => x.item && x.confident).map((x) => itemKey(x.item)));
  const taken = new Set(entries.filter((x) => x.item).map((x) => itemKey(x.item)));
  const bumped = [];
  for (const x of entries) {
    if (x.confident || !x.item || !sure.has(itemKey(x.item))) continue;
    const lost = itemKey(x.item);
    const alts = x.alternatives.filter((a) => itemKey(a) !== lost);
    const next = alts.find((a) => !taken.has(itemKey(a))) || null;
    if (next) taken.add(itemKey(next));
    Object.assign(x, {
      item: next, confident: false, failed: false, alternatives: alts.filter((a) => a !== next),
      include: next && x.include === false ? false : null, // vom Nutzer abgewählt: bleibt abgewählt
    });
    bumped.push(x);
  }
  return bumped;
}

// ---------- Entwurf ----------

// Originaltitel braucht nur „Aufteilen“, und das gibt es nur für Präfix-Gruppen.
function trimGroup(g, maxMembers) {
  const keep = g.via === "prefix" ? Math.min(maxMembers, 50) : 0;
  const members = (g.members || []).slice(0, keep);
  // Gekürzte Präfix-Gruppen lassen sich nicht mehr vollständig aufteilen (sonst fielen Titel still weg).
  const truncated = !!g.truncated || (g.via === "prefix" && (g.members || []).length > keep);
  return {
    truncated,
    name: g.name, kind: g.kind, maxSeason: g.maxSeason ?? null, episodes: g.episodes || 1,
    firstDate: g.firstDate ?? null, lastDate: g.lastDate ?? null, via: g.via || "single", singleKind: g.singleKind || "unknown",
    sourceTitles: (g.sourceTitles || []).slice(0, 3),
    members, memberInfo: members.map((_, i) => g.memberInfo?.[i] || { firstDate: null, lastDate: null, episodes: 1 }),
  };
}

/** Sitzung {hash, account, fmt, profile, entries} → speicherbares Objekt (ohne alternatives). */
export function toDraft(session, maxMembers = 50) {
  return {
    v: 1,
    hash: session.hash,
    account: session.account ?? null,
    fmt: session.fmt,
    profile: session.profile ?? null,
    at: Date.now(),
    entries: session.entries.map((e) => ({
      g: trimGroup(e.group, maxMembers),
      item: e.item,
      c: e.confident ? 1 : 0,
      r: e.rating || 0,
      i: e.include,
      f: e.failed ? 1 : 0,
    })),
    ...(session.backfill === false ? { nd: 0 } : {}), // „Datum nachtragen“ ausgeschaltet
  };
}

const str = (v) => (typeof v === "string" ? v : "");

/** Gespeicherter Entwurf → Sitzung; kaputte Teile werden verworfen, nie geworfen. */
export function fromDraft(d) {
  if (!d || d.v !== 1 || typeof d.hash !== "string" || !Array.isArray(d.entries)) return null;
  const entries = [];
  for (const raw of d.entries) {
    const g = raw?.g;
    if (!g || !str(g.name)) continue;
    // Originaltitel und ihre Infos paarweise übernehmen (kaputte Paare fallen gemeinsam weg).
    const members = [];
    const memberInfo = [];
    if (Array.isArray(g.members)) {
      g.members.forEach((m, i) => {
        if (typeof m !== "string") return;
        const info = Array.isArray(g.memberInfo) ? g.memberInfo[i] : null;
        members.push(m);
        const lastDate = isoDate(info?.lastDate);
        memberInfo.push({
          firstDate: isoDate(info?.firstDate) || lastDate,
          lastDate,
          episodes: Number.isInteger(info?.episodes) && info.episodes > 0 ? info.episodes : 1,
        });
      });
    }
    const group = {
      name: g.name,
      kind: ["tv", "movie", "unknown"].includes(g.kind) ? g.kind : "unknown",
      maxSeason: Number.isInteger(g.maxSeason) && g.maxSeason > 0 ? g.maxSeason : null,
      episodes: Number.isInteger(g.episodes) && g.episodes > 0 ? g.episodes : 1,
      firstDate: isoDate(g.firstDate) || isoDate(g.lastDate),
      lastDate: isoDate(g.lastDate),
      via: ["marker", "prefix", "column", "single"].includes(g.via) ? g.via : "single",
      singleKind: g.singleKind === "movie" ? "movie" : "unknown",
      sourceTitles: Array.isArray(g.sourceTitles) ? g.sourceTitles.filter((t) => typeof t === "string").slice(0, 3) : [],
      members,
      memberInfo,
      truncated: g.truncated === true,
    };
    const e = makeEntry(group, { item: raw.item, confident: raw.c === 1 }, raw.f === 1);
    e.rating = Number.isInteger(raw.r) && raw.r >= 0 && raw.r <= 10 ? raw.r : 0;
    e.include = typeof raw.i === "boolean" ? raw.i : null;
    entries.push(e);
  }
  return {
    hash: d.hash, account: d.account ?? null, fmt: d.fmt && typeof d.fmt === "object" ? d.fmt : null,
    profile: str(d.profile) || null, entries, backfill: d.nd !== 0,
  };
}

/** Entwurf dieses Kontos (je Konto ein eigener Platz; ein Entwurf eines anderen Kontos wird nicht angeboten). */
export function readDraft(account) {
  for (const key of [draftKey(account), DRAFT_KEY]) {
    try {
      const raw = localStorage.getItem(key);
      const d = raw ? fromDraft(JSON.parse(raw)) : null;
      if (d && d.account === (account ?? null)) return d;
    } catch { /* kaputt oder gesperrt: nächsten Platz prüfen */ }
  }
  return null;
}

/** Alter gemeinsamer Platz: nur entfernen, wenn er diesem Konto gehört. */
function dropLegacy(account) {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (raw && JSON.parse(raw)?.account === (account ?? null)) localStorage.removeItem(DRAFT_KEY);
  } catch { /* egal */ }
}

/** Speichert die Sitzung; bei zu wenig Platz mit weniger Originaltiteln. false = ging nicht. */
export function writeDraft(session) {
  for (const max of [50, 10, 0]) {
    try {
      localStorage.setItem(draftKey(session.account), JSON.stringify(toDraft(session, max)));
      dropLegacy(session.account);
      return true;
    } catch { /* zu groß oder gesperrt: kleiner versuchen */ }
  }
  return false;
}

export function clearDraft(account) {
  try { localStorage.removeItem(draftKey(account)); } catch { /* egal */ }
  dropLegacy(account);
}

/** Für „Angefangenen Import fortsetzen (N Titel, M bewertet)“. */
export function draftSummary(session) {
  return { titles: session.entries.length, rated: session.entries.filter((e) => e.rating > 0).length };
}

// ---------- Offene Staffel-Kommentare ----------
// Bewertung gespeichert, Kommentar noch nicht: überlebt Neuladen/Abmelden und wird später nachgeholt.
export const PENDING_KEY = "watchlist.importPending";
const pendingKey = (account) => `${PENDING_KEY}.${account ?? "none"}`; // je Konto ein eigener Speicherplatz

/** [{key, mediaType, id, seasons, count, from, to, base, at}] dieses Kontos; kaputte Einträge fallen weg.
 * base: Kommentar beim Vormerken (ändert er sich inzwischen, ist der Eintrag veraltet), at: Zeitpunkt. */
export function readPending(account) {
  try {
    const d = JSON.parse(localStorage.getItem(pendingKey(account)));
    if (!d || d.account !== (account ?? null) || !Array.isArray(d.items)) return [];
    return d.items.filter((p) => p && (p.mediaType === "movie" || p.mediaType === "tv") && Number.isInteger(p.id)
      && p.key === `${p.mediaType}:${p.id}` && (p.seasons === null || (Number.isInteger(p.seasons) && p.seasons > 0))
      && Number.isInteger(p.count) && p.count >= 1)
      .map((p) => ({
        ...p, base: typeof p.base === "string" ? p.base : null, at: Number.isFinite(p.at) ? p.at : 0,
        ...("from" in p ? { from: isoDate(p.from), to: isoDate(p.to) } : {}), // ältere Einträge: ohne from (→ base)
      }));
  } catch {
    return [];
  }
}

export function writePending(account, items) {
  try {
    if (items.length) localStorage.setItem(pendingKey(account), JSON.stringify({ account: account ?? null, items }));
    else localStorage.removeItem(pendingKey(account));
  } catch { /* Speicher voll oder gesperrt */ }
}
