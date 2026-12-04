import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseCsv, detectFormat, splitTitle, groupEntries, normTitle, pickMatch, hashText, parseDate,
  splitGroup, profilesOf,
} from "../js/importParse.js";

// ---------- parseCsv ----------

test("parseCsv: Komma, Anführungszeichen, Escape, BOM, CRLF", () => {
  const text = '﻿Title,Date\r\n"Dark: Staffel 2: Verloren","24.11.26"\r\n"Er sagte ""Hallo""",1.2.25\r\n';
  assert.deepEqual(parseCsv(text), [
    ["Title", "Date"],
    ["Dark: Staffel 2: Verloren", "24.11.26"],
    ['Er sagte "Hallo"', "1.2.25"],
  ]);
});

test("parseCsv: Semikolon, Komma im Feld, Zeilenumbruch im Feld, leere Zeilen", () => {
  const text = 'Titel;Datum\n"Love, Death & Robots: Volume 2: Eis";3.4.25\n\n"Zwei\nZeilen";5.6.25\n   \n';
  assert.deepEqual(parseCsv(text), [
    ["Titel", "Datum"],
    ["Love, Death & Robots: Volume 2: Eis", "3.4.25"],
    ["Zwei\nZeilen", "5.6.25"],
  ]);
});

test("parseCsv: Tab und Trennzeichen in Anführungszeichen der Kopfzeile zählen nicht", () => {
  assert.deepEqual(parseCsv("a\tb\tc\n1\t2\t3"), [["a", "b", "c"], ["1", "2", "3"]]);
  assert.deepEqual(parseCsv('"a,b,c";d\n1;2'), [["a,b,c", "d"], ["1", "2"]]);
});

test("parseCsv: leer und kaputt stürzt nicht ab", () => {
  assert.deepEqual(parseCsv(""), []);
  assert.deepEqual(parseCsv("﻿"), []);
  assert.deepEqual(parseCsv('a,b\n"offen,1'), [["a", "b"], ['"offen', "1"]]);
  assert.deepEqual(parseCsv(null), []);
});

// ---------- detectFormat ----------

test("detectFormat: Netflix DE und EN", () => {
  assert.deepEqual(detectFormat(["Titel", "Datum"]),
    { kind: "netflix", titleCol: 0, seasonCol: null, episodeCol: null, dateCol: 1, skipCol: null, profileCol: null });
  assert.deepEqual(detectFormat([" title ", "DATE"]),
    { kind: "netflix", titleCol: 0, seasonCol: null, episodeCol: null, dateCol: 1, skipCol: null, profileCol: null });
  assert.deepEqual(detectFormat(["Date", "Title"]),
    { kind: "netflix", titleCol: 1, seasonCol: null, episodeCol: null, dateCol: 0, skipCol: null, profileCol: null });
});

test("detectFormat: Prime-artig", () => {
  const f = detectFormat(["Playback Start Datetime", "ASIN", "Title", "Season", "Episode Title", "Duration"]);
  assert.deepEqual(f, { kind: "prime", titleCol: 2, seasonCol: 3, episodeCol: 4, dateCol: 0, skipCol: null, profileCol: null });
});

test("detectFormat: Disney-artig", () => {
  const f = detectFormat(["Content ID", "Program Title", "Season Number", "Episode Name", "Date"]);
  assert.deepEqual(f, { kind: "disney", titleCol: 1, seasonCol: 2, episodeCol: 3, dateCol: 4, skipCol: null, profileCol: null });
});

test("detectFormat: unbekannt → generic", () => {
  assert.deepEqual(detectFormat(["Foo", "Bar"]),
    { kind: "generic", titleCol: null, seasonCol: null, episodeCol: null, dateCol: null, skipCol: null, profileCol: null });
  const f = detectFormat(["Show Title", "Watched"]);
  assert.equal(f.kind, "generic");
  assert.equal(f.titleCol, 0);
  assert.deepEqual(detectFormat([]),
    { kind: "generic", titleCol: null, seasonCol: null, episodeCol: null, dateCol: null, skipCol: null, profileCol: null });
});

// ---------- splitTitle ----------

