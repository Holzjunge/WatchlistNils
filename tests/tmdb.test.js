import { test } from "node:test";
import assert from "node:assert/strict";
import { createClient, TmdbError } from "../js/tmdb.js";

function fakeFetch(handler) {
  const calls = [];
  const fn = async (url, opts = {}) => {
    const u = new URL(url);
    calls.push({ url: u, opts });
    const { status = 200, body = {} } = handler(u, opts, calls.length) || {};
    return { ok: status >= 200 && status < 300, status, json: async () => body };
  };
  fn.calls = calls;
  return fn;
}

test("search nutzt Bearer-Header, kein api_key, language", async () => {
  const f = fakeFetch(() => ({ body: { results: [{ id: 1, media_type: "movie" }] } }));
  const c = createClient({ readToken: "RT", fetchFn: f });
  const res = await c.search("Matrix");
  assert.deepEqual(res, [{ id: 1, media_type: "movie" }]);
  const u = f.calls[0].url;
  assert.equal(u.origin + u.pathname, "https://api.themoviedb.org/3/search/multi");
  assert.equal(u.searchParams.get("api_key"), null);
  assert.equal(f.calls[0].opts.headers.Authorization, "Bearer RT");
  assert.equal(u.searchParams.get("language"), "de-DE");
  assert.equal(u.searchParams.get("query"), "Matrix");
  assert.equal(u.searchParams.get("include_adult"), "false");
});

test("getWatchlist lädt alle Seiten", async () => {
  const f = fakeFetch((u) => {
    const page = Number(u.searchParams.get("page"));
    const kind = u.pathname.endsWith("/movies") ? "m" : "t";
    return { body: { total_pages: 2, results: [{ id: `${kind}${page}` }] } };
  });
  const c = createClient({ readToken: "RT", sessionId: "SID", fetchFn: f });
  const items = await c.getWatchlist(42);
  assert.equal(f.calls.length, 4);
  assert.equal(f.calls[0].url.searchParams.get("session_id"), "SID");
  assert.equal(f.calls[0].url.searchParams.get("sort_by"), "created_at.desc");
  assert.deepEqual(items.map((i) => [i.id, i.media_type]).sort(), [
    ["m1", "movie"], ["m2", "movie"], ["t1", "tv"], ["t2", "tv"],
  ]);
});

test("setWatchlist sendet POST-Body {media_type, media_id, watchlist}", async () => {
  const f = fakeFetch(() => ({ body: { success: true } }));
  const c = createClient({ readToken: "RT", sessionId: "SID", fetchFn: f });
  await c.setWatchlist(42, "movie", 603, true);
  const { url, opts } = f.calls[0];
  assert.equal(url.pathname, "/3/account/42/watchlist");
  assert.equal(opts.method, "POST");
  assert.equal(opts.headers["Content-Type"], "application/json;charset=utf-8");
  assert.equal(url.searchParams.get("api_key"), null);
  assert.equal(opts.headers.Authorization, "Bearer RT");
  assert.equal(url.searchParams.get("session_id"), "SID");
  assert.deepEqual(JSON.parse(opts.body), { media_type: "movie", media_id: 603, watchlist: true });
});

test("request wirft TmdbError mit status", async () => {
  const f = fakeFetch(() => ({ status: 401, body: { status_message: "Invalid API key" } }));
  const c = createClient({ readToken: "bad", fetchFn: f });
  await assert.rejects(c.getAccountId(), (err) => {
    assert.ok(err instanceof TmdbError);
    assert.equal(err.status, 401);
    return true;
  });
});

test("getDetails fragt Videos auch in Englisch an (Fallback-Trailer)", async () => {
  const f = fakeFetch(() => ({ body: { id: 1 } }));
  const c = createClient({ readToken: "RT", fetchFn: f });
  await c.getDetails("movie", 603);
  const u = f.calls[0].url;
  assert.equal(u.searchParams.get("language"), "de-DE");
  assert.equal(u.searchParams.get("include_video_language"), "de,en,null");
  assert.ok(u.search.includes("include_video_language=de%2Cen%2Cnull"));
});

