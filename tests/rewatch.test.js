import { test } from "node:test";
import assert from "node:assert/strict";
import { REWATCH, rewatchScore, rewatchRows, rewatchReason, seasonTheme, yearsSince, lastSeen } from "../js/rewatch.js";

const DEC = Date.UTC(2026, 11, 13);
const OCT = Date.UTC(2026, 9, 10);
const JUL = Date.UTC(2026, 6, 1);
const MAR = Date.UTC(2026, 2, 1);
const HORROR = 27, COMEDY = 35, FAMILY = 10751, DRAMA = 18;

let n = 0;
/** Gesehen-Eintrag; ago: vor so vielen Jahren gesehen (null = ohne Datum). */
function seen({ type = "movie", rating = 9, ago = 5, title, genres = [DRAMA], count = 1, date = "2010-05-01", now = MAR } = {}) {
  n += 1;
  const when = ago == null ? null : new Date(now - ago * 365.25 * 864e5).toISOString().slice(0, 10);
  return {
    id: n, mediaType: type, key: `${type}:${n}`, title: title ?? `Titel ${n}`, userRating: rating, count, date, genreIds: genres,
    from: type === "movie" ? when : null, to: type === "tv" ? when : null,
  };
}

test("rewatchScore: (Bewertung − 7) + log2(1 + Jahre); unter 8 Sternen oder unter 1 Jahr: null", () => {
  const near = (a, b) => assert.ok(Math.abs(a - b) < 0.01, `${a} ≈ ${b}`);
  near(rewatchScore(seen({ rating: 9, ago: 3 }), MAR), 2 + Math.log2(4));
  near(rewatchScore(seen({ rating: 10, ago: 7 }), MAR), 3 + 3);
  assert.equal(rewatchScore(seen({ rating: 7.5, ago: 9 }), MAR), null);
  assert.equal(rewatchScore(seen({ rating: 9, ago: 0.5 }), MAR), null, "vor einem halben Jahr: kein Tipp");
  assert.equal(rewatchScore({ userRating: null }, MAR), null);
});

test("rewatchScore: ohne Datum neutral 3 Jahre", () => {
  const undated = seen({ rating: 8, ago: null });
  assert.equal(rewatchScore(undated, MAR), 1 + Math.log2(4));
  assert.equal(yearsSince(undated, MAR), null);
});

test("lastSeen: Serien nach „bis“, sonst „von“; ungültige Daten zählen nicht", () => {
  assert.equal(lastSeen({ from: "2015-01-01", to: "2016-02-02" }), "2016-02-02");
  assert.equal(lastSeen({ from: "2015-01-01", to: null }), "2015-01-01");
  assert.equal(lastSeen({ from: "kaputt", to: null }), null);
});

test("rewatchReason: „Vor 6 Jahren gesehen · ★ 9“, „Vor 1 Jahr …“, „Gesehen: unbekannt · ★ 9“", () => {
  assert.equal(rewatchReason(seen({ rating: 9, ago: 6.2 }), MAR), "Vor 6 Jahren gesehen · ★ 9");
  assert.equal(rewatchReason(seen({ rating: 8, ago: 1.4 }), MAR), "Vor 1 Jahr gesehen · ★ 8");
  assert.equal(rewatchReason(seen({ rating: 9, ago: null }), MAR), "Gesehen: unbekannt · ★ 9");
  assert.equal(rewatchReason(seen({ rating: 8.5, ago: null }), MAR), "Gesehen: unbekannt · ★ 8,5");
});

