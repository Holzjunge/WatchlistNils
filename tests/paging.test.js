import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchAllPages } from "../js/paging.js";

/** fetchPage-Attrappe: Anfragen bleiben offen, bis flush() sie (in beliebiger Reihenfolge) beantwortet. */
function controlled(totalPages, { failPage } = {}) {
  const open = [];
  const started = [];
  let inflight = 0;
  let maxInflight = 0;
  const fetchPage = (page) => new Promise((resolve, reject) => {
    started.push(page);
    inflight++;
    maxInflight = Math.max(maxInflight, inflight);
    open.push({ page, done: () => {
      inflight--;
      if (page === failPage) reject(new Error(`Seite ${page}`));
      else resolve({ page, total_pages: totalPages, results: [page] });
    } });
  });
  const tick = () => new Promise((r) => setImmediate(r));
  async function flush(order = "reverse") {
    let rounds = 0;
    await tick();
    while (open.length) {
      rounds++;
      const batch = open.splice(0);
      if (order === "reverse") batch.reverse();
      batch.forEach((o) => o.done());
      await tick(); await tick();
    }
    return rounds;
  }
  return { fetchPage, flush, started, get maxInflight() { return maxInflight; } };
}

test("fetchAllPages: Seite 1, dann der Rest parallel (höchstens 6 gleichzeitig), Ergebnis in Seitenreihenfolge", async () => {
  const c = controlled(20);
  const p = fetchAllPages(c.fetchPage);
  const rounds = await c.flush();
  const pages = await p;
  assert.deepEqual(pages.map((d) => d.page), Array.from({ length: 20 }, (_, i) => i + 1));
  assert.equal(c.started.length, 20);
  assert.equal(c.maxInflight, 6);
  assert.equal(rounds, 1 + Math.ceil(19 / 6)); // 5 statt 20 Runden
});

test("fetchAllPages: eine Seite → eine Anfrage; total_pages fehlt → 1", async () => {
  const calls = [];
  const pages = await fetchAllPages(async (page) => { calls.push(page); return { results: [] }; });
  assert.deepEqual(calls, [1]);
  assert.equal(pages.length, 1);
});

test("fetchAllPages: eigene Obergrenze für gleichzeitige Anfragen", async () => {
  const c = controlled(10);
  const p = fetchAllPages(c.fetchPage, { concurrency: 2 });
  await c.flush();
  assert.equal((await p).length, 10);
  assert.equal(c.maxInflight, 2);
});

test("fetchAllPages: Fehler einer Seite → Ablehnung, danach keine neuen Seiten", async () => {
  const c = controlled(30, { failPage: 2 });
  const p = fetchAllPages(c.fetchPage);
  p.catch(() => {});
  await c.flush("forward");
  await assert.rejects(p, /Seite 2/);
  assert.ok(c.started.length < 30, `gestartet: ${c.started.length}`);
});

test("fetchAllPages: stop() beendet früh; alle früheren Seiten sind vollständig", async () => {
  const c = controlled(30);
  const p = fetchAllPages(c.fetchPage, { stop: (d) => d.page === 4 });
  await c.flush();
  const pages = await p;
  assert.deepEqual(pages.slice(0, 4).map((d) => d.page), [1, 2, 3, 4]);
  assert.ok(c.started.length <= 1 + 2 * 6, `gestartet: ${c.started.length}`); // höchstens ein Schub zu viel
  assert.ok(pages.every((d, i) => d.page === i + 1));
});

test("fetchAllPages: stop() schon auf Seite 1 → keine weiteren Anfragen", async () => {
  const calls = [];
  const pages = await fetchAllPages(async (page) => { calls.push(page); return { total_pages: 9 }; }, { stop: () => true });
  assert.deepEqual(calls, [1]);
  assert.equal(pages.length, 1);
});
