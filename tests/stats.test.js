import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseSeenComment, formatSeenComment, isoDate, seasonMinutes, seasonNumbersToCount,
  episodeFallback, totals, formatHours, formatDays, seenTotals, currentRuntimes,
} from "../js/stats.js";

const TODAY = "2026-12-03";

const P = (seasons, count, from = null, to = null) => ({ seasons, count, from, to });

test("parseSeenComment: valid, missing, broken, clamped (Altformat)", () => {
  assert.deepEqual(parseSeenComment('{"s":7,"n":4}'), P(7, 4));
  assert.deepEqual(parseSeenComment(""), P(null, 1));
  assert.deepEqual(parseSeenComment(undefined), P(null, 1));
  assert.deepEqual(parseSeenComment("kein json"), P(null, 1));
  assert.deepEqual(parseSeenComment("[1]"), P(null, 1));
  assert.deepEqual(parseSeenComment('{"n":500}'), P(null, 99));
  assert.deepEqual(parseSeenComment('{"n":0}'), P(null, 1));
  assert.deepEqual(parseSeenComment('{"s":0}'), P(null, 1));
  assert.deepEqual(parseSeenComment('{"s":2.5}'), P(null, 1));
  assert.deepEqual(parseSeenComment('{"s":"x","n":"y"}'), P(null, 1));
});

test("isoDate: nur gültige Kalenderdaten JJJJ-MM-TT", () => {
  assert.equal(isoDate("2026-12-04"), "2026-12-04");
  assert.equal(isoDate("2024-02-29"), "2024-02-29");
  assert.equal(isoDate("2023-02-29"), null);
  assert.equal(isoDate("2026-13-01"), null);
  assert.equal(isoDate("2026-00-10"), null);
  assert.equal(isoDate("2026-04-31"), null);
  assert.equal(isoDate("2026-4-1"), null);
  assert.equal(isoDate("04.12.2026"), null);
  assert.equal(isoDate("2026-12-04T10:00"), null);
  assert.equal(isoDate(" 2026-12-04"), null);
  assert.equal(isoDate("0000-01-01"), null);
  assert.equal(isoDate(""), null);
  assert.equal(isoDate(null), null);
  assert.equal(isoDate(undefined), null);
  assert.equal(isoDate(20261204), null);
});

test("parseSeenComment: Datum a/b", () => {
  assert.deepEqual(parseSeenComment('{"a":"2026-03-01"}'), P(null, 1, "2026-03-01"));
  assert.deepEqual(parseSeenComment('{"s":2,"n":3,"a":"2025-01-02","b":"2025-02-03"}'), P(2, 3, "2025-01-02", "2025-02-03"));
  // b < a wird getauscht
  assert.deepEqual(parseSeenComment('{"a":"2025-05-01","b":"2025-01-01"}'), P(null, 1, "2025-01-01", "2025-05-01"));
  // b = a: kein eigenes Ende
  assert.deepEqual(parseSeenComment('{"a":"2025-05-01","b":"2025-05-01"}'), P(null, 1, "2025-05-01"));
  // ungültig wird ignoriert, Rest bleibt
  assert.deepEqual(parseSeenComment('{"s":2,"a":"2025-02-30","b":"x"}'), P(2, 1));
  assert.deepEqual(parseSeenComment('{"a":5,"b":null}'), P(null, 1));
  assert.deepEqual(parseSeenComment('{"a":"kaputt","b":"2025-03-03"}'), P(null, 1, "2025-03-03"));
  assert.deepEqual(parseSeenComment('{"b":"2025-03-03"}'), P(null, 1, "2025-03-03"));
});

test("formatSeenComment: default -> null, compact otherwise", () => {
  assert.equal(formatSeenComment({ seasons: null, count: 1 }), null);
  assert.equal(formatSeenComment({ seasons: null, count: 4 }), '{"n":4}');
  assert.equal(formatSeenComment({ seasons: 2, count: 1 }), '{"s":2}');
  assert.equal(formatSeenComment({ seasons: 2, count: 4 }), '{"s":2,"n":4}');
  assert.equal(formatSeenComment({ seasons: null, count: 1, from: null, to: null }), null);
});

test("formatSeenComment: Datum", () => {
  assert.equal(formatSeenComment(P(null, 1, "2026-12-04")), '{"a":"2026-12-04"}');
  assert.equal(formatSeenComment(P(3, 2, "2025-01-02", "2025-02-03")), '{"s":3,"n":2,"a":"2025-01-02","b":"2025-02-03"}');
  // b weglassen, wenn = a
  assert.equal(formatSeenComment(P(1, 1, "2025-01-02", "2025-01-02")), '{"s":1,"a":"2025-01-02"}');
  // Tausch b < a
  assert.equal(formatSeenComment(P(null, 1, "2025-06-01", "2025-01-01")), '{"a":"2025-01-01","b":"2025-06-01"}');
  // ungültige Daten fallen weg
  assert.equal(formatSeenComment(P(null, 1, "2025-02-30", "nix")), null);
  assert.equal(formatSeenComment(P(null, 2, "", "")), '{"n":2}');
  // nur Ende angegeben → wird zum Anfang
  assert.equal(formatSeenComment(P(null, 1, null, "2025-03-03")), '{"a":"2025-03-03"}');
});

