const ACCESS_TOKEN_KEY = "access_token";

function safeReadStorage(key) {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeWriteStorage(key, value) {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.sessionStorage.setItem(key, value);
  } catch {
    // Almacenamiento restringido o cuota llena: mantener token en memoria.
  }
}

function safeRemoveStorage(key) {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.sessionStorage.removeItem(key);
  } catch {
    // Ignorar error si sessionStorage no está disponible.
  }
}

let accessToken = safeReadStorage(ACCESS_TOKEN_KEY);
const listeners = new Set();

function notifyListeners() {
  for (const listener of listeners) {
    listener(accessToken);
  }
}

export function getAccessToken() {
  return accessToken;
}

export function setAccessToken(token) {
  accessToken = token;
  safeWriteStorage(ACCESS_TOKEN_KEY, token);
  notifyListeners();
}

export function clearAccessToken() {
  if (accessToken === null) {
    safeRemoveStorage(ACCESS_TOKEN_KEY);
    return;
  }

  accessToken = null;
  safeRemoveStorage(ACCESS_TOKEN_KEY);
  notifyListeners();
}

export function subscribeToTokenChanges(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
