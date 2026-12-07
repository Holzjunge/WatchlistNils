import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseDescriptionObject, mergeDescription, cleanProviderIds, parseProvidersDescription, mergeCatalog, orderCatalog,
  readLocalProviders, writeLocalProviders, readCatalogCache, writeCatalogCache, CATALOG_KEY, CATALOG_TTL,
} from "../js/providerPrefs.js";
import { parseFriendsDescription } from "../js/share.js";

function withStorage(fn, store = new Map()) {
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
  try { return fn(store); } finally { delete globalThis.localStorage; }
}

test("Beschreibung: Providers-Speichern behält friends und fremde Felder", () => {
  const desc = '{"friends":["600","604"],"x":{"y":1}}';
  const next = mergeDescription(desc, { providers: [8, 337] });
  assert.deepEqual(JSON.parse(next), { friends: ["600", "604"], x: { y: 1 }, providers: [8, 337] });
  assert.deepEqual(parseFriendsDescription(next), ["600", "604"]);
  assert.deepEqual(parseProvidersDescription(next), [8, 337]);
});

test("Beschreibung: Freunde-Speichern behält providers", () => {
  const desc = '{"friends":["600"],"providers":[8,9]}';
  const next = mergeDescription(desc, { friends: ["600", "604"] });
  assert.deepEqual(JSON.parse(next), { friends: ["600", "604"], providers: [8, 9] });
});

test("Beschreibung: leer, kaputt oder kein Objekt wird ersetzt", () => {
  for (const d of ["", null, undefined, "kaputt", "[1,2]", "42", '"text"', "null"]) {
    assert.equal(parseDescriptionObject(d), null, String(d));
    assert.equal(mergeDescription(d, { providers: [8] }), '{"providers":[8]}', String(d));
  }
});

test("parseProvidersDescription: fehlendes oder ungültiges Feld → null, Werte tolerant", () => {
  assert.equal(parseProvidersDescription('{"friends":["1"]}'), null);
  assert.equal(parseProvidersDescription('{"providers":"8"}'), null);
  assert.equal(parseProvidersDescription('{"providers":{"8":true}}'), null);
  assert.equal(parseProvidersDescription("kaputt"), null);
  assert.deepEqual(parseProvidersDescription('{"providers":[]}'), []);
  assert.deepEqual(parseProvidersDescription('{"providers":[8,"337",8,-1,0,1.5,null,"x",{"id":9},true," 9 ",1e12]}'), [8, 337, 9]);
});

test("cleanProviderIds: höchstens 200, sonst leer", () => {
  assert.deepEqual(cleanProviderIds(null), []);
  assert.deepEqual(cleanProviderIds("8"), []);
  assert.equal(cleanProviderIds(Array.from({ length: 300 }, (_, i) => i + 1)).length, 200);
});

const raw = (id, name, prio, logo = `/l${id}.jpg`) => ({ provider_id: id, provider_name: name, logo_path: logo, display_priorities: { DE: prio, US: 1 }, display_priority: 99 });

test("mergeCatalog: Filme + Serien zusammengeführt, nach DE-Priorität, ohne Shops und Ungültiges", () => {
  const movie = [raw(8, "Netflix", 2), raw(2, "Apple TV", 1), raw(337, "Disney Plus", 5), { provider_id: "x", provider_name: "Kaputt" }, null, raw(1, "", 1)];
  const tv = [raw(8, "Netflix", 1), raw(219, "ARD Mediathek", 9, "/x y<script>.jpg"), { provider_id: 30, provider_name: "WOW", display_priority: 3 }];
  const c = mergeCatalog(movie, tv);
  assert.deepEqual(c.map((p) => p.id), [8, 30, 337, 219]);
  assert.equal(c[0].prio, 1);
  assert.equal(c[0].logo, "https://image.tmdb.org/t/p/w92/l8.jpg");
  assert.equal(c.find((p) => p.id === 219).logo, null); // ungewöhnlicher Pfad → kein Logo
  assert.deepEqual(mergeCatalog(null, "x"), []);
});

