import { test } from "node:test";
import assert from "node:assert/strict";
import { coreItem, makeEntry, mergeDuplicates, chooseMatch, yieldToConfident, toDraft, fromDraft, fileDates, readPending, writePending, readDraft, writeDraft, clearDraft } from "../js/importModel.js";

const group = (name, extra = {}) => ({
  name, kind: "tv", maxSeason: null, episodes: 1, lastDate: null, sourceTitles: [name], via: "single",
  members: [name], memberInfo: [{ lastDate: null, episodes: 1 }], singleKind: "movie", ...extra,
});
const tv = (id, name) => ({ id, media_type: "tv", name, poster_path: "/p.jpg", overview: "lang", popularity: 3 });

test("coreItem: nur Kernfelder, ungültig → null", () => {
  assert.deepEqual(coreItem(tv(1, "Dark")), { id: 1, media_type: "tv", name: "Dark", poster_path: "/p.jpg" });
  assert.equal(coreItem({ id: 1, media_type: "person" }), null);
  assert.equal(coreItem(null), null);
});

test("mergeDuplicates: höchste Staffel, Summe der Folgen, Sterne bleiben", () => {
  const a = makeEntry(group("Haus des Geldes", { maxSeason: 3, episodes: 2 }), { item: tv(7, "Haus des Geldes") });
  const b = makeEntry(group("Money Heist", { maxSeason: 5, episodes: 1 }), { item: tv(7, "Haus des Geldes"), confident: true });
  b.rating = 8;
  const c = makeEntry(group("Dark"), { item: tv(8, "Dark") });
  const out = mergeDuplicates([a, c, b]);
  assert.equal(out.length, 2);
  assert.equal(out[0].group.maxSeason, 5);
  assert.equal(out[0].group.episodes, 3);
  assert.equal(out[0].rating, 8);
  assert.equal(out[0].confident, true);
  assert.deepEqual(out[0].group.members, ["Haus des Geldes", "Money Heist"]);
  assert.equal(out[1], c);
});

test("toDraft: Originaltitel nur für Präfix-Gruppen (max. 50), mit Konto", () => {
  const many = Array.from({ length: 80 }, (_, i) => `Serie: Folge ${i}`);
  const info = many.map(() => ({ lastDate: null, episodes: 1 }));
  const p = makeEntry(group("Serie", { via: "prefix", members: many, memberInfo: info }), {});
  const m = makeEntry(group("Dark", { via: "marker", members: many, memberInfo: info }), { item: tv(8, "Dark") });
  const d = toDraft({ hash: "abc", account: 42, fmt: { kind: "netflix" }, profile: null, entries: [p, m] });
  assert.equal(d.account, 42);
  assert.equal(d.entries[0].g.members.length, 50);
  assert.equal(d.entries[0].g.memberInfo.length, 50);
  assert.deepEqual(d.entries[1].g.members, []);
});

test("fromDraft: members und memberInfo bleiben gepaart, kaputte Einträge fallen weg", () => {
  const d = {
    v: 1, hash: "h", account: 42, fmt: {}, entries: [
      { g: { name: "Serie", via: "prefix", members: ["A", 5, "B"], memberInfo: [{ episodes: 2 }, { episodes: 9 }, { episodes: 3, lastDate: "2026-01-02" }] },
        item: null, c: 0, r: 4, i: true },
      { g: { name: "" } },
      null,
    ],
  };
  const s = fromDraft(d);
  assert.equal(s.account, 42);
  assert.equal(s.entries.length, 1);
  assert.deepEqual(s.entries[0].group.members, ["A", "B"]);
  assert.deepEqual(s.entries[0].group.memberInfo,
    [{ firstDate: null, lastDate: null, episodes: 2 }, { firstDate: "2026-01-02", lastDate: "2026-01-02", episodes: 3 }]);
  assert.equal(s.entries[0].rating, 4);
  assert.equal(fromDraft({ v: 2 }), null);
});

