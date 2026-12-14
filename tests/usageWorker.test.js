// Worker der Nutzer-Übersicht (worker/usage-worker.js) mit Fake-KV und echten Request/Response von Node.
import test from "node:test";
import assert from "node:assert/strict";
import worker from "../worker/usage-worker.js";

const ORIGIN = "https://holzjunge.github.io";
const KEY = "k".repeat(20) + "-geheim-1234567890";

function fakeKV() {
  const map = new Map();
  return {
    map,
    async get(key, opts) {
      const v = map.get(key);
      if (v == null) return null;
      return opts === "json" || opts?.type === "json" ? JSON.parse(v) : v;
    },
    async put(key, value) { map.set(key, String(value)); },
    async delete(key) { map.delete(key); },
    // Seiten zu je 2 Schlüsseln, damit der Cursor-Weg mitgetestet wird
    async list({ prefix = "", cursor } = {}) {
      const all = [...map.keys()].filter((k) => k.startsWith(prefix)).sort();
      const start = cursor ? Number(cursor) : 0;
      const keys = all.slice(start, start + 2).map((name) => ({ name }));
      const done = start + 2 >= all.length;
      return { keys, list_complete: done, cursor: done ? undefined : String(start + 2) };
    },
  };
}

const envOf = (kv = fakeKV()) => ({ USERS: kv, ADMIN_KEY: KEY, ALLOWED_ORIGIN: `${ORIGIN}/` });
const call = (env, path, { method = "GET", body, headers = {} } = {}) =>
  worker.fetch(new Request(`https://usage.example.workers.dev${path}`, {
    method, headers: { Origin: ORIGIN, ...headers }, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  }), env);
const admin = { Authorization: `Bearer ${KEY}` };

test("ping: speichert Eintrag mit Zeitstempeln vom Worker, Antwort 204 mit CORS", async () => {
  const env = envOf();
  const res = await call(env, "/ping", { method: "POST", body: { id: 42, name: "nils.bholz", device: "iphone", first: "1999-01-01" } });
  assert.equal(res.status, 204);
  assert.equal(res.headers.get("access-control-allow-origin"), ORIGIN);
  const v = JSON.parse(env.USERS.map.get("user:42"));
  assert.equal(v.name, "nils.bholz");
  assert.equal(v.device, "iphone");
  assert.equal(v.first, v.last);
  assert.ok(Math.abs(Date.parse(v.last) - Date.now()) < 5000);
});

test("ping: Upsert behält „first“, aktualisiert Name, Gerät und „last“", async () => {
  const env = envOf();
  env.USERS.map.set("user:abc", JSON.stringify({ name: "alt", device: "computer", first: "2026-01-02T10:00:00.000Z", last: "2026-01-02T10:00:00.000Z" }));
  const res = await call(env, "/ping", { method: "POST", body: { id: "ABC", name: "neu", device: "android" } });
  assert.equal(res.status, 204);
  const v = JSON.parse(env.USERS.map.get("user:abc"));
  assert.equal(v.first, "2026-01-02T10:00:00.000Z");
  assert.equal(v.name, "neu");
  assert.equal(v.device, "android");
  assert.notEqual(v.last, v.first);
});

test("ping: Steuerzeichen werden entfernt, ungültige Eingaben → 400", async () => {
  const env = envOf();
  assert.equal((await call(env, "/ping", { method: "POST", body: { id: "7", name: "a\u0000b‮\nc ", device: "computer" } })).status, 204);
  assert.equal(JSON.parse(env.USERS.map.get("user:7")).name, "abc");
  const bad = [
    { id: "x1", name: "a", device: "iphone" }, // kein hex
    { id: "1".repeat(41), name: "a", device: "iphone" },
    { id: "", name: "a", device: "iphone" },
    { id: -1, name: "a", device: "iphone" },
    { id: "1", name: "", device: "iphone" },
    { id: "1", name: "\u0001\u0002", device: "iphone" },
    { id: "1", name: "n".repeat(65), device: "iphone" },
    { id: "1", name: 5, device: "iphone" },
    { id: "1", name: "a", device: "toaster" },
    { id: "1", name: "a" },
    [1, 2],
  ];
  for (const body of bad) assert.equal((await call(env, "/ping", { method: "POST", body })).status, 400, JSON.stringify(body));
  assert.equal((await call(env, "/ping", { method: "POST", body: "{kaputt" })).status, 400);
  assert.equal((await call(env, "/ping", { method: "POST", body: JSON.stringify({ id: "1", name: "a".repeat(2000), device: "iphone" }) })).status, 400);
  assert.equal((await call(env, "/ping", { method: "POST", body: { id: "1", name: "n".repeat(64), device: "other" } })).status, 204);
  assert.equal((await call(env, "/ping")).status, 405);
  assert.deepEqual([...env.USERS.map.keys()].sort(), ["user:1", "user:7"]);
});

