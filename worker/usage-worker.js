// Cloudflare Worker für die Nutzer-Übersicht der Watchlist-App (v15). Ein einzelnes ES-Modul ohne Abhängigkeiten:
// im Cloudflare-Dashboard unter „Edit code“ komplett einfügen (Anleitung: docs/nutzer-einrichten.md).
//
// Bindings im Dashboard:
//   USERS           KV-Namespace (Einträge „user:<id>“ = {name, device, first, last})
//   ADMIN_KEY       Secret, langer Zufallswert (mindestens 24 Zeichen)
//   ALLOWED_ORIGIN  Text, z. B. https://holzjunge.github.io (nur der Ursprung, ohne Pfad)
//
// Nur der Standard-Export (weitere Exporte hielte Cloudflare für Entrypoints).
//
// Endpunkte:
//   POST   /ping          Body {id, name, device}; setzt „zuletzt aktiv“, behält „erste Anmeldung“. → 204
//   GET    /users         Authorization: Bearer <ADMIN_KEY> → {users: [{id, name, device, first, last}]}
//   DELETE /users/<id>    Authorization: Bearer <ADMIN_KEY> → 204
//   OPTIONS               CORS-Preflight, nur für ALLOWED_ORIGIN

const DEVICES = ["iphone", "android", "computer", "other"];
const ID_RE = /^[0-9a-f]{1,40}$/i;
const MAX_BODY = 1024;
const MAX_NAME = 64;
const MIN_KEY = 24;
const PREFIX = "user:";
// Steuerzeichen und Richtungs-Steuerzeichen (könnten die Anzeige verdrehen)
const STRIP_RE = /[\u0000-\u001f\u007f-\u009f‎‏‪-‮⁦-⁩]/g;

const DEFAULT_ORIGIN = "https://holzjunge.github.io";

/** Erlaubter Ursprung: aus ALLOWED_ORIGIN (auch mit Pfad wie „…/WatchlistNils/“), sonst die App-Adresse. */
function allowedOrigin(env) {
  const raw = String(env.ALLOWED_ORIGIN || "").trim();
  if (!raw) return DEFAULT_ORIGIN;
  try { return new URL(raw).origin; } catch { return DEFAULT_ORIGIN; }
}

function corsHeaders(request, env) {
  const origin = request.headers.get("Origin");
  const allowed = allowedOrigin(env);
  const h = { Vary: "Origin" };
  if (origin && allowed && origin === allowed) {
    h["Access-Control-Allow-Origin"] = allowed;
    h["Access-Control-Allow-Methods"] = "GET, POST, DELETE, OPTIONS";
    h["Access-Control-Allow-Headers"] = "Authorization, Content-Type";
    h["Access-Control-Max-Age"] = "86400";
  }
  return h;
}

function reply(status, cors, body) {
  const headers = { ...cors, "Cache-Control": "no-store" };
  if (body === undefined) return new Response(null, { status, headers });
  headers["Content-Type"] = "application/json; charset=utf-8";
  return new Response(JSON.stringify(body), { status, headers });
}

/** Fremder Browser-Ursprung? (Ohne Origin-Header, z. B. curl, ist erlaubt.) */
function foreignOrigin(request, env) {
  const origin = request.headers.get("Origin");
  return !!origin && origin !== allowedOrigin(env);
}

/** {id, name, device} prüfen und säubern → Objekt oder null. */
function cleanPing(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const id = typeof body.id === "number" && Number.isSafeInteger(body.id) && body.id >= 0 ? String(body.id) : body.id;
  if (typeof id !== "string" || !ID_RE.test(id)) return null;
  if (typeof body.name !== "string") return null;
  const name = body.name.replace(STRIP_RE, "").trim();
  if (!name || [...name].length > MAX_NAME) return null;
  if (!DEVICES.includes(body.device)) return null;
  return { id: id.toLowerCase(), name, device: body.device };
}

async function digest(text) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
}

/** Vergleich in konstanter Zeit (über SHA-256, damit auch die Länge nichts verrät). */
async function sameKey(given, expected) {
  if (typeof expected !== "string" || expected.length < MIN_KEY || typeof given !== "string") return false;
  const [a, b] = await Promise.all([digest(given), digest(expected)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function isAdmin(request, env) {
  const m = /^Bearer\s+(\S+)\s*$/.exec(request.headers.get("Authorization") || "");
  return sameKey(m ? m[1] : "", env.ADMIN_KEY);
}

async function readBody(request) {
  if (Number(request.headers.get("Content-Length")) > MAX_BODY) return null;
  const text = await request.text();
  if (text.length > MAX_BODY) return null;
  try { return JSON.parse(text); } catch { return null; }
}

async function ping(request, env, cors) {
  if (foreignOrigin(request, env)) return reply(403, cors, { error: "origin" });
  const p = cleanPing(await readBody(request));
  if (!p) return reply(400, cors, { error: "invalid" });
  const key = PREFIX + p.id;
  const old = await env.USERS.get(key, { type: "json" });
  const now = new Date().toISOString();
  const first = old && typeof old.first === "string" && !Number.isNaN(Date.parse(old.first)) ? old.first : now;
  await env.USERS.put(key, JSON.stringify({ name: p.name, device: p.device, first, last: now }));
  return reply(204, cors);
}

async function listUsers(env) {
  const names = [];
  let cursor;
  do {
    const page = await env.USERS.list({ prefix: PREFIX, cursor });
    for (const k of page.keys) names.push(k.name);
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  const users = await Promise.all(names.map(async (name) => {
    const v = await env.USERS.get(name, { type: "json" });
    return v && typeof v === "object" ? { id: name.slice(PREFIX.length), name: v.name, device: v.device, first: v.first, last: v.last } : null;
  }));
  return users.filter(Boolean);
}

async function handle(request, env) {
  const cors = corsHeaders(request, env);
  const path = new URL(request.url).pathname.replace(/\/+$/, "") || "/";
  const method = request.method;

  if (method === "OPTIONS") return reply(foreignOrigin(request, env) ? 403 : 204, cors);
  if (path === "/ping") return method === "POST" ? ping(request, env, cors) : reply(405, cors, { error: "method" });
  if (path === "/users") {
    if (method !== "GET") return reply(405, cors, { error: "method" });
    if (!(await isAdmin(request, env))) return reply(401, cors, { error: "unauthorized" });
    return reply(200, cors, { users: await listUsers(env) });
  }
  const m = /^\/users\/([^/]+)$/.exec(path);
  if (m) {
    if (method !== "DELETE") return reply(405, cors, { error: "method" });
    if (!(await isAdmin(request, env))) return reply(401, cors, { error: "unauthorized" });
    const id = m[1];
    if (!ID_RE.test(id)) return reply(400, cors, { error: "invalid" });
    await env.USERS.delete(PREFIX + id.toLowerCase());
    return reply(204, cors);
  }
  return reply(404, cors, { error: "not found" });
}

export default {
  async fetch(request, env) {
    try {
      return await handle(request, env);
    } catch (err) {
      console.error("usage-worker", err && err.message);
      return reply(500, corsHeaders(request, env), { error: "server" });
    }
  },
};