test("seasonTheme: Dezember Weihnachten, Oktober Horror/Mystery, Sommer Abenteuer/Komödie, sonst keine Reihe", () => {
  const g = (ids, names = []) => ({ ids: new Set(ids), names });
  const dec = seasonTheme(12);
  assert.ok(dec.match({ title: "Der Grinch" }, g([])));
  assert.ok(dec.match({ title: "A Christmas Carol" }, g([])));
  assert.ok(dec.match({ title: "Drei Haselnüsse" }, g([], ["Weihnachtsfilm"])));
  assert.ok(dec.match({ title: "Familienfest", date: "2003-12-05" }, g([FAMILY])), "Familie + Dezember-Start");
  assert.ok(!dec.match({ title: "Familienfest", date: "2003-06-05" }, g([FAMILY])));
  assert.ok(!dec.match({ title: "The Adventures of Tintin" }, g([12])), "Adventure ist kein Advent");
  assert.ok(seasonTheme(10).match({}, g([HORROR])));
  assert.ok(seasonTheme(10).match({}, g([9648])));
  assert.ok(!seasonTheme(10).match({}, g([COMEDY])));
  for (const m of [6, 7, 8]) assert.ok(seasonTheme(m).match({}, g([COMEDY])));
  assert.ok(seasonTheme(7).match({}, g([10759])), "Serien: Action & Abenteuer");
  for (const m of [1, 2, 3, 4, 5, 9, 11]) assert.equal(seasonTheme(m), null);
});

test("rewatchRows: Reihenfolge, Lieblinge nach Anzahl, Lange nicht gesehen nach Abstand, keine Dopplungen", () => {
  const old = [12, 10, 8, 6, 4].map((ago) => seen({ rating: 8, ago }));
  const favs = [1, 4, 2].map((count) => seen({ type: "tv", rating: 10, ago: 2, count }));
  const series = [3, 5, 7].map((ago) => seen({ type: "tv", rating: 8, ago }));
  const rows = rewatchRows([...favs, ...series, ...old], { now: MAR });
  assert.deepEqual(rows.map((r) => r.id), ["favs", "long", "series"], "März: keine Jahreszeit-Reihe");
  assert.deepEqual(rows[0].items.map((i) => i.entry.count), [4, 2, 1]);
  assert.deepEqual(rows[1].items.map((i) => i.entry.key), old.map((e) => e.key), "längster Abstand zuerst");
  assert.deepEqual(rows[2].items.map((i) => i.entry.key), [...series].reverse().map((e) => e.key));
  const keys = rows.flatMap((r) => r.items.map((i) => i.entry.key));
  assert.equal(new Set(keys).size, keys.length);
});

test("rewatchRows: Filme ab 9 landen zuerst in „Deine Lieblinge“, nicht doppelt in „Lange nicht gesehen“", () => {
  const movies = Array.from({ length: 4 }, () => seen({ rating: 10, ago: 5 }));
  const rows = rewatchRows(movies, { now: MAR });
  assert.deepEqual(rows.map((r) => r.id), ["favs"]);
});

test("rewatchRows: Lieblinge bei gleicher Anzahl am längsten her zuerst (ohne Datum neutral 3 Jahre)", () => {
  const a = seen({ rating: 9, ago: 2 });
  const b = seen({ rating: 9, ago: null });
  const c = seen({ rating: 9, ago: 8 });
  const d = seen({ rating: 9, ago: 4, count: 3 });
  const rows = rewatchRows([a, b, c, d], { now: MAR });
  assert.deepEqual(rows.map((r) => r.id), ["favs"]);
  assert.deepEqual(rows[0].items.map((i) => i.entry.key), [d.key, c.key, b.key, a.key]);
});

test("rewatchRows: unter 1 Jahr und unter 8 fehlen; Reihen unter 3 Titeln entfallen, ihre Titel bleiben frei", () => {
  const fresh = [0.2, 0.5, 0.9].map((ago) => seen({ rating: 10, ago }));
  const low = [5, 6, 7].map((ago) => seen({ rating: 7, ago }));
  assert.deepEqual(rewatchRows([...fresh, ...low], { now: MAR }), []);
  // zwei Filme reichen nicht für „Lange nicht gesehen“, als 9er tragen sie mit einer Serie „Deine Lieblinge“
  const two = [seen({ rating: 9, ago: 4 }), seen({ rating: 9, ago: 6 }), seen({ type: "tv", rating: 9, ago: 3 })];
  const rows = rewatchRows(two, { now: MAR });
  assert.deepEqual(rows.map((r) => [r.id, r.items.length]), [["favs", 3]]);
});