test("v4-Auth: request_token, access_token, convertToSession", async () => {
  const f = fakeFetch((u) => {
    if (u.pathname === "/4/auth/request_token") return { status: 201, body: { request_token: "T" } };
    if (u.pathname === "/4/auth/access_token") return { body: { access_token: "AT", account_id: "obj1" } };
    if (u.pathname === "/3/authentication/session/convert/4") return { body: { session_id: "S" } };
    return { body: {} };
  });
  const c = createClient({ readToken: "RT", fetchFn: f });
  assert.equal(await c.createRequestTokenV4("http://x/y"), "T");
  assert.deepEqual(JSON.parse(f.calls[0].opts.body), { redirect_to: "http://x/y" });
  assert.equal(f.calls[0].opts.method, "POST");
  assert.equal(f.calls[0].opts.headers.Authorization, "Bearer RT");
  assert.equal(c.authUrlV4("T"), "https://www.themoviedb.org/auth/access?request_token=T");
  assert.deepEqual(await c.createAccessToken("T"), { accessToken: "AT", accountObjectId: "obj1" });
  assert.deepEqual(JSON.parse(f.calls[1].opts.body), { request_token: "T" });
  assert.equal(await c.convertToSession("AT"), "S");
  assert.deepEqual(JSON.parse(f.calls[2].opts.body), { access_token: "AT" });
  assert.equal(f.calls[2].opts.headers.Authorization, "Bearer RT");
});

test("getAccountId und getDetails", async () => {
  const f = fakeFetch((u) => (u.pathname.endsWith("/account") ? { body: { id: 7 } } : { body: { id: 1 } }));
  const c = createClient({ readToken: "RT", sessionId: "SID", fetchFn: f });
  assert.equal(await c.getAccountId(), 7);
  assert.equal(f.calls[0].url.searchParams.get("session_id"), "SID");
  await c.getDetails("tv", 5);
  const u = f.calls.at(-1).url;
  assert.equal(u.pathname, "/3/tv/5");
  assert.equal(u.searchParams.get("append_to_response"), "watch/providers,videos");
});

test("getRated lädt alle Seiten mit rating und media_type", async () => {
  const f = fakeFetch((u) => {
    const page = Number(u.searchParams.get("page"));
    const kind = u.pathname.endsWith("/movies") ? "m" : "t";
    return { body: { total_pages: 2, results: [{ id: `${kind}${page}`, rating: 8 }] } };
  });
  const c = createClient({ readToken: "RT", sessionId: "SID", fetchFn: f });
  const items = await c.getRated(42);
  assert.equal(f.calls.length, 4);
  assert.ok(f.calls.every((x) => /^\/3\/account\/42\/rated\/(movies|tv)$/.test(x.url.pathname)));
  assert.equal(f.calls[0].url.searchParams.get("sort_by"), "created_at.desc");
  assert.equal(f.calls[0].url.searchParams.get("session_id"), "SID");
  assert.deepEqual(items.map((i) => [i.id, i.media_type, i.rating]).sort(), [
    ["m1", "movie", 8], ["m2", "movie", 8], ["t1", "tv", 8], ["t2", "tv", 8],
  ]);
});

test("rate und deleteRating", async () => {
  const f = fakeFetch(() => ({ status: 201, body: { success: true } }));
  const c = createClient({ readToken: "RT", sessionId: "SID", fetchFn: f });
  await c.rate("movie", 603, 7.5);
  assert.equal(f.calls[0].url.pathname, "/3/movie/603/rating");
  assert.equal(f.calls[0].opts.method, "POST");
  assert.equal(f.calls[0].url.searchParams.get("session_id"), "SID");
  assert.deepEqual(JSON.parse(f.calls[0].opts.body), { value: 7.5 });
  await c.deleteRating("tv", 5);
  assert.equal(f.calls[1].url.pathname, "/3/tv/5/rating");
  assert.equal(f.calls[1].opts.method, "DELETE");
  assert.equal(f.calls[1].opts.headers["Content-Type"], "application/json;charset=utf-8");
});

