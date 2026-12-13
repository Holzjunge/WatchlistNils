import { test } from "node:test";
import assert from "node:assert/strict";
import {
  encodeDislike, decodeDislike, cleanDislikes, cleanGenreIds, parseSuggestDescription, encodePrefs, applyOps,
  readLocalPrefs, writeLocalPrefs, readGenreCache, writeGenreCache, mergeGenreLists, MAX_DISLIKES, DISLIKES_BUDGET, GENRES_TTL,
} from "../js/suggestPrefs.js";
import { mergeDescription, parseProvidersDescription } from "../js/providerPrefs.js";
import { parseFriendsDescription } from "../js/share.js";

function withStorage(fn, store = new Map()) {
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
  try { return fn(store); } finally { delete globalThis.localStorage; }
}

test("Dislike kompakt kodieren und lesen (auch volle Keys und Objekte)", () => {
  assert.equal(encodeDislike({ key: "movie:603", genres: [28, 878] }), "m603:28,878");
  assert.equal(encodeDislike({ key: "tv:1399", genres: [] }), "t1399");
  assert.equal(encodeDislike({ key: "person:1" }), null);
  assert.deepEqual(decodeDislike("m603:28,878"), { key: "movie:603", genres: [28, 878] });
  assert.deepEqual(decodeDislike("tv:1399"), { key: "tv:1399", genres: [] });
  assert.deepEqual(decodeDislike({ key: "movie:5", genres: ["18", "x"] }), { key: "movie:5", genres: [18] });
  assert.equal(decodeDislike("x123"), null);
  assert.equal(decodeDislike(42), null);
});

test("cleanDislikes: ein Key einmal (neuester gilt, ans Ende), höchstens 250, die ältesten fallen raus", () => {
  assert.deepEqual(cleanDislikes(["m1", "t2", "m1:18"]).map((d) => [d.key, d.genres]), [["tv:2", []], ["movie:1", [18]]]);
  const many = Array.from({ length: MAX_DISLIKES + 5 }, (_, i) => `m${i}`);
  const c = cleanDislikes(many);
  assert.equal(c.length, MAX_DISLIKES);
  assert.equal(c[0].key, "movie:5");
  assert.equal(MAX_DISLIKES, 250);
  assert.deepEqual(cleanDislikes("kaputt"), []);
  assert.deepEqual(cleanGenreIds([18, "80", 18, -1, 1.5, "x"]), [18, 80]);
});

test("cleanDislikes: kodiert höchstens DISLIKES_BUDGET Zeichen, die ältesten fallen zuerst raus", () => {
  const fat = Array.from({ length: MAX_DISLIKES }, (_, i) => ({ key: `movie:${100000000 + i}`, genres: [10751, 10752, 10770, 10402, 99999, 88888, 77777, 66666] }));
  const c = cleanDislikes(fat);
  assert.ok(c.length < MAX_DISLIKES && c.length > 50, String(c.length));
  assert.equal(c.at(-1).key, fat.at(-1).key, "der neueste bleibt");
  assert.ok(JSON.stringify(encodePrefs({ dislikes: c }).dislikes).length <= DISLIKES_BUDGET);
  assert.equal(cleanDislikes(c).length, c.length, "stabil");
  // alte Beschreibung mit 400 Einträgen wird beim Lesen gekürzt
  const old = JSON.stringify({ friends: ["1"], dislikes: Array.from({ length: 400 }, (_, i) => `m${i}:18,80`) });
  assert.equal(parseSuggestDescription(old).dislikes.length, MAX_DISLIKES);
});

