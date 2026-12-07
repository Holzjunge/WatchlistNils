import { test } from "node:test";
import assert from "node:assert/strict";
import { sortItems, SORT_KEYS, validSortKey, runtimeFromDetails } from "../js/logic.js";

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

test("sortItems: year newest first, ties stable, missing at the end", () => {
  assert.equal(keys(sortItems(items, "year")), "fbdaec");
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