const LIST_NAME = "Watchlist-App: Gesehen-Details";

test("findOrCreateDetailsList findet vorhandene Liste auf Seite 2", async () => {
  const f = fakeFetch((u) => {
    const page = Number(u.searchParams.get("page"));
    return { body: { total_pages: 2, results: page === 1 ? [{ id: 1, name: "Andere" }] : [{ id: 99, name: LIST_NAME }] } };
  });
  const c = createClient({ readToken: "RT", accessToken: "AT", fetchFn: f });
  assert.equal(await c.findOrCreateDetailsList("obj1"), 99);
  assert.equal(f.calls[0].url.pathname, "/4/account/obj1/lists");
  assert.equal(f.calls[0].opts.headers.Authorization, "Bearer AT");
  assert.equal(f.calls.length, 2);
});

test("findOrCreateDetailsList legt private Liste an", async () => {
  const f = fakeFetch((u, o) => (o.method === "POST" ? { status: 201, body: { id: 55, success: true } } : { body: { total_pages: 1, results: [] } }));
  const c = createClient({ readToken: "RT", accessToken: "AT", fetchFn: f });
  assert.equal(await c.findOrCreateDetailsList("obj1"), 55);
  const post = f.calls.at(-1);
  assert.equal(post.url.pathname, "/4/list");
  assert.equal(post.opts.headers.Authorization, "Bearer AT");
  assert.deepEqual(JSON.parse(post.opts.body), { name: LIST_NAME, iso_639_1: "de", public: false });
});

test("getListComments sammelt Kommentare über 2 Seiten und lässt null weg", async () => {
  const f = fakeFetch((u) => {
    const page = Number(u.searchParams.get("page"));
    return { body: { total_pages: 2, comments: page === 1 ? { "movie:603": "Top", "tv:1": null } : { "tv:1100": "Gut" } } };
  });
  const c = createClient({ readToken: "RT", accessToken: "AT", fetchFn: f });
  assert.deepEqual(await c.getListComments(9), { "movie:603": "Top", "tv:1100": "Gut" });
  assert.equal(f.calls[0].url.pathname, "/4/list/9");
});

test("setListItem sendet POST dann PUT mit Kommentar", async () => {
  const f = fakeFetch(() => ({ status: 201, body: { success: true } }));
  const c = createClient({ readToken: "RT", accessToken: "AT", fetchFn: f });
  await c.setListItem(9, "movie", 603, "{\"a\":1}");
  assert.equal(f.calls.length, 2);
  assert.equal(f.calls[0].opts.method, "POST");
  assert.equal(f.calls[0].url.pathname, "/4/list/9/items");
  assert.deepEqual(JSON.parse(f.calls[0].opts.body), { items: [{ media_type: "movie", media_id: 603 }] });
  assert.equal(f.calls[1].opts.method, "PUT");
  assert.deepEqual(JSON.parse(f.calls[1].opts.body), { items: [{ media_type: "movie", media_id: 603, comment: "{\"a\":1}" }] });
});

test("setListItem toleriert POST-Fehler (bereits vorhanden), nicht aber PUT-Fehler", async () => {
  const f = fakeFetch((u, o) => (o.method === "POST" ? { status: 409, body: { status_message: "exists" } } : { body: { success: true } }));
  const c = createClient({ readToken: "RT", accessToken: "AT", fetchFn: f });
  await c.setListItem(9, "tv", 1, "x");
  assert.equal(f.calls[1].opts.method, "PUT");
  const g = fakeFetch((u, o) => (o.method === "PUT" ? { status: 500, body: {} } : { body: {} }));
  const c2 = createClient({ readToken: "RT", accessToken: "AT", fetchFn: g });
  await assert.rejects(c2.setListItem(9, "tv", 1, "x"), TmdbError);
});