test("Beschreibung: Vorschlags-Felder lesen; Zusammenführen behält Freunde und Dienste", () => {
  const desc = JSON.stringify({ friends: ["600"], providers: [8], dislikes: ["m1:18", "bad"], hiddenGenres: [27, "x"] });
  assert.deepEqual(parseSuggestDescription(desc), { dislikes: [{ key: "movie:1", genres: [18] }], hiddenGenres: [27] });
  assert.deepEqual(parseSuggestDescription('{"friends":[]}'), { dislikes: null, hiddenGenres: null });
  assert.deepEqual(parseSuggestDescription("kein JSON"), { dislikes: null, hiddenGenres: null });
  const next = mergeDescription(desc, encodePrefs({ dislikes: [{ key: "tv:2", genres: [] }], hiddenGenres: [10751] }));
  assert.deepEqual(parseFriendsDescription(next), ["600"]);
  assert.deepEqual(parseProvidersDescription(next), [8]);
  assert.deepEqual(JSON.parse(next).dislikes, ["t2"]);
  assert.deepEqual(JSON.parse(next).hiddenGenres, [10751]);
});

test("applyOps: Änderungen auf einen fremden Stand anwenden (anderes Gerät bleibt erhalten)", () => {
  const remote = { dislikes: [{ key: "movie:1", genres: [] }, { key: "movie:2", genres: [] }], hiddenGenres: [27] };
  const out = applyOps(remote, [
    { op: "add", d: { key: "tv:3", genres: [18] } },
    { op: "remove", key: "movie:1" },
    { op: "genres", ids: [27, 99] },
    { op: "bogus" },
  ]);
  assert.deepEqual(out.dislikes.map((d) => d.key), ["movie:2", "tv:3"]);
  assert.deepEqual(out.hiddenGenres, [27, 99]);
  assert.deepEqual(applyOps(remote, [{ op: "reset" }]).dislikes, []);
  assert.deepEqual(applyOps(null, []), { dislikes: [], hiddenGenres: [] });
});

test("localStorage: Stand je Konto mit offenen Änderungen; kaputter oder gesperrter Speicher schadet nicht", () => {
  withStorage((store) => {
    writeLocalPrefs(42, { dislikes: [{ key: "movie:1", genres: [18] }], hiddenGenres: [27] }, [{ op: "remove", key: "x" }, { nope: 1 }]);
    assert.deepEqual(readLocalPrefs(42), { dislikes: [{ key: "movie:1", genres: [18] }], hiddenGenres: [27], ops: [{ op: "remove", key: "x" }] });
    assert.equal(readLocalPrefs(7), null);
    store.set("watchlist.suggestPrefs.42", "{kaputt");
    assert.equal(readLocalPrefs(42), null);
  });
  globalThis.localStorage = { getItem() { throw new Error("gesperrt"); }, setItem() { throw new Error("gesperrt"); } };
  try {
    assert.equal(readLocalPrefs(1), null);
    writeLocalPrefs(1, { dislikes: [], hiddenGenres: [] });
    assert.equal(readGenreCache("movie"), null);
    writeGenreCache("movie", [{ id: 1, name: "a" }]);
  } finally { delete globalThis.localStorage; }
});

test("Genre-Cache: 30 Tage, leere Liste wird nicht gespeichert", () => {
  withStorage((store) => {
    const now = 1_000_000_000_000;
    writeGenreCache("tv", [], now);
    assert.equal(store.size, 0);
    writeGenreCache("tv", [{ id: 80, name: "Krimi" }, { id: "x" }], now);
    assert.deepEqual(readGenreCache("tv", now + 1000), [{ id: 80, name: "Krimi" }]);
    assert.equal(readGenreCache("tv", now + GENRES_TTL + 1), null);
    assert.equal(readGenreCache("movie", now), null);
  });
});

test("mergeGenreLists: Filme und Serien nach Namen zusammen, alphabetisch", () => {
  const out = mergeGenreLists(
    [{ id: 80, name: "Krimi" }, { id: 28, name: "Action" }, { id: 18, name: "Drama" }],
    [{ id: 80, name: "Krimi" }, { id: 10759, name: "Action & Adventure" }, { id: 18, name: "Drama " }, { id: 5, name: "" }],
  );
  assert.deepEqual(out, [
    { name: "Action", ids: [28] }, { name: "Action & Adventure", ids: [10759] }, { name: "Drama", ids: [18] }, { name: "Krimi", ids: [80] },
  ]);
});
