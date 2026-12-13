import { fetchAllPages } from "./paging.js";

const BASE_V3 = "https://api.themoviedb.org/3";
const BASE_V4 = "https://api.themoviedb.org/4";
const LANGUAGE = "de-DE";

export class TmdbError extends Error {
  /** extra: {code: TMDB status_code, path: Endpunkt (maskiert, ohne Query), client: Client der Anfrage} */
  constructor(message, status, { code = null, path = null, client = null } = {}) {
    super(message);
    this.name = "TmdbError";
    this.status = status;
    this.code = code;
    this.path = path;
    // nicht aufzählbar: taucht nicht in JSON/Logs als ganzes Objekt auf
    Object.defineProperty(this, "client", { value: client, enumerable: false, writable: true });
  }
}

/** Endpunkt für Diagnose: v3/v4-Präfix, Konto-IDs maskiert, nie Query (Session) oder Token. */
export function maskPath(path, v4 = false) {
  const clean = String(path || "").split("?")[0].replace(/\/account\/[^/]+/, "/account/…");
  return (v4 ? "/4" : "/3") + clean;
}

const DETAILS_LIST_NAME = "Watchlist-App: Gesehen-Details";

const defaultSleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createClient({ readToken, accessToken, sessionId, fetchFn = (...a) => fetch(...a), sleep = defaultSleep }) {
  let api = null; // der zurückgegebene Client: hängt an jedem Fehler (alte Session erkennen)
  // v3: Bearer readToken, language + session_id. v4: Bearer readToken (Auth) oder accessToken (Listen).
  async function request(method, path, { params = {}, body, session = false, v4 = false, token } = {}) {
    const url = new URL((v4 ? BASE_V4 : BASE_V3) + path);
    if (!v4) url.searchParams.set("language", LANGUAGE);
    if (session && sessionId) url.searchParams.set("session_id", sessionId);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
    const headers = { Authorization: `Bearer ${token || readToken}` };
    const opts = { method, headers };
    if (body !== undefined) {
      headers["Content-Type"] = "application/json;charset=utf-8";
      opts.body = JSON.stringify(body);
    }
    let res = await fetchFn(url.toString(), opts);
    // Rate-Limit: bis zu zweimal erneut versuchen, nach Retry-After (höchstens 5 s), sonst 1 s, dann 2 s.
    for (let retry = 1; res.status === 429 && retry <= 2; retry++) {
      const header = res.headers?.get?.("Retry-After");
      const secs = header ? Number(header) : NaN;
      await sleep(Number.isFinite(secs) && secs >= 0 ? Math.min(secs, 5) * 1000 : retry * 1000);
      res = await fetchFn(url.toString(), opts);
    }
    let data = null;
    try { data = await res.json(); } catch { /* leerer oder ungültiger Body */ }
    if (!res.ok) {
      throw new TmdbError(data?.status_message || `TMDB-Fehler ${res.status}`, res.status, {
        code: Number.isInteger(data?.status_code) ? data.status_code : null, path: maskPath(path, v4), client: api,
      });
    }
    return data;
  }

  async function getAllPages(path, mediaType) {
    const pages = await fetchAllPages((page) => request("GET", path, {
      params: { page, sort_by: "created_at.desc" },
      session: true,
    }));
    return pages.flatMap((data) => (data.results || []).map((item) => ({ ...item, media_type: mediaType })));
  }

  async function bothTypes(kind, accountId) {
    const [movies, tv] = await Promise.all([
      getAllPages(`/account/${accountId}/${kind}/movies`, "movie"),
      getAllPages(`/account/${accountId}/${kind}/tv`, "tv"),
    ]);
    return [...movies, ...tv];
  }

  function assertItemsOk(data) {
    if (data?.results?.some((r) => r.success === false)) throw new TmdbError("TMDB hat das Listenelement abgelehnt.", 422);
    return data;
  }

  const listRequest = (method, path, opts = {}) => request(method, path, { v4: true, token: accessToken, ...opts });

  async function batchItems(method, listId, items) {
    for (let i = 0; i < items.length; i += 50) {
      assertItemsOk(await listRequest(method, `/list/${listId}/items`, { body: { items: items.slice(i, i + 50) } }));
    }
  }

  /**
   * Like batchItems, but sends every chunk and returns one boolean per item (true = accepted).
   * Rejected items and chunks with a 4xx/5xx answer count as false. 401, 403, 404 and network errors throw.
   */
  async function batchItemsEach(method, listId, items) {
    const ok = [];
    for (let i = 0; i < items.length; i += 50) {
      const chunk = items.slice(i, i + 50);
      let data;
      try {
        data = await listRequest(method, `/list/${listId}/items`, { body: { items: chunk } });
      } catch (err) {
        if (!(err instanceof TmdbError) || [401, 403, 404].includes(err.status)) throw err;
        ok.push(...chunk.map(() => false));
        continue;
      }
      const results = Array.isArray(data?.results) ? data.results : [];
      chunk.forEach((it, j) => {
        const hit = results.find((r) => r?.media_id === it.media_id && (r.media_type == null || r.media_type === it.media_type))
          ?? (results[j] && results[j].media_id == null ? results[j] : null);
        ok.push(hit ? hit.success !== false : true);
      });
    }
    return ok;
  }

  api = {
    async createRequestTokenV4(redirectTo) {
      const data = await request("POST", "/auth/request_token", { v4: true, body: { redirect_to: redirectTo } });
      return data.request_token;
    },
    authUrlV4(token) {
      return `https://www.themoviedb.org/auth/access?request_token=${encodeURIComponent(token)}`;
    },
    async createAccessToken(token) {
      const data = await request("POST", "/auth/access_token", { v4: true, body: { request_token: token } });
      return { accessToken: data.access_token, accountObjectId: data.account_id };
    },
    async convertToSession(accessTok) {
      const data = await request("POST", "/authentication/session/convert/4", { body: { access_token: accessTok } });
      return data.session_id;
    },
    async getAccountId() {
      return (await request("GET", "/account", { session: true })).id;
    },
    async getAccount() {
      const d = await request("GET", "/account", { session: true });
      return { id: d.id, username: d.username, name: d.name };
    },
    async search(query) {
      const data = await request("GET", "/search/multi", { params: { query, include_adult: false } });
      return data.results || [];
    },
    getWatchlist(accountId) {
      return bothTypes("watchlist", accountId);
    },
    async setWatchlist(accountId, mediaType, id, onList) {
      await request("POST", `/account/${accountId}/watchlist`, {
        session: true,
        body: { media_type: mediaType, media_id: id, watchlist: onList },
      });
    },
    getRated(accountId) {
      return bothTypes("rated", accountId);
    },
    async rate(mediaType, id, value) {
      await request("POST", `/${mediaType}/${id}/rating`, { session: true, body: { value } });
    },
    async deleteRating(mediaType, id) {
      await request("DELETE", `/${mediaType}/${id}/rating`, { session: true, body: {} });
    },
    async createList({ name, description, isPublic = false }) {
      const body = { name, iso_639_1: "de", public: isPublic };
      if (description) body.description = description;
      const created = await listRequest("POST", "/list", { body });
      return created.id;
    },
    async findListByName(accountObjectId, name) {
      const hitIn = (data) => (data.results || []).find((l) => l.name === name);
      const pages = await fetchAllPages((page) => listRequest("GET", `/account/${accountObjectId}/lists`, { params: { page } }),
        { stop: hitIn });
      for (const data of pages) { const hit = hitIn(data); if (hit) return hit.id; }
      return null;
    },
    async findOrCreateDetailsList(accountObjectId) {
      const found = await this.findListByName(accountObjectId, DETAILS_LIST_NAME);
      if (found) return found;
      return this.createList({ name: DETAILS_LIST_NAME, isPublic: false });
    },
    findDetailsList(accountObjectId) {
      return this.findListByName(accountObjectId, DETAILS_LIST_NAME);
    },
    // Alle Anbieter einer Region (Filme oder Serien), roh: [{provider_id, provider_name, logo_path, display_priorities}].
    async getWatchProviders(kind, region = "DE") {
      const data = await request("GET", `/watch/providers/${kind === "tv" ? "tv" : "movie"}`, { params: { watch_region: region } });
      return Array.isArray(data?.results) ? data.results : [];
    },
    async updateListDescription(listId, description, { isPublic } = {}) {
      const body = isPublic === undefined ? { description } : { description, public: isPublic };
      await listRequest("PUT", `/list/${listId}`, { body });
    },
    async deleteList(listId) {
      await listRequest("DELETE", `/list/${listId}`);
    },
    // Öffentliche Liste (auch fremde): Lesetoken; eigene Liste mit { asUser: true } per Benutzer-Token.
    async getListFull(listId, { asUser = false } = {}) {
      const pages = await fetchAllPages((page) => (asUser
        ? listRequest("GET", `/list/${listId}`, { params: { page } })
        : request("GET", `/list/${listId}`, { v4: true, params: { page } })));
      const [head] = pages;
      const list = { name: head.name || "", description: head.description || "", public: !!head.public, items: [], comments: {} };
      for (const data of pages) {
        list.items.push(...(data.results || []));
        for (const [k, v] of Object.entries(data.comments || {})) if (v != null) list.comments[k] = v;
      }
      return list;
    },
    // Nur Kopfdaten der eigenen (auch privaten) Liste: erste Seite, Benutzer-Token.
    async getListMeta(listId) {
      const data = await listRequest("GET", `/list/${listId}`, { params: { page: 1 } });
      return { name: data.name || "", description: data.description || "", public: !!data.public };
    },
    addListItems: (listId, items) => batchItems("POST", listId, items),
    updateListItems: (listId, items) => batchItems("PUT", listId, items),
    removeListItems: (listId, items) => batchItems("DELETE", listId, items),
    addListItemsEach: (listId, items) => batchItemsEach("POST", listId, items),
    updateListItemsEach: (listId, items) => batchItemsEach("PUT", listId, items),
    removeListItemsEach: (listId, items) => batchItemsEach("DELETE", listId, items),
    async getListComments(listId) {
      // Private Detail-Liste: Benutzer-Token (getListFull nutzt den Lesetoken).
      const pages = await fetchAllPages((page) => listRequest("GET", `/list/${listId}`, { params: { page } }));
      const comments = {};
      for (const data of pages) for (const [k, v] of Object.entries(data.comments || {})) if (v != null) comments[k] = v;
      return comments;
    },
    async setListItem(listId, mediaType, id, comment) {
      try {
        await listRequest("POST", `/list/${listId}/items`, { body: { items: [{ media_type: mediaType, media_id: id }] } });
      } catch (err) {
        // Bereits vorhanden (4xx) ist kein Fehler; Anmeldung, Netzwerk und 5xx schon.
        if (!(err instanceof TmdbError) || err.status < 400 || err.status >= 500 || err.status === 401 || err.status === 403) throw err;
      }
      await batchItems("PUT", listId, [{ media_type: mediaType, media_id: id, comment }]);
    },
    async removeListItem(listId, mediaType, id) {
      await batchItems("DELETE", listId, [{ media_type: mediaType, media_id: id }]);
    },
    getSeason(tvId, n) {
      return request("GET", `/tv/${tvId}/season/${n}`);
    },
    async getRecommendations(mediaType, id, page = 1) {
      const data = await request("GET", `/${mediaType}/${id}/recommendations`, { params: { page } });
      return (data.results || []).map((r) => ({ ...r, media_type: mediaType }));
    },
    // Vorschläge „Neu & beliebt für dich“: /discover/movie bzw. /discover/tv. params: TMDB-Filter (with_genres …).
    async getDiscover(mediaType, params = {}, page = 1) {
      const type = mediaType === "tv" ? "tv" : "movie";
      const data = await request("GET", `/discover/${type}`, { params: { include_adult: false, ...params, page } });
      return (data.results || []).map((r) => ({ ...r, media_type: type }));
    },
    // Genre-Liste (deutsch): [{id, name}].
    async getGenres(mediaType) {
      const data = await request("GET", `/genre/${mediaType === "tv" ? "tv" : "movie"}/list`);
      return (Array.isArray(data?.genres) ? data.genres : []).filter((g) => Number.isInteger(g?.id) && typeof g.name === "string");
    },
    async getTrending() {
      return (await request("GET", "/trending/all/week")).results || [];
    },
    // Statistik: Filme /credits (Top 10 nach order, Regie aus crew), Serien /aggregate_credits
    // (Top 10 nach total_episode_count; Regie kommt dort aus created_by der Details).
    async getCredits(mediaType, id) {
      const tv = mediaType === "tv";
      const data = await request("GET", tv ? `/tv/${id}/aggregate_credits` : `/movie/${id}/credits`);
      const person = (p) => ({ id: p.id, name: p.name ?? "", profile_path: p.profile_path ?? null });
      const cast = (Array.isArray(data?.cast) ? data.cast : []).filter((p) => p && Number.isInteger(p.id));
      const eps = (p) => p.total_episode_count || 0;
      const order = (p) => (Number.isFinite(p.order) ? p.order : Infinity);
      const top = tv // sort ist stabil: Gleichstand behält die TMDB-Reihenfolge
        ? cast.sort((a, b) => eps(b) - eps(a)).slice(0, 10).map((p) => ({ ...person(p), total_episode_count: eps(p) }))
        : cast.sort((a, b) => order(a) - order(b)).slice(0, 10).map(person);
      const directors = [];
      if (!tv) {
        for (const p of Array.isArray(data?.crew) ? data.crew : []) {
          if (p?.job === "Director" && Number.isInteger(p.id) && !directors.some((d) => d.id === p.id)) directors.push(person(p));
        }
      }
      return { cast: top, directors };
    },
    getDetails(mediaType, id) {
      return request("GET", `/${mediaType}/${id}`, {
        params: { append_to_response: "watch/providers,videos", include_video_language: "de,en,null" },
      });
    },
  };
  return api;
}
