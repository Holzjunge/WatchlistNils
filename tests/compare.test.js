import { test } from "node:test";
import assert from "node:assert/strict";
import { duel, tasteMatch, tipsFrom } from "../js/compare.js";

const mk = (key, r) => ({ key, userRating: r, title: key, poster: null, mediaType: "movie", id: key });
const th = (key, r) => ({ key, rating: r });

test("tasteMatch: weniger als 3 gemeinsame -> null", () => {
  const r = tasteMatch([mk("a", 5), mk("b", 5)], [th("a", 5), th("b", 5), th("c", 5)]);
  assert.equal(r.percent, null);
  assert.equal(r.common, 2);
});

test("tasteMatch: gleich -> 100, maximal verschieden -> 0", () => {
  const mine = [mk("a", 1), mk("b", 1), mk("c", 1)];
  assert.equal(tasteMatch(mine, [th("a", 1), th("b", 1), th("c", 1)]).percent, 100);
  assert.equal(tasteMatch(mine, [th("a", 10), th("b", 10), th("c", 10)]).percent, 0);
});

test("tasteMatch: Beispiel 89 und Sortierung", () => {
  const mine = [mk("a", 8), mk("b", 6), mk("c", 9), mk("x", null)];
  const theirs = [th("a", 8), th("b", 7), th("c", 7), th("x", 5), th("y", 3)];
  const r = tasteMatch(mine, theirs);
  assert.equal(r.common, 3);
  assert.equal(r.percent, 89);
  assert.deepEqual(r.agree.map((x) => x.key), ["a", "b", "c"]);
  assert.deepEqual(r.disagree.map((x) => x.key), ["c"]);
  assert.deepEqual(r.agree[1], { key: "b", title: "b", poster: null, mediaType: "movie", id: "b", mine: 6, theirs: 7, diff: 1 });
});

test("tasteMatch: agree bei gleichem diff nach Sternsumme absteigend, max 10", () => {
  const mine = [mk("lo", 3), mk("hi", 9)];
  const theirs = [th("lo", 3), th("hi", 9)];
  for (let i = 0; i < 12; i++) { mine.push(mk("k" + i, 5)); theirs.push(th("k" + i, 5)); }
  const r = tasteMatch(mine, theirs);
  assert.equal(r.agree.length, 10);
  assert.equal(r.agree[0].key, "hi");
  assert.equal(r.disagree.length, 0);
});

test("tipsFrom", () => {
  const entries = [th("a", 7), th("b", 9), th("c", 6), th("d", 9), th("e", 8), th("f", 10)];
  const out = tipsFrom(entries, new Set(["e"]), new Set(["f"]));
  assert.deepEqual(out.map((x) => x.key), ["b", "d", "a"]);
  const many = Array.from({ length: 40 }, (_, i) => th("k" + i, 8));
  assert.equal(tipsFrom(many, new Set(), new Set()).length, 30);
});

test("duel", () => {
  const mine = { minutes: 120, rewatchMinutes: 0, movies: 5, shows: 2, episodes: 10, watchCount: 3 };
  const theirs = { minutes: 60, rewatchMinutes: 30, movies: 5, shows: 4, episodes: 10, watchCount: 1 };
  const d = duel(mine, theirs);
  assert.deepEqual(d.map((x) => x.label), ["Stunden", "Filme", "Serien", "Folgen", "Rewatch-Stunden", "Auf der Watchlist"]);
  assert.deepEqual(d.map((x) => x.winner), ["mine", "tie", "theirs", "tie", "theirs", "mine"]);
  assert.equal(d[0].mine, 2);
  assert.equal(d[0].theirs, 1);
});