test("setListItem: POST-5xx und PUT mit success:false werfen", async () => {
  const f = fakeFetch((u, o) => (o.method === "POST" ? { status: 503, body: {} } : { body: { results: [{ media_id: 1, success: true }] } }));
  const c = createClient({ readToken: "RT", accessToken: "AT", fetchFn: f });
  await assert.rejects(c.setListItem(9, "tv", 1, "x"), (e) => e instanceof TmdbError && e.status === 503);
  const g = fakeFetch((u, o) => (o.method === "PUT" ? { body: { results: [{ media_id: 1, success: false }] } } : { body: {} }));
  const c2 = createClient({ readToken: "RT", accessToken: "AT", fetchFn: g });
  await assert.rejects(c2.setListItem(9, "tv", 1, "x"), TmdbError);
});

test("removeListItem wirft bei success:false", async () => {
  const f = fakeFetch(() => ({ body: { results: [{ media_id: 1, success: false }] } }));
  const c = createClient({ readToken: "RT", accessToken: "AT", fetchFn: f });
  await assert.rejects(c.removeListItem(9, "tv", 1), TmdbError);
});

test("removeListItem sendet DELETE mit Body", async () => {
  const f = fakeFetch(() => ({ body: { success: true } }));
  const c = createClient({ readToken: "RT", accessToken: "AT", fetchFn: f });
  await c.removeListItem(9, "movie", 603);
  const { url, opts } = f.calls[0];
  assert.equal(url.pathname, "/4/list/9/items");
  assert.equal(opts.method, "DELETE");
  assert.equal(opts.headers["Content-Type"], "application/json;charset=utf-8");
  assert.equal(opts.headers.Authorization, "Bearer AT");
  assert.deepEqual(JSON.parse(opts.body), { items: [{ media_type: "movie", media_id: 603 }] });
});

test("getSeason, getRecommendations, getTrending", async () => {
  const f = fakeFetch((u) => (u.pathname.includes("/season/") ? { body: { episodes: [] } } : { body: { results: [{ id: 1 }] } }));
  const c = createClient({ readToken: "RT", fetchFn: f });
  assert.deepEqual(await c.getSeason(5, 2), { episodes: [] });
  assert.equal(f.calls[0].url.pathname, "/3/tv/5/season/2");
  assert.deepEqual(await c.getRecommendations("movie", 603), [{ id: 1, media_type: "movie" }]);
  assert.equal(f.calls[1].url.pathname, "/3/movie/603/recommendations");
  assert.equal(f.calls[1].url.searchParams.get("page"), "1");
  assert.deepEqual(await c.getTrending(), [{ id: 1 }]);
  assert.equal(f.calls[2].url.pathname, "/3/trending/all/week");
});

test("getRecommendations Seite 2, getDiscover, getGenres (deutsch)", async () => {
  const f = fakeFetch((u) => (u.pathname.includes("/genre/")
    ? { body: { genres: [{ id: 80, name: "Krimi" }, { id: "x", name: "kaputt" }, { id: 18 }] } }
    : { body: { results: [{ id: 7 }] } }));
  const c = createClient({ readToken: "RT", fetchFn: f });
  await c.getRecommendations("tv", 9, 2);
  assert.equal(f.calls[0].url.searchParams.get("page"), "2");
  assert.deepEqual(await c.getDiscover("tv", { with_genres: "80|18", "vote_count.gte": 100 }, 2), [{ id: 7, media_type: "tv" }]);
  const d = f.calls[1].url;
  assert.equal(d.pathname, "/3/discover/tv");
  assert.equal(d.searchParams.get("with_genres"), "80|18");
  assert.equal(d.searchParams.get("vote_count.gte"), "100");
  assert.equal(d.searchParams.get("page"), "2");
  assert.equal(d.searchParams.get("include_adult"), "false");
  assert.equal(d.searchParams.get("language"), "de-DE");
  assert.deepEqual(await c.getGenres("movie"), [{ id: 80, name: "Krimi" }]);
  assert.equal(f.calls[2].url.pathname, "/3/genre/movie/list");
  assert.equal(f.calls[2].url.searchParams.get("language"), "de-DE");
});

