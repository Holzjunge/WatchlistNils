import { test } from "node:test";
import assert from "node:assert/strict";
import { sortItems, SORT_KEYS, SORT_LABELS, validSortKey, runtimeFromDetails, normalizeResult, releaseLabel } from "../js/logic.js";

// Grundreihenfolge: a (zuletzt hinzugefügt) … f
const items = [
  { key: "a", title: "Zorro", year: "2001", rating: 7.5, userRating: 6 },
  { key: "b", title: "Ärger im Paradies", year: "2019", rating: null, userRating: null },
  { key: "c", title: "alien", year: null, rating: 8.1, userRating: 9 },
  { key: "d", title: "Babylon", year: "2019", rating: 7.5, userRating: 9 },
  { key: "e", title: "", year: "1999", rating: 0, userRating: 0 },
  { key: "f", title: "Öl", year: "2024", rating: 6.2, userRating: 3 },
];
const keys = (list) => list.map((x) => x.key).join("");
const runtimes = { a: 120, b: 45, c: null, d: 45, e: 0, f: 90 };
const ctx = { runtimeOf: (it) => runtimes[it.key] };

test("sortItems: added and unknown keys keep the base order and return a copy", () => {
  const out = sortItems(items, "added");
  assert.equal(keys(out), "abcdef");
  assert.notEqual(out, items);
  assert.equal(keys(sortItems(items, "quatsch")), "abcdef");
  assert.deepEqual(sortItems(null, "az"), []);
});

test("sortItems: tmdb descending, ties stable, missing/0 at the end in base order", () => {
  assert.equal(keys(sortItems(items, "tmdb")), "cadfbe");
});

test("sortItems: mine descending (0 is a value), missing at the end", () => {
  assert.equal(keys(sortItems(items, "mine")), "cdafeb");
});

test("sortItems: runtime ascending via ctx, missing/0 at the end; without ctx all missing", () => {
  assert.equal(keys(sortItems(items, "runtime", ctx)), "bdface");
  assert.equal(keys(sortItems(items, "runtime")), "abcdef");
});

test("sortItems: newest/oldest by year when there is no exact date, missing at the end", () => {
  assert.equal(keys(sortItems(items, "newest")), "fbdaec");
  assert.equal(keys(sortItems(items, "oldest")), "eabdfc");
});

// Genaues Datum: gleiche Jahre werden nach Tag geordnet, Titel nur mit Jahr stehen hinter den datierten desselben
// Jahres (bei „Neueste“), Zukunftsdaten zuerst, ohne Datum und Jahr am Ende.
const dated = [
  { key: "a", date: "2019-03-01", year: "2019" },
  { key: "b", date: "2019-11-20", year: "2019" },
  { key: "c", date: null, year: "2019" },
  { key: "d", date: "2027-03-14", year: "2027" }, // noch nicht erschienen
  { key: "e", date: null, year: null },
  { key: "f", date: "2024-01-05", year: "2024" },
  { key: "g", date: "2019-11-20", year: "2019" }, // gleiches Datum wie b → stabil
  { key: "h", date: "kaputt", year: "2001" }, // ungültiges Datum → Jahr
];

test("sortItems: newest by exact release date, upcoming titles on top, ties stable, undated at the end", () => {
  assert.equal(keys(sortItems(dated, "newest")), "dfbgache");
});

test("sortItems: oldest by exact release date, undated at the end", () => {
  assert.equal(keys(sortItems(dated, "oldest")), "hcabgfde");
});

test("SORT_KEYS: „year“ replaced by „newest“ and „oldest“, all keys labelled without arrows", () => {
  assert.deepEqual(SORT_KEYS.list, ["added", "tmdb", "runtime", "newest", "oldest", "az"]);
  assert.deepEqual(SORT_KEYS.seen, ["added", "tmdb", "mine", "runtime", "newest", "oldest", "az"]);
  for (const k of SORT_KEYS.seen) assert.ok(SORT_LABELS[k] && !/[→←]/.test(SORT_LABELS[k]), k);
  assert.equal(SORT_LABELS.newest, "Neueste zuerst");
  assert.equal(SORT_LABELS.oldest, "Älteste zuerst");
});