test("orderCatalog: Dienste der Watchlist zuerst (häufigste oben), fehlende ergänzt", () => {
  const catalog = [{ id: 8, name: "Netflix", logo: null, prio: 1 }, { id: 9, name: "Prime", logo: null, prio: 2 }, { id: 337, name: "Disney", logo: null, prio: 3 }];
  const items = [
    { providers: { flatrate: [{ id: 337, name: "Disney" }], free: [] } },
    { providers: { flatrate: [{ id: 337, name: "Disney" }, { id: 9, name: "Prime" }], free: [{ id: 9, name: "Prime" }] } },
    { providers: { flatrate: [], free: [{ id: 555, name: "Neu", logo: "https://image.tmdb.org/t/p/w92/n.jpg" }] } },
    { providers: null },
  ];
  const { onList, others } = orderCatalog(catalog, items);
  assert.deepEqual(onList.map((p) => p.id), [337, 9, 555]);
  assert.deepEqual(others.map((p) => p.id), [8]);
  assert.deepEqual(orderCatalog(null, null), { onList: [], others: [] });
});

test("localStorage-Fallback pro Konto mit pending, tolerant", () => {
  withStorage((store) => {
    assert.equal(readLocalProviders(42), null);
    writeLocalProviders(42, [8, "9", "x"], true);
    assert.deepEqual(readLocalProviders(42), { ids: [8, 9], pending: true });
    writeLocalProviders(42, [8]);
    assert.deepEqual(readLocalProviders(42), { ids: [8], pending: false });
    assert.equal(readLocalProviders(43), null);
    store.set("watchlist.myProviders.42", "kaputt");
    assert.equal(readLocalProviders(42), null);
    store.set("watchlist.myProviders.42", "[8,337]"); // altes Format
    assert.deepEqual(readLocalProviders(42), { ids: [8, 337], pending: false });
    store.set("watchlist.myProviders.42", '{"ids":"x","pending":"ja"}');
    assert.deepEqual(readLocalProviders(42), { ids: [], pending: false });
    store.set("watchlist.myProviders.42", "42");
    assert.equal(readLocalProviders(42), null);
  });
  globalThis.localStorage = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
  try {
    assert.equal(readLocalProviders(42), null);
    assert.doesNotThrow(() => writeLocalProviders(42, [8]));
    assert.equal(readCatalogCache(), null);
    assert.doesNotThrow(() => writeCatalogCache([{ id: 8, name: "Netflix" }]));
  } finally { delete globalThis.localStorage; }
});

test("Katalog-Cache: pro Region, 30 Tage gültig, leere Liste wird nicht gecacht", () => {
  withStorage((store) => {
    const list = [{ id: 8, name: "Netflix", logo: null, prio: 1 }];
    writeCatalogCache(list, "DE", 1000);
    assert.ok(store.has(`${CATALOG_KEY}.DE`));
    assert.deepEqual(readCatalogCache("DE", 1000 + CATALOG_TTL - 1), list);
    assert.equal(readCatalogCache("AT", 1000), null);
    assert.equal(readCatalogCache("DE", 1000 + CATALOG_TTL), null);
    assert.equal(readCatalogCache("DE", 500), null); // Zeitstempel in der Zukunft
    store.set(`${CATALOG_KEY}.DE`, '{"at":1000,"list":[{"id":"8","name":"x"},{"id":9,"name":"WOW"}]}');
    assert.deepEqual(readCatalogCache("DE", 2000), [{ id: 9, name: "WOW" }]);
    store.set(`${CATALOG_KEY}.DE`, '{"at":1000,"list":[]}');
    assert.equal(readCatalogCache("DE", 2000), null);
    store.clear();
    writeCatalogCache([], "DE", 1000);
    writeCatalogCache(null, "DE", 1000);
    assert.equal(store.size, 0);
  });
});