test("splitTitle: alle Staffel-Marker", () => {
  const cases = [
    ["How I Met Your Mother: Staffel 4: Die Ziege", "How I Met Your Mother", 4],
    ["Breaking Bad: Season 1: Pilot", "Breaking Bad", 1],
    ["Haus des Geldes: Teil 3: Folge 1", "Haus des Geldes", 3],
    ["Money Heist: Part 5: Episode 10", "Money Heist", 5],
    ["Avatar: Der Herr der Elemente: Buch 2: Erde", "Avatar: Der Herr der Elemente", 2],
    ["Avatar: The Last Airbender: Book 3: Fire", "Avatar: The Last Airbender", 3],
    ["Love, Death & Robots: Volume 2: Eis", "Love, Death & Robots", 2],
    ["Love, Death & Robots: Vol. 3: Jibaro", "Love, Death & Robots", 3],
    ["Stranger Things: Kapitel 1: Das Verschwinden", "Stranger Things", 1],
    ["Some Show: chapter 12: X", "Some Show", 12],
    ["Dark: STAFFEL 2: Verloren", "Dark", 2],
  ];
  for (const [s, name, season] of cases) {
    assert.deepEqual(splitTitle(s), { name, season, episodeLike: false }, s);
  }
});

test("splitTitle: Miniserie", () => {
  assert.deepEqual(splitTitle("Das Damengambit: Miniserie: Eröffnungen"),
    { name: "Das Damengambit", season: null, episodeLike: true });
  assert.deepEqual(splitTitle("The Queen's Gambit: Limited Series: Openings"),
    { name: "The Queen's Gambit", season: null, episodeLike: true });
  assert.deepEqual(splitTitle("Unorthodox: Mini-Serie: Teil 1"),
    { name: "Unorthodox", season: null, episodeLike: true });
});

test("splitTitle: ohne Marker und Fehlzündungen", () => {
  const none = (s) => assert.deepEqual(splitTitle(s), { name: s, season: null, episodeLike: false }, s);
  none("Mission: Impossible – Dead Reckoning Teil eins");
  none("Mission: Impossible – Dead Reckoning Part One");
  none("Inception");
  none("Unser Planet: Wüsten");
  none("Staffel 1"); // Marker ohne Namen davor
  none("Dune: Part Two");
  assert.deepEqual(splitTitle("  Dark  "), { name: "Dark", season: null, episodeLike: false });
  assert.deepEqual(splitTitle(""), { name: "", season: null, episodeLike: false });
  assert.deepEqual(splitTitle(undefined), { name: "", season: null, episodeLike: false });
});

// ---------- normTitle ----------

test("normTitle", () => {
  assert.equal(normTitle("Love, Death & Robots"), "love death and robots");
  assert.equal(normTitle("Love, Death und Robots"), "love death and robots");
  assert.equal(normTitle("  Pokémon:   Die  Serie! "), "pokemon die serie");
  assert.equal(normTitle("The Queen's Gambit"), "the queens gambit");
  assert.equal(normTitle("Mission: Impossible – Fallout"), "mission impossible fallout");
  assert.equal(normTitle("Und täglich grüßt das Murmeltier"), "and taglich grusst das murmeltier");
  assert.equal(normTitle(null), "");
});

// ---------- parseDate ----------

test("parseDate: DE, EN, ISO", () => {
  assert.equal(parseDate("24.11.26"), "2026-11-24");
  assert.equal(parseDate("1.2.2025"), "2025-02-01");
  assert.equal(parseDate("11/24/26"), "2026-11-24");
  assert.equal(parseDate("3/5/2024"), "2024-03-05");
  assert.equal(parseDate("2023-01-05 20:13:44 UTC"), "2023-01-05");
  assert.equal(parseDate("2023-01-05T20:13:44.000Z"), "2023-01-05");
  // Netflix-Varianten: DE ohne/mit führender Null, EN-Profil, ViewingActivity (UTC-Zeitstempel), Excel mit Uhrzeit
  assert.equal(parseDate("02.09.26"), "2026-09-02");
  assert.equal(parseDate("2.9.26"), "2026-09-02");
  assert.equal(parseDate("9/2/26"), "2026-09-02");
  assert.equal(parseDate("09/02/2026"), "2026-09-02");
  assert.equal(parseDate("2026-09-02 21:45:10"), "2026-09-02");
  assert.equal(parseDate(" 02.09.2026 21:45 "), "2026-09-02");
  assert.equal(parseDate("29.02.24"), "2024-02-29");
  assert.equal(parseDate("29.02.25"), null);
  assert.equal(parseDate("13/24/26"), null);
  assert.equal(parseDate("31.02.25"), null);
  assert.equal(parseDate("gestern"), null);
  assert.equal(parseDate(""), null);
});

