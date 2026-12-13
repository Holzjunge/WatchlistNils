import { test } from "node:test";
import assert from "node:assert/strict";
import { groupProviders, normalizeResult, searchResults, applyFilters, providerOptions } from "../js/logic.js";

const P = (id, name, prio = 1, logo = "/l.png") => ({ provider_id: id, provider_name: name, logo_path: logo, display_priority: prio });

test("groupProviders: flatrate not repeated in rent/buy, sorted, free merged", () => {
  const wp = { results: { DE: {
    link: "https://tmdb/x",
    flatrate: [P(8, "Netflix", 2), P(9, "Prime", 1)],
    rent: [P(8, "Netflix"), P(2, "Apple", 3)],
    buy: [P(8, "Netflix"), P(3, "Google")],
    free: [P(5, "ARD")],
    ads: [P(5, "ARD"), P(6, "Pluto", 0, null)],
  } } };
  const g = groupProviders(wp);
  assert.deepEqual(g.flatrate.map(p => p.id), [9, 8]);
  assert.deepEqual(g.rent.map(p => p.id), [2]);
  assert.deepEqual(g.buy.map(p => p.id), [3]);
  assert.deepEqual(g.free.map(p => p.id), [6, 5]);
  assert.equal(g.free[0].logo, null);
  assert.equal(g.flatrate[0].logo, "https://image.tmdb.org/t/p/w92/l.png");
  assert.equal(g.link, "https://tmdb/x");
});

test("groupProviders: missing region or input -> empty", () => {
  const empty = { flatrate: [], free: [], rent: [], buy: [], link: null };
  assert.deepEqual(groupProviders({ results: { US: {} } }), empty);
  assert.deepEqual(groupProviders(undefined), empty);
  assert.deepEqual(groupProviders(null), empty);
});

test("normalizeResult: movie and tv", () => {
  const m = normalizeResult({ id: 1, media_type: "movie", title: "A", release_date: "2020-05-01", poster_path: "/p.jpg", vote_average: 7.456, overview: "o" });
  assert.deepEqual(m, { id: 1, mediaType: "movie", title: "A", year: "2020", date: "2020-05-01", poster: "https://image.tmdb.org/t/p/w342/p.jpg", rating: 7.5, overview: "o", genreIds: [], voteCount: 0, popularity: 0 });
  const g = normalizeResult({ id: 3, media_type: "movie", title: "C", genre_ids: [18, "x", 80], vote_count: 1200, popularity: 33.5 });
  assert.deepEqual([g.genreIds, g.voteCount, g.popularity], [[18, 80], 1200, 33.5]);
  const t = normalizeResult({ id: 2, media_type: "tv", name: "B", first_air_date: "2019-01-01", vote_average: 0 });
  assert.equal(t.title, "B");
  assert.equal(t.year, "2019");
  assert.equal(t.poster, null);
  assert.equal(t.rating, null);
  assert.equal(t.overview, "");
  assert.equal(normalizeResult({ id: 3, media_type: "movie", title: "C", release_date: "" }).year, null);
});

test("searchResults: drops persons", () => {
  const r = searchResults([{ id: 1, media_type: "person", name: "X" }, { id: 2, media_type: "movie", title: "M" }]);
  assert.deepEqual(r.map(x => x.id), [2]);
});

test("applyFilters and providerOptions", () => {
  const prov = (ids) => ({ flatrate: ids.map(id => ({ id, name: "n" + id })), free: [], rent: [], buy: [], link: null });
  const items = [
    { id: 1, mediaType: "movie", providers: prov([8]) },
    { id: 2, mediaType: "tv", providers: prov([8]) },
    { id: 3, mediaType: "tv", providers: prov([9]) },
    { id: 4, mediaType: "tv" },
    { id: 5, mediaType: "tv", providers: { ...prov([]), free: [{ id: 8, name: "n8" }] } },
  ];
  assert.deepEqual(applyFilters(items, { type: "tv", provider: 8 }).map(i => i.id), [2, 5]);
  assert.deepEqual(applyFilters(items, { type: "all", provider: null }).map(i => i.id), [1, 2, 3, 4, 5]);
  assert.deepEqual(applyFilters(items, { type: "movie", provider: null }).map(i => i.id), [1]);
  assert.deepEqual(providerOptions(items).map(p => p.id), [8, 9]);
});
