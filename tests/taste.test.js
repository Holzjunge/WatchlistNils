import { test } from "node:test";
import assert from "node:assert/strict";
import {
  TASTE, tasteProfile, pickSeeds, seedOrder, scoreCandidates, passesFilters, newBonus, recencyFactor, genreIdsOf,
  genreNameMap, expandGenres, hashUnit, isNew,
} from "../js/taste.js";

const NOW = Date.UTC(2026, 11, 13);
const KRIMI = 80;
const DRAMA = 18;
const HORROR = 27;
const COMEDY = 35;
const SCIFI = 878;

/** Gesehen-Einträge mit Genres: [key, rating, genreIds] → {seen, info} */
function library(rows) {
  const seen = rows.map(([key, r]) => ({ key, title: key, userRating: r }));
  const info = new Map(rows.map(([key, , g]) => [key, { genres: g.map((id) => ({ id, name: "x" })) }]));
  return { seen, info };
}

test("tasteProfile: Abweichung vom eigenen Schnitt, mit k = 5 gedämpft", () => {
  const rows = [];
  for (let i = 0; i < 10; i++) rows.push([`movie:${i}`, 9, [KRIMI]]); // Krimi: 9
  for (let i = 10; i < 20; i++) rows.push([`movie:${i}`, 5, [COMEDY]]); // Komödie: 5
  rows.push(["movie:99", 7, [DRAMA]]); // ein Drama: genau im Schnitt
  const { seen, info } = library(rows);
  const p = tasteProfile({ seen, info });
  assert.ok(p.weights.get(KRIMI) > 0.5, `Krimi ${p.weights.get(KRIMI)}`);
  assert.ok(p.weights.get(COMEDY) < -0.5, `Komödie ${p.weights.get(COMEDY)}`);
  assert.ok(Math.abs(p.weights.get(DRAMA)) < 0.2, `Drama ${p.weights.get(DRAMA)}`);
  assert.deepEqual(p.top, [KRIMI]);
  assert.equal(p.titles, 21);
  for (const w of p.weights.values()) assert.ok(w >= -1 && w <= 1);
  // Dämpfung: ein einzelner 10er wiegt weniger als zehn 10er
  const one = tasteProfile(library([["movie:1", 10, [HORROR]], ...rows.slice(10)]));
  const ten = tasteProfile(library([...Array.from({ length: 10 }, (_, i) => [`tv:${i}`, 10, [HORROR]]), ...rows.slice(10)]));
  assert.ok(ten.weights.get(HORROR) > one.weights.get(HORROR));
});

test("tasteProfile: nie gesehenes Genre wird bei vielen Titeln schwach negativ, bei wenigen nicht", () => {
  const many = library(Array.from({ length: 40 }, (_, i) => [`movie:${i}`, 7 + (i % 3), [DRAMA]]));
  const p = tasteProfile({ ...many, allGenres: [DRAMA, HORROR] });
  assert.equal(p.weights.get(HORROR), TASTE.AVOID_WEIGHT);
  const few = library([["movie:1", 8, [DRAMA]]]);
  assert.equal(tasteProfile({ ...few, allGenres: [DRAMA, HORROR] }).weights.has(HORROR), false);
});

test("tasteProfile: „Kein Interesse“ senkt die Genres um 0,15 je Titel, gedeckelt", () => {
  const lib = library([["movie:1", 8, [DRAMA]], ["movie:2", 8, [SCIFI]]]);
  const base = tasteProfile(lib).weights.get(SCIFI);
  const one = tasteProfile({ ...lib, dislikes: [{ key: "movie:9", genres: [SCIFI] }] }).weights.get(SCIFI);
  assert.ok(Math.abs(base - one - TASTE.DISLIKE_STEP) < 1e-9, `${base} → ${one}`);
  const lots = Array.from({ length: 20 }, (_, i) => ({ key: `movie:${100 + i}`, genres: [SCIFI] }));
  const capped = tasteProfile({ ...lib, dislikes: lots }).weights.get(SCIFI);
  assert.ok(Math.abs(base - capped - TASTE.DISLIKE_CAP) < 1e-9, `${base} → ${capped}`);
  // Serien-Gegenstück (Sci-Fi & Fantasy) zählt mit
  assert.ok(tasteProfile({ ...lib, dislikes: [{ key: "tv:1", genres: [10765] }] }).weights.get(SCIFI) < base);
});

test("tasteProfile: ausgeblendete Genres hart auf −1, nie Lieblingsgenre", () => {
  const lib = library(Array.from({ length: 5 }, (_, i) => [`movie:${i}`, 10, [KRIMI]]));
  const p = tasteProfile({ ...lib, hidden: [KRIMI] });
  assert.equal(p.weights.get(KRIMI), -1);
  assert.ok(p.hidden.has(KRIMI));
  assert.ok(!p.top.includes(KRIMI));
});

