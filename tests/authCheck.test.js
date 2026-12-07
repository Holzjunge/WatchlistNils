import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { installFakeDom } from "./helpers/fakeDom.js";
import { createClient, TmdbError, maskPath } from "../js/tmdb.js";
import { state, hooks } from "../js/state.js";
import { handleError } from "../js/actions.js";
import {
  handleAuthError, verifySession, resetAuthCheck, readAuthError, authInfoText, renderAuthInfo, LAST_AUTH_KEY,
} from "../js/authCheck.js";

const { byId } = installFakeDom(["toasts", "setup-tech"]);
const mem = new Map();
globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };

const tick = () => new Promise((r) => setTimeout(r, 0));
const err401 = (client, path = "/3/account/…/rated/tv") => new TmdbError("Authentication failed: You do not have permissions to access the service.", 401, { code: 3, path, client });
const toasts = () => byId.get("toasts").children.map((t) => t.textContent);

let shown;
function login(accountResult) {
  mem.clear();
  resetAuthCheck();
  byId.get("toasts").children = [];
  const client = {
    accountCalls: 0,
    async getAccount() {
      client.accountCalls++;
      await tick();
      if (accountResult instanceof Error) throw accountResult;
      return { id: 42 };
    },
  };
  localStorage.setItem("watchlist.settings", JSON.stringify({ readToken: "RT", accessToken: "ACC", sessionId: "SID", accountId: 42, accountObjectId: "obj" }));
  state.settings = { ...state.settings, readToken: "RT", accessToken: "ACC", sessionId: "SID", accountId: 42 };
  state.client = client;
  shown = [];
  hooks.showSetup = (msg) => shown.push(msg);
  return client;
}
beforeEach(() => { console.warn = () => {}; });

test("Gegenprobe ok: keine Abmeldung, Hinweis mit Kontext und TMDB-Text", async () => {
  const client = login(null);
  handleError(err401(client), "Gesehen laden");
  await tick(); await tick();
  assert.equal(shown.length, 0);
  assert.equal(state.settings.sessionId, "SID");
  assert.equal(JSON.parse(mem.get("watchlist.settings")).sessionId, "SID");
  assert.deepEqual(toasts(), ["Gesehen laden: TMDB verweigert den Zugriff (Authentication failed: You do not have permissions to access the service)."]);
  assert.equal(readAuthError(), null);
});