// ---------- groupEntries ----------

const NF = { kind: "netflix", titleCol: 0, seasonCol: null, episodeCol: null, dateCol: 1 };

test("groupEntries: Netflix DE realistisch", () => {
  const rows = [
    ["How I Met Your Mother: Staffel 4: Die Ziege", "24.11.26"],
    ["Mission: Impossible – Dead Reckoning Teil eins", "23.11.26"],
    ["Dark: Staffel 2: Verloren", "20.11.26"],
    ["How I Met Your Mother: Staffel 2: Swarley", "19.11.26"],
    ["Das Damengambit: Miniserie: Eröffnungen", "18.11.26"],
    ["Das Damengambit: Miniserie: Austausch", "17.11.26"],
    ["Love, Death & Robots: Volume 2: Eis", "16.11.26"],
    ["Love, Death & Robots: Volume 1: Sonnie's Edge", "15.11.26"],
    ["Unser Planet: Gefrorene Welten", "14.11.26"],
    ["Unser Planet: Wüsten", "13.11.26"],
    ["Dark: Staffel 1: Geheimnisse", "12.11.26"],
    ["Inception", "10.11.26"],
    ["How I Met Your Mother: Staffel 1: Pilot", "01.01.26"],
    ["", "09.11.26"],
    ["Kaputt"],
  ];
  const g = groupEntries(rows, NF);
  const by = Object.fromEntries(g.map((x) => [x.name, x]));
  assert.deepEqual(g.map((x) => x.name), [
    "How I Met Your Mother", "Mission: Impossible – Dead Reckoning Teil eins", "Dark",
    "Das Damengambit", "Love, Death & Robots", "Unser Planet", "Inception", "Kaputt",
  ]);
  const himym = by["How I Met Your Mother"];
  assert.deepEqual({ name: himym.name, kind: himym.kind, maxSeason: himym.maxSeason, episodes: himym.episodes, lastDate: himym.lastDate, sourceTitles: himym.sourceTitles }, {
    name: "How I Met Your Mother", kind: "tv", maxSeason: 4, episodes: 3, lastDate: "2026-11-24",
    sourceTitles: [
      "How I Met Your Mother: Staffel 4: Die Ziege",
      "How I Met Your Mother: Staffel 2: Swarley",
      "How I Met Your Mother: Staffel 1: Pilot",
    ],
  });
  assert.equal(by["Mission: Impossible – Dead Reckoning Teil eins"].kind, "movie");
  assert.equal(by["Mission: Impossible – Dead Reckoning Teil eins"].maxSeason, null);
  assert.equal(by["Dark"].kind, "tv");
  assert.equal(by["Dark"].maxSeason, 2);
  assert.equal(by["Dark"].episodes, 2);
  assert.deepEqual([by["Das Damengambit"].kind, by["Das Damengambit"].maxSeason], ["tv", null]);
  assert.deepEqual([by["Love, Death & Robots"].kind, by["Love, Death & Robots"].maxSeason], ["tv", 2]);
  assert.deepEqual([by["Unser Planet"].kind, by["Unser Planet"].maxSeason, by["Unser Planet"].episodes], ["tv", null, 2]);
  assert.equal(by["Inception"].kind, "movie");
  assert.equal(by["Kaputt"].lastDate, null);
});

test("groupEntries: Netflix EN, Film mit ': ' einmal bleibt Film", () => {
  const rows = [
    ["Breaking Bad: Season 2: Grilled", "11/24/26"],
    ["Breaking Bad: Season 1: Pilot", "11/20/26"],
    ["Mission: Impossible - Fallout", "11/22/26"],
    ["Glass Onion: A Knives Out Mystery", "11/21/26"],
    ["The Queen's Gambit: Limited Series: Openings", "11/19/26"],
  ];
  const g = groupEntries(rows, NF);
  assert.deepEqual(g.map((x) => [x.name, x.kind, x.maxSeason]), [
    ["Breaking Bad", "tv", 2],
    ["Mission: Impossible - Fallout", "movie", null],
    ["Glass Onion: A Knives Out Mystery", "movie", null],
    ["The Queen's Gambit", "tv", null],
  ]);
});