test("tasteProfile: Titel ohne Kurzdaten zählen nicht; Namen werden über die Genre-Liste zugeordnet", () => {
  const names = genreNameMap([{ id: KRIMI, name: "Krimi" }], [{ id: 10765, name: "Sci-Fi & Fantasy" }]);
  const info = new Map([["tv:1", { genres: [{ name: "Krimi" }] }], ["tv:2", { genres: ["sci-fi & fantasy"] }]]);
  const seen = [{ key: "tv:1", userRating: 9 }, { key: "tv:2", userRating: 7 }, { key: "tv:3", userRating: 2 }];
  const p = tasteProfile({ seen, info: (k) => info.get(k), names });
  assert.equal(p.titles, 2);
  assert.ok(p.weights.get(KRIMI) > 0 && p.weights.get(10765) < 0);
  assert.ok(p.weights.has(SCIFI)); // Gegenstück des Serien-Genres
  assert.deepEqual(genreIdsOf({ genres: [{ id: 18, name: "Drama" }, { name: "Unbekannt" }] }, names), [18]);
  assert.deepEqual(genreIdsOf(null), []);
  assert.deepEqual([...expandGenres([10759])].sort((a, b) => a - b), [12, 28, 10759]);
});

test("tasteProfile: 1000 Titel bleiben schnell", () => {
  const rows = Array.from({ length: 1000 }, (_, i) => [`movie:${i}`, 1 + (i % 10), [18 + (i % 7), 80 + (i % 3)]]);
  const lib = library(rows);
  const t = performance.now();
  for (let i = 0; i < 20; i++) tasteProfile(lib);
  assert.ok((performance.now() - t) / 20 < 20, "unter 20 ms je Profil");
});

test("recencyFactor: 2 Jahre × 1,5, 5 Jahre × 1,2, sonst und ohne Datum × 1", () => {
  assert.equal(recencyFactor({ from: "2026-01-10" }, NOW), 1.5);
  assert.equal(recencyFactor({ from: "2010-01-01", to: "2025-06-01" }, NOW), 1.5); // Serie: to zählt
  assert.equal(recencyFactor({ from: "2022-06-01" }, NOW), 1.2);
  assert.equal(recencyFactor({ from: "2015-06-01" }, NOW), 1);
  assert.equal(recencyFactor({}, NOW), 1);
});

test("pickSeeds: nur ab 7 Sternen, 16 Stück, am selben Tag stabil, an anderen Tagen anders", () => {
  const seen = Array.from({ length: 60 }, (_, i) => ({ key: `movie:${i}`, title: `T${i}`, userRating: 5 + (i % 6) }));
  const wl = Array.from({ length: 10 }, (_, i) => ({ key: `tv:${i}`, title: `W${i}` }));
  const a = pickSeeds(seen, { day: "2026-12-13", account: 42, now: NOW, watchlist: wl });
  const b = pickSeeds([...seen].reverse(), { day: "2026-12-13", account: 42, now: NOW, watchlist: wl });
  const c = pickSeeds(seen, { day: "2026-12-14", account: 42, now: NOW, watchlist: wl });
  const d = pickSeeds(seen, { day: "2026-12-13", account: 7, now: NOW, watchlist: wl });
  const fromSeen = a.filter((s) => s.origin === "seen");
  assert.equal(fromSeen.length, TASTE.SEED_COUNT);
  assert.equal(a.filter((s) => s.origin === "list").length, TASTE.WATCHLIST_SEEDS);
  assert.ok(a.filter((s) => s.origin === "list").every((s) => s.weight === 1));
  assert.ok(fromSeen.every((s) => seen.find((x) => x.key === s.key).userRating >= 7));
  assert.deepEqual(a.map((s) => s.key), b.map((s) => s.key), "Reihenfolge der Eingabe egal");
  assert.notDeepEqual(a.map((s) => s.key), c.map((s) => s.key), "anderer Tag");
  assert.notDeepEqual(a.map((s) => s.key), d.map((s) => s.key), "anderes Konto");
  const w = (r) => fromSeen.find((s) => seen.find((x) => x.key === s.key).userRating === r)?.weight;
  if (w(10) != null) assert.equal(w(10), 16);
  if (w(8) != null) assert.equal(w(8), 4);
});

test("pickSeeds: höhere Bewertung und Aktualität werden öfter gezogen", () => {
  const seen = [
    ...Array.from({ length: 30 }, (_, i) => ({ key: `movie:${i}`, userRating: 7 })),
    ...Array.from({ length: 30 }, (_, i) => ({ key: `movie:${100 + i}`, userRating: 10 })),
  ];
  let tens = 0;
  for (let day = 1; day <= 20; day++) {
    tens += pickSeeds(seen, { day: `2026-01-${day}`, account: 1, now: NOW }).filter((s) => s.key >= "movie:100").length;
  }
  assert.ok(tens / (20 * 16) > 0.8, `10er-Anteil ${tens / 320}`);
  const order = seedOrder([{ key: "movie:1", userRating: 9, from: "2026-11-01" }, { key: "movie:2", userRating: 9 }], { day: "x", now: NOW });
  assert.equal(order[0].weight, 9 * 1.5);
  assert.equal(hashUnit("a") === hashUnit("a") && hashUnit("a") !== hashUnit("b"), true);
});

