import { test } from "node:test";
import assert from "node:assert/strict";
import {
  slimDetails, ttlFor, getRuntimeInfo, putRuntimeInfo, flushRuntimeCache, resetRuntimeCache,
  RUNTIME_CACHE_KEY, RUNTIME_CACHE_VERSION, MOVIE_TTL, SHOW_TTL, ENDED_TTL,
} from "../js/runtimeCache.js";
import { seasonNumbersToCount, seasonMinutes, episodeFallback } from "../js/stats.js";

function fakeStorage({ limit = Infinity } = {}) {
  const store = new Map();
  return {
    store,
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => { if (v.length > limit) throw Object.assign(new Error("voll"), { name: "QuotaExceededError" }); store.set(k, v); },
    removeItem: (k) => store.delete(k),
  };
}
function withStorage(opts, fn) {
  globalThis.localStorage = fakeStorage(opts);
  resetRuntimeCache();
  try { return fn(globalThis.localStorage); } finally { resetRuntimeCache(); delete globalThis.localStorage; }
}

const FULL_SHOW = {
  id: 1, name: "Dark", overview: "lang …", genres: [{ id: 18, name: "Drama" }, { id: 9648, name: "Mystery" }], status: "Returning Series", number_of_seasons: 3,
  origin_country: ["DE"], production_countries: [{ iso_3166_1: "US", name: "USA" }],
  created_by: [{ id: 7, name: "Baran bo Odar", profile_path: "/b.jpg", credit_id: "x", gender: 2 }],
  episode_run_time: [52, 60], "watch/providers": { results: {} }, videos: { results: [] },
  seasons: [
    { season_number: 0, air_date: "2016-01-01", episode_count: 2, name: "Specials", overview: "x" },
    { season_number: 1, air_date: "2017-12-01", episode_count: 10, name: "S1" },
    { season_number: 2, air_date: "2019-06-21", episode_count: 8, name: "S2" },
    { season_number: 3, air_date: "2099-06-27", episode_count: 8, name: "S3" },
    { season_number: 4, air_date: null, episode_count: 0 },
  ],
};

test("slimDetails: Laufzeit-Berechnung ergibt mit Kurzdaten dasselbe wie mit vollen Details", () => {
  const slim = slimDetails("tv", FULL_SHOW);
  const day = "2026-12-04";
  for (const seasons of [null, 1, 2, 3, 9]) {
    assert.deepEqual(seasonNumbersToCount(slim, seasons, day), seasonNumbersToCount(FULL_SHOW, seasons, day));
  }
  assert.equal(episodeFallback(slim), episodeFallback(FULL_SHOW));
  assert.equal(episodeFallback(slimDetails("tv", { episode_run_time: [] })), episodeFallback({ episode_run_time: [] }));
  assert.equal(slim.number_of_seasons, 3);
  const season = { episodes: [{ air_date: "2017-12-01", runtime: 0 }, { air_date: "2017-12-02", runtime: 40 }] };
  assert.deepEqual(seasonMinutes(season, day, episodeFallback(slim)), seasonMinutes(season, day, episodeFallback(FULL_SHOW)));
  assert.deepEqual(slimDetails("movie", { runtime: 121, genres: [] }), { runtime: 121, genres: [], countries: [] });
  assert.deepEqual(slimDetails("movie", {}), { runtime: null, genres: [], countries: [] });
  assert.ok(JSON.stringify(slim).length < JSON.stringify(FULL_SHOW).length);
});

test("ttlFor: Filme 60 Tage, laufende Serien 7, beendete/abgesetzte 60", () => {
  assert.equal(ttlFor("movie", {}), MOVIE_TTL);
  assert.equal(ttlFor("tv", { status: "Returning Series" }), SHOW_TTL);
  assert.equal(ttlFor("tv", { status: "Ended" }), ENDED_TTL);
  assert.equal(ttlFor("tv", { status: "Canceled" }), ENDED_TTL);
});

