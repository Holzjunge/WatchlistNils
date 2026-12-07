import { test } from "node:test";
import assert from "node:assert/strict";
import {
  diffSnapshot, activeMarks, parseSnapshot, shrinkSnapshot, localDay, dayDiff, MARK_DAYS, MAX_TITLES, MAX_IDS,
} from "../js/newProviders.js";

const D1 = "2026-12-01";
const D2 = "2026-12-02";
const NF = 8;
const PRIME = 9;
const ZDF = 537;

function base(current, mine = null, today = D1) {
  return diffSnapshot(null, current, mine, today).snap;
}

test("localDay und dayDiff", () => {
  assert.equal(localDay(new Date(2026, 0, 5, 23, 59)), "2026-01-05");
  assert.equal(dayDiff("2026-12-01", "2026-12-08"), 7);
  assert.equal(dayDiff("2026-03-28", "2026-03-30"), 2); // Zeitumstellung egal
  assert.equal(dayDiff("kaputt", "2026-12-08"), null);
});

test("erster Lauf: nur Grundlinie, keine Marken", () => {
  const { snap, newly } = diffSnapshot(null, { "movie:1": [NF], "tv:2": [] }, null, D1);
  assert.deepEqual(newly, []);
  assert.equal(snap.v, 1);
  assert.equal(snap.baseline, true);
  assert.deepEqual(snap.titles, { "movie:1": { p: [NF], seen: D1 }, "tv:2": { p: [], seen: D1 } });
  assert.deepEqual(snap.marks, {});
});

test("kaputter oder fremder Snapshot zählt wie der erste Lauf", () => {
  for (const prev of ["{nope", "[]", JSON.stringify({ v: 2, titles: { "movie:1": { p: [] } } }), 42, { v: 1 }]) {
    const { newly, snap } = diffSnapshot(prev, { "movie:1": [NF] }, null, D2);
    assert.deepEqual(newly, [], String(prev));
    assert.deepEqual(snap.marks, {});
  }
});

test("Titel neu auf der Watchlist: keine Marke", () => {
  const prev = base({ "movie:1": [] });
  const { newly, snap } = diffSnapshot(prev, { "movie:1": [], "movie:3": [NF] }, null, D2);
  assert.deepEqual(newly, []);
  assert.deepEqual(snap.titles["movie:3"], { p: [NF], seen: D2 });
});

test("eigener Dienst kommt dazu → Marke mit heute", () => {
  const prev = base({ "movie:1": [PRIME], "tv:2": [] });
  const { newly, snap } = diffSnapshot(prev, { "movie:1": [PRIME, NF], "tv:2": [] }, new Set([NF]), D2);
  assert.deepEqual(newly, [{ key: "movie:1", providerIds: [NF], since: D2 }]);
  assert.deepEqual(snap.marks, { "movie:1": { ids: [NF], since: D2 } });
});

test("fremder Dienst kommt dazu → keine Marke, steht aber im Snapshot", () => {
  const prev = base({ "movie:1": [] });
  const { newly, snap } = diffSnapshot(prev, { "movie:1": [PRIME] }, new Set([NF]), D2);
  assert.deepEqual(newly, []);
  assert.deepEqual(snap.titles["movie:1"].p, [PRIME]);
  // Später Prime zu Meine Dienste: keine rückwirkende Marke
  assert.deepEqual(diffSnapshot(snap, { "movie:1": [PRIME] }, new Set([PRIME]), D2).newly, []);
});

test("ohne Meine Dienste zählt jeder Streaming-Dienst", () => {
  const prev = base({ "movie:1": [] });
  assert.deepEqual(diffSnapshot(prev, { "movie:1": [ZDF, NF] }, null, D2).newly,
    [{ key: "movie:1", providerIds: [ZDF, NF], since: D2 }]);
});

test("Marke hält 7 Tage (Tag 0 … 6), dann weg", () => {
  const prev = base({ "movie:1": [] });
  const { snap } = diffSnapshot(prev, { "movie:1": [NF] }, null, "2026-12-01");
  const cur = { "movie:1": [NF] };
  assert.equal(MARK_DAYS, 7);
  assert.equal(diffSnapshot(snap, cur, null, "2026-12-07").newly.length, 1);
  const gone = diffSnapshot(snap, cur, null, "2026-12-08");
  assert.deepEqual(gone.newly, []);
  assert.deepEqual(gone.snap.marks, {});
  assert.deepEqual(activeMarks(snap, null, "2026-12-08"), []);
  assert.equal(activeMarks(snap, null, "2026-12-07").length, 1);
});

