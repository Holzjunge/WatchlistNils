import { test } from "node:test";
import assert from "node:assert/strict";
import { createSeenSaver, DETAILS_FAILED } from "../js/seenSave.js";
import { TmdbError } from "../js/tmdb.js";

const keyOf = (it) => `${it.mediaType}:${it.id}`;

/** Fake-Client und Fake-App: protokolliert alle Aufrufe in log. */
function setup({ seen = [], comments = {}, commentsFailed = false, watch = [] } = {}) {
  const log = [];
  const fail = { rate: null, list: null, watch: null };
  const client = {
    async rate(t, id, v) { log.push(`rate ${t}:${id} ${v}`); if (fail.rate) throw fail.rate; },
    async setListItem(list, t, id, c) { log.push(`set ${list} ${t}:${id} ${c}`); if (fail.list) throw fail.list; },
    async removeListItem(list, t, id) { log.push(`remove ${list} ${t}:${id}`); if (fail.list) throw fail.list; },
    async setWatchlist(acc, t, id, on) { log.push(`watch ${t}:${id} ${on}`); if (fail.watch) throw fail.watch; },
  };
  const state = { client, seen, seenComments: { ...comments }, seenCommentsFailed: commentsFailed, settings: { accountId: 42 } };
  const deps = {
    state, keyOf,
    onList: (it) => watch.includes(keyOf(it)),
    forgetPending: (k) => log.push(`forget ${k}`),
    withDetailsList: (fn) => fn(77),
    handleError: (err, ctx) => log.push(`error ${ctx} ${err.status}`),
    toast: (msg, kind) => log.push(`toast ${kind} ${msg}`),
    dropFromWatchlistLocal: (it) => log.push(`drop ${keyOf(it)}`),
    updated: (e) => log.push(`updated ${e.key}`),
  };
  return { state, log, fail, ...createSeenSaver(deps) };
}

const six = (extra = {}) => ({ id: 1, mediaType: "movie", key: "movie:1", title: "Dune", userRating: 6, seasons: null, count: 1, from: "2024-03-01", to: null, confirmed: false, ...extra });
const show = (extra = {}) => ({ id: 2, mediaType: "tv", key: "tv:2", title: "Dark", userRating: 6, seasons: 2, count: 2, from: null, to: null, confirmed: false, ...extra });

test("Bewertung geändert: rate, Kommentar mit n und r, Eintrag ersetzt", async () => {
  const s = setup({ seen: [six(), show()] });
  const res = await s.saveSeenEntry(six(), { rating: 9, count: 3, confirm: true });
  assert.equal(res.ok, true);
  assert.equal(res.detailsSaved, true);
  assert.deepEqual(s.log, ["rate movie:1 9", "forget movie:1", 'set 77 movie:1 {"n":3,"a":"2024-03-01","r":1}', "updated movie:1"]);
  assert.deepEqual(s.state.seen[0], six({ userRating: 9, count: 3, confirmed: true }));
  assert.equal(s.state.seen.length, 2);
  assert.equal(s.state.seenComments["movie:1"], '{"n":3,"a":"2024-03-01","r":1}');
});

test("6 bestätigt: kein rate, nur Kommentar mit r:1", async () => {
  const s = setup({ seen: [show()] });
  const res = await s.saveSeenEntry(show(), { rating: 6, count: 2, confirm: true });
  assert.equal(res.ok, true);
  assert.deepEqual(s.log, ["forget tv:2", 'set 77 tv:2 {"s":2,"n":2,"r":1}', "updated tv:2"]);
  assert.equal(s.state.seen[0].confirmed, true);
  assert.equal(s.state.seen[0].seasons, 2, "Staffeln bleiben");
});

test("Anzahl geändert (Dialog ohne confirm): rate, Kommentar ohne r; eine Bestätigung bleibt erhalten", async () => {
  const s = setup({ seen: [six()] });
  await s.saveSeenEntry(six(), { rating: 6, count: 4 });
  assert.deepEqual(s.log.slice(0, 3), ["rate movie:1 6", "forget movie:1", 'set 77 movie:1 {"n":4,"a":"2024-03-01"}']);
  assert.equal(s.state.seen[0].confirmed, false);

  const t = setup({ seen: [six({ confirmed: true })] });
  await t.saveSeenEntry(six(), { rating: 6, count: 2, from: null });
  assert.deepEqual(t.log.slice(0, 3), ["rate movie:1 6", "forget movie:1", 'set 77 movie:1 {"n":2,"r":1}']);
  assert.equal(t.state.seen[0].confirmed, true);
});

