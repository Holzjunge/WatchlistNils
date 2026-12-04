import { test } from "node:test";
import assert from "node:assert/strict";
import { coreItem, makeEntry, mergeDuplicates, toDraft, fromDraft, readPending, writePending, readDraft, writeDraft, clearDraft } from "../js/importModel.js";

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
  assert.deepEqual(s.entries[0].group.memberInfo, [{ lastDate: null, episodes: 2 }, { lastDate: "2026-01-02", episodes: 3 }]);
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
