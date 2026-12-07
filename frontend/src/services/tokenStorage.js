// Keeps the JWT between page reloads in this tab only.
// Only the token is stored. The password is never stored anywhere.

const KEY = "ngrp.auth.token";

function safe(action, fallback = null) {
  try {
    return action();
  } catch {
    // Storage can be blocked (private mode, strict browser settings).
    return fallback;
  }
}

export const tokenStorage = {
  get() {
    return safe(() => {
      const sessionToken = window.sessionStorage.getItem(KEY);
      if (sessionToken) return sessionToken;
      const legacyToken = window.localStorage.getItem(KEY);
      if (!legacyToken) return null;
      window.localStorage.removeItem(KEY);
      window.sessionStorage.setItem(KEY, legacyToken);
      return legacyToken;
    });
  },
  set(token) {
    this.clear();
    safe(() => window.sessionStorage.setItem(KEY, token));
  },
  clear() {
    safe(() => window.sessionStorage.removeItem(KEY));
    safe(() => window.localStorage.removeItem(KEY));
  },
};