test("groupEntries: Präfix nur bei unterschiedlichem Rest; gleicher Titel zweimal bleibt Film", () => {
  const rows = [
    ["Glass Onion: A Knives Out Mystery", "2.1.26"],
    ["Glass Onion: A Knives Out Mystery", "1.1.26"],
  ];
  const g = groupEntries(rows, NF);
  assert.equal(g.length, 1);
  assert.deepEqual([g[0].name, g[0].kind, g[0].episodes, g[0].lastDate],
    ["Glass Onion: A Knives Out Mystery", "movie", 2, "2026-01-02"]);
  assert.deepEqual(g[0].sourceTitles, ["Glass Onion: A Knives Out Mystery"]);
});

test("groupEntries: Marker am Ende ohne Folgen bleibt Film (Kill Bill: Volume 1)", () => {
  const rows = [
    ["Kill Bill: Volume 1", "2.1.26"],
    ["Kill Bill: Volume 2", "3.1.26"],
    ["Haus des Geldes: Teil 1: Folge 1", "4.1.26"],
    ["Haus des Geldes: Teil 2", "5.1.26"],
  ];
  const g = groupEntries(rows, NF);
  assert.deepEqual(g.map((x) => [x.name, x.kind, x.maxSeason]), [
    ["Haus des Geldes", "tv", 2],
    ["Kill Bill: Volume 2", "movie", null],
    ["Kill Bill: Volume 1", "movie", null],
  ]);
});

test("groupEntries: Präfix einer Marker-Serie ohne Marker gehört zur Serie", () => {
  const rows = [
    ["Dark: Staffel 3: Das Paradies", "3.1.26"],
    ["Dark: Making-of", "2.1.26"],
  ];
  const g = groupEntries(rows, NF);
  assert.deepEqual(g.map((x) => [x.name, x.kind, x.maxSeason, x.episodes]), [["Dark", "tv", 3, 2]]);
});

test("groupEntries: reine Titelspalte (generic) → unknown statt movie", () => {
  const f = { kind: "generic", titleCol: 0, seasonCol: null, episodeCol: null, dateCol: null };
  const g = groupEntries([["Inception"], ["Dark: Staffel 1: X"], ["Unser Planet: A"], ["Unser Planet: B"]], f);
  assert.deepEqual(g.map((x) => [x.name, x.kind]), [
    ["Inception", "unknown"], ["Dark", "tv"], ["Unser Planet", "tv"],
  ]);
  assert.deepEqual(groupEntries([["x"]], { ...f, titleCol: null }), []);
});

test("groupEntries: Prime-artig mit Staffel- und Folgenspalte", () => {
  const f = { kind: "prime", titleCol: 1, seasonCol: 2, episodeCol: 3, dateCol: 0 };
  const rows = [
    ["2026-11-20 20:00:00 UTC", "The Boys", "Season 2", "Episode 1"],
    ["2026-11-24 21:00:00 UTC", "The Boys", "3", "Folge 4"],
    ["2026-11-22 19:00:00 UTC", "Reacher", "", "Pilot"],
    ["2026-11-23 18:00:00 UTC", "Der Herr der Ringe: Die Gefährten", "", ""],
    ["2026-11-21 18:00:00 UTC", "the boys", "1", ""],
  ];
  const g = groupEntries(rows, f);
  assert.deepEqual(g.map((x) => [x.name, x.kind, x.maxSeason, x.episodes, x.lastDate]), [
    ["The Boys", "tv", 3, 3, "2026-11-24"],
    ["Der Herr der Ringe: Die Gefährten", "unknown", null, 1, "2026-11-23"],
    ["Reacher", "tv", null, 1, "2026-11-22"],
  ]);
  assert.deepEqual(g[0].sourceTitles, ["The Boys: Episode 1", "The Boys: Folge 4", "the boys"]);
});

test("groupEntries: Datums-Sortierung, ohne Datum Reihenfolge des ersten Auftretens", () => {
  const rows = [["A", "1.1.25"], ["B", "kein Datum"], ["C", "5.6.26"], ["D", ""], ["E", "2025-03-01"]];
  assert.deepEqual(groupEntries(rows, NF).map((x) => x.name), ["C", "E", "A", "B", "D"]);
  const noDates = [["Z"], ["Y"], ["X"]];
  assert.deepEqual(groupEntries(noDates, NF).map((x) => x.name), ["Z", "Y", "X"]);
});

