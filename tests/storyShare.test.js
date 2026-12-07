import { test } from "node:test";
import assert from "node:assert/strict";
import {
  shareFilename, footerText, yearLabel, splitCount, ellipsize, wrapText, fitSize, coverCrop, fanSlots, shareRows, favLayout, FAV,
} from "../js/views/storyShareLayout.js";

// Messfunktion für Tests: jedes Zeichen 10 px breit
const m = (t) => [...t].length * 10;

test("shareFilename: Jahr oder alle-zeiten", () => {
  assert.equal(shareFilename(2026), "watchlist-rueckblick-2026.png");
  assert.equal(shareFilename(null), "watchlist-rueckblick-alle-zeiten.png");
  assert.equal(shareFilename(undefined), "watchlist-rueckblick-alle-zeiten.png");
});

test("Fußzeile und Jahr", () => {
  assert.equal(footerText(2026), "Watchlist · Rückblick 2026");
  assert.equal(footerText(null), "Watchlist · Rückblick Alle Zeiten");
  assert.equal(yearLabel(2025), "2025");
});

test("splitCount: Zahl und Wort", () => {
  assert.deepEqual(splitCount("1.234 Folgen"), { n: "1.234", word: "Folgen" });
  assert.deepEqual(splitCount("1 Film"), { n: "1", word: "Film" });
  assert.deepEqual(splitCount("7"), { n: "7", word: "" });
});

test("ellipsize: kürzt mit … bis es passt", () => {
  assert.equal(ellipsize("kurz", 100, m), "kurz");
  assert.equal(ellipsize("abcdefghijkl", 60, m), "abcde…");
  assert.ok(m(ellipsize("Ein sehr langer Titel", 80, m)) <= 80);
  assert.equal(ellipsize("ab cdef", 40, m), "ab…"); // kein Leerzeichen vor …
});

test("wrapText: bricht an Leerzeichen um, höchstens maxLines, Rest mit …", () => {
  assert.deepEqual(wrapText("Dark", 100, m), ["Dark"]);
  const two = wrapText("How to Sell Drugs Online", 100, m, 2);
  assert.equal(two.length, 2);
  assert.equal(two[0], "How to");
  assert.ok(two[1].endsWith("…") && m(two[1]) <= 100, two[1]);
  assert.deepEqual(wrapText("How to Sell Drugs Online", 100, m, 3), ["How to", "Sell Drugs", "Online"]);
  assert.deepEqual(wrapText("  ", 100, m), []);
  // ein einzelnes überlanges Wort wird gekürzt
  const long = wrapText("Donaudampfschifffahrtsgesellschaft", 100, m, 2);
  assert.equal(long.length, 1);
  assert.ok(long[0].endsWith("…") && m(long[0]) <= 100);
  for (const l of wrapText("a bb ccc dddd eeeee ffffff ggggggg", 70, m, 4)) assert.ok(m(l) <= 70, l);
});

test("fitSize: größte passende Größe, sonst Minimum", () => {
  const at = (size) => size * 4; // Breite wächst mit der Größe
  assert.equal(fitSize(at, 1000, 260, 90), 250);
  assert.equal(fitSize(at, 10000, 260, 90), 260);
  assert.equal(fitSize(at, 10, 260, 90), 90);
});

test("coverCrop: mittiger Ausschnitt mit dem Seitenverhältnis der Fläche", () => {
  const c = coverCrop(342, 513, 340, 340);
  assert.ok(Math.abs(c.sw - 342) < 1e-9 && Math.abs(c.sh - 342) < 1e-9);
  assert.ok(Math.abs(c.sy - 85.5) < 1e-9 && c.sx === 0);
  const d = coverCrop(1000, 500, 200, 200);
  assert.deepEqual([d.sx, d.sy, d.sw, d.sh], [250, 0, 500, 500]);
});

test("fanSlots: höchstens 5, Mitte zuletzt (oben) und mit Rang 0, symmetrisch", () => {
  assert.deepEqual(fanSlots(0), []);
  const one = fanSlots(1);
  assert.equal(one.length, 1);
  assert.equal(one[0].cx, 540);
  assert.equal(one[0].rot, 0);
  const five = fanSlots(8);
  assert.equal(five.length, 5);
  assert.equal(five.at(-1).i, 0);
  assert.equal(five.at(-1).cx, 540);
  assert.deepEqual(five.map((s) => s.i).sort(), [0, 1, 2, 3, 4]);
  const xs = five.map((s) => s.cx).sort((a, b) => a - b);
  assert.equal(xs[0] + xs[4], 1080);
  for (const s of five) {
    const half = (Math.abs(Math.cos((s.rot * Math.PI) / 180)) * s.w + Math.abs(Math.sin((s.rot * Math.PI) / 180)) * s.h) / 2;
    assert.ok(s.cx - half > -40 && s.cx + half < 1120, "Poster ragt kaum über den Rand");
  }
  // Rang 1 und 2 direkt neben der Mitte
  const near = five.filter((s) => s.i === 1 || s.i === 2).map((s) => Math.abs(s.cx - 540));
  assert.deepEqual(near, [172, 172]);
});

