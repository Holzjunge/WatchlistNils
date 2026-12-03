import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseSeenComment, formatSeenComment, seasonMinutes, seasonNumbersToCount,
  episodeFallback, totals, formatHours, formatDays,
} from "../js/stats.js";

const TODAY = "2026-12-03";

test("parseSeenComment: valid, missing, broken, clamped", () => {
  assert.deepEqual(parseSeenComment('{"s":7,"n":4}'), { seasons: 7, count: 4 });
  assert.deepEqual(parseSeenComment(""), { seasons: null, count: 1 });
  assert.deepEqual(parseSeenComment(undefined), { seasons: null, count: 1 });
  assert.deepEqual(parseSeenComment("kein json"), { seasons: null, count: 1 });
  assert.deepEqual(parseSeenComment("[1]"), { seasons: null, count: 1 });
  assert.deepEqual(parseSeenComment('{"n":500}'), { seasons: null, count: 99 });
  assert.deepEqual(parseSeenComment('{"n":0}'), { seasons: null, count: 1 });
  assert.deepEqual(parseSeenComment('{"s":0}'), { seasons: null, count: 1 });
  assert.deepEqual(parseSeenComment('{"s":2.5}'), { seasons: null, count: 1 });
  assert.deepEqual(parseSeenComment('{"s":"x","n":"y"}'), { seasons: null, count: 1 });
});

test("formatSeenComment: default -> null, compact otherwise", () => {
  assert.equal(formatSeenComment({ seasons: null, count: 1 }), null);
  assert.equal(formatSeenComment({ seasons: null, count: 4 }), '{"n":4}');
  assert.equal(formatSeenComment({ seasons: 2, count: 1 }), '{"s":2}');
  assert.equal(formatSeenComment({ seasons: 2, count: 4 }), '{"s":2,"n":4}');
});

test("comment round trip", () => {
  for (const v of [{ seasons: 3, count: 2 }, { seasons: null, count: 7 }, { seasons: 1, count: 1 }]) {
    assert.deepEqual(parseSeenComment(formatSeenComment(v)), v);
  }
});

test("seasonMinutes: unaired ignored, fallback for missing runtime", () => {
  const season = {
    episodes: [
      { episode_number: 1, air_date: "2026-01-01", runtime: 50 },
      { episode_number: 2, air_date: "2026-12-03", runtime: null },
      { episode_number: 3, air_date: "2027-01-01", runtime: 60 },
      { episode_number: 4, air_date: null, runtime: 60 },
    ],
  };
  assert.deepEqual(seasonMinutes(season, TODAY, 30), { minutes: 80, episodes: 2 });
  assert.deepEqual(seasonMinutes({ episodes: [{ air_date: "2020-01-01" }] }, TODAY, 45), { minutes: 45, episodes: 1 });
  assert.deepEqual(seasonMinutes({}, TODAY, 45), { minutes: 0, episodes: 0 });
});

test("seasonNumbersToCount: specials, unaired, limit", () => {
  const show = {
    seasons: [
      { season_number: 0, air_date: "2000-01-01" },
      { season_number: 1, air_date: "2020-01-01" },
      { season_number: 2, air_date: "2021-01-01" },
      { season_number: 3, air_date: "2026-12-03" },
      { season: 4, season_number: 4, air_date: "2027-05-01" },
      { season_number: 5, air_date: null },
    ],
  };
  // Staffel 5 ohne air_date zählt mit (Folgen-Filter in seasonMinutes entscheidet), Staffel 0 und Zukunft nicht.
  assert.deepEqual(seasonNumbersToCount(show, null, TODAY), [1, 2, 3, 5]);
  assert.deepEqual(seasonNumbersToCount(show, 2, TODAY), [1, 2]);
  assert.deepEqual(seasonNumbersToCount({ seasons: [{ season_number: 1, air_date: "" }, { season_number: 0, air_date: null }] }, null, TODAY), [1]);
  assert.deepEqual(seasonNumbersToCount({}, null, TODAY), []);
});

test("episodeFallback", () => {
  assert.equal(episodeFallback({ episode_run_time: [22] }), 22);
  assert.equal(episodeFallback({ episode_run_time: [] }), 45);
  assert.equal(episodeFallback({ episode_run_time: [0] }), 45);
  assert.equal(episodeFallback({}), 45);
});

test("totals with rewatches", () => {
  const t = totals([
    { mediaType: "movie", minutes: 120, episodes: 0, count: 3 },
    { mediaType: "tv", minutes: 400, episodes: 10, count: 1 },
    { mediaType: "tv", minutes: 100, episodes: 2, count: 2 },
  ]);
  assert.deepEqual(t, {
    minutes: 360 + 400 + 200, rewatchMinutes: 240 + 0 + 100,
    movieMinutes: 360, showMinutes: 600, movies: 1, shows: 2, episodes: 14,
  });
});

test("formatHours / formatDays", () => {
  assert.equal(formatHours(7344), "122 Std.");
  assert.equal(formatDays(7344), "≈ 5,1 Tage");
});