function fakeFetch429(statuses, headers = {}) {
  const calls = [];
  const fn = async (url) => {
    calls.push(url);
    const status = statuses[Math.min(calls.length - 1, statuses.length - 1)];
    return {
      ok: status >= 200 && status < 300, status,
      headers: { get: (k) => headers[k] ?? null },
      json: async () => ({ results: [], status_message: "Rate limit" }),
    };
  };
  fn.calls = calls;
  return fn;
}

test("429: ein Retry nach Retry-After (max. 5 s), dann Erfolg", async () => {
  const f = fakeFetch429([429, 200], { "Retry-After": "2" });
  const sleeps = [];
  const c = createClient({ readToken: "RT", fetchFn: f, sleep: async (ms) => { sleeps.push(ms); } });
  await c.search("x");
  assert.equal(f.calls.length, 2);
  assert.deepEqual(sleeps, [2000]);
});

test("429: Retry-After wird auf 5 s gedeckelt, ohne Header 1 s", async () => {
  const sleeps = [];
  const sleep = async (ms) => { sleeps.push(ms); };
  await createClient({ readToken: "RT", fetchFn: fakeFetch429([429, 200], { "Retry-After": "60" }), sleep }).search("x");
  await createClient({ readToken: "RT", fetchFn: fakeFetch429([429, 200]), sleep }).search("x");
  assert.deepEqual(sleeps, [5000, 1000]);
});

test("429: dritte 429 wirft TmdbError (zwei Retries)", async () => {
  const f = fakeFetch429([429]);
  const c = createClient({ readToken: "RT", fetchFn: f, sleep: async () => {} });
  await assert.rejects(() => c.search("x"), (e) => e instanceof TmdbError && e.status === 429);
  assert.equal(f.calls.length, 3);
});

test("429: zweiter Retry mit Backoff – ohne Header 1 s, dann 2 s; mit Header Retry-After", async () => {
  const sleeps = [];
  const sleep = async (ms) => { sleeps.push(ms); };
  const f = fakeFetch429([429, 429, 200]);
  await createClient({ readToken: "RT", fetchFn: f, sleep }).search("x");
  assert.equal(f.calls.length, 3);
  assert.deepEqual(sleeps, [1000, 2000]);
  sleeps.length = 0;
  await createClient({ readToken: "RT", fetchFn: fakeFetch429([429, 429, 200], { "Retry-After": "3" }), sleep }).search("x");
  assert.deepEqual(sleeps, [3000, 3000]);
});

test("createList sendet Name, Beschreibung und public", async () => {
  const f = fakeFetch(() => ({ body: { id: "L9" } }));
  const c = createClient({ readToken: "RT", accessToken: "AT", fetchFn: f });
  const id = await c.createList({ name: "N", description: "D", isPublic: true });
  assert.equal(id, "L9");
  assert.equal(f.calls[0].opts.method, "POST");
  assert.equal(f.calls[0].url.pathname, "/4/list");
  assert.equal(f.calls[0].opts.headers.Authorization, "Bearer AT");
  assert.deepEqual(JSON.parse(f.calls[0].opts.body), { name: "N", iso_639_1: "de", description: "D", public: true });
});

test("findListByName durchsucht alle Seiten", async () => {
  const f = fakeFetch((u) => {
    const page = Number(u.searchParams.get("page"));
    return { body: { total_pages: 2, results: page === 1 ? [{ id: "a", name: "x" }] : [{ id: "b", name: "Ziel" }] } };
  });
  const c = createClient({ readToken: "RT", accessToken: "AT", fetchFn: f });
  assert.equal(await c.findListByName("acc", "Ziel"), "b");
  assert.equal(await c.findListByName("acc", "nix"), null);
});

