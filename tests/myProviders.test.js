// „Meine Dienste“ mit gemeinsamer Beschreibungs-Warteschlange: Freunde und Dienste gleichzeitig speichern,
// Offline-Speichern (pending), veraltete Lesezugriffe (anderes Konto, vor einem Speichern).
import { test } from "node:test";
import assert from "node:assert/strict";

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
const { state } = await import("../js/state.js");
const { saveFriends, loadFriends } = await import("../js/views/share.js");
const {
  myProviders, myProviderIds, resetMyProviders, saveMyProviders, applyProvidersDescription, beginProvidersRead, retryPendingProviders,
} = await import("../js/myProviders.js");
const { readLocalProviders } = await import("../js/providerPrefs.js");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const err = (status) => Object.assign(new Error(`TMDB ${status}`), { status });

/** Fake TMDB list 5 with a description; failRead/failWrite: next call throws that status. */
function setup(description, accountId = 42) {
  const srv = { description, puts: [], failRead: 0, failWrite: 0, readDelay: 5, created: 0 };
  state.settings = { ...state.settings, detailsListId: 5, accountId, accountObjectId: "obj" };
  state.friends = [];
  state.friendsLoaded = false;
  state.client = {
    async getListMeta() {
      const d = srv.description; // Stand beim Lesen
      await sleep(srv.readDelay);
      if (srv.failRead) { const s = srv.failRead; srv.failRead = 0; throw err(s); }
      return { name: "x", description: d, public: false };
    },
    async updateListDescription(id, d) {
      await sleep(8);
      if (srv.failWrite) { const s = srv.failWrite; srv.failWrite = 0; throw err(s); }
      srv.puts.push(d);
      srv.description = d;
    },
    async findOrCreateDetailsList() { srv.created++; return 5; },
    async findDetailsList() { return 5; },
  };
  store.clear();
  resetMyProviders();
  return srv;
}

test("Gleichzeitig: saveFriends und saveMyProviders gehen nacheinander, nichts geht verloren", async () => {
  const srv = setup(JSON.stringify({ friends: ["600"], fremd: 1 }));
  await Promise.all([
    saveFriends((cur) => [...cur, "601"]),
    saveMyProviders([8, 337]),
    saveFriends((cur) => [...cur, "602"]),
    saveMyProviders([8, 337, 9]),
  ]);
  assert.deepEqual(JSON.parse(srv.description), { friends: ["600", "601", "602"], fremd: 1, providers: [8, 337, 9] });
  assert.equal(srv.puts.length, 4);
  assert.deepEqual(state.friends, ["600", "601", "602"]);
  assert.deepEqual([...myProviders()], [8, 337, 9]);
  assert.deepEqual(readLocalProviders(42), { ids: [8, 337, 9], pending: false });
});

test("Fehler in der Warteschlange blockieren spätere Speichervorgänge nicht", async () => {
  const srv = setup('{"friends":["1"]}');
  srv.failRead = 500;
  assert.equal((await saveMyProviders([9])).error.status, 500);
  srv.failWrite = 401;
  assert.equal((await saveMyProviders([30])).error.status, 401);
  assert.deepEqual(await saveMyProviders([8]), { synced: true });
  assert.deepEqual(JSON.parse(srv.description), { friends: ["1"], providers: [8] });
});