test("ping: fremder Browser-Ursprung → 403 ohne CORS, ohne Origin (curl) erlaubt", async () => {
  const env = envOf();
  const res = await call(env, "/ping", { method: "POST", body: { id: 1, name: "a", device: "iphone" }, headers: { Origin: "https://evil.example" } });
  assert.equal(res.status, 403);
  assert.equal(res.headers.get("access-control-allow-origin"), null);
  assert.equal(env.USERS.map.size, 0);
  const curl = await worker.fetch(new Request("https://u.example/ping", { method: "POST", body: JSON.stringify({ id: 1, name: "a", device: "iphone" }) }), env);
  assert.equal(curl.status, 204);
});

test("OPTIONS: Preflight nur für ALLOWED_ORIGIN", async () => {
  const env = envOf();
  const ok = await call(env, "/users", { method: "OPTIONS" });
  assert.equal(ok.status, 204);
  assert.equal(ok.headers.get("access-control-allow-origin"), ORIGIN);
  assert.match(ok.headers.get("access-control-allow-headers"), /Authorization/);
  assert.match(ok.headers.get("access-control-allow-methods"), /DELETE/);
  const no = await call(env, "/users", { method: "OPTIONS", headers: { Origin: "https://holzjunge.github.io.evil.example" } });
  assert.equal(no.status, 403);
  assert.equal(no.headers.get("access-control-allow-origin"), null);
});

test("ALLOWED_ORIGIN: fehlt, mit Pfad oder kaputt → App-Adresse bleibt erlaubt, Fremde nicht", async () => {
  for (const value of [undefined, "", "https://holzjunge.github.io/WatchlistNils/", " https://holzjunge.github.io ", "kein url"]) {
    const env = { ...envOf(), ALLOWED_ORIGIN: value };
    const ok = await call(env, "/users", { method: "OPTIONS" });
    assert.equal(ok.status, 204, String(value));
    assert.equal(ok.headers.get("access-control-allow-origin"), ORIGIN, String(value));
    const no = await call(env, "/users", { method: "OPTIONS", headers: { Origin: "https://evil.example" } });
    assert.equal(no.status, 403, String(value));
  }
});

test("GET /users: nur mit richtigem Schlüssel, liefert alle Einträge (mehrere KV-Seiten)", async () => {
  const env = envOf();
  for (const [id, name] of [[1, "a"], [2, "b"], [3, "c"]]) await call(env, "/ping", { method: "POST", body: { id, name, device: "computer" } });
  env.USERS.map.set("other:9", "{}"); // fremde Schlüssel bleiben draußen
  for (const h of [{}, { Authorization: "Bearer falsch" }, { Authorization: `Bearer ${KEY}x` }, { Authorization: KEY }, { Authorization: `Basic ${KEY}` }]) {
    const res = await call(env, "/users", { headers: h });
    assert.equal(res.status, 401, JSON.stringify(h));
    assert.equal(res.headers.get("access-control-allow-origin"), ORIGIN); // App kann 401 lesen
  }
  const res = await call(env, "/users", { headers: admin });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "no-store");
  const { users } = await res.json();
  assert.deepEqual(users.map((u) => [u.id, u.name, u.device]).sort(), [["1", "a", "computer"], ["2", "b", "computer"], ["3", "c", "computer"]]);
  assert.ok(users.every((u) => u.first && u.last));
  assert.equal((await call(env, "/users", { method: "POST", headers: admin })).status, 405);
});

test("Ohne oder mit zu kurzem ADMIN_KEY ist jeder Admin-Zugriff 401", async () => {
  for (const ADMIN_KEY of [undefined, "", "kurz"]) {
    const env = { ...envOf(), ADMIN_KEY };
    assert.equal((await call(env, "/users", { headers: { Authorization: `Bearer ${ADMIN_KEY}` } })).status, 401);
    assert.equal((await call(env, "/users", { headers: { Authorization: "Bearer " } })).status, 401);
  }
});

test("DELETE /users/<id>: Admin entfernt Eintrag, sonst 401/400", async () => {
  const env = envOf();
  await call(env, "/ping", { method: "POST", body: { id: "abc", name: "test", device: "other" } });
  assert.equal((await call(env, "/users/abc", { method: "DELETE" })).status, 401);
  assert.ok(env.USERS.map.has("user:abc"));
  assert.equal((await call(env, "/users/..%2Fx", { method: "DELETE", headers: admin })).status, 400);
  assert.equal((await call(env, "/users/%E0%A4%A", { method: "DELETE", headers: admin })).status, 400);
  assert.equal((await call(env, "/users/ABC", { method: "DELETE", headers: admin })).status, 204);
  assert.equal(env.USERS.map.has("user:abc"), false);
  assert.equal((await call(env, "/users/abc", { method: "GET", headers: admin })).status, 405);
});

test("Unbekannte Pfade → 404, Fehler im KV → 500 ohne Details", async () => {
  const env = envOf();
  assert.equal((await call(env, "/")).status, 404);
  assert.equal((await call(env, "/admin")).status, 404);
  const broken = { ...env, USERS: { ...env.USERS, get: async () => { throw new Error("kv down"); } } };
  const orig = console.error;
  console.error = () => {};
  try {
    const res = await call(broken, "/ping", { method: "POST", body: { id: 1, name: "a", device: "iphone" } });
    assert.equal(res.status, 500);
    assert.deepEqual(await res.json(), { error: "server" });
  } finally {
    console.error = orig;
  }
});
