const BASE = "https://api.themoviedb.org/3";
const LANGUAGE = "de-DE";

export class TmdbError extends Error {
  constructor(message, status) {
    super(message);
    this.name = "TmdbError";
    this.status = status;
  }
}

export function createClient({ apiKey, sessionId, fetchFn = (...a) => fetch(...a) }) {
  async function request(method, path, { params = {}, body, session = false } = {}) {
    const url = new URL(BASE + path);
    url.searchParams.set("api_key", apiKey);
    url.searchParams.set("language", LANGUAGE);
    if (session && sessionId) url.searchParams.set("session_id", sessionId);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
    const opts = { method };
    if (body !== undefined) {
      opts.headers = { "Content-Type": "application/json;charset=utf-8" };
      opts.body = JSON.stringify(body);
    }
    const res = await fetchFn(url.toString(), opts);
    let data = null;
    try { data = await res.json(); } catch { /* leerer oder ungültiger Body */ }
    if (!res.ok) {
      throw new TmdbError(data?.status_message || `TMDB-Fehler ${res.status}`, res.status);
    }
    return data;
  }

  async function getAllPages(path, mediaType) {
    const items = [];
    let page = 1;
    let totalPages = 1;
    do {
      const data = await request("GET", path, {
        params: { page, sort_by: "created_at.desc" },
        session: true,
      });
      totalPages = data.total_pages || 1;
      for (const item of data.results || []) items.push({ ...item, media_type: mediaType });
      page++;
    } while (page <= totalPages);
    return items;
  }

  return {
    async createRequestToken() {
      return (await request("GET", "/authentication/token/new")).request_token;
    },
    authUrl(token, redirectTo) {
      return `https://www.themoviedb.org/authenticate/${token}?redirect_to=${encodeURIComponent(redirectTo)}`;
    },
    async createSession(token) {
      const data = await request("POST", "/authentication/session/new", { body: { request_token: token } });
      return data.session_id;
    },
    async getAccountId() {
      return (await request("GET", "/account", { session: true })).id;
    },
    async search(query) {
      const data = await request("GET", "/search/multi", { params: { query, include_adult: false } });
      return data.results || [];
    },
    async getWatchlist(accountId) {
      const [movies, tv] = await Promise.all([
        getAllPages(`/account/${accountId}/watchlist/movies`, "movie"),
        getAllPages(`/account/${accountId}/watchlist/tv`, "tv"),
      ]);
      return [...movies, ...tv];
    },
    async setWatchlist(accountId, mediaType, id, onList) {
      await request("POST", `/account/${accountId}/watchlist`, {
        session: true,
        body: { media_type: mediaType, media_id: id, watchlist: onList },
      });
    },
    getDetails(mediaType, id) {
      return request("GET", `/${mediaType}/${id}`, {
        params: { append_to_response: "watch/providers,videos", include_video_language: "de,en,null" },
      });
    },
  };
}
