import { test } from "node:test";
import assert from "node:assert/strict";
import { installFakeDom } from "./helpers/fakeDom.js";
import { TmdbError } from "../js/tmdb.js";
import { state, hooks } from "../js/state.js";
import { removeFromWatchlist, restoreWatchlist } from "../js/actions.js";
import { toast, closeActionToasts } from "../js/ui.js";

const { byId } = installFakeDom(["list-view", "toasts"]);
byId.get("list-view").hidden = true;

const tick = () => new Promise((r) => setTimeout(r, 0));
const item = (id) => ({ id, mediaType: "movie", title: `T${id}`, providers: { flatrate: [], free: [] } });

function setup(ids) {
  const calls = [];
  const fail = new Set();
  const client = {
    gate: null, auth: false,
    async setWatchlist(acc, type, id, add) {
      calls.push(`${add ? "add" : "rm"} ${id}`);
      if (client.gate) await client.gate;
      if (client.auth) throw new TmdbError("abgelaufen", 401);
      if (fail.has(id)) throw new TmdbError("Serverfehler", 500);
    },
  };
  state.client = client;
  state.settings = { ...state.settings, accountId: 1, sessionId: "sess_1" };
  state.items = ids.map(item);
  const log = { changed: 0, renders: 0, loaded: [] };
  hooks.watchlistChanged = () => log.changed++;
  hooks.renderList = () => log.renders++;
  hooks.loadDetails = (items) => log.loaded.push(items);
  return { client, calls, fail, log };
}
const ids = () => state.items.map((x) => x.id);

test("toast: ohne Optionen wie bisher, mit Aktion ein Button, einmal auslösbar", () => {
  const box = byId.get("toasts");
  box.children = [];
  const plain = toast("Hallo");
  assert.equal(box.children.length, 1);
  assert.equal(plain.el.textContent, "Hallo");
  assert.equal(plain.el.className, "toast info");
  assert.equal(plain.el.children.length, 0);
  plain.close();
  assert.equal(box.children.length, 0);

  let clicks = 0;
  const t = toast("„Dark“ entfernt", "info", { action: { label: "Rückgängig", onClick: () => clicks++ }, ms: 5000 });
  const [text, btn] = t.el.children;
  assert.equal(text.textContent, "„Dark“ entfernt");
  assert.equal(btn.tagName, "BUTTON");
  assert.equal(btn.textContent, "Rückgängig");
  assert.equal(btn.getAttribute("type"), "button");
  btn.click();
  btn.click();
  assert.equal(clicks, 1);
  assert.equal(box.children.length, 0, "geschlossen");
  t.close(); // doppelt schließen schadet nicht
});

test("Watchlist: entfernen und Rückgängig an die alten Stellen, Hooks einmal", async () => {
  const { calls, log } = setup([1, 2, 3, 4, 5]);
  const p = removeFromWatchlist([item(4), item(2)]);
  assert.deepEqual(ids(), [1, 3, 5], "sofort lokal");
  assert.deepEqual(p.snapshot.positions.map((x) => x.index), [1, 3]);
  const res = await p;
  assert.deepEqual(res.ok.map((x) => x.id), [2, 4]);
  assert.deepEqual(res.positions.map((x) => x.index), [1, 3]);
  assert.equal(log.changed, 1);
  assert.deepEqual(calls.sort(), ["rm 2", "rm 4"]);
  const back = await restoreWatchlist(res.items, res.positions);
  assert.equal(back.ok.length, 2);
  assert.deepEqual(ids(), [1, 2, 3, 4, 5]);
  assert.equal(log.changed, 2, "ein watchlistChanged für das Rückgängig");
  assert.equal(log.loaded.length, 1);
  assert.deepEqual(log.loaded[0].map((x) => [x.id, x.providers]), [[2, null], [4, null]]);
});

test("Watchlist: Teilfehler kommt an alte Stelle zurück, Rückgängig nur für Entfernte", async () => {
  const { fail, calls } = setup([1, 2, 3, 4, 5]);
  fail.add(4);
  const p = removeFromWatchlist([item(2), item(4)]);
  const res = await p;
  assert.deepEqual(res.failed.map((x) => x.id), [4]);
  assert.equal(res.error.status, 500);
  assert.deepEqual(ids(), [1, 3, 4, 5], "4 wieder an seiner Stelle");
  calls.length = 0;
  await restoreWatchlist(p.snapshot.items, p.snapshot.positions); // auch 4 übergeben: steht schon auf der Liste
  assert.deepEqual(calls, ["add 2"]);
  assert.deepEqual(ids(), [1, 2, 3, 4, 5]);
});

