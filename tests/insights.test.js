import { test } from "node:test";
import assert from "node:assert/strict";
import {
  allocate, yearsWithData, summarize, flagEmoji, countryName, OTHER_GENRES, undatedEntries,
} from "../js/insights.js";
import { seenTotals, currentRuntimes } from "../js/stats.js";

const sum = (m) => [...m.values()].reduce((a, b) => a + b, 0);
const E = (o) => ({ count: 1, seasons: null, from: null, to: null, poster: null, ...o });

// ---------- allocate ----------

test("allocate: über die Jahresgrenze tagesgenau, Summe = Gesamtminuten", () => {
  const m = allocate(E({ mediaType: "tv", from: "2025-12-30", to: "2026-01-02" }), 400);
  assert.deepEqual([...m], [["2025-12", 200], ["2026-01", 200]]);
  // ungerade Teilung: ganze Minuten, Summe bleibt exakt
  const u = allocate(E({ mediaType: "tv", from: "2025-12-31", to: "2026-01-02" }), 100);
  assert.deepEqual([...u], [["2025-12", 33], ["2026-01", 67]]);
  assert.equal(sum(u), 100);
  for (const minutes of [1, 7, 599, 12345]) {
    const r = allocate(E({ mediaType: "tv", from: "2024-11-17", to: "2026-02-03" }), minutes);
    assert.equal(sum(r), minutes);
    assert.equal(r.size, 16);
    assert.ok([...r.values()].every((v) => Number.isInteger(v) && v >= 0));
  }
});

test("allocate: Schaltjahr, ganze Monate anteilig", () => {
  const m = allocate(E({ mediaType: "tv", from: "2024-02-01", to: "2024-03-31" }), 6000); // 29 + 31 Tage
  assert.deepEqual([...m], [["2024-02", 2900], ["2024-03", 3100]]);
});

test("allocate: a = b bzw. nur a → alles in einem Monat", () => {
  assert.deepEqual([...allocate(E({ mediaType: "movie", from: "2026-03-10" }), 120)], [["2026-03", 120]]);
  assert.deepEqual([...allocate(E({ mediaType: "tv", from: "2026-03-10", to: "2026-03-10" }), 50)], [["2026-03", 50]]);
});

test("allocate: Rewatches werden mitverteilt", () => {
  const m = allocate(E({ mediaType: "movie", from: "2026-03-10", count: 3 }), 100);
  assert.deepEqual([...m], [["2026-03", 300]]);
  const t = allocate(E({ mediaType: "tv", from: "2025-12-30", to: "2026-01-02", count: 2 }), 400);
  assert.deepEqual([...t], [["2025-12", 400], ["2026-01", 400]]);
});

test("allocate: ohne Datum leer, ungültige Werte robust", () => {
  assert.equal(allocate(E({ mediaType: "movie" }), 100).size, 0);
  assert.equal(allocate(E({ mediaType: "movie", from: "kaputt" }), 100).size, 0);
  assert.equal(sum(allocate(E({ mediaType: "movie", from: "2026-01-01" }), 0)), 0);
  // b < a wird getauscht
  assert.deepEqual([...allocate(E({ mediaType: "tv", from: "2026-01-02", to: "2025-12-31" }), 30)], [["2025-12", 10], ["2026-01", 20]]);
});

// ---------- Beispieldaten ----------

