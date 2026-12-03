import { test } from "node:test";
import assert from "node:assert/strict";
import { scoreRecommendations, pickSeeds } from "../js/suggest.js";

const it = (mediaType, id, title) => ({ id, mediaType, title });

test("scoreRecommendations: scoring, because, exclusion, limits", () => {
  const seeds = [
    { key: "movie:1", title: "A", weight: 3 },
    { key: "tv:2", title: "B", weight: 2 },
    { key: "tv:9", title: "Zero", weight: 0 },
  ];
  const recLists = {
    "movie:1": [it("movie", 10, "X"), it("movie", 11, "Y"), it("movie", 12, "Seen")],
    "tv:2": [it("movie", 10, "X"), it("tv", 20, "Z")],
    "tv:9": [it("tv", 30, "Ignored")],
  };
  const trending = [it("movie", 11, "Y"), it("tv", 40, "T"), it("tv", 20, "Z"), it("movie", 12, "Seen"), it("tv", 41, "T2")];
  const r = scoreRecommendations(seeds, recLists, trending, new Set(["movie:12"]));
  assert.deepEqual(r.forYou.map((c) => [c.id, c.score]), [[10, 5], [11, 4], [20, 3]]);
  assert.equal(r.forYou[0].because, "A");
  assert.equal(r.forYou[2].because, "B");
  assert.deepEqual(r.trending.map((c) => c.id), [40, 41]);
});

test("scoreRecommendations: caps", () => {
  const list = Array.from({ length: 60 }, (_, i) => it("movie", i, "m" + i));
  const trend = Array.from({ length: 60 }, (_, i) => it("tv", i, "t" + i));
  const r = scoreRecommendations([{ key: "movie:999", title: "S", weight: 1 }], { "movie:999": list }, trend, new Set());
  assert.equal(r.forYou.length, 40);
  assert.equal(r.trending.length, 20);
});

test("pickSeeds", () => {
  const seen = [
    { key: "movie:1", title: "a", userRating: 8 },
    { key: "movie:2", title: "b", userRating: 6 },
    { key: "tv:3", title: "c", userRating: 9 },
    { key: "tv:4", title: "d", userRating: 8 },
  ];
  const wl = Array.from({ length: 8 }, (_, i) => ({ key: "movie:" + (100 + i), title: "w" + i }));
  const s = pickSeeds(seen, wl);
  assert.deepEqual(s.slice(0, 3), [
    { key: "tv:3", title: "c", weight: 4 },
    { key: "movie:1", title: "a", weight: 3 },
    { key: "tv:4", title: "d", weight: 3 },
  ]);
  assert.equal(s.length, 3 + 6);
  assert.deepEqual(s[3], { key: "movie:100", title: "w0", weight: 1 });
  const many = Array.from({ length: 20 }, (_, i) => ({ key: "movie:" + i, title: "t", userRating: 10 }));
  assert.equal(pickSeeds(many, []).length, 12);
});
