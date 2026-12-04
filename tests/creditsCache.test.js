import { test } from "node:test";
import assert from "node:assert/strict";
import {
  getCreditsInfo, putCreditsInfo, flushCreditsCache, resetCreditsCache,
  CREDITS_CACHE_KEY, CREDITS_CACHE_VERSION, CREDITS_TTL,
} from "../js/creditsCache.js";

const DAY = 24 * 60 * 60 * 1000;

function fakeStorage({ limit = Infinity } = {}) {
  const store = new Map();
  return {
    store,
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => { if (v.length > limit) throw Object.assign(new Error("voll"), { name: "QuotaExceededError" }); store.set(k, v); },
    removeItem: (k) => store.delete(k),
  };
}
function withStorage(opts, fn) {
  globalThis.localStorage = fakeStorage(opts);
  resetCreditsCache();
  try { return fn(globalThis.localStorage); } finally { resetCreditsCache(); delete globalThis.localStorage; }
}

const CREDITS = { cast: [{ id: 1, name: "A", profile_path: "/a.jpg" }], directors: [{ id: 2, name: "R", profile_path: null }] };

test("Schlüssel, TTL 90 Tage, Version", () => {
  assert.equal(CREDITS_CACHE_KEY, "watchlist.creditsCache");
  assert.equal(CREDITS_TTL, 90 * DAY);
  assert.ok(Number.isInteger(CREDITS_CACHE_VERSION));
});

test("get/put/flush: Treffer, Ablauf nach 90 Tagen, Speichern", () => withStorage({}, (ls) => {
  const t0 = 5_000_000;
  assert.equal(getCreditsInfo("movie:1", t0), null);
  assert.deepEqual(putCreditsInfo("movie:1", CREDITS, t0), CREDITS);
  assert.deepEqual(getCreditsInfo("movie:1", t0 + CREDITS_TTL - 1), CREDITS);
  assert.equal(getCreditsInfo("movie:1", t0 + CREDITS_TTL + 1), null);
  assert.ok(flushCreditsCache(t0 + 1));
  const stored = JSON.parse(ls.getItem(CREDITS_CACHE_KEY));
  assert.equal(stored.v, CREDITS_CACHE_VERSION);
  resetCreditsCache();
  assert.deepEqual(getCreditsInfo("movie:1", t0 + 2), CREDITS);
  flushCreditsCache(t0 + CREDITS_TTL + 1);
  assert.deepEqual(JSON.parse(ls.getItem(CREDITS_CACHE_KEY)).e, {});
}));

test("andere Version → Miss", () => withStorage({}, (ls) => {
  ls.setItem(CREDITS_CACHE_KEY, JSON.stringify({ v: CREDITS_CACHE_VERSION + 1, e: { "movie:1": { at: 1, ttl: CREDITS_TTL, d: CREDITS } } }));
  resetCreditsCache();
  assert.equal(getCreditsInfo("movie:1", 2), null);
}));

test("voller Speicher → älteste werden verworfen; anderer Fehler → nichts verworfen", () => {
  withStorage({ limit: 1200 }, (ls) => {
    for (let i = 0; i < 20; i++) putCreditsInfo(`movie:${i}`, CREDITS, 1000 + i);
    assert.ok(flushCreditsCache(2000));
    const kept = Object.keys(JSON.parse(ls.getItem(CREDITS_CACHE_KEY)).e);
    assert.ok(kept.length > 0 && kept.length < 20);
    assert.ok(kept.includes("movie:19") && !kept.includes("movie:0"));
  });
  globalThis.localStorage = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
  resetCreditsCache();
  try {
    assert.equal(getCreditsInfo("movie:1"), null);
    putCreditsInfo("movie:1", CREDITS, 1);
    assert.equal(flushCreditsCache(2), false);
    assert.deepEqual(getCreditsInfo("movie:1", 3), CREDITS); // bleibt im Speicher
  } finally {
    resetCreditsCache();
    delete globalThis.localStorage;
  }
});