test("groupEntries: sourceTitles max. 3", () => {
  const rows = [1, 2, 3, 4, 5].map((n) => [`Dark: Staffel 1: Folge ${n}`, "1.1.26"]);
  const [g] = groupEntries(rows, NF);
  assert.equal(g.episodes, 5);
  assert.equal(g.sourceTitles.length, 3);
});

test("groupEntries: groß bleibt schnell", () => {
  const rows = [];
  for (let i = 0; i < 20000; i++) rows.push([`Serie ${i % 500}: Staffel ${1 + (i % 4)}: Folge ${i}`, "24.11.26"]);
  const t = Date.now();
  const g = groupEntries(rows, NF);
  assert.equal(g.length, 500);
  assert.ok(Date.now() - t < 2000);
});

// ---------- pickMatch ----------

const R = (o) => ({ popularity: 1, ...o });

test("pickMatch: exakt und sicher", () => {
  const res = [
    R({ id: 1, media_type: "tv", name: "Dark Matter", popularity: 50 }),
    R({ id: 2, media_type: "tv", name: "Dark", original_name: "Dark", popularity: 20 }),
    R({ id: 3, media_type: "person", name: "Dark" }),
  ];
  const m = pickMatch(res, { name: "Dark", kind: "tv" });
  assert.equal(m.item.id, 2);
  assert.equal(m.confident, true);
  assert.deepEqual(m.alternatives.map((x) => x.id), [1]);
});

test("pickMatch: Originaltitel und Normalisierung", () => {
  const res = [R({ id: 7, media_type: "tv", name: "Das Damengambit", original_name: "The Queen's Gambit" })];
  const m = pickMatch(res, { name: "The Queens Gambit", kind: "tv" });
  assert.equal(m.item.id, 7);
  assert.equal(m.confident, true);
  const mv = pickMatch([R({ id: 8, media_type: "movie", title: "Love, Death and Robots" })],
    { name: "Love, Death & Robots", kind: "movie" });
  assert.equal(mv.confident, true);
});

test("pickMatch: Typ-Vorrang", () => {
  const res = [
    R({ id: 10, media_type: "movie", title: "Dark", popularity: 99 }),
    R({ id: 11, media_type: "tv", name: "Dark", popularity: 5 }),
  ];
  const tv = pickMatch(res, { name: "Dark", kind: "tv" });
  assert.equal(tv.item.id, 11);
  assert.equal(tv.confident, true);
  const mv = pickMatch(res, { name: "Dark", kind: "movie" });
  assert.equal(mv.item.id, 10);
  assert.equal(mv.confident, true);
  const un = pickMatch(res, { name: "Dark", kind: "unknown" });
  assert.equal(un.item.id, 10);
  assert.equal(un.confident, true);
});

test("pickMatch: falscher Typ exakt ist nicht sicher", () => {
  const res = [R({ id: 12, media_type: "movie", title: "Dark" })];
  const m = pickMatch(res, { name: "Dark", kind: "tv" });
  assert.equal(m.item.id, 12);
  assert.equal(m.confident, false);
});

test("pickMatch: unsicher → Typ, dann Popularität; max. 5 Alternativen", () => {
  const res = [
    R({ id: 1, media_type: "movie", title: "Mission: Impossible", popularity: 80 }),
    R({ id: 2, media_type: "movie", title: "Mission: Impossible – Fallout", popularity: 90 }),
    R({ id: 3, media_type: "tv", name: "Mission Impossible", popularity: 99 }),
    R({ id: 4, media_type: "movie", title: "M4", popularity: 10 }),
    R({ id: 5, media_type: "movie", title: "M5", popularity: 9 }),
    R({ id: 6, media_type: "movie", title: "M6", popularity: 8 }),
    R({ id: 7, media_type: "movie", title: "M7", popularity: 7 }),
  ];
  const m = pickMatch(res, { name: "Mission: Impossible – Dead Reckoning Teil eins", kind: "movie" });
  assert.equal(m.item.id, 2);
  assert.equal(m.confident, false);
  assert.deepEqual(m.alternatives.map((x) => x.id), [1, 4, 5, 6, 7]);
});