test("Kommentar wird leer: Listeneintrag entfernen", async () => {
  const s = setup({ seen: [six({ from: null, count: 3 })], comments: { "movie:1": '{"n":3}' } });
  await s.saveSeenEntry(six(), { rating: 8, count: 1 });
  assert.deepEqual(s.log, ["rate movie:1 8", "forget movie:1", "remove 77 movie:1", "updated movie:1"]);
  assert.equal("movie:1" in s.state.seenComments, false);
});

test("Fehler beim Kommentar: Bewertung bleibt, alte Details lokal, Hinweis", async () => {
  const s = setup({ seen: [six({ count: 2 })] });
  s.fail.list = new TmdbError("Serverfehler", 500);
  const res = await s.saveSeenEntry(six(), { rating: 8, count: 5, confirm: true });
  assert.equal(res.ok, true);
  assert.equal(res.detailsSaved, false);
  assert.ok(s.log.includes(`toast error ${DETAILS_FAILED}`));
  assert.deepEqual(s.state.seen[0], six({ userRating: 8, count: 2, confirmed: false }));
});

test("6 bestätigen scheitert: nichts gespeichert, Meldung, Zustand unverändert", async () => {
  const before = six();
  const s = setup({ seen: [before] });
  s.fail.list = new TmdbError("Serverfehler", 500);
  const res = await s.saveSeenEntry(six(), { rating: 6, count: 1, confirm: true });
  assert.deepEqual(res, { ok: false, aborted: false });
  assert.ok(s.log.includes("error Bewertung bestätigen 500"));
  assert.ok(!s.log.some((l) => l.startsWith("rate") || l.startsWith("updated")));
  assert.equal(s.state.seen[0], before);
});

test("401 beim Kommentar: abgebrochen, keine Aktualisierung", async () => {
  const s = setup({ seen: [six()] });
  s.fail.list = new TmdbError("abgelaufen", 401);
  const res = await s.saveSeenEntry(six(), { rating: 9, confirm: true });
  assert.deepEqual(res, { ok: false, aborted: true });
  assert.ok(s.log.includes("error Gesehen speichern 401"));
  assert.ok(!s.log.some((l) => l.startsWith("updated")));
});

test("rate scheitert: kein Kommentar, Fehler gemeldet", async () => {
  const s = setup({ seen: [six()] });
  s.fail.rate = new TmdbError("Serverfehler", 500);
  const res = await s.saveSeenEntry(six(), { rating: 9, count: 3, confirm: true });
  assert.deepEqual(res, { ok: false, aborted: false });
  assert.deepEqual(s.log, ["rate movie:1 9", "error Bewertung speichern 500"]);
});

test("seenCommentsFailed: keine Kommentare schreiben", async () => {
  const s = setup({ seen: [six({ count: 2 })], commentsFailed: true });
  const res = await s.saveSeenEntry(six(), { rating: 7, count: 4, confirm: true });
  assert.equal(res.ok, true);
  assert.equal(res.detailsSaved, false);
  assert.deepEqual(s.log, ["rate movie:1 7", "forget movie:1", "updated movie:1"]);
  assert.deepEqual(s.state.seen[0], six({ userRating: 7, count: 2 }));

  const t = setup({ seen: [six()], commentsFailed: true });
  const r2 = await t.saveSeenEntry(six(), { rating: 6, confirm: true });
  assert.deepEqual(r2, { ok: false, aborted: false }); // Bestätigung ließe sich nicht speichern
  assert.ok(!t.log.some((l) => l.startsWith("rate") || l.startsWith("set") || l.startsWith("updated")), t.log.join(" | "));
  assert.equal(t.state.seen[0].confirmed, false);
});

test("Neuer Titel (Dialog) auf der Watchlist: vorn eingefügt, von der Liste genommen, beforeUpdate vor updated", async () => {
  const s = setup({ seen: [six()], watch: ["movie:9"] });
  const item = { id: 9, mediaType: "movie", title: "Neu", year: 2024, poster: null, rating: 7.1, overview: "" };
  const res = await s.saveSeenEntry(item, { prev: null, rating: 8, count: 1, seasons: null, from: "2026-12-01", to: null,
    beforeUpdate: () => s.log.push("before") });
  assert.equal(res.ok, true);
  assert.equal(res.prev, null);
  assert.deepEqual(s.log, ["rate movie:9 8", "forget movie:9", 'set 77 movie:9 {"a":"2026-12-01"}', "watch movie:9 false", "drop movie:9", "before", "updated movie:9"]);
  assert.equal(s.state.seen[0].key, "movie:9");
  assert.equal(s.state.seen[0].confirmed, false);
  assert.equal(s.state.seen.length, 2);
});

