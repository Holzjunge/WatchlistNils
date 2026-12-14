const KEY = "watchlist.settings";

function read() {
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function loadSettings() {
  const s = read();
  return {
    readToken: s.readToken ?? null,
    accessToken: s.accessToken ?? null,
    sessionId: s.sessionId ?? null,
    accountId: s.accountId ?? null,
    accountObjectId: s.accountObjectId ?? null,
    detailsListId: s.detailsListId ?? null,
    shareListId: s.shareListId ?? null, // eigene öffentliche Profil-Liste
    shareName: s.shareName ?? null,
    username: s.username ?? null, // TMDB-Benutzername (Admin-Menü, Nutzer-Übersicht); null = noch nicht bekannt
    // Altes v3-Setup (nur API-Schlüssel): braucht einmal die neue Anmeldung.
    legacy: !s.readToken && !!s.apiKey,
  };
}

export function saveSettings(partial) {
  try {
    const { legacy, ...current } = loadSettings();
    globalThis.localStorage?.setItem(KEY, JSON.stringify({ ...current, ...partial }));
  } catch {
    /* Speicher nicht verfügbar */
  }
}

export function clearSession() {
  saveSettings({ accessToken: null, sessionId: null, accountId: null, accountObjectId: null, detailsListId: null, shareListId: null, shareName: null, username: null });
}