test("M1: offline gespeichert → pending, gewinnt beim nächsten Start gegen die Liste und wird erneut gespeichert", async () => {
  const srv = setup(JSON.stringify({ friends: ["1"], providers: [8, 337] }));
  srv.failWrite = 500;
  const res = await saveMyProviders([350]);
  assert.equal(res.synced, false);
  assert.deepEqual(readLocalProviders(42), { ids: [350], pending: true });
  // Nächster Start: Liste hat noch den alten Stand
  resetMyProviders();
  assert.deepEqual(myProviderIds(), [350]);
  const token = beginProvidersRead();
  assert.equal(applyProvidersDescription(srv.description, token), false);
  assert.deepEqual(myProviderIds(), [350]);
  assert.deepEqual(await retryPendingProviders(), { synced: true });
  assert.deepEqual(JSON.parse(srv.description), { friends: ["1"], providers: [350] });
  assert.deepEqual(readLocalProviders(42), { ids: [350], pending: false });
  assert.equal(retryPendingProviders(), null); // nichts mehr offen
  // Ohne pending gewinnt die Liste wieder
  const t2 = beginProvidersRead();
  assert.equal(applyProvidersDescription('{"providers":[9]}', t2), true);
  assert.deepEqual(myProviderIds(), [9]);
});

test("M1: pending wird nur vom letzten Speichern gelöscht", async () => {
  const srv = setup("{}");
  srv.failWrite = 0;
  const first = saveMyProviders([8]);
  const second = saveMyProviders([9]);
  srv.failWrite = 0;
  await first;
  // Zweites Speichern läuft noch: lokal weiter pending
  assert.deepEqual(readLocalProviders(42), { ids: [9], pending: true });
  await second;
  assert.deepEqual(readLocalProviders(42), { ids: [9], pending: false });
});

test("L2: Antwort für ein vorheriges Konto wird verworfen", async () => {
  const srv = setup(JSON.stringify({ friends: [], providers: [8] }), 42);
  srv.readDelay = 30;
  const old = loadFriends(); // Konto 42, Antwort kommt spät
  await sleep(5);
  state.settings = { ...state.settings, accountId: 43 };
  resetMyProviders(); // Kontowechsel
  await old;
  assert.deepEqual(myProviderIds(), []);
  assert.equal(readLocalProviders(43), null);
  // Token eines anderen Kontos
  assert.equal(applyProvidersDescription('{"providers":[8]}', { account: 42, seq: 0 }), false);
  assert.equal(applyProvidersDescription('{"providers":[8]}', null), false);
});

test("L3: ein Lesezugriff von vor dem Speichern überschreibt das Speichern nicht", async () => {
  const srv = setup(JSON.stringify({ friends: ["1"], providers: [8] }));
  srv.readDelay = 30;
  const reading = loadFriends(); // liest [8] (Stand vor dem Speichern)
  await sleep(2);
  srv.readDelay = 1;
  const saving = saveMyProviders([337]);
  await Promise.all([reading, saving]);
  assert.deepEqual(myProviderIds(), [337]);
  assert.deepEqual(state.friends, ["1"]);
  assert.deepEqual(JSON.parse(srv.description), { friends: ["1"], providers: [337] });
  // Lesen nach dem Speichern gilt wieder
  await loadFriends();
  assert.deepEqual(myProviderIds(), [337]);
});

test("Getter: leere Auswahl → null, anderes Konto → null", async () => {
  setup("{}");
  assert.equal(myProviders(), null);
  await saveMyProviders([8]);
  assert.deepEqual([...myProviders()], [8]);
  state.settings = { ...state.settings, accountId: 99 };
  assert.equal(myProviders(), null);
  assert.deepEqual(myProviderIds(), []);
});

test("L1: Start-Lesen legt nie eine Liste an (404 → Id vergessen, nur suchen)", async () => {
  const { readDetailsMeta } = await import("../js/actions.js");
  const srv = setup('{"providers":[8]}');
  srv.failRead = 404;
  state.client.findDetailsList = async () => null;
  assert.equal(await readDetailsMeta(), null);
  assert.equal(srv.created, 0);
  assert.equal(state.settings.detailsListId, null);
  // Liste anderswo neu gefunden → wird gelesen
  srv.failRead = 404;
  state.settings = { ...state.settings, detailsListId: 5 };
  state.client.findDetailsList = async () => 6;
  assert.equal((await readDetailsMeta()).description, '{"providers":[8]}');
  assert.equal(srv.created, 0);
  assert.equal(state.settings.detailsListId, 6);
});
