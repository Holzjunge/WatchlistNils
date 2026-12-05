import { test } from "node:test";
import assert from "node:assert/strict";
import { createSeenRemover, LIST_REMOVE_FAILED, COMMENT_RESTORE_FAILED } from "../js/seenRemoveCore.js";
import { reinsertAt, createKeyChain } from "../js/logic.js";
import { formatSeenComment } from "../js/stats.js";
import { TmdbError } from "../js/tmdb.js";
import { state } from "../js/state.js";
import { pooled, withDetailsList } from "../js/actions.js";

const tick = () => new Promise((r) => setTimeout(r, 0));
const k = (it) => `${it.media_type}:${it.media_id}`;

function makeClient() {
  const c = {
    calls: [], ratings: new Map(), list: new Map(), failDelete: new Set(), failRate: new Set(),
    gate: null, auth: false, listThrow: null, failUpdate: false,
    async deleteRating(t, id) {
      c.calls.push(`deleteRating ${t}:${id}`);
      if (c.gate) await c.gate;
      if (c.auth) throw new TmdbError("abgelaufen", 401);
      if (c.failDelete.has(`${t}:${id}`)) throw new TmdbError("Serverfehler", 500);
      c.ratings.delete(`${t}:${id}`);
    },
    async rate(t, id, v) {
      c.calls.push(`rate ${t}:${id} ${v}`);
      if (c.failRate.has(`${t}:${id}`)) throw new TmdbError("Serverfehler", 500);
      c.ratings.set(`${t}:${id}`, v);
    },
    async removeListItemsEach(listId, items) {
      c.calls.push(`removeList ${listId} ${items.map(k).join(",")}`);
      if (c.listThrow) { const e = c.listThrow(listId); if (e) throw e; }
      return items.map((it) => c.list.delete(k(it))); // nicht in der Liste = abgelehnt (422) → false
    },
    async addListItemsEach(listId, items) {
      c.calls.push(`addList ${listId} ${items.map(k).join(",")}`);
      return items.map((it) => (c.list.has(k(it)) ? false : (c.list.set(k(it), null), true)));
    },
    async updateListItemsEach(listId, items) {
      c.calls.push(`updateList ${listId} ${items.map(k).join(",")}`);
      return items.map((it) => {
        if (c.failUpdate || !c.list.has(k(it))) return false;
        c.list.set(k(it), it.comment);
        return true;
      });
    },
    async findOrCreateDetailsList() { c.calls.push("findOrCreate"); return 78; },
  };
  return c;
}

const dark = () => ({ id: 200, mediaType: "tv", key: "tv:200", title: "Dark", userRating: 7.5, seasons: 2, count: 4, from: "2026-11-01", to: "2026-11-20" });
const film = () => ({ id: 100, mediaType: "movie", key: "movie:100", title: "Film", userRating: 8, seasons: null, count: 1, from: null, to: null });
const show = () => ({ id: 300, mediaType: "tv", key: "tv:300", title: "Show", userRating: 6, seasons: null, count: 2, from: "2025-01-02", to: null });
const commentOf = (e) => formatSeenComment({ seasons: e.seasons, count: e.count, from: e.from, to: e.to });

function setup(seen) {
  const client = makeClient();
  state.client = client;
  state.settings = { ...state.settings, detailsListId: 77, accountObjectId: "obj", sessionId: "sess_1" };
  state.seen = seen;
  state.seenComments = {};
  state.seenCommentsFailed = false;
  for (const e of seen) {
    client.ratings.set(e.key, e.userRating);
    const c = commentOf(e);
    if (c) { state.seenComments[e.key] = c; client.list.set(e.key, c); }
  }
  const log = { render: 0, removed: 0, restored: [], toasts: [], errors: [], forgot: [] };
  const r = createSeenRemover({
    state, pooled, withDetailsList,
    forgetPending: (key) => log.forgot.push(key),
    handleError: (err, ctx) => log.errors.push([err.status, ctx]),
    toast: (msg) => log.toasts.push(msg),
    render: () => log.render++,
    removed: () => log.removed++,
    restored: (entries) => log.restored.push(entries),
  });
  return { client, log, ...r };
}

