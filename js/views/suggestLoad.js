// Anfragen der Vorschläge (über den gemeinsamen Pool, etwa 30 beim ersten Laden): /recommendations für 16 + 4 Seeds
// (die ersten 6 auch Seite 2), /discover/movie und /discover/tv mit den besten Profil-Genres (je 2 Seiten),
// /trending und die Genre-Listen (gecacht). „Mehr laden“ holt weitere Seeds und Discover-Seiten. Kein DOM.
import { searchResults } from "../logic.js";
import { TASTE, pickSeeds, seedOrder, tasteProfile, genreNameMap } from "../taste.js";
import { gatherCandidates, discoverParams } from "../suggest.js";
import { state, keyOf } from "../state.js";
import { pooled, today } from "../actions.js";
import { getRuntimeInfo } from "../runtimeCache.js";
import { loadGenres, dislikeList, hiddenGenres } from "../mySuggestPrefs.js";

const MAX_DISCOVER_PAGES = 5;

/** Kurzdaten (Genres) eines gesehenen Titels: aus der Laufzeit-Statistik, sonst aus deren Cache, sonst null. */
export const infoOf = (key) => state.seenRuntime.get(key)?.info ?? getRuntimeInfo(key);

function requester() {
  const ctx = { authErr: null };
  ctx.guard = (err) => { if (err?.status === 401) ctx.authErr ||= err; return err?.status !== 401; };
  ctx.call = (fn) => pooled(() => (ctx.authErr ? [] : fn()));
  return ctx;
}

/** Empfehlungen je Seed (pages: Seiten je Seed). → Anzahl Seeds, deren erste Seite fehlschlug. */
async function fetchRecs(ctx, seeds, recLists, pagesFor) {
  let failed = 0;
  await Promise.all(seeds.map(async (s, i) => {
    const [type, id] = s.key.split(":");
    const results = await Promise.all(pagesFor(s, i).map(async (page) => {
      try {
        return searchResults(await ctx.call(() => state.client.getRecommendations(type, Number(id), page)));
      } catch (err) {
        ctx.guard(err);
        return page === 1 ? null : [];
      }
    }));
    if (results[0] == null) failed++;
    recLists[s.key] = results.flatMap((r) => r || []);
  }));
  return failed;
}

/** Discover-Seiten für beide Typen. → {items, failed: Anzahl fehlgeschlagener Anfragen, total} */
async function fetchDiscover(ctx, params, pages) {
  const jobs = [];
  for (const type of ["movie", "tv"]) for (const page of pages) jobs.push({ type, page });
  let failed = 0;
  const lists = await Promise.all(jobs.map(async ({ type, page }) => {
    try {
      return searchResults(await ctx.call(() => state.client.getDiscover(type, params[type], page)));
    } catch (err) {
      ctx.guard(err);
      failed++;
      return [];
    }
  }));
  return { items: lists.flat(), failed, total: jobs.length };
}

/**
 * Erstes Laden. → {authErr} | {allFailed: true} | {data}. data enthält alles für die Bewertung (js/views/suggest.js)
 * und für „Mehr laden“ (fetchMoreSuggestions).
 */
export async function fetchSuggestions() {
  const ctx = requester();
  const now = Date.now();
  const hasSeen = state.seen.length > 0;
  const account = state.settings.accountId;
  const day = today();
  const watchlist = state.items.map((it) => ({ key: keyOf(it), title: it.title }));
  const seeds = hasSeen ? pickSeeds(state.seen, { day, account, now, watchlist }) : [];
  const seedInfo = new Map(seeds.map((s) => [s.key, { title: s.title, origin: s.origin }]));
  const order = hasSeen ? seedOrder(state.seen, { day, account, now }) : [];
  const recLists = {};

  const recsJob = fetchRecs(ctx, seeds, recLists, (s, i) => (i < TASTE.PAGE2_SEEDS && s.origin === "seen" ? [1, 2] : [1]));
  let trending = [];
  let trendFailed = false;
  const trendJob = ctx.call(() => state.client.getTrending()).then((raw) => { trending = searchResults(raw); },
    (err) => { ctx.guard(err); trendFailed = true; });

  // Profil für die Discover-Filter: braucht die Genre-Listen (Namen → IDs, alle IDs je Typ).
  const genres = await loadGenres().catch((err) => { ctx.guard(err); return { movie: [], tv: [] }; });
  const names = genreNameMap(genres.movie, genres.tv);
  const allGenres = [...new Set([...genres.movie, ...genres.tv].map((g) => g.id))];
  const hidden = hiddenGenres();
  const profile = tasteProfile({ seen: state.seen, info: infoOf, names, allGenres, dislikes: dislikeList(), hidden });
  const params = {
    movie: discoverParams("movie", profile, { typeGenres: genres.movie.map((g) => g.id), hidden, now }),
    tv: discoverParams("tv", profile, { typeGenres: genres.tv.map((g) => g.id), hidden, now }),
  };
  const [seedsFailed, disc] = await Promise.all([recsJob, fetchDiscover(ctx, params, [1, 2]), trendJob]);
  if (ctx.authErr) return { authErr: ctx.authErr };
  const freshFailed = trendFailed && disc.failed === disc.total;
  if (freshFailed && (!seeds.length || seedsFailed === seeds.length)) return { allFailed: true };

  const genreNames = new Map();
  for (const g of [...genres.movie, ...genres.tv]) if (!genreNames.has(g.id)) genreNames.set(g.id, g.name);
  const data = {
    account, now, hasSeen, names, genreNames, allGenres, params, order, recLists, trending,
    seeds: seedInfo, seedList: seeds, seedCount: seeds.length, seedsFailed, freshFailed,
    discover: disc.items, discPage: 2, nextSeed: seeds.filter((s) => s.origin === "seen").length,
    known: new Set([...state.items.map(keyOf), ...state.seen.map((s) => s.key)]),
    cands: [],
  };
  data.canFetchMore = () => data.hasSeen && (data.nextSeed < data.order.length || data.discPage < MAX_DISCOVER_PAGES);
  regather(data);
  return { data };
}

function regather(data) {
  data.cands = gatherCandidates({ seeds: data.seedList, recLists: data.recLists, discover: data.discover, trending: data.trending });
}

/** „Mehr laden“ bei leerem Vorrat: die nächsten Seeds (Seite 1) und die nächste Discover-Seite. → {added, authErr} */
export async function fetchMoreSuggestions(data) {
  const ctx = requester();
  const before = data.cands.length;
  const next = data.order.slice(data.nextSeed, data.nextSeed + TASTE.MORE_SEEDS).filter((s) => !data.seeds.has(s.key));
  data.nextSeed += TASTE.MORE_SEEDS;
  const page = data.discPage < MAX_DISCOVER_PAGES ? data.discPage + 1 : null;
  if (page) data.discPage = page;
  for (const s of next) data.seeds.set(s.key, { title: s.title, origin: s.origin });
  data.seedList = [...data.seedList, ...next];
  const [, disc] = await Promise.all([
    fetchRecs(ctx, next, data.recLists, () => [1]),
    page ? fetchDiscover(ctx, data.params, [page]) : { items: [] },
  ]);
  if (ctx.authErr) return { added: 0, authErr: ctx.authErr };
  data.discover = [...data.discover, ...disc.items];
  regather(data);
  return { added: data.cands.length - before, authErr: null };
}
