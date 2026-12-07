// v10: Filme und Serien im Rückblick getrennt (js/insights.js summarize): Genre-Poster je Art, genreKnown,
// minutesByType, Jahrzehnte und Länder je Art, Lieblingsfilm (favoriteMovie); facts() für Ticket und Teilen-Bild.
import { test } from "node:test";
import assert from "node:assert/strict";
import { summarize } from "../js/insights.js";
import { facts } from "../js/views/recapScenes.js";

const E = (o) => ({ count: 1, seasons: null, from: null, to: null, poster: null, ...o });
const PO = (n) => `https://image.tmdb.org/t/p/w342/p${n}.jpg`;
const G = (...names) => names.map((name, i) => ({ id: i + 1, name }));

const ENTRIES = [
  E({ key: "movie:1", id: 1, mediaType: "movie", title: "Matrix", year: 1999, from: "2026-03-10", count: 2, poster: PO(1), userRating: 9 }),
  E({ key: "movie:2", id: 2, mediaType: "movie", title: "Inception", year: 2010, from: "2025-06-01", poster: PO(2), userRating: 9.5 }),
  E({ key: "tv:3", id: 3, mediaType: "tv", title: "Dark", year: 2017, from: "2025-12-30", to: "2026-01-02", poster: PO(3), userRating: 10 }),
  E({ key: "movie:4", id: 4, mediaType: "movie", title: "Ohne Datum", year: 2001, userRating: 6 }),
  E({ key: "tv:5", id: 5, mediaType: "tv", title: "Severance", year: 2022, from: "2026-02-01", poster: PO(5) }),
  E({ key: "movie:6", id: 6, mediaType: "movie", title: "Heat", year: 1995, from: "2026-05-01", poster: PO(6), userRating: null }),
];
const MINUTES = new Map([
  ["movie:1", { minutes: 120 }], ["movie:2", { minutes: 100 }], ["tv:3", { minutes: 400, episodes: 8 }],
  ["movie:4", { minutes: 90 }], ["tv:5", { minutes: 600, episodes: 12 }], ["movie:6", { minutes: 170 }],
]);
const INFO = new Map([
  ["movie:1", { genres: G("Action", "Science Fiction"), countries: ["US"] }],
  ["movie:2", { genres: G("Action"), countries: ["US", "GB"] }],
  ["tv:3", { genres: G("Drama", "Mystery"), countries: ["DE"] }],
  ["movie:4", { genres: [], countries: ["DE"] }],
  ["tv:5", { genres: G("Drama"), countries: ["US"] }],
  ["movie:6", { genres: G("Krimi"), countries: ["US"] }],
]);
const run = (year, o = {}) => summarize({ entries: ENTRIES, minutesByKey: MINUTES, info: INFO, year, ...o });

test("Genres je Art: Poster-Listen wie bei „alle“, titles ohne Poster", () => {
  const g = run(null).genres;
  // Filme: Action = Matrix 240/2 + Inception 100 = 220, Krimi = Heat 170, Science Fiction 120
  assert.deepEqual(g.movie.hours.map((x) => [x.name, x.posters]), [
    ["Action", [PO(1), PO(2)]], ["Krimi", [PO(6)]], ["Science Fiction", [PO(1)]],
  ]);
  assert.deepEqual(g.tv.hours.map((x) => [x.name, x.posters]), [["Drama", [PO(5), PO(3)]], ["Mystery", [PO(3)]]]);
  assert.ok(g.movie.titles.every((x) => !("posters" in x)) && g.tv.titles.every((x) => !("posters" in x)));
});

test("genreKnown: Titel mit Genre je Art (Schwelle der Genre-Szenen)", () => {
  assert.deepEqual(run(null).genreKnown, { movie: 3, tv: 2 }); // „Ohne Datum“ hat keine Genres
  assert.deepEqual(run(2025).genreKnown, { movie: 1, tv: 1 });
  assert.deepEqual(summarize({ entries: [] }).genreKnown, { movie: 0, tv: 0 });
});

test("minutesByType: Minuten je Art im Zeitraum, Summe = minutes", () => {
  const s = run(null);
  assert.deepEqual(s.minutesByType, { movie: 240 + 100 + 90 + 170, tv: 1000 });
  assert.equal(s.minutesByType.movie + s.minutesByType.tv, s.minutes);
  const y = run(2026);
  assert.equal(y.minutesByType.movie + y.minutesByType.tv, y.minutes);
  assert.deepEqual(y.minutesByType, { movie: 240 + 170, tv: 200 + 600 }); // Dark: 2 von 4 Tagen im Jahr
});