test("updateListDescription und deleteList", async () => {
  const f = fakeFetch(() => ({ body: { success: true } }));
  const c = createClient({ readToken: "RT", accessToken: "AT", fetchFn: f });
  await c.updateListDescription("L1", "neu");
  assert.equal(f.calls[0].opts.method, "PUT");
  assert.equal(f.calls[0].url.pathname, "/4/list/L1");
  assert.deepEqual(JSON.parse(f.calls[0].opts.body), { description: "neu" });
  await c.updateListDescription("L1", "neu", { isPublic: true });
  assert.deepEqual(JSON.parse(f.calls[1].opts.body), { description: "neu", public: true });
  await c.deleteList("L1");
  assert.equal(f.calls[2].opts.method, "DELETE");
  assert.equal(f.calls[2].url.pathname, "/4/list/L1");
});

test("getListFull liest alle Seiten mit Lesetoken", async () => {
  const f = fakeFetch((u) => {
    const page = Number(u.searchParams.get("page"));
    return { body: {
      name: "N", description: "D", public: true, total_pages: 2,
      results: [{ id: page, media_type: "movie" }],
      comments: page === 1 ? { "movie:1": "{\"r\":5}", "movie:2": null } : { "tv:3": "x" },
    } };
  });
  const c = createClient({ readToken: "RT", accessToken: "AT", fetchFn: f });
  const l = await c.getListFull("L1");
  assert.equal(f.calls.length, 2);
  assert.equal(f.calls[0].opts.headers.Authorization, "Bearer RT");
  assert.equal(l.name, "N");
  assert.equal(l.description, "D");
  assert.equal(l.public, true);
  assert.equal(l.items.length, 2);
  assert.deepEqual(l.comments, { "movie:1": "{\"r\":5}", "tv:3": "x" });
});

test("Batch-Methoden arbeiten in 50er-Blöcken", async () => {
  const f = fakeFetch(() => ({ body: { results: [{ success: true }] } }));
  const c = createClient({ readToken: "RT", accessToken: "AT", fetchFn: f });
  const items = Array.from({ length: 120 }, (_, i) => ({ media_type: "movie", media_id: i }));
  await c.addListItems("L1", items);
  assert.equal(f.calls.length, 3);
  assert.deepEqual(f.calls.map((x) => JSON.parse(x.opts.body).items.length), [50, 50, 20]);
  assert.ok(f.calls.every((x) => x.opts.method === "POST" && x.url.pathname === "/4/list/L1/items"));
  await c.updateListItems("L1", items.slice(0, 10));
  assert.equal(f.calls[3].opts.method, "PUT");
  await c.removeListItems("L1", items.slice(0, 10));
  assert.equal(f.calls[4].opts.method, "DELETE");
  await c.addListItems("L1", []);
  assert.equal(f.calls.length, 5);
});

test("Batch-Methoden melden abgelehnte Elemente", async () => {
  const f = fakeFetch(() => ({ body: { results: [{ success: false }] } }));
  const c = createClient({ readToken: "RT", accessToken: "AT", fetchFn: f });
  await assert.rejects(() => c.updateListItems("L1", [{ media_type: "movie", media_id: 1 }]), TmdbError);
});

test("getAccount liefert id, username, name", async () => {
  const f = fakeFetch(() => ({ body: { id: 7, username: "u", name: "Nils", extra: 1 } }));
  const c = createClient({ readToken: "RT", sessionId: "S", fetchFn: f });
  assert.deepEqual(await c.getAccount(), { id: 7, username: "u", name: "Nils" });
  assert.equal(f.calls[0].url.pathname, "/3/account");
});

