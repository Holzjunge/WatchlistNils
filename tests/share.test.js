import { test } from "node:test";
import assert from "node:assert/strict";
import {
  shareKey, buildShareEntries, parseShareComment, diffShare,
  buildProfileDescription, parseProfileDescription, parseFriendInput,
  buildFriendsDescription, parseFriendsDescription,
} from "../js/share.js";

test("shareKey", () => assert.equal(shareKey("movie", 603), "movie:603"));

test("buildShareEntries: Kommentar-Rundlauf", () => {
  const seen = [
    { key: "tv:1", mediaType: "tv", id: 1, userRating: 8 },
    { key: "movie:2", mediaType: "movie", id: 2, userRating: null },
    { key: "movie:3", mediaType: "movie", id: 3, userRating: 7 },
  ];
  const details = { "tv:1": { seasons: 2, count: 4 }, "movie:2": { count: 1 } };
  const m = buildShareEntries(seen, details, [{ key: "movie:3" }, { key: "movie:2" }]);
  assert.equal(m.get("tv:1"), '{"r":8,"s":2,"n":4}');
  assert.equal(m.get("movie:2"), '{"w":1}');
  assert.equal(m.get("movie:3"), '{"r":7,"w":1}');
  assert.deepEqual(parseShareComment('{"r":8,"s":2,"n":4}'), { rating: 8, seasons: 2, count: 4, onWatchlist: false });
  assert.deepEqual(parseShareComment('{"w":1}'), { rating: null, seasons: null, count: 1, onWatchlist: true });
  assert.deepEqual(parseShareComment('{"r":7,"w":1}'), { rating: 7, seasons: null, count: 1, onWatchlist: true });
});

test("buildShareEntries: Datum bleibt privat", () => {
  const seen = [
    { key: "tv:1", mediaType: "tv", id: 1, userRating: 8, seasons: 2, count: 1, from: "2025-01-02", to: "2025-02-03" },
    { key: "movie:2", mediaType: "movie", id: 2, userRating: 6, seasons: null, count: 2, from: "2026-12-04", to: null },
  ];
  const details = {
    "tv:1": { seasons: 2, count: 1, from: "2025-01-02", to: "2025-02-03" },
    "movie:2": { seasons: null, count: 2, from: "2026-12-04", to: null },
  };
  const m = buildShareEntries(seen, details, []);
  assert.equal(m.get("tv:1"), '{"r":8,"s":2}');
  assert.equal(m.get("movie:2"), '{"r":6,"n":2}');
  for (const v of m.values()) assert.doesNotMatch(v, /"a"|"b"|20\d\d-/);
});

test("parseShareComment: kaputt und Grenzen", () => {
  assert.equal(parseShareComment("kaputt"), null);
  assert.equal(parseShareComment("5"), null);
  assert.equal(parseShareComment("null"), null);
  assert.equal(parseShareComment(undefined), null);
  assert.equal(parseShareComment('{"r":11}').rating, null);
  assert.equal(parseShareComment('{"r":0}').rating, null);
  assert.equal(parseShareComment('{"n":100}').count, 1);
  assert.equal(parseShareComment('{"n":99}').count, 99);
});

test("diffShare", () => {
  const cur = { "movie:1": "a", "movie:2": "b", "movie:3": "c" };
  const wanted = new Map([["movie:1", "a"], ["movie:2", "x"], ["tv:4", "d"]]);
  assert.deepEqual(diffShare(cur, wanted), { add: ["tv:4"], update: ["movie:2"], remove: ["movie:3"] });
});

test("Profil-Beschreibung Rundlauf und Fehlerfälle", () => {
  const s = buildProfileDescription({
    name: "N".repeat(50),
    totals: { minutes: 600, rewatchMinutes: 60, movies: 3, shows: 2, episodes: 20 },
    watchCount: 5, today: "2026-12-04",
  });
  const raw = JSON.parse(s);
  assert.equal(raw.v, 1);
  assert.equal(raw.name.length, 40);
  assert.deepEqual(Object.keys(raw), ["v", "name", "min", "rw", "mov", "tv", "ep", "wl", "at"]);
  assert.deepEqual(parseProfileDescription(s), {
    name: "N".repeat(40), minutes: 600, rewatchMinutes: 60, movies: 3, shows: 2, episodes: 20, watchCount: 5, at: "2026-12-04",
  });
  assert.equal(parseProfileDescription("kaputt"), null);
  assert.equal(parseProfileDescription('{"name":"x"}'), null);
  assert.equal(parseProfileDescription('{"v":1}'), null);
  const p = parseProfileDescription('{"v":1,"name":"A","min":-5,"mov":"x"}');
  assert.equal(p.minutes, 0);
  assert.equal(p.movies, 0);
  assert.equal(parseProfileDescription('{"v":1,"name":"A","min":1e21}').minutes, 1e7);
});

test("parseFriendInput", () => {
  assert.equal(parseFriendInput("#freund=8234567"), "8234567");
  assert.equal(parseFriendInput("https://example.org/watchlistnils/#freund=8234567"), "8234567");
  assert.equal(parseFriendInput("https://www.themoviedb.org/list/8234567-meine-liste"), "8234567");
  assert.equal(parseFriendInput(" 8234567 "), "8234567");
  assert.equal(parseFriendInput("hallo"), null);
  assert.equal(parseFriendInput(""), null);
  assert.equal(parseFriendInput(null), null);
});

test("Freundes-Beschreibung", () => {
  assert.equal(buildFriendsDescription(["1", "2"]), '{"friends":["1","2"]}');
  assert.deepEqual(parseFriendsDescription('{"friends":["1","2"]}'), ["1", "2"]);
  assert.deepEqual(parseFriendsDescription("kaputt"), []);
  assert.deepEqual(parseFriendsDescription('{"friends":"x"}'), []);
  assert.deepEqual(parseFriendsDescription(null), []);
});
