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
  assert.deepEqual(r.agree.map((x) => x.key), ["a", "b"]);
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

// ---------- v11: gemeinsam gesehen, Favorit, Streitfall, Spielstand ----------

const seenOnly = (key) => ({ key, rating: null, onWatchlist: false });
const wlOnly = (key) => ({ key, rating: null, onWatchlist: true });

test("tasteMatch.shared: alle gemeinsam gesehenen, auch ohne Sterne; reine Watchlist zählt nicht", () => {
  const mine = [mk("a", 5), mk("b", null), mk("c", 9), mk("d", 7), mk("e", 8)];
  const theirs = [th("a", 6), seenOnly("b"), th("c", 10), wlOnly("d"), { key: "e", rating: null, onWatchlist: true, seasons: 2 }];
  const r = tasteMatch(mine, theirs);
  assert.deepEqual(r.shared.map((x) => x.key), ["c", "a", "e", "b"]);
  assert.equal(r.common, 2); // gemeinsam bewertet (Prozent-Basis) bleibt wie bisher
  assert.deepEqual(r.shared[3], { key: "b", title: "b", poster: null, mediaType: "movie", id: "b", mine: null, theirs: null, diff: null });
  assert.equal(r.shared[2].mine, 8);
  assert.equal(r.shared[2].theirs, null);
});

test("tasteMatch.shared: ohne Sterne ans Ende, Gleichstand nach Titel", () => {
  const mine = [mk("z", null), mk("y", 5), mk("x", 5), mk("w", 9)];
  const theirs = [seenOnly("z"), th("y", 5), th("x", 5), seenOnly("w")];
  const r = tasteMatch(mine, theirs);
  assert.deepEqual(r.shared.map((x) => x.key), ["x", "y", "w", "z"]);
});

test("tasteMatch.favorite: höchste Summe, bei Gleichstand kleinerer Unterschied, dann Titel", () => {
  const mine = [mk("b", 10), mk("a", 9), mk("c", 9), mk("d", 3)];
  const theirs = [th("b", 8), th("a", 9), th("c", 9), th("d", 3)];
  const r = tasteMatch(mine, theirs);
  assert.equal(r.favorite.key, "a"); // 18 wie b und c; a und c ohne Unterschied; a vor c nach Titel
  assert.equal(r.favorite.mine, 9);
  assert.equal(r.favorite.theirs, 9);
});

test("tasteMatch.favorite: null ohne gemeinsam bewertete Titel", () => {
  const r = tasteMatch([mk("a", null), mk("b", 8)], [th("a", 9), seenOnly("b")]);
  assert.equal(r.favorite, null);
  assert.equal(r.fight, null);
  assert.equal(r.shared.length, 2);
});

test("tasteMatch.fight: größter Unterschied ab 3, Gleichstand höhere Summe", () => {
  const mine = [mk("a", 2), mk("b", 6), mk("c", 9), mk("d", 8)];
  const theirs = [th("a", 7), th("b", 10), th("c", 5), th("d", 8)];
  const r = tasteMatch(mine, theirs);
  assert.equal(r.fight.key, "a"); // |2−7| = 5
  const tie = tasteMatch([mk("a", 2), mk("b", 5), mk("c", 8)], [th("a", 6), th("b", 9), th("c", 8)]);
  assert.equal(tie.fight.key, "b"); // beide 4, b hat die höhere Summe
  assert.equal(tie.favorite.key, "c");
});

test("tasteMatch.fight: unter 3 Sternen Unterschied → null", () => {
  const r = tasteMatch([mk("a", 5), mk("b", 8)], [th("a", 7), th("b", 10)]);
  assert.equal(r.fight, null);
  assert.equal(r.favorite.key, "b");
});

test("tasteMatch: Favorit und Streitfall nie derselbe Titel", () => {
  const one = tasteMatch([mk("a", 10)], [th("a", 6)]);
  assert.equal(one.fight.key, "a");
  assert.equal(one.favorite, null);
  const two = tasteMatch([mk("a", 10), mk("b", 4)], [th("a", 7), th("b", 4)]);
  assert.equal(two.fight.key, "a");
  assert.equal(two.favorite.key, "b");
});

test("duel.score: gewonnene Kategorien, Unentschieden zählen nicht", () => {
  const mine = { minutes: 120, rewatchMinutes: 0, movies: 5, shows: 2, episodes: 10, watchCount: 3 };
  const theirs = { minutes: 60, rewatchMinutes: 30, movies: 5, shows: 4, episodes: 10, watchCount: 1 };
  assert.deepEqual(duel(mine, theirs).score, { mine: 2, theirs: 2 });
  const zero = { minutes: 0, rewatchMinutes: 0, movies: 0, shows: 0, episodes: 0, watchCount: 0 };
  assert.deepEqual(duel(zero, zero).score, { mine: 0, theirs: 0 });
  assert.deepEqual(duel(zero, { ...zero, movies: 1 }).score, { mine: 0, theirs: 1 });
});

test("tasteMatch: einig (Unterschied ≤ 1) und auseinander (≥ 2) sind getrennt", () => {
  // wie „Dark“ im Mock: Du ★ 8, Lena ★ 10 stand früher in beiden Reihen
  const mine = [mk("a", 9), mk("b", 8), mk("dark", 8), mk("c", 7), mk("d", 2)];
  const theirs = [th("a", 9), th("b", 9), th("dark", 10), th("c", 3), th("d", 4)];
  const r = tasteMatch(mine, theirs);
  assert.deepEqual(r.agree.map((x) => x.key), ["a", "b"]);
  assert.deepEqual(r.disagree.map((x) => x.key), ["c", "dark", "d"]);
  const both = r.agree.filter((x) => r.disagree.includes(x));
  assert.deepEqual(both, []);
  assert.ok(r.agree.every((x) => x.diff <= 1) && r.disagree.every((x) => x.diff >= 2));
  // nur große Unterschiede: keine Einigkeit
  assert.deepEqual(tasteMatch([mk("x", 1)], [th("x", 9)]).agree, []);
});