test("get/put/flush: Treffer, Ablauf und Speichern", () => withStorage({}, (ls) => {
  const t0 = 1_000_000;
  assert.equal(getRuntimeInfo("tv:1", t0), null);
  putRuntimeInfo("tv:1", "tv", FULL_SHOW, t0);
  putRuntimeInfo("movie:2", "movie", { runtime: 90 }, t0);
  assert.equal(getRuntimeInfo("movie:2", t0 + 1).runtime, 90);
  assert.equal(getRuntimeInfo("tv:1", t0 + SHOW_TTL - 1).number_of_seasons, 3);
  assert.equal(getRuntimeInfo("tv:1", t0 + SHOW_TTL + 1), null);
  assert.ok(flushRuntimeCache(t0 + 1));
  resetRuntimeCache(); // neu aus dem Speicher lesen
  assert.equal(getRuntimeInfo("movie:2", t0 + 2).runtime, 90);
  // Abgelaufene fallen beim Schreiben weg
  flushRuntimeCache(t0 + SHOW_TTL + 1);
  assert.deepEqual(Object.keys(JSON.parse(ls.getItem(RUNTIME_CACHE_KEY)).e), ["movie:2"]);
}));

test("flush: voller Speicher → älteste Einträge werden verworfen", () => withStorage({ limit: 400 }, (ls) => {
  for (let i = 0; i < 20; i++) putRuntimeInfo(`movie:${i}`, "movie", { runtime: 100 + i }, 1000 + i);
  assert.ok(flushRuntimeCache(2000));
  const kept = Object.keys(JSON.parse(ls.getItem(RUNTIME_CACHE_KEY)).e);
  assert.ok(kept.length > 0 && kept.length < 20);
  assert.ok(kept.includes("movie:19") && !kept.includes("movie:0"));
}));

test("kaputter oder gesperrter Speicher wirft nicht", () => {
  globalThis.localStorage = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
  resetRuntimeCache();
  try {
    assert.equal(getRuntimeInfo("movie:1"), null);
    putRuntimeInfo("movie:1", "movie", { runtime: 5 }, 1);
    assert.equal(flushRuntimeCache(2), false);
  } finally {
    resetRuntimeCache();
    delete globalThis.localStorage;
  }
});

test("slimDetails: Genres, Länder und Serien-Schöpfer für die Statistik", () => {
  const movie = slimDetails("movie", {
    runtime: 100, genres: [{ id: 28, name: "Action" }, { id: 12 }],
    production_countries: [{ iso_3166_1: "US", name: "USA" }, { iso_3166_1: "GB" }, { name: "kaputt" }],
    origin_country: ["FR"], created_by: [{ id: 1, name: "x" }],
  });
  assert.deepEqual(movie, {
    runtime: 100, genres: [{ id: 28, name: "Action" }, { id: 12, name: "" }], countries: ["US", "GB"],
  });
  const tv = slimDetails("tv", FULL_SHOW);
  assert.deepEqual(tv.genres, [{ id: 18, name: "Drama" }, { id: 9648, name: "Mystery" }]);
  assert.deepEqual(tv.countries, ["DE"]); // Serien: origin_country, nicht production_countries
  assert.deepEqual(tv.created_by, [{ id: 7, name: "Baran bo Odar", profile_path: "/b.jpg" }]);
  const empty = slimDetails("tv", {});
  assert.deepEqual([empty.genres, empty.countries, empty.created_by], [[], [], []]);
});

test("Cache-Version: alte Einträge (ohne Version) sind Misses", () => withStorage({}, (ls) => {
  const t0 = 1_000_000;
  assert.ok(RUNTIME_CACHE_VERSION >= 2);
  // Altformat: direkt key → Eintrag, ohne Genres
  ls.setItem(RUNTIME_CACHE_KEY, JSON.stringify({ "movie:2": { at: t0, ttl: MOVIE_TTL, d: { runtime: 90 } } }));
  resetRuntimeCache();
  assert.equal(getRuntimeInfo("movie:2", t0 + 1), null);
  // Andere Version: ebenfalls Miss
  ls.setItem(RUNTIME_CACHE_KEY, JSON.stringify({ v: RUNTIME_CACHE_VERSION - 1, e: { "movie:2": { at: t0, ttl: MOVIE_TTL, d: { runtime: 90 } } } }));
  resetRuntimeCache();
  assert.equal(getRuntimeInfo("movie:2", t0 + 1), null);
  // Neu geschrieben mit aktueller Version
  putRuntimeInfo("movie:2", "movie", { runtime: 91, genres: [{ id: 1, name: "A" }] }, t0);
  assert.ok(flushRuntimeCache(t0 + 1));
  const stored = JSON.parse(ls.getItem(RUNTIME_CACHE_KEY));
  assert.equal(stored.v, RUNTIME_CACHE_VERSION);
  resetRuntimeCache();
  assert.deepEqual(getRuntimeInfo("movie:2", t0 + 2).genres, [{ id: 1, name: "A" }]);
}));
