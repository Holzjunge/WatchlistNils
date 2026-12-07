// Paralleles Blättern im TMDB-Client: Seite 1 zuerst, dann der Rest gleichzeitig, Ergebnis wie beim seriellen Blättern.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createClient } from "../js/tmdb.js";

/** fetch-Attrappe, deren Antworten offen bleiben; run() beantwortet je Runde alle offenen (rückwärts) und zählt Runden. */
function heldFetch(handler) {
  const open = [];
  const calls = [];
  const fn = (url, opts = {}) => new Promise((resolve) => {
    const u = new URL(url);
    calls.push(u);
    open.push(() => {
      const body = handler(u, opts);
      resolve({ ok: true, status: 200, json: async () => body });
    });
  });
  const tick = () => new Promise((r) => setImmediate(r));
  fn.calls = calls;
  fn.run = async (promise) => {
    let done = false;
    let rounds = 0;
    const p = promise.finally(() => { done = true; });
    await tick();
    while (!done && open.length) {
      rounds++;
      open.splice(0).reverse().forEach((f) => f());
      for (let i = 0; i < 4; i++) await tick();
    }
    return { value: await p, rounds };
  };
  return fn;
}
const pageOf = (u) => Number(u.searchParams.get("page"));

test("getRated: 15 Filmseiten in 4 Runden statt 15, Reihenfolge wie seriell", async () => {
  const f = heldFetch((u) => ({
    total_pages: u.pathname.endsWith("/movies") ? 15 : 3,
    results: [{ id: `${u.pathname.endsWith("/movies") ? "m" : "t"}${pageOf(u)}`, rating: 7 }],
  }));
  const c = createClient({ readToken: "RT", sessionId: "S", fetchFn: f });
  const { value, rounds } = await f.run(c.getRated(1));
  assert.deepEqual(value.map((i) => i.id), [...Array.from({ length: 15 }, (_, i) => `m${i + 1}`), "t1", "t2", "t3"]);
  assert.ok(value.every((i) => i.media_type === (i.id[0] === "m" ? "movie" : "tv")));
  assert.equal(f.calls.length, 18);
  assert.equal(rounds, 1 + Math.ceil(14 / 6));
  assert.ok(f.calls.every((u) => u.searchParams.get("sort_by") === "created_at.desc" && u.searchParams.get("session_id") === "S"));
});

test("getListComments: 20 Seiten in 5 Runden, spätere Seite gewinnt wie seriell", async () => {
  const f = heldFetch((u) => ({ total_pages: 20, comments: { [`movie:${pageOf(u)}`]: `c${pageOf(u)}`, same: `p${pageOf(u)}`, nul: null } }));
  const c = createClient({ readToken: "RT", accessToken: "AT", fetchFn: f });
  const { value, rounds } = await f.run(c.getListComments(9));
  assert.equal(rounds, 5);
  assert.equal(value.same, "p20");
  assert.equal(value["movie:7"], "c7");
  assert.equal("nul" in value, false);
  assert.deepEqual(Object.keys(value).slice(0, 3), ["movie:1", "same", "movie:2"]);
});

test("getListFull: Kopf von Seite 1, Einträge in Seitenreihenfolge, parallel", async () => {
  const f = heldFetch((u) => ({ name: `N${pageOf(u)}`, description: "D", public: true, total_pages: 8, results: [{ id: pageOf(u) }], comments: {} }));
  const c = createClient({ readToken: "RT", accessToken: "AT", fetchFn: f });
  const { value, rounds } = await f.run(c.getListFull("L"));
  assert.equal(value.name, "N1");
  assert.deepEqual(value.items.map((i) => i.id), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.equal(rounds, 3);
});

test("findListByName: erster Treffer in Seitenreihenfolge, hört danach auf", async () => {
  const f = heldFetch((u) => ({ total_pages: 30, results: [3, 5].includes(pageOf(u)) ? [{ id: `L${pageOf(u)}`, name: "Ziel" }] : [{ id: "x", name: "y" }] }));
  const c = createClient({ readToken: "RT", accessToken: "AT", fetchFn: f });
  const { value } = await f.run(c.findListByName("acc", "Ziel"));
  assert.equal(value, "L3");
  assert.ok(f.calls.length <= 1 + 2 * 6, `Anfragen: ${f.calls.length}`); // nicht alle 30 Seiten
});