test("pickMatch: leer → null", () => {
  assert.deepEqual(pickMatch([], { name: "X", kind: "tv" }), { item: null, confident: false, alternatives: [] });
  assert.deepEqual(pickMatch(undefined, { name: "X", kind: "tv" }), { item: null, confident: false, alternatives: [] });
  assert.deepEqual(pickMatch([{ id: 1, media_type: "person", name: "X" }], { name: "X", kind: "unknown" }),
    { item: null, confident: false, alternatives: [] });
});

// ---------- hashText ----------

test("hashText: FNV-1a stabil", () => {
  assert.equal(hashText(""), "811c9dc5");
  assert.equal(hashText("a"), "e40c292c");
  assert.equal(hashText("foobar"), "bf9cf968");
  assert.equal(hashText("Titel,Datum\nDark"), hashText("Titel,Datum\nDark"));
  assert.notEqual(hashText("a"), hashText("b"));
  assert.match(hashText("ö"), /^[0-9a-f]{8}$/);
});

// ---------- Fixes aus dem Review ----------

const names = (g) => g.map((x) => [x.name, x.kind, x.via]);

test("fix: Präfix-Gruppe trägt via/members, pickMatch nie sicher", () => {
  const rows = [["Star Wars: Episode IV", "2.1.26"], ["Star Wars: Die letzten Jedi", "1.1.26"]];
  const [g] = groupEntries(rows, NF);
  assert.deepEqual([g.name, g.kind, g.via], ["Star Wars", "tv", "prefix"]);
  assert.deepEqual(g.members, ["Star Wars: Episode IV", "Star Wars: Die letzten Jedi"]);
  const m = pickMatch([{ media_type: "tv", name: "Star Wars", popularity: 9 }], g);
  assert.equal(m.item.name, "Star Wars");
  assert.equal(m.confident, false);
  const m2 = pickMatch([{ media_type: "tv", name: "Mission" }, { media_type: "movie", title: "Mission: Impossible" }],
    { name: "Mission", kind: "tv", via: "prefix" });
  assert.equal(m2.confident, false);
});

test("fix: Präfix nicht, wenn alle Reste mit demselben Wort beginnen", () => {
  const rows = [["Mission: Impossible", "2.1.26"], ["Mission: Impossible – Phantom Protokoll", "1.1.26"]];
  assert.deepEqual(names(groupEntries(rows, NF)), [
    ["Mission: Impossible", "movie", "single"],
    ["Mission: Impossible – Phantom Protokoll", "movie", "single"],
  ]);
});

test("fix: via-Werte und members bei Marker-Serien", () => {
  const rows = [
    ["Dark: Staffel 3: Das Paradies", "3.1.26"],
    ["Dark: Making-of", "2.1.26"],
    ["Black Mirror: Bandersnatch", "1.1.26"],
  ];
  const g = groupEntries(rows, NF);
  assert.deepEqual(names(g), [["Dark", "tv", "marker"], ["Black Mirror: Bandersnatch", "movie", "single"]]);
  assert.deepEqual(g[0].members, ["Dark: Staffel 3: Das Paradies", "Dark: Making-of"]);
  assert.deepEqual(g[1].members, ["Black Mirror: Bandersnatch"]);
  const f = { kind: "prime", titleCol: 0, seasonCol: 1, episodeCol: null, dateCol: null };
  assert.deepEqual(names(groupEntries([["The Boys", "1"], ["Arrival", ""]], f)),
    [["The Boys", "tv", "column"], ["Arrival", "unknown", "single"]]);
});

