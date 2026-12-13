import { test } from "node:test";
import assert from "node:assert/strict";
import { gatherCandidates, discoverParams, buildSections } from "../js/suggest.js";
import { tasteProfile, scoreCandidates } from "../js/taste.js";

const NOW = Date.UTC(2026, 11, 13);
const it = (mediaType, id, extra = {}) => ({ id, mediaType, title: `${mediaType}${id}`, ...extra });

test("gatherCandidates: Seed-Summe, stärkster Seed als Grund, Quellen-Flags, jeder Titel einmal", () => {
  const seeds = [
    { key: "movie:1", weight: 9 },
    { key: "tv:2", weight: 4 },
    { key: "tv:9", weight: 0 },
  ];
  const recLists = {
    "movie:1": [it("movie", 10), it("movie", 11), it("movie", 10)], // Seite 1 und 2 überschneiden sich
    "tv:2": [it("movie", 10), it("tv", 20)],
    "tv:9": [it("tv", 30)],
  };
  const c = gatherCandidates({ seeds, recLists, discover: [it("tv", 20), it("tv", 40)], trending: [it("movie", 11)] });
  const by = Object.fromEntries(c.map((x) => [`${x.mediaType}:${x.id}`, x]));
  assert.equal(by["movie:10"].seedSum, 13);
  assert.equal(by["movie:10"].because, "movie:1");
  assert.equal(by["tv:20"].because, "tv:2");
  assert.ok(by["tv:20"].discover && !by["tv:20"].trend);
  assert.ok(by["movie:11"].trend);
  assert.equal(by["tv:40"].seedSum, 0);
  assert.equal(by["tv:40"].because, null);
  assert.equal(by["tv:30"], undefined, "Seed mit Gewicht 0 zählt nicht");
  assert.equal(c.length, 4);
  assert.ok(!("_top" in by["movie:10"]));
});

test("discoverParams: beste drei Profil-Genres mit |, gemiedene und ausgeblendete ausgeschlossen, Datum, Stimmen", () => {
  const profile = { weights: new Map([[80, 0.9], [18, 0.6], [53, 0.4], [35, 0.3], [27, -0.7], [99, -0.2]]), hidden: new Set([10751]) };
  const m = discoverParams("movie", profile, { typeGenres: [80, 18, 53, 35, 27, 99, 10751, 12], now: NOW });
  assert.equal(m.with_genres, "80|18|53");
  assert.equal(m.without_genres, "27,10751");
  assert.equal(m["vote_count.gte"], 200);
  assert.equal(m["primary_release_date.gte"], "2024-12-13");
  assert.equal(m.sort_by, "popularity.desc");
  const t = discoverParams("tv", profile, { typeGenres: [80, 10759], hidden: [10759], now: NOW });
  assert.equal(t.with_genres, "80");
  assert.equal(t.without_genres, "10759");
  assert.equal(t["vote_count.gte"], 100);
  assert.equal(t["first_air_date.gte"], "2024-12-13");
  const none = discoverParams("tv", null, { typeGenres: [], now: NOW });
  assert.ok(!("with_genres" in none) && !("without_genres" in none));
});

test("buildSections: höchstens 12 neue Discover-/Trend-Titel, der Rest unter „Für dich“", () => {
  const scored = [
    it("movie", 1, { discover: true, date: "2026-05-01" }),
    it("movie", 2, { discover: false, date: "2026-05-01" }), // nur Empfehlung
    it("movie", 3, { trend: true, date: "2010-05-01" }), // Trend, aber alt
    ...Array.from({ length: 14 }, (_, i) => it("tv", 100 + i, { discover: true, date: "2025-05-01" })),
  ];
  const { fresh, forYou } = buildSections(scored, { now: NOW });
  assert.equal(fresh.length, 12);
  assert.equal(fresh[0].id, 1);
  assert.deepEqual(forYou.slice(0, 2).map((x) => x.id), [2, 3]);
  assert.equal(forYou.length, 5);
});

test("Zusammenspiel: Discover-Titel ohne Seed mit passendem Genre landen vorn in „Neu & beliebt“", () => {
  const seen = Array.from({ length: 6 }, (_, i) => ({ key: `movie:${i}`, userRating: i < 3 ? 9 : 5 }));
  const info = new Map(seen.map((s, i) => [s.key, { genres: [{ id: i < 3 ? 80 : 35 }] }]));
  const profile = tasteProfile({ seen, info });
  const cands = gatherCandidates({
    discover: [
      it("movie", 50, { genreIds: [35], date: "2026-02-01", year: "2026", rating: 7, voteCount: 900, popularity: 80 }),
      it("movie", 51, { genreIds: [80], date: "2026-02-01", year: "2026", rating: 7, voteCount: 900, popularity: 80 }),
      it("movie", 52, { genreIds: [80], date: "2026-02-01", year: "2026", rating: 6, voteCount: 900, popularity: 80 }), // Wertung zu niedrig
    ],
  });
  const { fresh } = buildSections(scoreCandidates(cands, { profile, now: NOW }), { now: NOW });
  assert.deepEqual(fresh.map((x) => x.id), [51, 50]);
  assert.equal(fresh[0].favGenre, 80);
});