const ENTRIES = [
  E({ key: "movie:1", id: 1, mediaType: "movie", title: "Matrix", year: 1999, from: "2026-03-10", count: 2 }),
  E({ key: "movie:2", id: 2, mediaType: "movie", title: "Inception", year: 2010, from: "2025-06-01" }),
  E({ key: "tv:3", id: 3, mediaType: "tv", title: "Dark", year: 2017, from: "2025-12-30", to: "2026-01-02" }),
  E({ key: "movie:4", id: 4, mediaType: "movie", title: "Ohne Datum", year: 2001 }),
  E({ key: "tv:5", id: 5, mediaType: "tv", title: "Severance", year: 2022, from: "2026-02-01" }),
];
const MINUTES = new Map([
  ["movie:1", { minutes: 120, episodes: 0 }],
  ["movie:2", { minutes: 100, episodes: 0 }],
  ["tv:3", { minutes: 400, episodes: 8 }],
  ["movie:4", { minutes: 90, episodes: 0 }],
  ["tv:5", { minutes: 600, episodes: 12 }],
]);
const G = (...names) => names.map((name, i) => ({ id: name.length * 10 + i, name }));
const INFO = new Map([
  ["movie:1", { genres: G("Action", "Science-Fiction"), countries: ["US", "GB"] }],
  ["movie:2", { genres: G("Drama"), countries: ["DE"] }],
  ["tv:3", { genres: G("Drama", "Mystery"), countries: ["DE"], created_by: [{ id: 900, name: "Regie R", profile_path: "/r.jpg" }] }],
  ["movie:4", { genres: G("Action"), countries: [] }],
  ["tv:5", { genres: G("Drama"), countries: ["US"], created_by: [] }],
]);
const P = (id, name) => ({ id, name, profile_path: `/${id}.jpg` });
const CREDITS = new Map([
  ["movie:1", { cast: [P(1, "A"), P(2, "B"), P(1, "A")], directors: [P(900, "Regie R")] }],
  ["movie:2", { cast: [P(1, "A"), P(3, "C")], directors: [P(900, "Regie R")] }],
  ["tv:3", { cast: [P(1, "A"), P(2, "B")], directors: [] }],
  ["movie:4", { cast: [P(4, "D")], directors: [P(901, "Regie Q")] }],
  ["tv:5", { cast: [P(3, "C")], directors: [] }],
]);
const run = (year, o = {}) => summarize({ entries: ENTRIES, minutesByKey: MINUTES, info: INFO, credits: CREDITS, year, ...o });

// ---------- Summen und Jahr-Filter ----------

test("summarize Alle Zeiten: Summen wie die Gesehen-Statistik, ohne Datum zählt mit", () => {
  const s = run(null);
  assert.equal(s.minutes, 240 + 100 + 400 + 90 + 600);
  assert.equal(s.days, s.minutes / 1440);
  assert.deepEqual([s.movies, s.shows, s.episodes, s.rewatchMinutes, s.undated], [3, 2, 20, 120, 1]);
  // Alle Zeiten: Jahreswerte; Titel ohne Datum haben kein Jahr
  assert.deepEqual(s.monthly, [
    { key: "2025", label: "2025", minutes: 300 },
    { key: "2026", label: "2026", minutes: 1040 },
  ]);
  assert.deepEqual(s.topMonth, { key: "2026-02", label: "Februar 2026", minutes: 600 });
});