test("rewatchRows: höchstens 20 je Reihe, der Rest rückt in die nächste passende Reihe", () => {
  const movies = Array.from({ length: 26 }, (_, i) => seen({ rating: 9, ago: 2 + i }));
  const rows = rewatchRows(movies, { now: MAR });
  assert.deepEqual(rows.map((r) => [r.id, r.items.length]), [["favs", REWATCH.ROW_MAX], ["long", 6]]);
});

test("rewatchRows: Jahreszeit im Dezember (Weihnachten), Oktober (Horror) und Juli (Komödie)", () => {
  const xmas = ["Der Grinch", "Kevin – Allein zu Haus", "Tatsächlich … Liebe – A Christmas Story"].map((title) => seen({ type: "tv", rating: 8, ago: 3, title }));
  const filler = [seen({ type: "tv", rating: 8, ago: 2 })];
  const dec = rewatchRows([...xmas, ...filler], { now: DEC });
  assert.deepEqual(dec.map((r) => r.id), ["season", "series"].slice(0, dec.length));
  assert.equal(dec[0].title, "Passt zur Jahreszeit");
  assert.deepEqual(new Set(dec[0].items.map((i) => i.entry.title)), new Set(xmas.map((e) => e.title)));

  const horror = [2, 3, 4].map((ago) => seen({ type: "tv", rating: 9, ago, genres: [], now: OCT }));
  const info = (key) => (horror.some((e) => e.key === key) ? { genres: [{ id: HORROR, name: "Horror" }] } : null);
  const favsFirst = rewatchRows(horror, { now: OCT, info });
  assert.equal(favsFirst[0].id, "favs", "Lieblinge kommen vor der Jahreszeit");
  const eights = horror.map((e) => ({ ...e, userRating: 8 }));
  assert.equal(rewatchRows(eights, { now: OCT, info })[0].id, "season", "Horror aus den Kurzdaten (info)");

  const comedies = [2, 3, 4].map((ago) => seen({ type: "tv", rating: 8, ago, genres: [COMEDY], now: JUL }));
  assert.equal(rewatchRows(comedies, { now: JUL })[0].id, "season");
  assert.equal(rewatchRows(comedies, { now: MAR })[0].id, "series", "außerhalb der Saison keine Jahreszeit-Reihe");
});

test("rewatchRows: Jahreszeit ohne Treffer → keine Reihe", () => {
  const plain = [2, 3, 4].map((ago) => seen({ type: "tv", rating: 8, ago, genres: [DRAMA] }));
  assert.deepEqual(rewatchRows(plain, { now: DEC }).map((r) => r.id), ["series"]);
});

test("rewatchRows: Serien-Reihe nimmt abgeschlossene, unbekannten Status auch, laufende nicht", () => {
  const shows = [3, 4, 5, 6].map((ago) => seen({ type: "tv", rating: 8, ago }));
  const status = { [shows[0].key]: "Returning Series", [shows[1].key]: "Ended", [shows[2].key]: "Canceled" };
  const rows = rewatchRows(shows, { now: MAR, info: (k) => ({ genres: [], status: status[k] ?? null }) });
  assert.deepEqual(rows[0].items.map((i) => i.entry.key).sort(), [shows[1].key, shows[2].key, shows[3].key].sort());
});

test("rewatchRows: „Lange nicht gesehen“ nur mit Datum; ohne Datum fehlt der Film dort", () => {
  const a = seen({ rating: 8, ago: 6 });
  const b = seen({ rating: 8, ago: null });
  const c = seen({ rating: 8, ago: 1.5 });
  const d = seen({ rating: 8, ago: 3 });
  const rows = rewatchRows([c, b, a, d], { now: MAR });
  assert.deepEqual(rows.map((r) => r.id), ["long"]);
  assert.deepEqual(rows[0].items.map((i) => i.entry.key), [a.key, d.key, c.key]);
  assert.equal(rewatchRows([a, b, c], { now: MAR }).length, 0, "zwei datierte reichen nicht");
});