test("fix: splitGroup → ein Film je Titel, mit Datum", () => {
  const rows = [
    ["Fear Street: Teil 2: 1978", "3.1.26"],
    ["Fear Street: Teil 1: 1994", "2.1.26"],
    ["Fear Street: Teil 1: 1994", "5.1.26"],
  ];
  const [g] = groupEntries(rows, NF);
  assert.deepEqual([g.name, g.kind, g.maxSeason, g.via], ["Fear Street", "tv", 2, "marker"]);
  const parts = splitGroup(g);
  assert.deepEqual(parts.map((x) => [x.name, x.kind, x.maxSeason, x.episodes, x.lastDate, x.via]), [
    ["Fear Street: Teil 2: 1978", "movie", null, 1, "2026-01-03", "single"],
    ["Fear Street: Teil 1: 1994", "movie", null, 2, "2026-01-05", "single"],
  ]);
  assert.deepEqual(parts[0].members, ["Fear Street: Teil 2: 1978"]);
  assert.deepEqual(parts[0].sourceTitles, ["Fear Street: Teil 2: 1978"]);
  const gen = groupEntries([["A: x"], ["A: y"]], { kind: "generic", titleCol: 0, seasonCol: null, episodeCol: null, dateCol: null });
  assert.deepEqual(splitGroup(gen[0]).map((x) => [x.name, x.kind, x.lastDate]), [["A: x", "unknown", null], ["A: y", "unknown", null]]);
  // JSON-Rundlauf (Entwurf) bleibt teilbar
  assert.equal(splitGroup(JSON.parse(JSON.stringify(g)))[1].lastDate, "2026-01-05");
  assert.deepEqual(splitGroup({ name: "X", kind: "tv" }).map((x) => [x.name, x.kind]), [["X", "unknown"]]);
});

test("fix: Excel-Netflix mit leerer Kopfspalte", () => {
  assert.deepEqual(detectFormat(["Titel", "Datum", ""]),
    { kind: "netflix", titleCol: 0, seasonCol: null, episodeCol: null, dateCol: 1, skipCol: null, profileCol: null });
  const rows = parseCsv("Titel;Datum;\nDark: Staffel 1: X;24.11.26;\n");
  assert.equal(detectFormat(rows[0]).kind, "netflix");
});

test("fix: starke Marker ohne Folgentext, schwache bleiben Film", () => {
  const rows = [
    ["Stranger Things: Staffel 4", "6.1.26"],
    ["John Wick: Kapitel 4", "5.1.26"],
    ["Kill Bill: Volume 1", "4.1.26"],
    ["Das Damengambit: Miniserie", "3.1.26"],
  ];
  assert.deepEqual(groupEntries(rows, NF).map((x) => [x.name, x.kind, x.maxSeason]), [
    ["Stranger Things", "tv", 4],
    ["John Wick: Kapitel 4", "movie", null],
    ["Kill Bill: Volume 1", "movie", null],
    ["Das Damengambit", "tv", null],
  ]);
});

test("fix: lockerer Staffel-Marker", () => {
  assert.deepEqual(splitTitle("Haus des Geldes: Staffel 3 (Teil 2): Folge 1"), { name: "Haus des Geldes", season: 3, episodeLike: false });
  assert.deepEqual(splitTitle("Attack on Titan: Season 1 Part 2: X"), { name: "Attack on Titan", season: 1, episodeLike: false });
  assert.deepEqual(splitTitle("Babylon Berlin: 1. Staffel: Folge 2"), { name: "Babylon Berlin", season: 1, episodeLike: false });
  assert.deepEqual(splitTitle("Show: Seasonal Stuff"), { name: "Show: Seasonal Stuff", season: null, episodeLike: false });
});

const VA_HEAD = ["Profile Name", "Start Time", "Duration", "Attributes", "Title", "Supplemental Video Type", "Device Type", "Bookmark", "Latest Bookmark", "Country"];
const va = (profile, start, title, sup = "") => [profile, start, "00:40:00", "", title, sup, "TV", "00:40:00", "00:40:00", "DE (Germany)"];

test("fix: Netflix ViewingActivity.csv", () => {
  const f = detectFormat(VA_HEAD);
  assert.deepEqual(f, { kind: "netflix", titleCol: 4, seasonCol: null, episodeCol: null, dateCol: 1, skipCol: 5, profileCol: 0 });
  const rows = [
    va("Nils", "2026-11-24 20:00:00", "Dark: Staffel 2: Verloren"),
    va("Nils", "2026-11-23 20:00:00", "Dark: Staffel 3 (Trailer)", "TRAILER"),
    va("Kids", "2026-11-22 20:00:00", "Peppa Wutz: Staffel 1: Matschpfützen"),
    va("Nils", "2026-11-21 20:00:00", "Inception"),
    va("", "2026-11-20 20:00:00", "Hook"),
  ];
  assert.deepEqual(profilesOf(rows, f), ["Nils", "Kids"]);
  assert.deepEqual(profilesOf(rows, NF), []);
  assert.deepEqual(groupEntries(rows, f).map((x) => [x.name, x.kind, x.episodes, x.lastDate]), [
    ["Dark", "tv", 1, "2026-11-24"], ["Peppa Wutz", "tv", 1, "2026-11-22"],
    ["Inception", "movie", 1, "2026-11-21"], ["Hook", "movie", 1, "2026-11-20"],
  ]);
  assert.deepEqual(groupEntries(rows, f, { profile: "Nils" }).map((x) => x.name), ["Dark", "Inception"]);
  assert.deepEqual(groupEntries(rows, f, { profile: "" }).length, 4);
});

