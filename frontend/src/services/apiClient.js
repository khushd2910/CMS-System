import { tokenStorage } from "./tokenStorage";

// "/api" in development (Vite proxy). Set VITE_API_BASE_URL for production.
export const BASE_URL = (import.meta.env.VITE_API_BASE_URL || "/api").replace(/\/$/, "");
const TIMEOUT_MS = 15000;

// The app registers one function here (AuthContext). It is called when the server says "401" to a request that
// carried a login token: the session has expired, or was ended (for example by a password reset).
let sessionEndedHandler = null;
export function onSessionEnded(handler) {
  sessionEndedHandler = handler;
  return () => {
    if (sessionEndedHandler === handler) sessionEndedHandler = null;
  };
}

export function notifySessionEnded(sentToken) {
  if (sentToken && tokenStorage.get() === sentToken) {
    sessionEndedHandler?.();
  }
}

export class ApiError extends Error {
  // status 0 means the request never reached the server.
  constructor({ status, message, code, details, serverCode, serverData, retryAfterSeconds }) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code; // "NETWORK" | "TIMEOUT" | undefined
    this.details = details;
    this.serverCode = serverCode; // e.g. "CAPTCHA_INVALID", sent by the backend
    this.serverData = serverData;
    this.retryAfterSeconds = retryAfterSeconds; // set on 429: how long until trying again is allowed
  }
}

// notifyOnExpiry: set to false for a call where a 401 is expected and means nothing (e.g. signing out).
// timeoutMs: how long to wait for the server (file uploads pass a longer time).
// body: normally an object (sent as JSON). A FormData body (file uploads) is sent as it is, and the browser
// adds the right Content-Type itself, including the boundary the server needs to read the file.
export async function request(path, { method = "GET", body, auth = false, signal, notifyOnExpiry = true, timeoutMs = TIMEOUT_MS } = {}) {
  const headers = { Accept: "application/json" };
  const isFormData = typeof FormData !== "undefined" && body instanceof FormData;
  if (body !== undefined && !isFormData) headers["Content-Type"] = "application/json";
  let sentToken = null;
  if (auth) {
    sentToken = tokenStorage.get();
    if (sentToken) headers.Authorization = `Bearer ${sentToken}`;
  }

  // Abort the request if the server takes too long, or if the caller cancels.
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  signal?.addEventListener("abort", () => controller.abort(), { once: true });

  let response;
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : isFormData ? body : JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (error) {
    if (signal?.aborted) throw error; // cancelled by the caller on purpose
    throw new ApiError({
      status: 0,
      code: timedOut ? "TIMEOUT" : "NETWORK",
      message: timedOut ? "The request timed out." : "Could not reach the server.",
    });
  } finally {
    clearTimeout(timer);
  }

  // The backend always replies with JSON, but guard against HTML error pages.
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    // A 401 on a request that sent a token = the login is no longer valid. Only react if it is still the SAME
    // token (the person may have signed in again while this request was running).
    if (response.status === 401 && sentToken && notifyOnExpiry && tokenStorage.get() === sentToken) {
      sessionEndedHandler?.();
    }
    // On "too many attempts" (429) the server says how long to wait, in a header and in the body.
    const headerSeconds = Number(response.headers.get("Retry-After"));
    throw new ApiError({
      retryAfterSeconds: headerSeconds > 0 ? headerSeconds : data?.retryAfterSeconds,
      status: response.status,
      message: data?.message || `Request failed with status ${response.status}.`,
      details: data?.errors,
      serverCode: data?.code,
      serverData: data,
    });
  }
  return data;
}

// withHeaders: true returns { blob, headers } instead of just the blob (the export screens read the row-count headers).
export async function requestBlob(path, { auth = true, signal, notifyOnExpiry = true, timeoutMs = TIMEOUT_MS, withHeaders = false } = {}) {
  const headers = { Accept: "application/octet-stream" };
  const sentToken = auth ? tokenStorage.get() : null;
  if (sentToken) headers.Authorization = `Bearer ${sentToken}`;
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  signal?.addEventListener("abort", () => controller.abort(), { once: true });

  let response;
  try {
    response = await fetch(`${BASE_URL}${path}`, { headers, signal: controller.signal });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ApiError({
      status: 0,
      code: timedOut ? "TIMEOUT" : "NETWORK",
      message: timedOut ? "The request timed out." : "Could not reach the server.",
    });
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    let data = null;
    try { data = await response.json(); } catch { data = null; }
    if (response.status === 401 && sentToken && notifyOnExpiry && tokenStorage.get() === sentToken) {
      sessionEndedHandler?.();
    }
    const headerSeconds = Number(response.headers.get("Retry-After"));
    throw new ApiError({
      retryAfterSeconds: headerSeconds > 0 ? headerSeconds : data?.retryAfterSeconds,
      status: response.status,
      message: data?.message || `Request failed with status ${response.status}.`,
      serverCode: data?.code,
      serverData: data,
    });
  }
  const blob = await response.blob();
  return withHeaders ? { blob, headers: response.headers } : blob;
}
