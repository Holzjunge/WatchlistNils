import { test } from "node:test";
import assert from "node:assert/strict";
import { pick, matches, candidates, weightOf, TIME_LIMITS } from "../js/pick.js";

// Fester Zufall (mulberry32): gleiche Folge bei jedem Lauf.
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const prov = (...ids) => ({ flatrate: ids.map((id) => ({ id, name: `P${id}` })), free: [], rent: [], buy: [], link: null });
const items = [
  { id: 1, mediaType: "movie", title: "Kurz", rating: 7, runtime: 85, providers: prov(8) },
  { id: 2, mediaType: "movie", title: "Lang", rating: 8, runtime: 166, providers: prov(9) },
  { id: 3, mediaType: "tv", title: "Serie", rating: 8.4, runtime: 45, providers: prov(8, 337) },
  { id: 4, mediaType: "movie", title: "Ohne Laufzeit", rating: 6, runtime: null, providers: prov() },
  { id: 5, mediaType: "tv", title: "Lädt", rating: null, runtime: 50, providers: null },
  { id: 6, mediaType: "movie", title: "Gratis", rating: 5, runtime: 118, providers: { flatrate: [], free: [{ id: 537, name: "ZDF" }], rent: [], buy: [], link: null } },
];
const keys = (list) => list.map((x) => `${x.mediaType}:${x.id}`).join(",");

test("TIME_LIMITS: egal, bis 1,5 / 2 / 2,5 Std. (≤, die Grenze selbst passt)", () => {
  assert.deepEqual(TIME_LIMITS, [null, 90, 120, 150]);
});

test("matches/candidates: Zeit – ohne Grenze zählt jede Laufzeit, mit Grenze fehlt unbekannte", () => {
  assert.equal(keys(candidates(items, {})), "movie:1,movie:2,tv:3,movie:4,tv:5,movie:6");
  assert.equal(keys(candidates(items, { maxMinutes: 90 })), "movie:1,tv:3,tv:5");
  assert.equal(keys(candidates(items, { maxMinutes: 120 })), "movie:1,tv:3,tv:5,movie:6");
  assert.equal(matches(items[3], { maxMinutes: 120 }), "unknown");
  assert.equal(matches(items[1], { maxMinutes: 150 }), false);
  assert.equal(matches(items[0], { maxMinutes: 85 }), true, "genau an der Grenze passt");
  assert.equal(matches({ ...items[0], runtime: 90 }, { maxMinutes: 90 }), true, "„bis 1,5 Std.“ schließt 90 Min. ein");
  assert.equal(matches({ ...items[0], runtime: 91 }, { maxMinutes: 90 }), false);
});

test("matches: runtimeOf ersetzt item.runtime (Serien = Folgenlänge)", () => {
  const runtimeOf = (it) => (it.id === 2 ? 100 : null);
  assert.equal(keys(candidates(items, { maxMinutes: 120 }, { runtimeOf })), "movie:2");
});

test("matches/candidates: Art", () => {
  assert.equal(keys(candidates(items, { type: "tv" })), "tv:3,tv:5");
  assert.equal(keys(candidates(items, { type: "movie" })), "movie:1,movie:2,movie:4,movie:6");
});

test("matches/candidates: nur eigene Dienste; mine = null → jeder Streaming-Dienst; Anbieter noch offen = unknown", () => {
  assert.equal(keys(candidates(items, { onlyMine: true, mine: new Set([8]) })), "movie:1,tv:3");
  assert.equal(keys(candidates(items, { onlyMine: true, mine: new Set([537]) })), "movie:6", "kostenlos zählt (wie auf der Karte)");
  assert.equal(keys(candidates(items, { onlyMine: true, mine: null })), "movie:1,movie:2,tv:3,movie:6");
  assert.equal(matches(items[4], { onlyMine: true, mine: null }), "unknown");
  assert.equal(keys(candidates(items, { onlyMine: false, mine: new Set([8]) })).split(",").length, 6, "Schalter aus: mine egal");
  assert.equal(keys(candidates(items, { type: "movie", maxMinutes: 120, onlyMine: true, mine: new Set([8, 9]) })), "movie:1");
});

test("pick: null ohne Treffer", () => {
  assert.equal(pick(items, { type: "tv", maxMinutes: 30 }, { random: seeded(1) }), null);
  assert.equal(pick([], {}, { random: seeded(1) }), null);
});

test("pick: keine Wiederholung, bis alle dran waren; dann Neustart mit reset", () => {
  const random = seeded(42);
  let seen = new Set();
  const got = [];
  for (let i = 0; i < 6; i++) {
    const r = pick(items, {}, { seen, random });
    assert.equal(r.total, 6);
    assert.equal(r.round, i + 1);
    assert.equal(r.remaining, 5 - i);
    assert.equal(r.reset, false);
    got.push(r.key);
    seen = r.seen;
  }
  assert.equal(new Set(got).size, 6, got.join());
  const again = pick(items, {}, { seen, random, last: got[5] });
  assert.equal(again.reset, true);
  assert.equal(again.round, 1);
  assert.equal(again.remaining, 5);
  assert.notEqual(again.key, got[5], "nach dem Neustart nicht sofort derselbe Titel");
  assert.deepEqual([...again.seen], [again.key]);
});

test("pick: verändert seen nicht; fremde Schlüssel (andere Filter) zählen nicht", () => {
  const seen = new Set(["movie:2", "movie:999"]);
  const r = pick(items, { type: "tv" }, { seen, random: seeded(3) });
  assert.deepEqual([...seen], ["movie:2", "movie:999"]);
  assert.equal(r.total, 2);
  assert.equal(r.round, 1);
  assert.ok(r.seen.has("movie:2") && r.seen.has(r.key));
});

test("pick: ein einziger Treffer wiederholt sich (reset), statt null", () => {
  const one = [items[0]];
  const a = pick(one, {}, { random: seeded(5) });
  const b = pick(one, {}, { seen: a.seen, random: seeded(5), last: a.key });
  assert.equal(b.key, "movie:1");
  assert.equal(b.reset, true);
});

test("weightOf: leicht nach Bewertung, ohne Bewertung neutral", () => {
  assert.equal(weightOf({ rating: 10 }), 1.5);
  assert.equal(weightOf({ rating: 5 }), 1);
  assert.equal(weightOf({ rating: null }), 1);
  assert.equal(weightOf({ vote_average: 8 }), 1.3);
});

test("pick: höhere Bewertung wird etwas öfter gezogen (fester Zufall, ohne Gedächtnis)", () => {
  const two = [{ id: 1, mediaType: "movie", rating: 9 }, { id: 2, mediaType: "movie", rating: 3 }];
  const random = seeded(7);
  let high = 0;
  for (let i = 0; i < 2000; i++) if (pick(two, {}, { random }).item.id === 1) high++;
  const share = high / 2000; // erwartet 1,4 / (1,4 + 0,8) ≈ 0,64
  assert.ok(share > 0.58 && share < 0.7, String(share));
});