test("validSortKey: a stored „year“ becomes „newest“", () => {
  assert.equal(validSortKey("list", "year"), "newest");
  assert.equal(validSortKey("seen", "year"), "newest");
  assert.equal(validSortKey("list", "oldest"), "oldest");
});

test("normalizeResult: keeps the exact date (YYYY-MM-DD) or null", () => {
  assert.equal(normalizeResult({ id: 1, media_type: "movie", title: "A", release_date: "2027-03-14" }).date, "2027-03-14");
  assert.equal(normalizeResult({ id: 2, media_type: "tv", name: "B", first_air_date: "2019-01-02" }).date, "2019-01-02");
  assert.equal(normalizeResult({ id: 3, media_type: "movie", title: "C", release_date: "" }).date, null);
  assert.equal(normalizeResult({ id: 4, media_type: "movie", title: "D", release_date: "2020" }).date, null);
  assert.equal(normalizeResult({ id: 5, media_type: "movie", title: "E" }).date, null);
});

test("releaseLabel: upcoming titles „ab TT.MM.JJJJ“, otherwise the year", () => {
  assert.equal(releaseLabel({ date: "2027-03-14", year: "2027" }, "2026-12-07"), "ab 14.03.2027");
  assert.equal(releaseLabel({ date: "2026-12-08", year: "2026" }, "2026-12-07"), "ab 08.12.2026");
  assert.equal(releaseLabel({ date: "2026-12-07", year: "2026" }, "2026-12-07"), "2026"); // heute erschienen
  assert.equal(releaseLabel({ date: "2019-11-20", year: "2019" }, "2026-12-07"), "2019");
  assert.equal(releaseLabel({ date: null, year: "2030" }, "2026-12-07"), "2030");
  assert.equal(releaseLabel({ date: null, year: null }, "2026-12-07"), null);
  assert.equal(releaseLabel({}, "2026-12-07"), null);
});

test("sortItems: az with German collation (umlauts, case-insensitive), empty title at the end", () => {
  assert.equal(keys(sortItems(items, "az")), "cbdfae");
  const same = [{ key: "x", title: "Dune" }, { key: "y", title: "dune" }, { key: "z", title: "Düne" }];
  assert.equal(keys(sortItems(same, "az")), "xyz"); // gleich bis auf Groß/klein → stabil
  const nums = [{ key: "t", title: "Saw 10" }, { key: "s", title: "Saw 2" }];
  assert.equal(keys(sortItems(nums, "az")), "st"); // Zahlen nach Wert
});

test("sortItems: does not mutate the input", () => {
  const copy = items.map((x) => x.key).join("");
  sortItems(items, "az");
  sortItems(items, "runtime", ctx);
  assert.equal(keys(items), copy);
});

test("validSortKey: per tab, mine only on Gesehen, garbage → added", () => {
  assert.equal(validSortKey("list", "tmdb"), "tmdb");
  assert.equal(validSortKey("list", "mine"), "added");
  assert.equal(validSortKey("seen", "mine"), "mine");
  assert.equal(validSortKey("seen", null), "added");
  assert.equal(validSortKey("seen", "__proto__"), "added");
  assert.equal(validSortKey("x", "az"), "added");
  assert.equal(SORT_KEYS.list[0], "added");
});

test("runtimeFromDetails: movie runtime, series episode length with fallbacks", () => {
  assert.equal(runtimeFromDetails("movie", { runtime: 166 }), 166);
  assert.equal(runtimeFromDetails("movie", { runtime: 0 }), null);
  assert.equal(runtimeFromDetails("movie", null), null);
  assert.equal(runtimeFromDetails("tv", { episode_run_time: [0, 42] }), 42);
  assert.equal(runtimeFromDetails("tv", { episode_run_time: [], last_episode_to_air: { runtime: 51 } }), 51);
  assert.equal(runtimeFromDetails("tv", { episode_run_time: [], next_episode_to_air: { runtime: 30 } }), 30);
  assert.equal(runtimeFromDetails("tv", { episode_run_time: "x" }), null);
});