test("reinsertAt: Anker vorne/hinten, sonst Index", () => {
  const id = (x) => x;
  const order = ["a", "b", "c", "d", "e"];
  assert.deepEqual(reinsertAt(["a", "c", "e"], [{ index: 3, order, item: "d" }, { index: 1, order, item: "b" }], id), order);
  // b und d entfernt, nur d kommt zurück: hinter c
  assert.deepEqual(reinsertAt(["a", "c", "e"], [{ index: 3, order, item: "d" }], id), ["a", "c", "d", "e"]);
  // vorne neu hinzugefügter Titel verschiebt nichts
  assert.deepEqual(reinsertAt(["x", "a", "c"], [{ index: 1, order: ["a", "b", "c"], item: "b" }], id), ["x", "a", "b", "c"]);
  // erster Titel: vor dem späteren Nachbarn
  assert.deepEqual(reinsertAt(["x", "b"], [{ index: 0, order: ["a", "b"], item: "a" }], id), ["x", "a", "b"]);
  // kein Nachbar mehr da: Index
  assert.deepEqual(reinsertAt(["y"], [{ index: 5, order: ["q"], item: "x" }], id), ["y", "x"]);
  assert.deepEqual(reinsertAt([], [{ index: 2, item: "x" }], id), ["x"]);
});

test("createKeyChain: gleiche Titel nacheinander, andere parallel", async () => {
  const run = createKeyChain();
  const order = [];
  let release;
  const gate = new Promise((r) => { release = r; });
  const a = run(["x", "y"], async () => { order.push("a-start"); await gate; order.push("a-end"); });
  const b = run(["y"], async () => { order.push("b"); });
  const c = run(["z"], async () => { order.push("c"); });
  await c;
  assert.deepEqual(order, ["a-start", "c"]);
  release();
  await Promise.all([a, b]);
  assert.deepEqual(order, ["a-start", "c", "a-end", "b"]);
  const failing = run(["q"], async () => { throw new Error("x"); });
  await assert.rejects(failing);
  assert.equal(await run(["q"], async () => 5), 5); // Fehler davor blockiert nicht
});

test("Löschen + Rückgängig stellt Bewertung (halbe Sterne), Staffeln, Anzahl, Daten und Reihenfolge wieder her", async () => {
  const before = [show(), dark(), film()];
  const { client, log, removeSeen, restoreSeen } = setup(before.map((e) => ({ ...e })));
  const darkComment = state.seenComments["tv:200"];
  const p = removeSeen([dark(), film()]);
  assert.deepEqual(state.seen.map((s) => s.key), ["tv:300"], "sofort lokal entfernt");
  assert.equal(log.render, 1);
  assert.equal(p.snapshots.length, 2);
  const res = await p;
  assert.deepEqual(res.ok.map((e) => e.key), ["tv:200", "movie:100"]);
  assert.equal(res.failed.length, 0);
  assert.ok(!client.ratings.has("tv:200") && !client.ratings.has("movie:100"));
  assert.ok(!client.list.has("tv:200"));
  assert.equal(client.calls.filter((c) => c.startsWith("removeList")).length, 1, "ein Batch für die Liste");
  assert.deepEqual(log.forgot.sort(), ["movie:100", "tv:200"]);
  assert.ok(!("tv:200" in state.seenComments));
  assert.equal(log.removed, 1, "Hooks einmal pro Batch");
  assert.deepEqual(log.toasts, []);

  const back = await restoreSeen(res.snapshots);
  assert.equal(back.ok.length, 2);
  assert.equal(client.ratings.get("tv:200"), 7.5);
  assert.equal(client.ratings.get("movie:100"), 8);
  assert.equal(client.list.get("tv:200"), darkComment, "Kommentar mit s/n/a/b zurück");
  assert.deepEqual(JSON.parse(darkComment), { s: 2, n: 4, a: "2026-11-01", b: "2026-11-20" });
  assert.ok(!client.list.has("movie:100"), "Film ohne Kommentar bekommt keinen Listeneintrag");
  assert.deepEqual(state.seen, before, "gleiche Einträge an gleicher Stelle");
  assert.equal(state.seenComments["tv:200"], darkComment);
  assert.equal(log.restored.length, 1);
  assert.equal(log.restored[0].length, 2);
});