test("fix: offenes Anführungszeichen frisst nicht den Rest", () => {
  assert.deepEqual(parseCsv('Titel;Datum\n"kaputt;1.1.26\nDark;2.1.26\n'),
    [["Titel", "Datum"], ['"kaputt', "1.1.26"], ["Dark", "2.1.26"]]);
  assert.deepEqual(parseCsv('Titel;Datum\n5" Zoll;1.1.26\n"Dark";"2.1.26"'),
    [["Titel", "Datum"], ['5" Zoll', "1.1.26"], ["Dark", "2.1.26"]]);
});

test("fix: Platzhalter in Staffel-/Folgenspalte", () => {
  const f = { kind: "prime", titleCol: 0, seasonCol: 1, episodeCol: 2, dateCol: null };
  const g = groupEntries([["Arrival", "-", "n/a"], ["Dune", "—", "N/A"], ["Up", "", "na"], ["The Boys", "2", "–"]], f);
  assert.deepEqual(g.map((x) => [x.name, x.kind, x.maxSeason]), [
    ["Arrival", "unknown", null], ["Dune", "unknown", null], ["Up", "unknown", null], ["The Boys", "tv", 2],
  ]);
});

test("fix: normTitle ß → ss", () => {
  assert.equal(normTitle("Die Straße"), normTitle("Die Strasse"));
});

test("firstDate: erstes und letztes Datum je Gruppe und je Originaltitel", () => {
  const rows = parseCsv(`Title,Date
"Dark: Staffel 2: Verloren","14.09.26"
"Inception","20.09.26"
"Dark: Staffel 1: Geheimnisse","02.09.26"
"Dark: Staffel 1: Lügen","kaputt"
"Inception","01.01.25"
"Ohne Datum",""
`).slice(1);
  const g = Object.fromEntries(groupEntries(rows, detectFormat(["Title", "Date"])).map((x) => [x.name, x]));
  assert.deepEqual([g.Dark.firstDate, g.Dark.lastDate], ["2026-09-02", "2026-09-14"]);
  assert.deepEqual([g.Inception.firstDate, g.Inception.lastDate], ["2025-01-01", "2026-09-20"]);
  assert.deepEqual([g["Ohne Datum"].firstDate, g["Ohne Datum"].lastDate], [null, null]);
  assert.deepEqual(g.Dark.memberInfo.map((i) => [i.firstDate, i.lastDate]),
    [["2026-09-14", "2026-09-14"], ["2026-09-02", "2026-09-02"], [null, null]]);
});

test("firstDate: ViewingActivity-Zeitstempel und splitGroup", () => {
  const f = detectFormat(VA_HEAD);
  const rows = [
    va("Nils", "2026-11-24 20:00:00", "Serie: Anfang"),
    va("Nils", "2026-10-01 20:00:00", "Serie: Ende"),
    va("Nils", "2026-11-02 20:00:00", "Serie: Anfang"),
  ];
  const [g] = groupEntries(rows, f);
  assert.deepEqual([g.via, g.firstDate, g.lastDate], ["prefix", "2026-10-01", "2026-11-24"]);
  assert.deepEqual(splitGroup(g).map((x) => [x.name, x.firstDate, x.lastDate]),
    [["Serie: Anfang", "2026-11-02", "2026-11-24"], ["Serie: Ende", "2026-10-01", "2026-10-01"]]);
  // Ältere Entwürfe kennen in memberInfo nur lastDate
  assert.equal(splitGroup({ ...g, memberInfo: [{ lastDate: "2026-11-24", episodes: 2 }, { lastDate: null, episodes: 1 }] })[0].firstDate, "2026-11-24");
});