test("confirmed:false nimmt die Bestätigung zurück (Rückgängig): rate mit alter Zahl, Kommentar ohne r", async () => {
  const s = setup({ seen: [six({ userRating: 9, count: 3, confirmed: true })], comments: { "movie:1": '{"n":3,"a":"2024-03-01","r":1}' } });
  const res = await s.saveSeenEntry(six(), { rating: 6, count: 1, confirmed: false });
  assert.equal(res.ok, true);
  assert.deepEqual(s.log, ["rate movie:1 6", "forget movie:1", 'set 77 movie:1 {"a":"2024-03-01"}', "updated movie:1"]);
  assert.deepEqual(s.state.seen[0], six());
  assert.equal(s.state.seenComments["movie:1"], '{"a":"2024-03-01"}');
});

test("confirmed:false bei gleicher Zahl: kein rate, Kommentar ohne r (leer: Listeneintrag weg)", async () => {
  const s = setup({ seen: [six({ confirmed: true })] });
  await s.saveSeenEntry(six(), { rating: 6, count: 1, confirmed: false });
  assert.deepEqual(s.log, ["forget movie:1", 'set 77 movie:1 {"a":"2024-03-01"}', "updated movie:1"]);
  assert.equal(s.state.seen[0].confirmed, false);

  const t = setup({ seen: [six({ from: null, confirmed: true })], comments: { "movie:1": '{"r":1}' } });
  await t.saveSeenEntry(six(), { rating: 6, count: 1, confirmed: false });
  assert.deepEqual(t.log, ["forget movie:1", "remove 77 movie:1", "updated movie:1"]);
  assert.equal("movie:1" in t.state.seenComments, false);
  assert.equal(t.state.seen[0].confirmed, false);
});

test("confirmed:false scheitert beim Kommentar (gleiche Zahl): nichts geändert, Meldung „Rückgängig“", async () => {
  const before = six({ confirmed: true });
  const s = setup({ seen: [before] });
  s.fail.list = new TmdbError("Serverfehler", 500);
  const res = await s.saveSeenEntry(six(), { rating: 6, count: 1, confirmed: false });
  assert.deepEqual(res, { ok: false, aborted: false });
  assert.ok(s.log.includes("error Rückgängig 500"));
  assert.equal(s.state.seen[0], before);
});

test("confirmed:true setzt r auch ohne confirm; ohne Angabe bleibt eine Bestätigung", async () => {
  const s = setup({ seen: [six()] });
  await s.saveSeenEntry(six(), { rating: 7, confirmed: true });
  assert.deepEqual(s.log.slice(0, 3), ["rate movie:1 7", "forget movie:1", 'set 77 movie:1 {"a":"2024-03-01","r":1}']);
  assert.equal(s.state.seen[0].confirmed, true);
});

test("Gerade geschaut (date, detailsOnly): Film setzt „von“, Serie „bis“; Bewertung wird nicht neu gesendet", async () => {
  const s = setup({ seen: [six({ userRating: 9, count: 2 }), show({ userRating: 8, from: "2015-01-10", to: "2015-03-01" })] });
  const m = await s.saveSeenEntry(six({ userRating: 9, count: 2 }), { rating: 9, count: 3, date: "2026-12-13", detailsOnly: true });
  assert.equal(m.ok, true);
  assert.deepEqual(s.log.slice(0, 2), ["forget movie:1", 'set 77 movie:1 {"n":3,"a":"2026-12-13"}']);
  assert.equal(s.state.seen[0].from, "2026-12-13");
  const t = await s.saveSeenEntry(s.state.seen[1], { rating: 8, count: 3, date: "2026-12-13", detailsOnly: true });
  assert.equal(t.ok, true);
  assert.equal(s.state.seen[1].from, "2015-01-10", "Serie: Anfang bleibt");
  assert.equal(s.state.seen[1].to, "2026-12-13");
  assert.ok(!s.log.some((l) => l.startsWith("rate")), s.log.join(" | "));
  // Rückgängig: alte Werte zurück
  await s.saveSeenEntry(s.state.seen[0], { rating: 9, count: 2, from: "2024-03-01", to: null, detailsOnly: true });
  assert.equal(s.state.seen[0].count, 2);
  assert.equal(s.state.seen[0].from, "2024-03-01");
});

test("Gerade geschaut ohne geladene Details: nichts gespeichert, eigener Hinweis", async () => {
  const s = setup({ seen: [six({ userRating: 9 })], commentsFailed: true });
  const res = await s.saveSeenEntry(six({ userRating: 9 }), { rating: 9, count: 2, date: "2026-12-13", detailsOnly: true });
  assert.equal(res.ok, false);
  assert.equal(s.log.length, 1);
  assert.match(s.log[0], /^toast error Speichern geht gerade nicht/);
});