test("Teilfehler: nur Fehlgeschlagene kommen zurück, Rückgängig nur für Gelöschte", async () => {
  const before = [show(), dark(), film()];
  const { client, log, removeSeen, restoreSeen } = setup(before.map((e) => ({ ...e })));
  client.failDelete.add("tv:200");
  const p = removeSeen([show(), dark(), film()]);
  assert.equal(state.seen.length, 0);
  const res = await p;
  assert.deepEqual(res.failed.map((e) => e.key), ["tv:200"]);
  assert.deepEqual(res.ok.map((e) => e.key), ["tv:300", "movie:100"]);
  assert.equal(res.error.status, 500);
  assert.equal(res.aborted, false);
  assert.deepEqual(state.seen.map((s) => s.key), ["tv:200"]);
  assert.equal(state.seenComments["tv:200"], commentOf(dark()), "Kommentar des nicht gelöschten bleibt");
  assert.ok(!client.calls.some((c) => c.startsWith("removeList") && c.includes("tv:200")));
  assert.deepEqual(log.errors, [], "kein 401");
  assert.equal(log.removed, 1);

  client.calls.length = 0;
  await restoreSeen(p.snapshots); // alle drei gemerkt, aber tv:200 steht noch in Gesehen
  assert.deepEqual(client.calls.filter((c) => c.startsWith("rate")).sort(), ["rate movie:100 8", "rate tv:300 6"]);
  assert.deepEqual(state.seen, before);
});

test("Liste: 422 (nicht enthalten) und 404 (Liste weg) sind in Ordnung", async () => {
  const { client, log, removeSeen } = setup([film(), dark()]);
  client.listThrow = (listId) => {
    if (listId === 77) return new TmdbError("Liste fehlt", 404);
    client.list.clear(); // neu angelegte Liste ist leer: alles wird abgelehnt
    return null;
  };
  const res = await removeSeen([film(), dark()]);
  assert.equal(res.ok.length, 2);
  assert.ok(client.calls.includes("findOrCreate"), "Liste neu gesucht");
  assert.ok(client.calls.some((c) => c.startsWith("removeList 78")));
  assert.deepEqual(log.toasts, [], "in der neuen Liste abgelehnt (auch Dark mit Kommentar) ist kein Fehler");
  assert.deepEqual(state.seenComments, {});
});

test("Liste: Eintrag mit Kommentar nicht gelöscht → Hinweis, Kommentar lokal behalten", async () => {
  const { client, log, removeSeen } = setup([dark()]);
  client.list.delete("tv:200"); // Server lehnt ab
  const res = await removeSeen([dark()]);
  assert.equal(res.ok.length, 1);
  assert.deepEqual(log.toasts, [LIST_REMOVE_FAILED]);
  assert.ok("tv:200" in state.seenComments);
});