test("toDraft/fromDraft: gekürzte Präfix-Gruppe ist markiert (kein unvollständiges Aufteilen)", () => {
  const many = Array.from({ length: 60 }, (_, i) => `Serie: Folge ${i}`);
  const info = many.map(() => ({ lastDate: null, episodes: 1 }));
  const big = makeEntry(group("Serie", { via: "prefix", members: many, memberInfo: info }), {});
  const small = makeEntry(group("Klein", { via: "prefix", members: many.slice(0, 3), memberInfo: info.slice(0, 3) }), {});
  const d = toDraft({ hash: "abc", account: 1, fmt: { kind: "netflix" }, profile: null, entries: [big, small] });
  assert.equal(d.entries[0].g.truncated, true);
  assert.equal(d.entries[1].g.truncated, false);
  const back = fromDraft(JSON.parse(JSON.stringify(d)));
  assert.equal(back.entries[0].group.truncated, true);
  assert.equal(back.entries[1].group.truncated, false);
  // bleibt markiert, auch wenn erneut gespeichert wird
  assert.equal(toDraft(back).entries[0].g.truncated, true);
});

test("readPending/writePending: je Konto, kaputte Einträge fallen weg", () => {
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  try {
    const good = { key: "tv:1", mediaType: "tv", id: 1, seasons: 4, count: 1, base: '{"s":2}', at: 5 };
    writePending(42, [good, { key: "tv:2", mediaType: "tv", id: 3, seasons: 1, count: 1 }, { key: "x" }]);
    assert.deepEqual(readPending(42), [good]);
    assert.deepEqual(readPending(7), []);
    // eigener Platz je Konto: ein anderes Konto überschreibt nichts
    writePending(7, [{ key: "movie:9", mediaType: "movie", id: 9, seasons: null, count: 1 }]);
    assert.deepEqual(readPending(42), [good]);
    assert.deepEqual(readPending(7), [{ key: "movie:9", mediaType: "movie", id: 9, seasons: null, count: 1, base: null, at: 0 }]);
    writePending(42, []);
    writePending(7, []);
    assert.equal(store.size, 0);
  } finally {
    delete globalThis.localStorage;
  }
});

test("Entwurf je Konto: eigener Platz, alter gemeinsamer Platz wird übernommen", () => {
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  try {
    const e = makeEntry(group("Dark"), { item: tv(8, "Dark") });
    // Alter Platz (vor dem Wechsel) von Konto 42
    store.set("watchlist.importDraft", JSON.stringify(toDraft({ hash: "h", account: 42, fmt: { kind: "netflix" }, profile: null, entries: [e] })));
    assert.equal(readDraft(42).hash, "h");
    assert.equal(readDraft(7), null);
    assert.ok(writeDraft({ hash: "h2", account: 42, fmt: { kind: "netflix" }, profile: null, entries: [e] }));
    assert.ok(store.has("watchlist.importDraft.42") && !store.has("watchlist.importDraft"));
    assert.ok(writeDraft({ hash: "h7", account: 7, fmt: { kind: "netflix" }, profile: null, entries: [e] }));
    assert.equal(readDraft(42).hash, "h2");
    assert.equal(readDraft(7).hash, "h7");
    clearDraft(7);
    assert.equal(readDraft(7), null);
    assert.equal(readDraft(42).hash, "h2");
  } finally {
    delete globalThis.localStorage;
  }
});

test("fileDates: Serie a = erstes, b = letztes Datum; Film a = letztes; ungültig → null", () => {
  const g = { firstDate: "2026-09-02", lastDate: "2026-09-14" };
  assert.deepEqual(fileDates(g, "tv"), { from: "2026-09-02", to: "2026-09-14" });
  assert.deepEqual(fileDates(g, "movie"), { from: "2026-09-14", to: null });
  assert.deepEqual(fileDates({ firstDate: "2026-09-14", lastDate: "2026-09-14" }, "tv"), { from: "2026-09-14", to: null });
  assert.deepEqual(fileDates({ lastDate: "2026-09-14" }, "tv"), { from: "2026-09-14", to: null }); // alter Entwurf
  assert.deepEqual(fileDates({ firstDate: "2026-02-30", lastDate: "2026-03-01" }, "tv"), { from: "2026-03-01", to: null });
  assert.deepEqual(fileDates({ firstDate: null, lastDate: null }, "tv"), { from: null, to: null });
  assert.deepEqual(fileDates(null, "movie"), { from: null, to: null });
  // Zukunft → heute, vor 1900 → ohne Datum
  assert.deepEqual(fileDates({ firstDate: "2026-09-02", lastDate: "2026-09-15" }, "tv", "2026-09-14"), { from: "2026-09-02", to: "2026-09-14" });
  assert.deepEqual(fileDates({ lastDate: "2030-01-01" }, "movie", "2026-09-14"), { from: "2026-09-14", to: null });
  assert.deepEqual(fileDates({ firstDate: "1800-01-01", lastDate: "2026-09-10" }, "tv", "2026-09-14"), { from: "2026-09-10", to: null });
  assert.deepEqual(fileDates({ lastDate: "1850-05-05" }, "movie", "2026-09-14"), { from: null, to: null });
});

