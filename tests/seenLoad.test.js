import { test } from "node:test";
import assert from "node:assert/strict";
import { loadSeenData } from "../js/seenLoad.js";

const err = (status) => Object.assign(new Error(`E${status}`), { status });
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };

test("loadSeenData: Bewertungen und Kommentare laufen gleichzeitig", async () => {
  const rated = deferred();
  const early = deferred();
  const log = [];
  const p = loadSeenData({
    getRated: () => { log.push("rated"); return rated.promise; },
    prefetchComments: () => { log.push("prefetch"); return early.promise; },
    getComments: () => { log.push("getComments"); return {}; },
  });
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(log.sort(), ["prefetch", "rated"]); // beide gestartet, bevor eines fertig ist
  early.resolve({ "movie:1": "x" });
  rated.resolve([{ id: 1 }]);
  assert.deepEqual(await p, { rated: [{ id: 1 }], comments: { "movie:1": "x" }, commentsError: null });
  assert.ok(!log.includes("getComments"));
});

test("loadSeenData: Fehler bei den Bewertungen wird geworfen (auch wenn Kommentare scheitern)", async () => {
  await assert.rejects(loadSeenData({
    getRated: async () => { throw err(500); },
    prefetchComments: async () => { throw err(401); },
    getComments: async () => ({}),
  }), /E500/);
});

test("loadSeenData: Kommentar-Fehler → commentsError (401 bleibt erkennbar)", async () => {
  const r = await loadSeenData({ getRated: async () => [{ id: 1 }], prefetchComments: async () => { throw err(401); }, getComments: async () => ({}) });
  assert.equal(r.commentsError.status, 401);
  assert.deepEqual(r.comments, {});
  const r2 = await loadSeenData({ getRated: async () => [{ id: 1 }], prefetchComments: async () => { throw err(500); }, getComments: async () => ({}) });
  assert.equal(r2.commentsError.status, 500);
});

test("loadSeenData: leere Bewertungen → kein Fehler, keine Kommentare, getComments nie", async () => {
  let called = false;
  const r = await loadSeenData({
    getRated: async () => [],
    prefetchComments: async () => { throw err(500); },
    getComments: async () => { called = true; return {}; },
  });
  assert.deepEqual(r, { rated: [], comments: {}, commentsError: null });
  assert.equal(called, false);
});

test("loadSeenData: ohne bekannte Liste erst nach den Bewertungen (legt sonst keine Liste an)", async () => {
  const log = [];
  const r = await loadSeenData({
    getRated: async () => { log.push("rated"); return [{ id: 1 }]; },
    prefetchComments: null,
    getComments: async () => { log.push("getComments"); return { a: "1" }; },
  });
  assert.deepEqual(log, ["rated", "getComments"]);
  assert.deepEqual(r.comments, { a: "1" });
});

test("loadSeenData: 404 beim Vorabladen → getComments sucht die Liste neu; Fehler dort → commentsError", async () => {
  const r = await loadSeenData({ getRated: async () => [{ id: 1 }], prefetchComments: async () => { throw err(404); }, getComments: async () => ({ b: "2" }) });
  assert.deepEqual(r, { rated: [{ id: 1 }], comments: { b: "2" }, commentsError: null });
  const r2 = await loadSeenData({ getRated: async () => [{ id: 1 }], prefetchComments: async () => { throw err(404); }, getComments: async () => { throw err(503); } });
  assert.equal(r2.commentsError.status, 503);
});

test("loadSeenData: synchroner Wurf im Vorabladen wird wie ein Kommentar-Fehler behandelt", async () => {
  const r = await loadSeenData({ getRated: async () => [{ id: 1 }], prefetchComments: () => { throw err(500); }, getComments: async () => ({}) });
  assert.equal(r.commentsError.status, 500);
});
