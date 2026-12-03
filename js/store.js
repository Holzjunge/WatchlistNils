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
    apiKey: s.apiKey ?? null,
    sessionId: s.sessionId ?? null,
    accountId: s.accountId ?? null,
  };
}

export function saveSettings(partial) {
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify({ ...loadSettings(), ...partial }));
  } catch {
    /* Speicher nicht verfügbar */
  }
}

export function clearSession() {
  saveSettings({ sessionId: null, accountId: null });
}