test("bestehende Marke bleibt beim nächsten Lauf (ohne Änderung) mit altem Datum", () => {
  const prev = base({ "movie:1": [] });
  const { snap } = diffSnapshot(prev, { "movie:1": [NF] }, null, D1);
  const again = diffSnapshot(snap, { "movie:1": [NF] }, null, "2026-12-03");
  assert.deepEqual(again.snap.marks["movie:1"], { ids: [NF], since: D1 });
});

test("weiterer eigener Dienst: Marke bekommt ihn dazu und beginnt neu", () => {
  const prev = base({ "movie:1": [] });
  const s1 = diffSnapshot(prev, { "movie:1": [NF] }, null, D1).snap;
  const s2 = diffSnapshot(s1, { "movie:1": [NF, PRIME] }, null, "2026-12-04").snap;
  assert.deepEqual(s2.marks["movie:1"], { ids: [PRIME, NF], since: "2026-12-04" });
});

test("Dienst verschwindet wieder → fällt aus der Marke", () => {
  const prev = base({ "movie:1": [] });
  const s1 = diffSnapshot(prev, { "movie:1": [NF] }, null, D1).snap;
  const s2 = diffSnapshot(s1, { "movie:1": [] }, null, D2);
  assert.deepEqual(s2.snap.marks, {});
  assert.deepEqual(s2.snap.titles["movie:1"].p, []);
});

test("entfernte Titel werden aufgeräumt (Snapshot und Marke)", () => {
  const prev = base({ "movie:1": [], "tv:2": [] });
  const s1 = diffSnapshot(prev, { "movie:1": [NF], "tv:2": [] }, null, D1).snap;
  const s2 = diffSnapshot(s1, { "tv:2": [] }, null, D2).snap;
  assert.deepEqual(Object.keys(s2.titles), ["tv:2"]);
  assert.deepEqual(s2.marks, {});
});

test("nicht geladene/fehlgeschlagene Titel: alter Stand und Marke bleiben", () => {
  const prev = base({ "movie:1": [NF], "tv:2": [] });
  const s1 = diffSnapshot(prev, { "movie:1": [NF], "tv:2": [PRIME] }, null, D1).snap;
  const { snap, newly } = diffSnapshot(s1, new Map([["movie:1", null], ["tv:2", null], ["movie:9", null]]), null, D2);
  assert.deepEqual(snap.titles["movie:1"], { p: [NF], seen: D1 });
  assert.deepEqual(snap.marks["tv:2"], { ids: [PRIME], since: D1 });
  assert.equal(snap.titles["movie:9"], undefined); // unbekannt und nicht geladen: nichts merken
  assert.deepEqual(newly.map((n) => n.key), ["tv:2"]);
  // Danach wieder geladen mit Netflix: kein „Netflix neu“ (stand ja vorher drin)
  assert.deepEqual(diffSnapshot(snap, { "movie:1": [NF], "tv:2": [PRIME] }, null, D2).snap.marks["movie:1"], undefined);
});

test("activeMarks filtert nach den aktuellen eigenen Diensten und nach Schlüsseln", () => {
  const prev = base({ "movie:1": [], "tv:2": [] });
  const { snap } = diffSnapshot(prev, { "movie:1": [NF, PRIME], "tv:2": [ZDF] }, null, D1);
  assert.deepEqual(activeMarks(snap, new Set([PRIME]), D2), [{ key: "movie:1", providerIds: [PRIME], since: D1 }]);
  assert.deepEqual(activeMarks(snap, new Set([337]), D2), []);
  assert.deepEqual(activeMarks(snap, null, D2, ["tv:2"]).map((m) => m.key), ["tv:2"]);
  assert.deepEqual(activeMarks(null, null, D2), []);
});

test("parseSnapshot toleriert fremde Werte", () => {
  const raw = JSON.stringify({ v: 1, baseline: true,
    titles: { "movie:1": { p: [8, "x", -1, 8, 9], seen: "gestern" }, "evil": { p: [1] }, "tv:2": "kaputt" },
    marks: { "movie:1": { ids: [8], since: D1 }, "tv:3": { ids: [], since: D1 }, "movie:4": { ids: [8], since: "nie" } } });
  const s = parseSnapshot(raw);
  assert.deepEqual(s.titles, { "movie:1": { p: [8, 9], seen: null } });
  assert.deepEqual(s.marks, { "movie:1": { ids: [8], since: D1 } });
});