const cand = (o) => ({ mediaType: "movie", id: 1, title: "X", date: "2024-03-01", year: "2024", rating: 7.5, voteCount: 2000, popularity: 50, genreIds: [], seedSum: 0, ...o });

test("passesFilters: Stimmen, Wertung, Neuheiten, Klassiker", () => {
  assert.ok(passesFilters(cand({}), NOW));
  assert.ok(!passesFilters(cand({ voteCount: 499, date: "2020-01-01", year: "2020" }), NOW), "Film unter 500 Stimmen");
  assert.ok(passesFilters(cand({ mediaType: "tv", voteCount: 200, date: "2020-01-01", year: "2020" }), NOW), "Serie ab 200");
  assert.ok(!passesFilters(cand({ mediaType: "tv", voteCount: 199, date: "2020-01-01", year: "2020" }), NOW));
  assert.ok(!passesFilters(cand({ rating: 6.4 }), NOW), "Wertung unter 6,5");
  assert.ok(passesFilters(cand({ voteCount: 100, date: "2026-03-01", year: "2026" }), NOW), "neu: 100 Stimmen reichen");
  assert.ok(!passesFilters(cand({ voteCount: 99, date: "2026-03-01", year: "2026" }), NOW));
  assert.ok(passesFilters(cand({ mediaType: "tv", voteCount: 50, date: "2026-01-01", year: "2026" }), NOW), "neue Serie: 50");
  assert.ok(!passesFilters(cand({ voteCount: 4999, date: "1994-01-01", year: "1994" }), NOW), "Klassiker braucht 5000");
  assert.ok(passesFilters(cand({ voteCount: 25000, date: "1994-01-01", year: "1994" }), NOW), "sehr bekannter Klassiker bleibt");
});

test("newBonus und isNew", () => {
  assert.equal(newBonus(cand({ date: "2025-01-01" }), NOW), 0.4);
  assert.equal(newBonus(cand({ date: "2019-01-01" }), NOW), 0.2);
  assert.equal(newBonus(cand({ date: "2010-01-01" }), NOW), 0);
  assert.equal(newBonus(cand({ date: null, year: null }), NOW), 0);
  assert.ok(isNew(cand({ date: "2025-01-01" }), NOW));
  assert.ok(!isNew(cand({ date: "2027-01-01" }), NOW), "noch nicht erschienen");
  assert.ok(!isNew(cand({ date: "2020-01-01" }), NOW));
});

test("scoreCandidates: bekannte, abgelehnte, unbekannte und ausgeblendete fliegen raus; Profil und Seeds ordnen", () => {
  const lib = library(Array.from({ length: 10 }, (_, i) => [`movie:${i}`, i < 5 ? 9 : 5, [i < 5 ? KRIMI : COMEDY]]));
  const profile = tasteProfile(lib);
  const cands = [
    cand({ id: 1, genreIds: [KRIMI] }),
    cand({ id: 2, genreIds: [COMEDY] }),
    cand({ id: 3, genreIds: [KRIMI], voteCount: 10, date: "2015-01-01", year: "2015" }), // zu unbekannt
    cand({ id: 4, genreIds: [KRIMI] }), // bekannt
    cand({ id: 5, genreIds: [KRIMI] }), // abgelehnt
    cand({ id: 6, genreIds: [HORROR, KRIMI] }), // ausgeblendetes Genre
    cand({ id: 7, genreIds: [COMEDY], seedSum: 16, because: "movie:0" }), // starker Seed gleicht das Genre aus
  ];
  const out = scoreCandidates(cands, { profile, known: new Set(["movie:4"]), dislikes: new Set(["movie:5"]), hiddenGenres: [HORROR], now: NOW });
  assert.deepEqual(out.map((c) => c.id), [7, 1, 2]);
  assert.equal(out[1].favGenre, KRIMI);
  assert.equal(out[2].favGenre, null);
  assert.equal(out[0].because, "movie:0");
  // ausgeblendet über das Profil (Dialog) wirkt genauso
  const hid = tasteProfile({ ...lib, hidden: [KRIMI] });
  assert.deepEqual(scoreCandidates(cands, { profile: hid, now: NOW }).map((c) => c.id), [7, 2]);
});

test("scoreCandidates: Neu-Bonus und Qualität", () => {
  const out = scoreCandidates([
    cand({ id: 1, date: "2012-01-01", year: "2012" }),
    cand({ id: 2, date: "2025-06-01", year: "2025" }),
    cand({ id: 3, date: "2012-01-01", year: "2012", rating: 8.9 }),
  ], { now: NOW });
  assert.deepEqual(out.map((c) => c.id), [3, 2, 1]);
});
