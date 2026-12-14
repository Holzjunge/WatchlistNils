// Meldung an die Nutzer-Übersicht (js/usage.js): einmal pro Tag, Geräteerkennung, leere URL, stille Fehler;
// dazu die Helfer der Admin-Seite.
import test from "node:test";
import assert from "node:assert/strict";
import {
  reportUsage, deviceType, usageBase, localDay, PING_KEY, cleanUsers, sortUsers, daysAgo, lastSeenText, summarizeUsers, formatDay,
} from "../js/usage.js";

const URL_ = "https://usage.example.workers.dev/";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148";
const IPAD = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36";
const WIN = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36";

function memStorage() {
  const m = new Map();
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}
function fakeFetch(respond = () => ({ ok: true, status: 204 })) {
  const calls = [];
  const fn = async (url, opts) => { calls.push({ url, opts }); return respond(url, opts); };
  fn.calls = calls;
  return fn;
}

test("deviceType: iPhone/iPad, Android, sonst Computer", () => {
  assert.equal(deviceType(IPHONE), "iphone");
  assert.equal(deviceType("Mozilla/5.0 (iPad; CPU OS 12_0 like Mac OS X)"), "iphone");
  assert.equal(deviceType(IPAD, 5), "iphone"); // iPadOS als Mac mit Touch
  assert.equal(deviceType(IPAD, 0), "computer"); // echter Mac
  assert.equal(deviceType(ANDROID), "android");
  assert.equal(deviceType(WIN), "computer");
  assert.equal(deviceType(undefined), "computer");
});

test("usageBase: Schrägstrich weg, leer bleibt leer", () => {
  assert.equal(usageBase(URL_), "https://usage.example.workers.dev");
  assert.equal(usageBase("  "), "");
  assert.equal(usageBase(null), "");
});

test("reportUsage: sendet POST /ping mit Body, keepalive und Signal; einmal pro Tag und Konto", async () => {
  const storage = memStorage();
  const f = fakeFetch();
  const day1 = new Date(2026, 11, 14, 9, 0);
  const deps = { url: URL_, fetchFn: f, storage, now: day1, ua: IPHONE };
  assert.equal(await reportUsage({ id: 42, name: " nils.bholz " }, deps), true);
  assert.equal(f.calls.length, 1);
  const { url, opts } = f.calls[0];
  assert.equal(url, "https://usage.example.workers.dev/ping");
  assert.equal(opts.method, "POST");
  assert.equal(opts.keepalive, true);
  assert.equal(opts.credentials, "omit");
  assert.ok(opts.signal);
  assert.deepEqual(JSON.parse(opts.body), { id: "42", name: "nils.bholz", device: "iphone" });
  assert.deepEqual(JSON.parse(storage.getItem(PING_KEY)), { id: "42", day: "2026-12-14" });

  assert.equal(await reportUsage({ id: 42, name: "nils.bholz" }, { ...deps, now: new Date(2026, 11, 14, 23, 59) }), false);
  assert.equal(f.calls.length, 1, "gleicher Tag: nichts");
  assert.equal(await reportUsage({ id: 7, name: "anna" }, deps), true, "anderes Konto: meldet");
  assert.equal(await reportUsage({ id: 42, name: "nils.bholz" }, { ...deps, now: new Date(2026, 11, 15, 0, 1) }), true, "nächster Tag: meldet");
  assert.equal(f.calls.length, 3);
});

test("reportUsage: leere URL, fehlender Name oder Konto senden nichts", async () => {
  const f = fakeFetch();
  const storage = memStorage();
  assert.equal(await reportUsage({ id: 1, name: "a" }, { url: "", fetchFn: f, storage }), false);
  assert.equal(await reportUsage({ id: 1, name: "a" }, { fetchFn: f, storage }), false, "Standard: USAGE_URL ist leer");
  assert.equal(await reportUsage({ id: 1, name: "" }, { url: URL_, fetchFn: f, storage }), false);
  assert.equal(await reportUsage({ id: null, name: "a" }, { url: URL_, fetchFn: f, storage }), false);
  assert.equal(f.calls.length, 0);
  assert.equal(storage.m.size, 0);
});