test("mergeDuplicates und Entwurf: Zeitraum bleibt erhalten, Schalter „Datum nachtragen“", () => {
  const a = makeEntry(group("Dark", { firstDate: "2026-03-01", lastDate: "2026-03-05" }), { item: tv(8, "Dark") });
  const b = makeEntry(group("Dark", { firstDate: "2026-01-10", lastDate: "2026-02-01" }), { item: tv(8, "Dark") });
  const [m] = mergeDuplicates([a, b]);
  assert.deepEqual([m.group.firstDate, m.group.lastDate], ["2026-01-10", "2026-03-05"]);
  const sess = { hash: "h", account: 1, fmt: {}, entries: [m] };
  const back = fromDraft(JSON.parse(JSON.stringify(toDraft(sess))));
  assert.deepEqual([back.entries[0].group.firstDate, back.entries[0].group.lastDate], ["2026-01-10", "2026-03-05"]);
  assert.equal(back.backfill, true);
  assert.equal(fromDraft(JSON.parse(JSON.stringify(toDraft({ ...sess, backfill: false })))).backfill, false);
  const old = toDraft(sess);
  delete old.entries[0].g.firstDate;
  old.entries[0].g.lastDate = "kaputt";
  assert.deepEqual([fromDraft(old).entries[0].group.firstDate, fromDraft(old).entries[0].group.lastDate], [null, null]);
});

test("readPending: from/to werden geprüft, ältere Einträge ohne from bleiben ohne", () => {
  globalThis.localStorage = globalThis.localStorage || (() => {
    const m = new Map();
    return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
  })();
  writePending(7, [
    { key: "tv:1", mediaType: "tv", id: 1, seasons: 2, count: 1, from: "2026-01-01", to: "2026-13-01", base: null, at: 1 },
    { key: "tv:2", mediaType: "tv", id: 2, seasons: 2, count: 1, base: null, at: 1 },
  ]);
  const [x, y] = readPending(7);
  assert.deepEqual([x.from, x.to], ["2026-01-01", null]);
  assert.equal("from" in y, false);
  writePending(7, []);
});

test("chooseMatch: manuelle Wahl gewinnt gegen unsicheren Treffer; der fällt auf die nächste freie Alternative", () => {
  const lasso = makeEntry(group("Ted Lasso"), { item: tv(20, "Ted"), alternatives: [tv(20, "Ted"), tv(30, "Dark"), tv(23, "Lasso")] });
  const dark = makeEntry(group("Dark"), { item: tv(30, "Dark"), confident: true });
  const tedd = makeEntry(group("Tedd", { episodes: 1 }), {});
  lasso.rating = 7;
  const entries = [lasso, dark, tedd];
  const { entries: out, kept, bumped, merged } = chooseMatch(entries, tedd, tv(20, "Ted"));
  assert.equal(merged, false);
  assert.equal(out.length, 3);
  assert.equal(kept, tedd);
  assert.deepEqual([tedd.item.id, tedd.confident, tedd.failed, tedd.group.name], [20, true, false, "Tedd"]);
  assert.deepEqual(bumped, [lasso]);
  assert.equal(lasso.item.id, 23, "Dark ist schon vergeben → Lasso");
  assert.equal(lasso.confident, false);
  assert.equal(lasso.rating, 7);
  assert.ok(lasso.alternatives.every((a) => a.id !== 20 && a.id !== 23));
});

test("chooseMatch: ohne freie Alternative → nicht gefunden; Entwurf behält beides", () => {
  const lasso = makeEntry(group("Ted Lasso"), { item: tv(20, "Ted") });
  const tedd = makeEntry(group("Tedd"), {}, true);
  const { entries, bumped } = chooseMatch([lasso, tedd], tedd, tv(20, "Ted"));
  assert.deepEqual(bumped, [lasso]);
  assert.equal(lasso.item, null);
  assert.equal(lasso.failed, false);
  const back = fromDraft(toDraft({ hash: "h", account: 1, fmt: {}, entries }));
  assert.deepEqual(back.entries.map((e) => [e.group.name, e.item?.id ?? null, e.confident]), [["Ted Lasso", null, false], ["Tedd", 20, true]]);
});