test("getListFull mit asUser nutzt den Benutzer-Token", async () => {
  const f = fakeFetch(() => ({ body: { name: "P", description: "", public: true, total_pages: 1, results: [], comments: { "tv:1": "{}" } } }));
  const c = createClient({ readToken: "RT", accessToken: "AT", fetchFn: f });
  const l = await c.getListFull(5, { asUser: true });
  assert.equal(f.calls[0].opts.headers.Authorization, "Bearer AT");
  assert.match(f.calls[0].url.href, /\/4\/list\/5\?page=1/);
  assert.deepEqual(l.comments, { "tv:1": "{}" });
});

test("getListMeta liest Name und Beschreibung der eigenen Liste (Seite 1, Benutzer-Token)", async () => {
  const f = fakeFetch(() => ({ body: { name: "Det", description: "{\"friends\":[\"1\"]}", public: false, total_pages: 3 } }));
  const c = createClient({ readToken: "RT", accessToken: "AT", fetchFn: f });
  assert.deepEqual(await c.getListMeta(9), { name: "Det", description: "{\"friends\":[\"1\"]}", public: false });
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].opts.headers.Authorization, "Bearer AT");
  assert.match(f.calls[0].url.href, /\/4\/list\/9\?page=1$/);
});

test("Each-Batches: alle Blöcke werden gesendet, Ergebnis je Element", async () => {
  // Block 1: Element 3 abgelehnt (per media_id); Block 2: 500 → alle false; Block 3: ok ohne results.
  const f = fakeFetch((u, o, n) => {
    if (n === 1) return { body: { results: JSON.parse(o.body).items.map((it) => ({ media_type: it.media_type, media_id: it.media_id, success: it.media_id !== 3 })) } };
    if (n === 2) return { status: 500, body: {} };
    return { body: { success: true } };
  });
  const c = createClient({ readToken: "RT", accessToken: "AT", fetchFn: f });
  const items = Array.from({ length: 120 }, (_, i) => ({ media_type: "tv", media_id: i }));
  const ok = await c.addListItemsEach("L1", items);
  assert.equal(f.calls.length, 3);
  assert.equal(ok.length, 120);
  assert.equal(ok[3], false);
  assert.equal(ok.slice(0, 50).filter((x) => !x).length, 1);
  assert.ok(ok.slice(50, 100).every((x) => x === false));
  assert.ok(ok.slice(100).every((x) => x === true));
  assert.equal(f.calls[0].opts.method, "POST");
});

test("Each-Batches: Ergebnisse ohne media_id nach Position, PUT/DELETE", async () => {
  const f = fakeFetch(() => ({ body: { results: [{ success: true }, { success: false }] } }));
  const c = createClient({ readToken: "RT", accessToken: "AT", fetchFn: f });
  const items = [{ media_type: "movie", media_id: 1, comment: "x" }, { media_type: "movie", media_id: 2, comment: "y" }];
  assert.deepEqual(await c.updateListItemsEach("L1", items), [true, false]);
  assert.equal(f.calls[0].opts.method, "PUT");
  assert.deepEqual(await c.removeListItemsEach("L1", items), [true, false]);
  assert.equal(f.calls[1].opts.method, "DELETE");
  assert.deepEqual(await c.addListItemsEach("L1", []), []);
  assert.equal(f.calls.length, 2);
});

test("Each-Batches: 401, 404 und Netzwerkfehler werfen", async () => {
  for (const status of [401, 404]) {
    const c = createClient({ readToken: "RT", accessToken: "AT", fetchFn: fakeFetch(() => ({ status, body: {} })) });
    await assert.rejects(() => c.updateListItemsEach("L1", [{ media_type: "tv", media_id: 1 }]), (e) => e.status === status);
  }
  const c = createClient({ readToken: "RT", accessToken: "AT", fetchFn: async () => { throw new TypeError("offline"); } });
  await assert.rejects(() => c.addListItemsEach("L1", [{ media_type: "tv", media_id: 1 }]), TypeError);
});