test("Watchlist: Rückgängig während des Entfernens wartet", async () => {
  const { client, calls } = setup([1, 2, 3]);
  let release;
  client.gate = new Promise((r) => { release = r; });
  const p = removeFromWatchlist([item(2)]);
  const r = restoreWatchlist(p.snapshot.items, p.snapshot.positions);
  await tick();
  assert.deepEqual(calls, ["rm 2"]);
  release();
  await Promise.all([p, r]);
  assert.deepEqual(calls, ["rm 2", "add 2"]);
  assert.deepEqual(ids(), [1, 2, 3]);
});

test("Watchlist: 401 bricht ab, Titel kommen zurück", async () => {
  const { client } = setup([1, 2, 3]);
  client.auth = true;
  const shown = [];
  hooks.showSetup = (msg) => shown.push(msg);
  const res = await removeFromWatchlist([item(1), item(3)]);
  assert.equal(res.aborted, true);
  assert.equal(shown.length, 1);
  assert.deepEqual(ids(), [1, 2, 3]);
});

test("Watchlist: zwei einzelne Entfernungen, Rückgängig in beliebiger Reihenfolge", async () => {
  for (const undoOrder of [[0, 1], [1, 0]]) {
    setup([1, 2, 3]);
    const a = await removeFromWatchlist([item(1)]);
    const b = await removeFromWatchlist([item(2)]);
    const rs = [a, b];
    for (const i of undoOrder) await restoreWatchlist(rs[i].items, rs[i].positions);
    assert.deepEqual(ids(), [1, 2, 3], `Rückgängig ${undoOrder}`);
  }
});

test("Watchlist: neu hinzugefügter Titel verschiebt das Rückgängig nicht", async () => {
  setup([1, 2, 3]);
  const r = await removeFromWatchlist([item(2)]);
  state.items.unshift(item(9));
  await restoreWatchlist(r.items, r.positions);
  assert.deepEqual(ids(), [9, 1, 2, 3]);
});

test("Watchlist: Rückgängig nach Abmelden oder Kontowechsel schreibt nichts", async () => {
  for (const after of [null, "sess_other"]) {
    const { calls } = setup([1, 2, 3]);
    const p = removeFromWatchlist([item(2)]);
    assert.equal(p.snapshot.positions[0].sid, "sess_1", "Session im Snapshot");
    const res = await p;
    state.settings = { ...state.settings, sessionId: after };
    calls.length = 0;
    const back = await restoreWatchlist(res.items, res.positions);
    assert.equal(back.aborted, true);
    assert.deepEqual(back.ok, []);
    assert.deepEqual(calls, [], `keine Anfrage (${after})`);
    assert.deepEqual(ids(), [1, 3]);
  }
});

test("Watchlist: Rückgängig während des Entfernens, dann abgemeldet: nichts schreiben", async () => {
  const { client, calls } = setup([1, 2, 3]);
  let release;
  client.gate = new Promise((r) => { release = r; });
  const p = removeFromWatchlist([item(2)]);
  const r = restoreWatchlist(p.snapshot.items, p.snapshot.positions);
  await tick();
  assert.deepEqual(calls, ["rm 2"], "Entfernen läuft");
  state.settings = { ...state.settings, sessionId: null }; // Abmelden mitten im Entfernen
  release();
  const [res, back] = await Promise.all([p, r]);
  assert.equal(res.aborted, true, "Entfernen meldet nichts mehr");
  assert.equal(back.aborted, true);
  assert.deepEqual(calls, ["rm 2"], "kein add");
});

test("Watchlist: Abmelden mitten im Pool stoppt die übrigen Anfragen", async () => {
  const { client, calls, log } = setup([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  let release;
  client.gate = new Promise((r) => { release = r; });
  const p = removeFromWatchlist([1, 2, 3, 4, 5, 6, 7, 8, 9].map(item));
  await tick();
  assert.equal(calls.length, 6, "Pool: 6 gleichzeitig");
  state.settings = { ...state.settings, sessionId: null };
  const changed = log.changed;
  release();
  const res = await p;
  assert.equal(res.aborted, true);
  assert.equal(calls.length, 6, "die übrigen 3 werden nicht mehr gesendet");
  assert.equal(log.changed, changed, "kein watchlistChanged nach dem Abmelden");
});

test("closeActionToasts schließt nur Hinweise mit Button; Fokus geht an returnFocus", () => {
  const box = byId.get("toasts");
  box.children = [];
  const plain = toast("Info");
  let clicks = 0;
  const target = { focused: false, focus() { this.focused = true; } };
  const t = toast("„Dark“ entfernt", "info", { action: { label: "Rückgängig", onClick: () => clicks++ }, returnFocus: () => target });
  const btn = t.el.children[1];
  t.el.contains = (n) => n === btn;
  document.activeElement = btn;
  closeActionToasts();
  assert.equal(clicks, 0, "Aktion nicht ausgelöst");
  assert.deepEqual(box.children, [plain.el]);
  assert.equal(target.focused, true);
  document.activeElement = null;
  plain.close();
});