test("chooseMatch: zwei bestätigte Einträge werden wie bisher zusammengeführt", () => {
  const a = makeEntry(group("Haus des Geldes", { episodes: 2 }), { item: tv(7, "Haus des Geldes"), confident: true });
  const b = makeEntry(group("Money Heist", { episodes: 1 }), { item: tv(9, "Andere"), alternatives: [tv(7, "Haus des Geldes")] });
  const { entries, kept, bumped, merged } = chooseMatch([a, b], b, tv(7, "Haus des Geldes"));
  assert.equal(merged, true);
  assert.equal(entries.length, 1);
  assert.deepEqual(bumped, []);
  assert.equal(kept, entries[0]);
  assert.equal(kept.id, a.id);
  assert.equal(kept.group.episodes, 3);
  assert.ok(kept.alternatives.some((x) => x.id === 9), "alter Treffer von b bleibt Alternative");
});

test("chooseMatch: eigener alter Treffer wird Alternative, ungültige Wahl ändert nichts", () => {
  const e = makeEntry(group("Wednesday"), { item: tv(40, "Wednesday Night"), alternatives: [tv(41, "Wednesday")] });
  chooseMatch([e], e, tv(41, "Wednesday"));
  assert.deepEqual([e.item.id, e.confident, e.alternatives.map((x) => x.id)], [41, true, [40]]);
  const r = chooseMatch([e], e, { id: 1, media_type: "person" });
  assert.equal(r.merged, false);
  assert.equal(e.item.id, 41);
});

test("chooseMatch: abgewähltes Häkchen des zurückgefallenen Eintrags bleibt abgewählt", () => {
  const lasso = makeEntry(group("Ted Lasso"), { item: tv(20, "Ted"), alternatives: [tv(23, "Lasso")] });
  lasso.include = false;
  const other = makeEntry(group("Ted 2"), { item: tv(20, "Ted") });
  const tedd = makeEntry(group("Tedd"), {});
  chooseMatch([lasso, tedd], tedd, tv(20, "Ted"));
  assert.deepEqual([lasso.item.id, lasso.include], [23, false]);
  other.include = false; // ohne Alternative → nicht gefunden: Häkchen egal, zurück auf Standard
  const t2 = makeEntry(group("Ted2"), {});
  chooseMatch([other, t2], t2, tv(20, "Ted"));
  assert.deepEqual([other.item, other.include], [null, null]);
});

test("yieldToConfident: bestätigter Eintrag gewinnt (Aufteilen/Suche wiederholen), unsichere unter sich bleiben", () => {
  const chosen = makeEntry(group("Tedd"), { item: tv(20, "Ted"), confident: true });
  const auto = makeEntry(group("Ted Lasso"), { item: tv(20, "Ted"), alternatives: [tv(20, "Ted"), tv(23, "Lasso")] });
  const a = makeEntry(group("A"), { item: tv(50, "X") });
  const b = makeEntry(group("B"), { item: tv(50, "X") });
  const entries = [auto, a, chosen, b];
  const bumped = yieldToConfident(entries);
  assert.deepEqual(bumped, [auto]);
  assert.deepEqual([auto.item.id, auto.confident], [23, false]);
  assert.deepEqual([chosen.item.id, chosen.confident], [20, true]);
  const out = mergeDuplicates(entries);
  assert.deepEqual(out.map((e) => e.group.name), ["Ted Lasso", "A", "Tedd"], "A und B (beide unsicher) wie bisher vereint");
  assert.deepEqual(yieldToConfident(out), []);
});

test("yieldToConfident: zwei bestätigte bleiben für mergeDuplicates, keine freie Alternative → nicht gefunden", () => {
  const x = makeEntry(group("X"), { item: tv(7, "Y"), confident: true });
  const y = makeEntry(group("Y"), { item: tv(7, "Y"), confident: true });
  const z = makeEntry(group("Z"), { item: tv(7, "Y"), alternatives: [tv(8, "W")] });
  const w = makeEntry(group("W"), { item: tv(8, "W"), confident: true });
  assert.deepEqual(yieldToConfident([x, y, z, w]), [z]);
  assert.equal(z.item, null, "W ist schon vergeben");
  assert.equal(mergeDuplicates([x, y, z, w]).length, 3);
});