test("Gegenprobe 401: Abmeldung, Technische Info gemerkt (ohne Session/Token)", async () => {
  const client = login(new TmdbError("Invalid session", 401, { code: 3, path: "/3/account" }));
  await handleAuthError(err401(client), "Gesehen laden");
  assert.equal(shown.length, 1);
  assert.match(shown[0], /abgelaufen/);
  assert.equal(state.settings.sessionId, null);
  const info = readAuthError();
  assert.equal(info.context, "Gesehen laden");
  assert.equal(info.path, "/3/account/…/rated/tv");
  assert.equal(info.code, 3);
  assert.equal(authInfoText(), "Technische Info: Gesehen laden – /3/account/…/rated/tv – Code 3");
  assert.doesNotMatch(mem.get(LAST_AUTH_KEY), /SID|ACC|RT"/);
  renderAuthInfo();
  assert.equal(byId.get("setup-tech").textContent, authInfoText());
  assert.equal(byId.get("setup-tech").hidden, false);
  // weitere 401 danach: schon abgemeldet, kein zweites showSetup
  assert.equal(await handleAuthError(err401(client), "Watchlist laden"), "loggedOut");
  assert.equal(shown.length, 1);
});

test("mehrere gleichzeitige 401 → genau eine Gegenprobe, ein Abmelden", async () => {
  const client = login(new TmdbError("Invalid session", 401));
  const results = await Promise.all(["A", "B", "C", "D"].map((c) => handleAuthError(err401(client), c)));
  assert.equal(client.accountCalls, 1);
  assert.equal(shown.length, 1);
  assert.equal(results[0], "invalid");
  assert.equal(readAuthError().context, "A");
});

test("gültige Gegenprobe wird 30 s gemerkt, derselbe Hinweis nicht doppelt", async () => {
  const client = login(null);
  await handleAuthError(err401(client), "Gesehen laden");
  await handleAuthError(err401(client), "Gesehen laden");
  await handleAuthError(err401(client, "/4/list/77"), "Meine Dienste laden");
  assert.equal(client.accountCalls, 1);
  assert.equal(toasts().length, 2);
  assert.equal(await verifySession(client, Date.now() + 31_000), "valid");
  assert.equal(client.accountCalls, 2, "nach Ablauf neu geprüft");
});

test("Gegenprobe offline/5xx: keine Abmeldung, Hinweis, Ergebnis nicht gemerkt", async () => {
  const client = login(new TmdbError("Serverfehler", 503));
  assert.equal(await handleAuthError(err401(client), "Watchlist laden"), "unknown");
  assert.equal(shown.length, 0);
  assert.equal(state.settings.sessionId, "SID");
  assert.equal(toasts().length, 1);
  assert.match(toasts()[0], /^Watchlist laden: /);
  await verifySession(client);
  assert.equal(client.accountCalls, 2);
  const off = login(new TypeError("Failed to fetch"));
  assert.equal(await handleAuthError(err401(off), "X"), "unknown");
  assert.equal(shown.length, 0);
});

test("401 eines alten Clients (frühere Anmeldung) wird ignoriert", async () => {
  const client = login(new TmdbError("Invalid session", 401));
  const old = { getAccount: async () => { throw new TmdbError("x", 401); } };
  assert.equal(await handleAuthError(err401(old), "Laufzeiten laden"), "stale");
  assert.equal(client.accountCalls, 0);
  assert.equal(shown.length, 0);
  assert.equal(state.settings.sessionId, "SID");
});

test("Anmeldung wechselt während der Gegenprobe: nichts abmelden", async () => {
  const client = login(new TmdbError("Invalid session", 401));
  const p = handleAuthError(err401(client), "Gesehen laden");
  state.client = { getAccount: async () => ({}) }; // neue Anmeldung
  assert.equal(await p, "stale");
  assert.equal(shown.length, 0);
});

test("TmdbError trägt code, maskierten Pfad und Client; nie Query/Session", async () => {
  const fetchFn = async () => ({ ok: false, status: 401, json: async () => ({ status_code: 3, status_message: "Authentication failed" }) });
  const c = createClient({ readToken: "RT", accessToken: "ACC", sessionId: "SID", fetchFn });
  const e = await c.getRated(4242).catch((x) => x);
  assert.equal(e.status, 401);
  assert.equal(e.code, 3);
  assert.match(e.path, /^\/3\/account\/…\/rated\/(movies|tv)$/);
  assert.equal(e.client, c);
  assert.doesNotMatch(JSON.stringify(e), /SID|ACC|4242/);
  const e4 = await c.findDetailsList("obj_secret").catch((x) => x);
  assert.equal(e4.path, "/4/account/…/lists");
  assert.equal(maskPath("/list/77?page=1&session_id=SID", true), "/4/list/77");
  assert.equal(maskPath("/account", false), "/3/account");
  assert.equal(maskPath("/movie/5"), "/3/movie/5");
});

test("Technische Info ohne Code und ohne Pfad", () => {
  mem.set(LAST_AUTH_KEY, JSON.stringify({ context: "Suche", path: null, code: null }));
  assert.equal(authInfoText(), "Technische Info: Suche");
  mem.delete(LAST_AUTH_KEY);
  renderAuthInfo();
  assert.equal(byId.get("setup-tech").hidden, true);
  assert.equal(byId.get("setup-tech").textContent, "");
});

test("Gegenprobe 401, aber ein anderer Tab hat sich neu angemeldet: dessen Session bleibt, wird übernommen", async () => {
  const client = login(new TmdbError("Invalid session", 401));
  localStorage.setItem("watchlist.settings", JSON.stringify({ readToken: "RT", accessToken: "ACC2", sessionId: "SID2", accountId: 42, accountObjectId: "obj" }));
  let restarted = 0;
  hooks.startSession = () => restarted++;
  assert.equal(await handleAuthError(err401(client), "Gesehen laden"), "invalid");
  assert.equal(restarted, 1);
  assert.equal(shown.length, 0);
  assert.equal(JSON.parse(mem.get("watchlist.settings")).sessionId, "SID2");
  assert.equal(state.settings.sessionId, "SID2");
  assert.equal(readAuthError(), null);
});