test("Größe begrenzt: Titel und Dienste", () => {
  const cur = {};
  for (let i = 1; i <= MAX_TITLES + 5; i++) cur[`movie:${i}`] = Array.from({ length: MAX_IDS + 10 }, (_, j) => j + 1);
  const { snap } = diffSnapshot(null, cur, null, D1);
  assert.equal(Object.keys(snap.titles).length, MAX_TITLES);
  assert.equal(snap.titles["movie:1"].p.length, MAX_IDS);
});

test("shrinkSnapshot verwirft Titel ohne Marke, Marken bleiben", () => {
  const prev = base({ "movie:1": [], "movie:2": [], "movie:3": [], "movie:4": [] });
  const { snap } = diffSnapshot(prev, { "movie:1": [NF], "movie:2": [], "movie:3": [], "movie:4": [] }, null, D1);
  const small = shrinkSnapshot(snap);
  assert.ok(small.titles["movie:1"]);
  assert.equal(Object.keys(small.titles).length, 2); // 3 ohne Marke → 1 bleibt
  assert.deepEqual(small.marks, snap.marks);
  assert.equal(shrinkSnapshot({ ...snap, titles: { "movie:1": snap.titles["movie:1"] } }), null);
});

test("Dienst fällt kurz weg und kommt zurück ([8] → [] → [8]): keine Marke", () => {
  const s0 = base({ "movie:1": [NF] }, null, "2026-12-01");
  const s1 = diffSnapshot(s0, { "movie:1": [] }, null, "2026-12-02").snap;
  assert.deepEqual(s1.titles["movie:1"], { p: [], seen: "2026-12-02", gone: { [NF]: "2026-12-02" } });
  const s2 = diffSnapshot(s1, { "movie:1": [NF] }, null, "2026-12-03");
  assert.deepEqual(s2.newly, []);
  assert.deepEqual(s2.snap.marks, {});
  assert.deepEqual(s2.snap.titles["movie:1"], { p: [NF], seen: "2026-12-03" }); // zurück: nicht mehr in gone
  // auch nach mehreren Läufen ohne den Dienst
  const a = diffSnapshot(s0, { "movie:1": [] }, null, "2026-12-02").snap;
  const b = diffSnapshot(a, { "movie:1": [] }, null, "2026-12-20").snap;
  assert.deepEqual(diffSnapshot(b, { "movie:1": [NF] }, null, "2026-12-25").newly, []);
});

test("weggefallener Dienst nach mehr als 30 Tagen zurück → wieder neu", () => {
  const s0 = base({ "movie:1": [NF] }, null, "2026-10-01");
  const s1 = diffSnapshot(s0, { "movie:1": [] }, null, "2026-10-02").snap;
  const s2 = diffSnapshot(s1, { "movie:1": [] }, null, "2026-11-10").snap; // gone vom 02.10. abgelaufen
  assert.equal(s2.titles["movie:1"].gone, undefined);
  assert.deepEqual(diffSnapshot(s2, { "movie:1": [NF] }, null, "2026-11-11").newly.map((m) => m.key), ["movie:1"]);
});

test("veralteter Eintrag (seen älter als 30 Tage oder fehlt): nur Grundlinie", () => {
  const old = base({ "movie:1": [] }, null, "2026-10-01");
  const r = diffSnapshot(old, { "movie:1": [NF] }, null, "2026-11-15");
  assert.deepEqual(r.newly, []);
  assert.deepEqual(r.snap.titles["movie:1"], { p: [NF], seen: "2026-11-15" });
  const noSeen = { v: 1, titles: { "movie:1": { p: [] } }, marks: {} };
  assert.deepEqual(diffSnapshot(noSeen, { "movie:1": [NF] }, null, D2).newly, []);
  // genau 30 Tage: noch vergleichbar
  assert.equal(diffSnapshot(base({ "movie:1": [] }, null, "2026-11-01"), { "movie:1": [NF] }, null, "2026-12-01").newly.length, 1);
});

test("gone wird beim Lesen geprüft und begrenzt", () => {
  const gone = { 8: D1, x: D1, 9: "nie", 0: D1 };
  for (let i = 100; i < 200; i++) gone[i] = D1;
  const s = parseSnapshot({ v: 1, titles: { "movie:1": { p: [], seen: D1, gone } }, marks: {} });
  const ids = Object.keys(s.titles["movie:1"].gone);
  assert.equal(ids.length, MAX_IDS);
  assert.ok(ids.includes("8") && !ids.includes("x") && !ids.includes("9") && !ids.includes("0"));
});