test("Rückgängig während das Löschen läuft wartet und stellt danach wieder her", async () => {
  const { client, removeSeen, restoreSeen } = setup([dark()]);
  let release;
  client.gate = new Promise((r) => { release = r; });
  const p = removeSeen([dark()]);
  const r = restoreSeen(p.snapshots);
  await tick();
  assert.ok(!client.calls.some((c) => c.startsWith("rate")), "noch nicht wiederhergestellt");
  release();
  const [res, back] = await Promise.all([p, r]);
  assert.equal(res.ok.length, 1);
  assert.equal(back.ok.length, 1);
  assert.deepEqual(client.calls, ["deleteRating tv:200", "removeList 77 tv:200", "rate tv:200 7.5", "addList 77 tv:200", "updateList 77 tv:200"]);
  assert.equal(client.ratings.get("tv:200"), 7.5);
  assert.equal(client.list.get("tv:200"), commentOf(dark()));
  assert.deepEqual(state.seen, [dark()]);
});

test("401 beim Löschen bricht ab und meldet einmal", async () => {
  const { client, log, removeSeen } = setup([dark(), film(), show()]);
  client.auth = true;
  const res = await removeSeen([dark(), film(), show()]);
  assert.equal(res.aborted, true);
  assert.equal(res.ok.length, 0);
  assert.deepEqual(log.errors, [[401, "Aus Gesehen entfernen"]]);
  assert.ok(!client.calls.some((c) => c.startsWith("removeList")));
  assert.deepEqual(state.seen.map((s) => s.key), ["tv:200", "movie:100", "tv:300"]);
});

test("Kommentar nicht wiederherstellbar → nur Bewertung lokal, Hinweis", async () => {
  const { client, log, removeSeen, restoreSeen } = setup([dark()]);
  const res = await removeSeen([dark()]);
  client.failUpdate = true;
  const back = await restoreSeen(res.snapshots);
  assert.equal(back.commentFailed.length, 1);
  assert.deepEqual(log.toasts, [COMMENT_RESTORE_FAILED]);
  assert.deepEqual(state.seen, [{ ...dark(), seasons: null, count: 1, from: null, to: null }]);
});

test("Rückgängig: fehlgeschlagene Bewertung bleibt weg; Fortschritt wird gemeldet", async () => {
  const { client, removeSeen, restoreSeen } = setup([dark(), film()]);
  const progress = [];
  const res = await removeSeen([dark(), film()], { onProgress: (d, t) => progress.push(`${d}/${t}`) });
  assert.deepEqual(progress, ["1/2", "2/2"]);
  client.failRate.add("movie:100");
  const back = await restoreSeen(res.snapshots);
  assert.deepEqual(back.failed.map((e) => e.key), ["movie:100"]);
  assert.equal(back.error.status, 500);
  assert.deepEqual(state.seen.map((s) => s.key), ["tv:200"]);
});

test("Kommentare nicht geladen: Rückgängig fasst die Liste nicht an", async () => {
  const { client, removeSeen, restoreSeen } = setup([film()]);
  state.seenCommentsFailed = true;
  const res = await removeSeen([film()]);
  assert.ok(client.calls.some((c) => c.startsWith("removeList")), "Löschen versucht es trotzdem");
  client.calls.length = 0;
  await restoreSeen(res.snapshots);
  assert.deepEqual(client.calls, ["rate movie:100 8"]);
});

test("optimistic:false (Dialog): erst nach Erfolg lokal entfernt, Fehler lässt alles stehen", async () => {
  const { client, log, removeSeen } = setup([dark(), film()]);
  const p = removeSeen([film()], { optimistic: false });
  assert.equal(state.seen.length, 2);
  assert.equal(log.render, 0);
  await p;
  assert.deepEqual(state.seen.map((s) => s.key), ["tv:200"]);
  client.failDelete.add("tv:200");
  const res = await removeSeen([dark()], { optimistic: false });
  assert.equal(res.failed.length, 1);
  assert.deepEqual(state.seen.map((s) => s.key), ["tv:200"]);
});