test("Jahrzehnte je Art: movieMinutes, tvMinutes, movies, shows", () => {
  const d = run(null).decades;
  assert.deepEqual(d.map(({ label, minutes, titles, movieMinutes, tvMinutes, movies, shows }) => [label, minutes, titles, movieMinutes, tvMinutes, movies, shows]), [
    ["1990er", 410, 2, 410, 0, 2, 0],
    ["2000er", 90, 1, 90, 0, 1, 0],
    ["2010er", 500, 2, 100, 400, 1, 1],
    ["2020er", 600, 1, 0, 600, 0, 1],
  ]);
});

test("Länder je Art: movies und shows (Titelanzahl)", () => {
  const c = run(null).countries;
  assert.deepEqual(c.map((x) => [x.iso, x.titles, x.movies, x.shows]), [["US", 4, 3, 1], ["DE", 2, 1, 1], ["GB", 1, 1, 0]]);
});

test("favoriteMovie: höchste eigene Bewertung, nur Filme im Zeitraum", () => {
  const f = run(null).favoriteMovie;
  assert.deepEqual(f, { key: "movie:2", id: 2, mediaType: "movie", title: "Inception", poster: PO(2), year: 2010,
    minutes: 100, episodes: 0, count: 1, rating: 9.5 });
  // 2026: Inception (2025) fehlt, Dark ist eine Serie (10), Heat ohne Bewertung → Matrix
  assert.equal(run(2026).favoriteMovie.title, "Matrix");
  assert.equal(run(2026).favoriteMovie.count, 2);
});

test("favoriteMovie: Gleichstand → mehr Sichtungen, dann jüngeres Ende-Datum, dann Titel", () => {
  const M = (key, title, o) => E({ key, mediaType: "movie", title, year: 2000, userRating: 8, ...o });
  const pick = (entries) => summarize({ entries, year: null }).favoriteMovie?.title;
  assert.equal(pick([M("movie:1", "A", { from: "2026-01-01" }), M("movie:2", "B", { from: "2025-01-01", count: 2 })]), "B");
  assert.equal(pick([M("movie:1", "A", { from: "2025-01-01" }), M("movie:2", "B", { from: "2026-03-01" })]), "B");
  assert.equal(pick([M("movie:1", "A"), M("movie:2", "B", { from: "2020-01-01" })]), "B"); // ohne Datum ist älter
  assert.equal(pick([M("movie:2", "Zorro", { from: "2026-01-01" }), M("movie:1", "Alien", { from: "2026-01-01" })]), "Alien");
});

test("favoriteMovie: ohne Bewertung oder nur Serien → null", () => {
  const none = ENTRIES.map((e) => ({ ...e, userRating: e.mediaType === "movie" ? null : e.userRating }));
  assert.equal(summarize({ entries: none, minutesByKey: MINUTES, year: null }).favoriteMovie, null);
  assert.equal(summarize({ entries: ENTRIES.filter((e) => e.mediaType === "tv"), minutesByKey: MINUTES, year: null }).favoriteMovie, null);
  assert.equal(summarize({ entries: [E({ key: "movie:9", mediaType: "movie", title: "Null", userRating: 0 })], year: null }).favoriteMovie, null);
});

// ---------- facts(): Ticket, Live-Region, Teilen-Bild ----------

test("facts: Genre je Art ab 2 Titeln, Lieblingsfilm, sonst Gesamt-Genre", () => {
  const f = facts(run(null));
  assert.equal(f.genreMovie, "Action");
  assert.equal(f.genreTv, "Drama");
  assert.equal(f.genre, "Drama"); // Gesamt (Live-Region, Rückfall)
  assert.equal(f.movie, "Inception");
  assert.equal(f.show, "Severance");
  // 2025: je Art nur 1 Titel mit Genre → keine Genre-Zeilen je Art
  const y = facts(run(2025));
  assert.equal(y.genreMovie, null);
  assert.equal(y.genreTv, null);
  assert.ok(y.genre);
  // ältere Daten ohne die neuen Felder: alles null statt Fehler
  const old = facts({ minutes: 60, movies: 1, shows: 0, episodes: 0, genres: { all: { hours: [] } }, topShows: [], actors: [] });
  assert.deepEqual([old.genreMovie, old.genreTv, old.movie, old.genre], [null, null, null, null]);
});
