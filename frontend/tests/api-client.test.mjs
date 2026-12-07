import { createServer } from "vite";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
globalThis.window = { sessionStorage: mem(), localStorage: mem() };
const vite = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), server: { middlewareMode: true }, appType: "custom", logLevel: "error" });
const { request, requestBlob, onSessionEnded } = await vite.ssrLoadModule("/src/services/apiClient.js");
const { tokenStorage } = await vite.ssrLoadModule("/src/services/tokenStorage.js");
const otpStorage = await vite.ssrLoadModule("/src/services/adminOtpChallengeStorage.js");
let ended = 0;
onSessionEnded(() => { ended += 1; });
const reply = (status) => async () => ({ ok: status < 400, status, headers: { get: () => null }, json: async () => ({ message: "x" }) });

tokenStorage.set("tok-1", false);
globalThis.fetch = reply(401);
await assert.rejects(request("/auth/me", { auth: true }));
assert.equal(ended, 1, "401 with a token -> session ended");

await assert.rejects(request("/auth/logout", { auth: true, notifyOnExpiry: false }));
assert.equal(ended, 1, "logout's 401 is ignored");

await assert.rejects(request("/auth/login", { method: "POST", body: {} }));
assert.equal(ended, 1, "401 on a login attempt (no token sent) is a wrong password, not an expiry");

globalThis.fetch = reply(500);
await assert.rejects(request("/auth/me", { auth: true }));
assert.equal(ended, 1, "a 500 is not an expiry");

// signed in again while the old request was still running -> stale 401 must not kick the new session out
globalThis.fetch = async () => { tokenStorage.set("tok-2", false); return reply(401)(); };
await assert.rejects(request("/auth/me", { auth: true }));
assert.equal(ended, 1, "stale 401 for an old token is ignored");

tokenStorage.set("download-token");
const attachmentBlob = new Blob(["private attachment"]);
globalThis.fetch = async (url, options) => {
  assert.match(url, /\/attachments\/attachment-id\/file$/);
  assert.equal(options.headers.Authorization, "Bearer download-token");
  return { ok: true, blob: async () => attachmentBlob };
};
assert.equal(await requestBlob("/attachments/attachment-id/file"), attachmentBlob, "downloads use an authenticated blob request");
console.log("api client expiry handling and attachment download: 6 checks passed");

const challenge = {
  challengeId: "challenge-123",
  email: "admin@example.test",
  resendAfterAt: Date.now() + 30000,
  returnTo: "/admin/dashboard",
};
assert.equal(otpStorage.saveAdminOtpChallenge(challenge), true);
assert.deepEqual(otpStorage.readAdminOtpChallenge(), challenge, "challenge state survives a page reload in sessionStorage");
otpStorage.clearAdminOtpChallenge();
assert.equal(otpStorage.readAdminOtpChallenge(), null, "verified challenge state is removed");
console.log("admin OTP challenge storage: 3 checks passed");
await vite.close();
