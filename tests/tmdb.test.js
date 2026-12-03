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

test("search hängt api_key und language an", async () => {
  const f = fakeFetch(() => ({ body: { results: [{ id: 1, media_type: "movie" }] } }));
  const c = createClient({ apiKey: "KEY", fetchFn: f });
  const res = await c.search("Matrix");
  assert.deepEqual(res, [{ id: 1, media_type: "movie" }]);
  const u = f.calls[0].url;
  assert.equal(u.origin + u.pathname, "https://api.themoviedb.org/3/search/multi");
  assert.equal(u.searchParams.get("api_key"), "KEY");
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
  const c = createClient({ apiKey: "KEY", sessionId: "SID", fetchFn: f });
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
  const c = createClient({ apiKey: "KEY", sessionId: "SID", fetchFn: f });
  await c.setWatchlist(42, "movie", 603, true);
  const { url, opts } = f.calls[0];
  assert.equal(url.pathname, "/3/account/42/watchlist");
  assert.equal(opts.method, "POST");
  assert.equal(opts.headers["Content-Type"], "application/json;charset=utf-8");
  assert.equal(url.searchParams.get("api_key"), "KEY");
  assert.equal(url.searchParams.get("session_id"), "SID");
  assert.deepEqual(JSON.parse(opts.body), { media_type: "movie", media_id: 603, watchlist: true });
});

test("request wirft TmdbError mit status", async () => {
  const f = fakeFetch(() => ({ status: 401, body: { status_message: "Invalid API key" } }));
  const c = createClient({ apiKey: "bad", fetchFn: f });
  await assert.rejects(c.getAccountId(), (err) => {
    assert.ok(err instanceof TmdbError);
    assert.equal(err.status, 401);
    return true;
  });
});

test("getDetails fragt Videos auch in Englisch an (Fallback-Trailer)", async () => {
  const f = fakeFetch(() => ({ body: { id: 1 } }));
  const c = createClient({ apiKey: "KEY", fetchFn: f });
  await c.getDetails("movie", 603);
  const u = f.calls[0].url;
  assert.equal(u.searchParams.get("language"), "de-DE");
  assert.equal(u.searchParams.get("include_video_language"), "de,en,null");
  assert.ok(u.search.includes("include_video_language=de%2Cen%2Cnull"));
});

test("Auth-Flow und Details", async () => {
  const f = fakeFetch((u) => {
    if (u.pathname.endsWith("/token/new")) return { body: { request_token: "T" } };
    if (u.pathname.endsWith("/session/new")) return { body: { session_id: "S" } };
    if (u.pathname.endsWith("/account")) return { body: { id: 7 } };
    return { body: { id: 1 } };
  });
  const c = createClient({ apiKey: "KEY", fetchFn: f });
  assert.equal(await c.createRequestToken(), "T");
  assert.equal(c.authUrl("T", "http://x/y"), "https://www.themoviedb.org/authenticate/T?redirect_to=http%3A%2F%2Fx%2Fy");
  assert.equal(await c.createSession("T"), "S");
  assert.deepEqual(JSON.parse(f.calls[1].opts.body), { request_token: "T" });
  assert.equal(await c.getAccountId(), 7);
  await c.getDetails("tv", 5);
  const u = f.calls.at(-1).url;
  assert.equal(u.pathname, "/3/tv/5");
  assert.equal(u.searchParams.get("append_to_response"), "watch/providers,videos");
});