test("summarize Jahr: nur Anteile aus dem Jahr, ohne Datum zählt nicht", () => {
  const s = run(2026);
  assert.equal(s.minutes, 240 + 200 + 600);
  assert.deepEqual([s.movies, s.shows, s.episodes, s.rewatchMinutes], [1, 2, 16, 120]);
  assert.equal(s.undated, 1); // Hinweis: unabhängig vom Jahr
  assert.equal(s.monthly.length, 12);
  assert.deepEqual(s.monthly[0], { key: "2026-01", label: "Jan", minutes: 200 });
  assert.deepEqual(s.monthly.map((m) => m.minutes), [200, 600, 240, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(s.topMonth, { key: "2026-02", label: "Februar", minutes: 600 });

  const y25 = run(2025);
  assert.equal(y25.minutes, 300);
  assert.deepEqual([y25.movies, y25.shows, y25.episodes, y25.rewatchMinutes], [1, 1, 4, 0]);
  assert.equal(y25.monthly[11].minutes, 200);
  // Jahr ohne Daten
  const y20 = run(2020);
  assert.deepEqual([y20.minutes, y20.movies, y20.shows, y20.topMonth], [0, 0, 0, null]);
  assert.deepEqual(y20.topShows, []);
  // Teile der Jahre ergeben die datierte Gesamtsumme
  assert.equal(run(2025).minutes + run(2026).minutes, run(null).minutes - 90);
});

test("summarize: Titel mit Datum, aber noch ohne Laufzeit, zählt (wie die Gesehen-Statistik)", () => {
  const s = summarize({ entries: [E({ key: "movie:9", mediaType: "movie", from: "2026-01-05", year: 2000 })], minutesByKey: new Map(), year: 2026 });
  assert.deepEqual([s.movies, s.minutes], [1, 0]);
});

test("yearsWithData: absteigend, nur datierte Titel", () => {
  assert.deepEqual(yearsWithData(ENTRIES), [2026, 2025]);
  assert.deepEqual(yearsWithData([E({ mediaType: "tv", from: "2022-12-01", to: "2024-01-01" })]), [2024, 2023, 2022]);
  assert.deepEqual(yearsWithData([E({ mediaType: "movie" })]), []);
});

test("Gesamtsummen der Gesehen-Statistik bleiben gleich (über currentRuntimes)", () => {
  const runtimes = new Map([
    ["movie:1", { minutes: 120, episodes: 0, forSeasons: null }],
    ["movie:2", { failed: true }],
    ["tv:3", { minutes: 400, episodes: 8, forSeasons: null }],
    ["movie:4", { minutes: 90, episodes: 0, forSeasons: null }],
    ["tv:5", { minutes: 600, episodes: 12, forSeasons: 1 }], // veraltet
  ]);
  const { t } = seenTotals(ENTRIES, runtimes);
  const s = summarize({ entries: ENTRIES, minutesByKey: currentRuntimes(ENTRIES, runtimes), year: null });
  assert.deepEqual(
    [s.minutes, s.movies, s.shows, s.episodes, s.rewatchMinutes],
    [t.minutes, t.movies, t.shows, t.episodes, t.rewatchMinutes],
  );
});

// ---------- Genres ----------

test("Genres: mehrere teilen sich die Minuten; nach Stunden und nach Titeln", () => {
  const g = run(null).genres;
  assert.deepEqual(g.all.hours.map((x) => [x.name, x.value]), [["Drama", 900], ["Action", 210], ["Mystery", 200], ["Science-Fiction", 120]]);
  assert.equal(g.all.hours[0].share, 900 / 1430);
  assert.deepEqual(g.all.titles.map((x) => [x.name, x.value]), [["Drama", 3], ["Action", 2], ["Mystery", 1], ["Science-Fiction", 1]]);
  assert.equal(g.all.titles[0].share, 3 / 5);
  assert.deepEqual(g.movie.hours.map((x) => [x.name, x.value]), [["Action", 210], ["Science-Fiction", 120], ["Drama", 100]]);
  assert.deepEqual(g.tv.hours.map((x) => [x.name, x.value]), [["Drama", 800], ["Mystery", 200]]);
  assert.deepEqual(g.tv.titles.map((x) => [x.name, x.value]), [["Drama", 2], ["Mystery", 1]]);
  // Jahr: nur Anteile aus dem Jahr
  const g26 = run(2026).genres;
  assert.deepEqual(g26.all.hours.map((x) => [x.name, x.value]), [["Drama", 700], ["Action", 120], ["Science-Fiction", 120], ["Mystery", 100]]);
  assert.deepEqual(g26.movie.titles.map((x) => [x.name, x.value]), [["Action", 1], ["Science-Fiction", 1]]);
});

test("Genres: Top 8 + Sonstige; Titel ohne Infos fallen heraus", () => {
  const entries = [];
  const info = new Map();
  const minutes = new Map();
  for (let i = 0; i < 10; i++) {
    const key = `movie:${i}`;
    entries.push(E({ key, mediaType: "movie", from: "2026-01-01", year: 2000 }));
    info.set(key, { genres: [{ id: i, name: `G${i}` }], countries: [] });
    minutes.set(key, { minutes: 100 - i, episodes: 0 });
  }
  entries.push(E({ key: "movie:x", mediaType: "movie", from: "2026-01-01", year: 2000 })); // ohne Info
  minutes.set("movie:x", { minutes: 500, episodes: 0 });
  const g = summarize({ entries, minutesByKey: minutes, info, year: 2026 }).genres.all;
  assert.equal(g.hours.length, 9);
  assert.deepEqual(g.hours.slice(0, 8).map((x) => x.name), ["G0", "G1", "G2", "G3", "G4", "G5", "G6", "G7"]);
  assert.deepEqual(g.hours[8], { id: null, name: OTHER_GENRES, value: 92 + 91, share: 183 / 955, posters: [] });
  assert.equal(g.titles[8].name, OTHER_GENRES);
  assert.equal(g.titles[8].value, 2);
  assert.equal(g.titles[8].share, 2 / 10);
});

// ---------- Jahrzehnte, Länder ----------

test("Jahrzehnte nach Erscheinungsjahr", () => {
  assert.deepEqual(run(null).decades, [
    { decade: 1990, label: "1990er", minutes: 240, titles: 1, movieMinutes: 240, tvMinutes: 0, movies: 1, shows: 0, posters: [] },
    { decade: 2000, label: "2000er", minutes: 90, titles: 1, movieMinutes: 90, tvMinutes: 0, movies: 1, shows: 0, posters: [] },
    { decade: 2010, label: "2010er", minutes: 500, titles: 2, movieMinutes: 100, tvMinutes: 400, movies: 1, shows: 1, posters: [] },
    { decade: 2020, label: "2020er", minutes: 600, titles: 1, movieMinutes: 0, tvMinutes: 600, movies: 0, shows: 1, posters: [] },
  ]);
  assert.deepEqual(run(2025).decades.map((d) => [d.label, d.minutes]), [["2010er", 300]]);
});

test("Länder: Minuten werden geteilt, sortiert nach Minuten", () => {
  const c = run(null).countries;
  assert.deepEqual(c.map((x) => [x.iso, x.minutes, x.titles]), [["US", 720, 2], ["DE", 500, 2], ["GB", 120, 1]]);
  assert.equal(c[1].name, countryName("DE"));
  assert.equal(c[1].flag, "🇩🇪");
  assert.deepEqual(run(2025).countries.map((x) => [x.iso, x.minutes]), [["DE", 300]]);
});

// ---------- Top-Listen ----------

test("Top-Listen: Serien, Rewatches, längste Filme", () => {
  const s = run(null);
  assert.deepEqual(s.topShows.map((x) => [x.key, x.minutes, x.episodes]), [["tv:5", 600, 12], ["tv:3", 400, 8]]);
  assert.deepEqual(Object.keys(s.topShows[0]).sort(), ["count", "episodes", "id", "key", "mediaType", "minutes", "poster", "title", "year"]);
  assert.deepEqual(s.rewatchChamps.map((x) => [x.key, x.count, x.minutes]), [["movie:1", 2, 240]]);
  assert.deepEqual(s.longestMovies.map((x) => [x.key, x.runtime]), [["movie:1", 120], ["movie:2", 100], ["movie:4", 90]]);
  const y = run(2025);
  assert.deepEqual(y.topShows.map((x) => [x.key, x.minutes, x.episodes]), [["tv:3", 200, 4]]);
  assert.deepEqual(y.rewatchChamps, []);
  assert.deepEqual(y.longestMovies.map((x) => x.key), ["movie:2"]);
});

test("Top-Titel: Filme und Serien gemeinsam nach Minuten im Zeitraum", () => {
  const all = run(null).topTitles;
  assert.ok(all.length > 0 && all.every((x, i) => x.minutes > 0 && (i === 0 || all[i - 1].minutes >= x.minutes)));
  assert.equal(all[0].key, "tv:5");
  assert.ok(all.some((x) => x.mediaType === "movie") && all.some((x) => x.mediaType === "tv"));
  const y = run(2025).topTitles;
  assert.ok(y.every((x) => x.minutes > 0));
  assert.deepEqual(new Set(y.map((x) => x.key)).size, y.length);
});

// ---------- Personen ----------

test("Schauspieler: erst ab 2 Titeln, nach Titeln, dann Minuten; doppelt im selben Titel zählt einmal", () => {
  const a = run(null).actors;
  assert.deepEqual(a.map((p) => [p.name, p.titles, p.minutes]), [["A", 3, 740], ["C", 2, 700], ["B", 2, 640]]);
  assert.deepEqual(a[0], { id: 1, name: "A", profile_path: "/1.jpg", titles: 3, minutes: 740 });
  // 2026: C nur noch mit einem Titel → fällt heraus
  assert.deepEqual(run(2026).actors.map((p) => [p.name, p.titles, p.minutes]), [["A", 2, 440], ["B", 2, 440]]);
  assert.deepEqual(run(2025).actors.map((p) => [p.name, p.titles, p.minutes]), [["A", 2, 300]]); // B, C je nur 1 Titel
});

test("Regie: Filme aus credits.directors, Serien aus created_by; Schwelle 2 Titel", () => {
  const d = run(null).directors;
  assert.deepEqual(d.map((p) => [p.id, p.name, p.titles, p.minutes]), [[900, "Regie R", 3, 740]]);
  assert.equal(d[0].profile_path, "/900.jpg");
  // ohne Credits: nur created_by (1 Titel) → keine Regie
  assert.deepEqual(run(null, { credits: new Map() }).directors, []);
  assert.deepEqual(run(null, { credits: new Map() }).actors, []);
});

// ---------- Hilfen ----------

test("flagEmoji und countryName", () => {
  assert.equal(flagEmoji("DE"), "🇩🇪");
  assert.equal(flagEmoji("us"), "🇺🇸");
  assert.equal(flagEmoji(""), "");
  assert.equal(flagEmoji("DEU"), "");
  assert.equal(flagEmoji(null), "");
  assert.equal(countryName("DE"), "Deutschland");
  assert.equal(countryName("1"), "1");
  assert.equal(countryName(null), "");
});

// ---------- Nachträge aus dem Review ----------

test("countryName/flagEmoji: historische Codes", () => {
  const hist = { SU: "Sowjetunion", XC: "Tschechoslowakei", XG: "DDR", YU: "Jugoslawien", CS: "Serbien und Montenegro", AN: "Niederländische Antillen" };
  for (const [iso, name] of Object.entries(hist)) {
    assert.equal(countryName(iso), name);
    assert.equal(flagEmoji(iso), "");
  }
  const c = summarize({ entries: [E({ key: "movie:1", mediaType: "movie", year: 1980 })], minutesByKey: new Map([["movie:1", { minutes: 90 }]]),
    info: new Map([["movie:1", { genres: [], countries: ["SU"] }]]), year: null }).countries;
  assert.deepEqual(c, [{ iso: "SU", name: "Sowjetunion", flag: "", minutes: 90, titles: 1, movies: 1, shows: 0 }]);
});

test("Jahre: Monatsschlüssel vierstellig, Daten vor 1900 zählen als ohne Datum", () => {
  assert.equal(allocate(E({ mediaType: "movie", from: "0999-05-01" }), 100).size, 0);
  assert.equal(allocate(E({ mediaType: "movie", from: "1899-12-31" }), 100).size, 0);
  assert.deepEqual([...allocate(E({ mediaType: "movie", from: "1900-01-01" }), 100)], [["1900-01", 100]]);
  // Ende gültig, Anfang vor 1900 → nur das Ende zählt
  assert.deepEqual([...allocate(E({ mediaType: "tv", from: "1850-01-01", to: "1990-02-03" }), 60)], [["1990-02", 60]]);
  const entries = [E({ key: "movie:1", mediaType: "movie", from: "0500-01-01", year: 2000 })];
  const minutesByKey = new Map([["movie:1", { minutes: 90 }]]);
  const s = summarize({ entries, minutesByKey, year: null });
  assert.deepEqual([s.undated, s.monthly, s.topMonth], [1, [], null]);
  assert.equal(summarize({ entries, minutesByKey, year: 500 }).movies, 0);
  assert.deepEqual(yearsWithData(entries), []);
});

test("today: Zeiträume werden auf heute begrenzt – keine Zukunftsmonate, -jahre oder topMonth", () => {
  const today = "2026-12-04";
  // Serie bis 2027: Teil ab heute fällt weg, Minuten bleiben vollständig (Summe exakt)
  const m = allocate(E({ mediaType: "tv", from: "2026-11-27", to: "2027-01-31" }), 800, today);
  assert.deepEqual([...m], [["2026-11", 400], ["2026-12", 400]]);
  // ganz in der Zukunft → auf heute
  assert.deepEqual([...allocate(E({ mediaType: "movie", from: "2027-05-01" }), 90, today)], [["2026-12", 90]]);
  const entries = [
    E({ key: "tv:1", mediaType: "tv", from: "2026-11-27", to: "2027-01-31", year: 2020 }),
    E({ key: "movie:2", mediaType: "movie", from: "2028-03-01", year: 2020 }),
  ];
  const minutesByKey = new Map([["tv:1", { minutes: 800, episodes: 8 }], ["movie:2", { minutes: 90 }]]);
  assert.deepEqual(yearsWithData(entries, today), [2026]);
  assert.deepEqual(yearsWithData(entries), [2028, 2027, 2026]); // ohne today: ungekürzt
  const all = summarize({ entries, minutesByKey, year: null, today });
  assert.deepEqual(all.monthly, [{ key: "2026", label: "2026", minutes: 890 }]);
  assert.deepEqual(all.topMonth, { key: "2026-12", label: "Dezember 2026", minutes: 490 });
  const y26 = summarize({ entries, minutesByKey, year: 2026, today });
  assert.deepEqual([y26.minutes, y26.movies, y26.shows, y26.episodes], [890, 1, 1, 8]);
  assert.deepEqual(y26.monthly.slice(10).map((x) => x.minutes), [400, 490]);
  assert.equal(summarize({ entries, minutesByKey, year: 2027, today }).minutes, 0);
});

test("Genres ohne Namen werden übersprungen", () => {
  const entries = [E({ key: "movie:1", mediaType: "movie", from: "2026-01-01", year: 2000 })];
  const info = new Map([["movie:1", { genres: [{ id: 28, name: "Action" }, { id: 99, name: "" }, { id: 7 }], countries: [] }]]);
  const g = summarize({ entries, minutesByKey: new Map([["movie:1", { minutes: 100 }]]), info, year: null }).genres.all;
  assert.deepEqual(g.hours, [{ id: 28, name: "Action", value: 100, share: 1, posters: [] }]);
  assert.deepEqual(g.titles, [{ id: 28, name: "Action", value: 1, share: 1 }]);
  // nur namenlose Genres → Titel ohne Genre-Info
  const none = summarize({ entries, minutesByKey: new Map([["movie:1", { minutes: 100 }]]),
    info: new Map([["movie:1", { genres: [{ id: 99, name: "" }] }]]), year: null }).genres.all;
  assert.deepEqual(none, { hours: [], titles: [] });
});

test("undatedEntries: genau die Titel ohne gültiges Datum, nach Titel (de) sortiert", () => {
  const entries = [
    E({ key: "movie:1", mediaType: "movie", title: "Zoolander", from: null }),
    E({ key: "movie:2", mediaType: "movie", title: "Oppenheimer", from: "2026-03-14" }),
    E({ key: "tv:3", mediaType: "tv", title: "Ärzte", from: null, to: null }),
    E({ key: "movie:4", mediaType: "movie", title: "Alt", from: "1850-01-01" }), // vor 1900 = ohne Datum
    E({ key: "tv:5", mediaType: "tv", title: "Dark", from: null, to: "2026-02-20" }), // nur „bis“ zählt als Datum
    E({ key: "movie:6", mediaType: "movie", title: "Babylon", from: "kaputt" }),
    E({ key: "movie:7", mediaType: "movie", title: "Zukunft", from: "2099-01-01" }), // Zukunft hat ein Datum
  ];
  const list = undatedEntries(entries);
  assert.deepEqual(list.map((e) => e.title), ["Alt", "Ärzte", "Babylon", "Zoolander"]);
  assert.equal(list[1], entries[2]); // dieselben Objekte, Eingabe unverändert
  assert.equal(entries[0].title, "Zoolander");
  // gleiche Anzahl wie der Hinweis aus summarize – in „Alle Zeiten“ und in jedem Jahr
  for (const year of [null, 2026]) {
    assert.equal(summarize({ entries, year, today: "2026-12-07" }).undated, list.length);
  }
  assert.deepEqual(undatedEntries(undefined), []);
});

// ---------- Rückblick: Poster je Genre und Jahrzehnt, ältester Titel ----------

const PO = (n) => `https://image.tmdb.org/t/p/w342/p${n}.jpg`;
const withPosters = () => ENTRIES.map((e, i) => ({ ...e, poster: i === 3 ? null : PO(i + 1) }));

test("Genres (alle): posters nach Minuten, ohne fehlende; titles ohne posters (movie/tv: tests/insightsSplit.test.js)", () => {
  const g = summarize({ entries: withPosters(), minutesByKey: MINUTES, info: INFO, year: null }).genres;
  // Drama: Severance 600, Dark 400, Inception 100
  assert.deepEqual(g.all.hours.map((x) => [x.name, x.posters]), [
    ["Drama", [PO(5), PO(3), PO(2)]],
    ["Action", [PO(1)]], // „Ohne Datum“ hat kein Poster
    ["Mystery", [PO(3)]],
    ["Science-Fiction", [PO(1)]],
  ]);
  assert.ok(g.all.titles.every((x) => !("posters" in x)));
  // Jahr: Minuten im Jahr zählen für die Reihenfolge
  const y = summarize({ entries: withPosters(), minutesByKey: MINUTES, info: INFO, year: 2026 }).genres.all.hours;
  assert.deepEqual(y[0].posters, [PO(5), PO(3)]);
});

test("Genres: höchstens 6 Poster, doppelte URLs nur einmal, Sonstige mit Postern der Rest-Genres", () => {
  const entries = [];
  const info = new Map();
  const minutes = new Map();
  for (let i = 0; i < 10; i++) {
    const key = `movie:${i}`;
    entries.push(E({ key, mediaType: "movie", from: "2026-01-01", year: 2000, title: `T${i}`, poster: i === 9 ? PO(8) : PO(i) }));
    info.set(key, { genres: i < 8 ? [{ id: 1, name: "Drama" }] : [{ id: 2, name: "Western" }, { id: 3, name: "Krimi" }], countries: [] });
    minutes.set(key, { minutes: 100 + i, episodes: 0 });
  }
  const h = summarize({ entries, minutesByKey: minutes, info, year: null }).genres.all.hours;
  assert.deepEqual(h[0].posters, [PO(7), PO(6), PO(5), PO(4), PO(3), PO(2)]);
  assert.deepEqual(h.find((x) => x.name === "Krimi").posters, [PO(8)]); // T9 und T8 teilen sich ein Poster
});

test("Jahrzehnte: posters nach Minuten (bis 6), ohne Poster leer", () => {
  const d = summarize({ entries: withPosters(), minutesByKey: MINUTES, info: INFO, year: null }).decades;
  assert.deepEqual(d.map((x) => [x.label, x.posters]), [
    ["1990er", [PO(1)]], ["2000er", []], ["2010er", [PO(3), PO(2)]], ["2020er", [PO(5)]],
  ]);
  const entries = Array.from({ length: 8 }, (_, i) => E({ key: `movie:${i}`, mediaType: "movie", title: `T${i}`, year: 1980 + i, poster: PO(i) }));
  const mins = new Map(entries.map((e, i) => [e.key, { minutes: 10 * (i + 1) }]));
  const d80 = summarize({ entries, minutesByKey: mins, year: null }).decades;
  assert.deepEqual(d80[0].posters, [PO(7), PO(6), PO(5), PO(4), PO(3), PO(2)]);
});

test("oldest: kleinstes Jahr im Zeitraum, Gleichstand nach Minuten, sonst null", () => {
  assert.deepEqual(summarize({ entries: withPosters(), minutesByKey: MINUTES, info: INFO, year: null }).oldest,
    { title: "Matrix", year: 1999, poster: PO(1) });
  // 2025: nur Inception (2010) und Dark (2017)
  assert.deepEqual(run(2025).oldest, { title: "Inception", year: 2010, poster: null });
  assert.equal(run(2020).oldest, null);
  const entries = [
    E({ key: "movie:1", mediaType: "movie", title: "B", year: 1979 }),
    E({ key: "movie:2", mediaType: "movie", title: "A", year: "1979" }),
    E({ key: "movie:3", mediaType: "movie", title: "Ohne Jahr", year: null }),
  ];
  const mins = new Map([["movie:1", { minutes: 120 }], ["movie:2", { minutes: 90 }], ["movie:3", { minutes: 500 }]]);
  assert.deepEqual(summarize({ entries, minutesByKey: mins, year: null }).oldest, { title: "B", year: 1979, poster: null });
  assert.equal(summarize({ entries: [entries[2]], minutesByKey: mins, year: null }).oldest, null);
});