test("reportUsage: Fehler bleiben still und werden am selben Tag erneut versucht", async () => {
  const storage = memStorage();
  const deps = { url: URL_, storage, now: new Date(2026, 11, 14), ua: WIN };
  assert.equal(await reportUsage({ id: 1, name: "a" }, { ...deps, fetchFn: async () => { throw new TypeError("offline"); } }), false);
  assert.equal(await reportUsage({ id: 1, name: "a" }, { ...deps, fetchFn: async () => ({ ok: false, status: 500 }) }), false);
  assert.equal(storage.getItem(PING_KEY), null);
  const broken = { getItem() { throw new Error("blockiert"); }, setItem() { throw new Error("blockiert"); } };
  assert.equal(await reportUsage({ id: 1, name: "a" }, { ...deps, storage: broken, fetchFn: fakeFetch() }), true);
  const f = fakeFetch();
  assert.equal(await reportUsage({ id: 1, name: "a" }, { ...deps, fetchFn: f }), true);
  assert.equal(JSON.parse(f.calls[0].opts.body).device, "computer");
});

test("reportUsage: Zeitüberschreitung bricht ab, ohne zu werfen; parallele Aufrufe senden einmal", async () => {
  const hang = (url, opts) => new Promise((_, reject) => opts.signal.addEventListener("abort", () => reject(new Error("abgebrochen"))));
  assert.equal(await reportUsage({ id: 1, name: "a" }, { url: URL_, storage: memStorage(), fetchFn: hang, timeout: 10 }), false);
  const f = fakeFetch();
  const deps = { url: URL_, storage: memStorage(), fetchFn: f };
  const [a, b] = await Promise.all([reportUsage({ id: 3, name: "c" }, deps), reportUsage({ id: 3, name: "c" }, deps)]);
  assert.deepEqual([a, b], [true, false]);
  assert.equal(f.calls.length, 1);
});

test("localDay: Ortszeit", () => {
  assert.equal(localDay(new Date(2026, 0, 5, 23, 30)), "2026-01-05");
});

test("Admin-Helfer: säubern, sortieren, relative Tage, Kachel-Zahlen", () => {
  const now = new Date(2026, 11, 14, 12);
  const iso = (d, h = 10) => new Date(2026, 11, d, h).toISOString();
  const users = cleanUsers([
    { id: "1", name: "alt", device: "computer", first: new Date(2026, 9, 1).toISOString(), last: new Date(2026, 9, 2).toISOString() },
    { id: "2", name: "heute", device: "iphone", first: iso(2), last: iso(14, 8) },
    { id: "3", name: "<b>x</b>", device: "toaster", first: iso(10), last: iso(13) },
    { id: "4", name: "", device: "android", first: "kaputt", last: null },
    { name: "ohne id" },
    null,
  ]);
  assert.equal(users.length, 4);
  assert.equal(users[2].device, "other");
  assert.equal(users[2].name, "<b>x</b>");
  assert.equal(users[3].name, "Unbekannt");
  assert.deepEqual(sortUsers(users).map((u) => u.id), ["2", "3", "1", "4"]);
  assert.equal(daysAgo(iso(14, 1), now), 0);
  assert.equal(daysAgo(iso(20), now), 0, "Zukunft zählt als heute");
  assert.equal(lastSeenText(iso(14, 1), now), "zuletzt heute");
  assert.equal(lastSeenText(iso(13, 23), now), "zuletzt gestern");
  assert.equal(lastSeenText(iso(9), now), "zuletzt vor 5 Tagen");
  assert.equal(lastSeenText(new Date(2026, 9, 2).toISOString(), now), "zuletzt am 02.10.2026");
  assert.equal(lastSeenText(null, now), "zuletzt unbekannt");
  assert.equal(formatDay(iso(2)), "02.12.2026");
  assert.deepEqual(summarizeUsers(users, now), { total: 4, active: 2, fresh: 2 });
  assert.deepEqual(cleanUsers({}), []);
});