test("comment round trip", () => {
  for (const v of [
    P(3, 2), P(null, 7), P(1, 1),
    P(null, 1, "2026-12-04"), P(4, 3, "2024-12-30", "2025-01-02"), P(null, 99, "1999-01-01"),
  ]) {
    assert.deepEqual(parseSeenComment(formatSeenComment(v)), v);
  }
});

test("Kommentar r: Bewertung bestätigt (v13)", () => {
  // nur "r" reicht für einen Kommentar (sonst ginge die Bestätigung einer 6 ohne Details verloren)
  assert.equal(formatSeenComment({ seasons: null, count: 1, confirmed: true }), '{"r":1}');
  assert.equal(formatSeenComment({ seasons: 2, count: 3, from: "2025-01-02", confirmed: true }), '{"s":2,"n":3,"a":"2025-01-02","r":1}');
  assert.equal(formatSeenComment({ seasons: null, count: 1, confirmed: false }), null);
  assert.deepEqual(parseSeenComment('{"r":1}'), { ...P(null, 1), confirmed: true });
  assert.deepEqual(parseSeenComment('{"n":3,"r":1}'), { ...P(null, 3), confirmed: true });
  // andere Werte bedeuten nichts; alte Kommentare bleiben gültig und ohne confirmed
  assert.deepEqual(parseSeenComment('{"r":true}'), P(null, 1));
  assert.deepEqual(parseSeenComment('{"r":2,"n":2}'), P(null, 2));
  assert.deepEqual(parseSeenComment('{"s":7,"n":4}'), P(7, 4));
  for (const v of [{ ...P(null, 1), confirmed: true }, { ...P(4, 3, "2024-12-30", "2025-01-02"), confirmed: true }]) {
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

// Zustand wie auf der Gesehen-Seite: aktuelle, veraltete (andere Staffelzahl), fehlende und fehlgeschlagene Laufzeiten.
const SEEN = [
  { key: "movie:1", mediaType: "movie", count: 2, seasons: null },
  { key: "tv:2", mediaType: "tv", count: 1, seasons: 2 },
  { key: "tv:3", mediaType: "tv", count: 3, seasons: null },
  { key: "movie:4", mediaType: "movie", count: 1, seasons: null },
  { key: "movie:5", mediaType: "movie", count: 1, seasons: null },
  { key: "tv:6", mediaType: "tv", count: 1, seasons: 1 },
];
const RUNTIMES = new Map([
  ["movie:1", { minutes: 120, episodes: 0, forSeasons: null, noRuntime: false }],
  ["tv:2", { minutes: 500, episodes: 10, forSeasons: 2, totalSeasons: 3, noRuntime: false }],
  ["tv:3", { minutes: 100, episodes: 4, forSeasons: null, noRuntime: false }],
  ["movie:4", { minutes: 0, episodes: 0, forSeasons: null, noRuntime: true }],
  ["movie:5", { failed: true }],
  ["tv:6", { minutes: 900, episodes: 20, forSeasons: 3, noRuntime: false }], // veraltet
]);

test("seenTotals: Gesamtsummen der Gesehen-Seite (unverändert)", () => {
  const r = seenTotals(SEEN, RUNTIMES);
  assert.deepEqual(r.t, {
    minutes: 240 + 500 + 300, rewatchMinutes: 120 + 0 + 200, movieMinutes: 240, showMinutes: 800,
    movies: 3, shows: 3, episodes: 10 + 12,
  });
  assert.equal(r.pending, 1); // tv:6 (veraltet)
  assert.equal(r.failedRuntimes, 1);
  assert.equal(r.noRuntime, 1);
  assert.deepEqual(seenTotals([], new Map()), { t: totals([]), pending: 0, noRuntime: 0, failedRuntimes: 0 });
});

test("currentRuntimes: nur aktuelle Laufzeiten, je Sichtung", () => {
  const m = currentRuntimes(SEEN, RUNTIMES);
  assert.deepEqual([...m.keys()], ["movie:1", "tv:2", "tv:3", "movie:4"]);
  assert.deepEqual(m.get("tv:2"), { minutes: 500, episodes: 10 });
  assert.deepEqual(m.get("movie:4"), { minutes: 0, episodes: 0 });
});