const S = (o = {}) => ({
  minutes: 3180, movies: 5, shows: 3, episodes: 42,
  genres: { all: { hours: [{ name: "Drama", value: 900, share: 0.4 }] }, movie: { hours: [{ name: "Historie", value: 300, share: 0.3 }] },
    tv: { hours: [{ name: "Sci-Fi & Fantasy", value: 600, share: 0.3 }] } },
  genreKnown: { movie: 5, tv: 3 }, favoriteMovie: { title: "Oppenheimer" },
  topShows: [{ title: "Dark" }], actors: [{ name: "Louis Hofmann" }], ...o,
});
const cells = (r) => r.favs.map((row) => row.map((c) => `${c.label}: ${c.value}`).join(" | "));

test("shareRows: Zeit, Zahlen und bis zu 5 Favoriten aus facts(s), Genres je Art in einer Zeile, ohne Konto-Daten", () => {
  const r = shareRows(S());
  assert.deepEqual(r.time, { n: 53, value: "53", unit: "Stunden" });
  assert.deepEqual(r.counts, [{ n: "5", word: "Filme" }, { n: "3", word: "Serien" }, { n: "42", word: "Folgen" }]);
  assert.deepEqual(cells(r), [
    "Lieblingsgenre Filme: Historie | Lieblingsgenre Serien: Sci-Fi & Fantasy",
    "Lieblingsfilm: Oppenheimer", "Top-Serie: Dark", "Lieblingsschauspieler: Louis Hofmann",
  ]);
  // nur Filme mit genug Genres: Zeile mit einer Zelle
  assert.deepEqual(cells(shareRows(S({ genreKnown: { movie: 2, tv: 1 } })))[0], "Lieblingsgenre Filme: Historie");
  // keine Art mit 2 Titeln: Gesamt-Genre wie bisher
  assert.deepEqual(cells(shareRows(S({ genreKnown: { movie: 1, tv: 1 } })))[0], "Lieblingsgenre: Drama");
  const thin = shareRows(S({ movies: 1, shows: 0, episodes: 0, topShows: [], actors: [], favoriteMovie: null, genreKnown: undefined, genres: { all: { hours: [] } } }));
  assert.deepEqual(thin.counts.map((c) => c.word), ["Film", "Serien", "Folgen"]);
  assert.deepEqual(thin.favs, []);
});

// Messung je Schriftgröße: jedes Zeichen size/2 px breit
const at = (size) => (t) => [...t].length * (size / 2);
const LONG = [[{ label: "Lieblingsgenre Filme", value: "Science Fiction" }, { label: "Lieblingsgenre Serien", value: "Sci-Fi & Fantasy" }],
  [{ label: "Lieblingsfilm", value: "Der seltsame Fall des Benjamin Button und andere Geschichten" }],
  [{ label: "Top-Serie", value: "How to Sell Drugs Online (Fast) – Die ganze Geschichte" }],
  [{ label: "Lieblingsschauspieler", value: "Michael Bully Herbig" }]];

test("favLayout: großzügig 48 px mit Umbruch, wenn es passt", () => {
  const l = favLayout(LONG, at, 760, 2000);
  assert.equal(l.size, 48);
  assert.equal(l.rows.length, 4);
  assert.deepEqual(l.rows[1].cells[0].lines.length, 2);
  assert.equal(l.height, l.rows.reduce((h, r) => h + r.h, 0));
  // zwei Zellen: je halbe Breite, x der zweiten nach Abstand
  assert.deepEqual(l.rows[0].cells.map((c) => c.x), [0, (760 - FAV.col) / 2 + FAV.col]);
  for (const row of l.rows) for (const c of row.cells) for (const line of c.lines) {
    assert.ok(at(48)(line) <= (row.cells.length > 1 ? (760 - FAV.col) / 2 : 760), line);
  }
});

test("favLayout: knappes Budget → kleinere Schrift bzw. eine Zeile mit „…“, Höhe im Budget", () => {
  const l = favLayout(LONG, at, 760, 560);
  assert.ok(l.height <= 560, String(l.height));
  assert.ok(l.size < 48);
  // 4 einzeilige Zeilen bei 44 px: 4 × (58 + 51 + 18) = 508
  assert.equal(l.size, 44);
  assert.ok(l.rows.every((r) => r.cells.every((c) => c.lines.length === 1)));
  assert.ok(l.rows[1].cells[0].lines[0].endsWith("…"));
  // unmöglich: kleinster Versuch, keine Ausnahme
  assert.equal(favLayout(LONG, at, 760, 10).size, 36);
  assert.deepEqual(favLayout([], at, 760, 0).rows, []);
});