test("getCredits movie: /credits, Top 10 nach order, Regie aus crew", async () => {
  const cast = Array.from({ length: 12 }, (_, i) => ({
    id: 100 + i, name: `S${i}`, profile_path: `/p${i}.jpg`, order: 11 - i, character: "x", popularity: 1,
  }));
  const f = fakeFetch(() => ({ body: {
    id: 603, cast,
    crew: [
      { id: 1, name: "Lana", job: "Director", department: "Directing", profile_path: "/l.jpg" },
      { id: 2, name: "Joel", job: "Producer", department: "Production" },
      { id: 3, name: "Lilly", job: "Director", department: "Directing", profile_path: null },
      { id: 1, name: "Lana", job: "Director", department: "Directing", profile_path: "/l.jpg" },
    ],
  } }));
  const c = createClient({ readToken: "RT", fetchFn: f });
  const r = await c.getCredits("movie", 603);
  const u = f.calls[0].url;
  assert.equal(u.pathname, "/3/movie/603/credits");
  assert.equal(u.searchParams.get("language"), "de-DE");
  assert.equal(r.cast.length, 10);
  assert.deepEqual(r.cast[0], { id: 111, name: "S11", profile_path: "/p11.jpg" });
  assert.deepEqual(r.cast.map((p) => p.id), [111, 110, 109, 108, 107, 106, 105, 104, 103, 102]);
  assert.deepEqual(r.directors, [{ id: 1, name: "Lana", profile_path: "/l.jpg" }, { id: 3, name: "Lilly", profile_path: null }]);
});

test("getCredits tv: /aggregate_credits, Top 10 nach total_episode_count, keine Regie", async () => {
  const cast = Array.from({ length: 12 }, (_, i) => ({
    id: 200 + i, name: `T${i}`, profile_path: null, order: i, total_episode_count: i === 0 ? 1 : 10 + i,
    roles: [{ character: "y", episode_count: 3 }],
  }));
  const f = fakeFetch(() => ({ body: { id: 5, cast, crew: [{ id: 9, name: "D", job: "Director" }] } }));
  const c = createClient({ readToken: "RT", fetchFn: f });
  const r = await c.getCredits("tv", 5);
  assert.equal(f.calls[0].url.pathname, "/3/tv/5/aggregate_credits");
  assert.equal(r.cast.length, 10);
  assert.deepEqual(r.cast[0], { id: 211, name: "T11", profile_path: null, total_episode_count: 21 });
  assert.ok(!r.cast.some((p) => p.id === 200)); // nur 1 Folge → nicht in den Top 10
  assert.deepEqual(r.directors, []);
});

test("getCredits: fehlende Listen → leer", async () => {
  const f = fakeFetch(() => ({ body: {} }));
  const c = createClient({ readToken: "RT", fetchFn: f });
  assert.deepEqual(await c.getCredits("movie", 1), { cast: [], directors: [] });
  assert.deepEqual(await c.getCredits("tv", 1), { cast: [], directors: [] });
});

test("getWatchProviders: /watch/providers/movie|tv mit watch_region=DE", async () => {
  const f = fakeFetch((u) => ({ body: { results: u.pathname.endsWith("/tv") ? [{ provider_id: 8 }] : "kaputt" } }));
  const c = createClient({ readToken: "RT", fetchFn: f });
  assert.deepEqual(await c.getWatchProviders("tv"), [{ provider_id: 8 }]);
  assert.deepEqual(await c.getWatchProviders("movie"), []);
  assert.equal(f.calls[0].url.pathname, "/3/watch/providers/tv");
  assert.equal(f.calls[0].url.searchParams.get("watch_region"), "DE");
  assert.equal(f.calls[1].url.pathname, "/3/watch/providers/movie");
});

test("findDetailsList sucht nur, legt nichts an", async () => {
  const f = fakeFetch(() => ({ body: { total_pages: 1, results: [{ id: 5, name: "Andere" }] } }));
  const c = createClient({ readToken: "RT", accessToken: "AT", fetchFn: f });
  assert.equal(await c.findDetailsList("obj"), null);
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].opts.method, "GET");
});