test("Rückgängig in beliebiger Reihenfolge nach zwei einzelnen Löschungen: alte Reihenfolge", async () => {
  for (const undoOrder of [[0, 1], [1, 0]]) {
    const before = [film(), dark(), show()];
    const { removeSeen, restoreSeen } = setup(before.map((e) => ({ ...e })));
    const r1 = await removeSeen([film()]);
    const r2 = await removeSeen([dark()]);
    const rs = [r1, r2];
    for (const i of undoOrder) await restoreSeen(rs[i].snapshots);
    assert.deepEqual(state.seen.map((s) => s.key), before.map((e) => e.key), `Rückgängig ${undoOrder}`);
  }
});

test("Teilfehler + später Rückgängig: Reihenfolge bleibt exakt", async () => {
  const before = [show(), dark(), film()];
  const { client, removeSeen, restoreSeen } = setup(before.map((e) => ({ ...e })));
  client.failDelete.add("tv:300");
  const res = await removeSeen([show(), dark()]);
  assert.deepEqual(state.seen.map((s) => s.key), ["tv:300", "movie:100"]);
  await restoreSeen(res.snapshots);
  assert.deepEqual(state.seen.map((s) => s.key), ["tv:300", "tv:200", "movie:100"]);
});

test("401 mitten im Rückgängig: gesetzte Bewertung ohne Kommentar → commentFailed, lokal nur Bewertung", async () => {
  const { client, log, removeSeen, restoreSeen } = setup([dark(), film()]);
  const res = await removeSeen([dark(), film()]);
  let n = 0;
  const rate = client.rate;
  client.rate = async (t, id, v) => { if (n++ === 1) throw new TmdbError("abgelaufen", 401); return rate(t, id, v); };
  const back = await restoreSeen(res.snapshots);
  assert.equal(back.aborted, true);
  assert.deepEqual(log.errors, [[401, "Wiederherstellen"]]);
  assert.ok(!client.calls.some((c) => c.startsWith("addList") || c.startsWith("updateList")));
  assert.deepEqual(back.commentFailed.map((e) => e.key), ["tv:200"]);
  assert.deepEqual(state.seen, [{ ...dark(), seasons: null, count: 1, from: null, to: null }]);
});

test("Rückgängig nach Abmelden oder Kontowechsel: keine Bewertung, keine Liste", async () => {
  for (const after of [null, "sess_other"]) {
    const { client, log, removeSeen, restoreSeen } = setup([dark(), film()]);
    const p = removeSeen([dark()]);
    assert.equal(p.snapshots[0].sid, "sess_1", "Session im Snapshot");
    const res = await p;
    state.settings = { ...state.settings, sessionId: after, detailsListId: null };
    client.calls.length = 0;
    const back = await restoreSeen(res.snapshots);
    assert.equal(back.aborted, true);
    assert.deepEqual(back.ok, []);
    assert.deepEqual(client.calls, [], `keine Anfrage (${after})`);
    assert.ok(!client.ratings.has("tv:200"));
    assert.deepEqual(log.restored, []);
    assert.deepEqual(state.seen.map((s) => s.key), ["movie:100"]);
  }
});

test("Rückgängig während des Löschens, dann abgemeldet: nichts schreiben", async () => {
  const { client, removeSeen, restoreSeen } = setup([dark()]);
  const p = removeSeen([dark()]);
  const r = restoreSeen(p.snapshots);
  state.settings = { ...state.settings, sessionId: null };
  await p;
  const n = client.calls.length;
  const back = await r;
  assert.equal(back.aborted, true);
  assert.equal(client.calls.length, n, "nach dem Löschen keine Anfrage mehr");
});

test("Abmelden direkt nach dem Löschen-Klick: keine Bewertung gelöscht, keine Liste, keine Hooks", async () => {
  const { client, log, removeSeen } = setup([dark(), film()]);
  const p = removeSeen([dark(), film()]);
  state.settings = { ...state.settings, sessionId: null };
  const res = await p;
  assert.equal(res.aborted, true);
  assert.deepEqual(client.calls, []);
  assert.equal(log.removed, 0);
  assert.deepEqual(log.toasts, []);
});
