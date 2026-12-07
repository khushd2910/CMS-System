# Citizen Security Hardening Report

**Status:** Implemented; automated checks pass for the security changes. Production rollout still requires the services listed below.

## Findings addressed

| # | Finding | Resolution |
|---|---|---|
| 1 | Pre-registration account takeover | Pending records contain only the email and verification state. The profile and password are submitted with the one-time code and saved only after successful verification. Registration details remain in page memory, not browser storage or the URL. |
| 2 | Email bombing and account enumeration | Registration and password reset require CAPTCHA. Responses are generic and have a minimum response duration. Mongo-backed limits cap requests at 5 per email/purpose and 20 total email requests per IP per day; short-window IP limits also apply. |
| 3 | Verification-code brute force | Failed attempts accumulate across resends and are not reset. A pending registration allows at most five guesses. Resends do not issue a code after the attempt limit. |
| 4 | Abusable account-wide lockout and weak CAPTCHA | Account-wide lockout was removed: failures are limited per IP/account and per IP, so other visitors are not locked out. Production uses server-verified Cloudflare Turnstile; the OCR-readable local image challenge and its endpoint are unavailable in production. CAPTCHA requests are rate-limited, and active local challenges are not evicted. |
| 5 | Long-lived client-only sessions | Access tokens expire after 30 minutes and are stored in `sessionStorage`. Logout revokes the token version server-side. Verified email changes and password resets revoke all existing sessions. Users sign in again after token expiry; no refresh-token system was added. |
| 6 | Client-trusted citizen snapshots | New grievance snapshots are derived from the authenticated account. Staff search uses account records rather than client-supplied snapshot fields. |
| 7 | Staff data in citizen-visible history | Citizen history is reduced to permitted status events, generic staff labels, and no internal remarks/details. Staff retain the complete history. |
| 8 | HTML injection in email templates | Names, grievance references/statuses, remarks, reset URLs, and email-change values are HTML-escaped. |
| 9 | Attachment malware, quota race, and URL exposure | Uploads are signature-checked and ClamAV-scanned. A unique database slot enforces the five-file cap during concurrent uploads. Files are delivered through an authenticated, grievance-authorized proxy, size-checked and scanned before delivery; Cloudinary delivery URLs are not returned to clients. |
| 10 | Evidence persisted on device | Draft evidence and failed-upload records now live only in page memory. They are cleared on logout/session expiry, and the legacy IndexedDB database is removed at startup and logout. Other grievance-form draft fields remain tab-scoped in `sessionStorage`. |
| 11 | Third-party postal lookup | Browser calls to the postal provider were removed. Citizens enter PIN codes manually; no PIN or address is sent to that provider. |
| 12 | Password policy gaps | Frontend registration/reset use the same password validator, including the bcrypt 72-byte ceiling and common-password blocklist. The backend enforces the same policy. |
| 13 | Shared citizen/staff password reset | Citizen and staff reset-request and reset-token endpoints are role-scoped. A reset token issued for one account class cannot reset another. |

## Production requirements and remaining limits

- Configure **both** `VITE_TURNSTILE_SITE_KEY` (frontend build environment) and `TURNSTILE_SECRET_KEY` (backend secret environment), and set the deployed backend's `NODE_ENV=production`. Never place the secret in a `VITE_` variable. Production CAPTCHA fails closed if either key is missing or the provider is unavailable.
- Configure and monitor a trusted ClamAV service with `CLAMAV_HOST` and `CLAMAV_PORT`. Attachment upload and download fail closed with HTTP 503 when scanning is unavailable.
- Configure SMTP and Cloudinary credentials. Email-reset responses are generic; delivery failures are logged and reset tokens are removed.
- MongoDB-backed email request counters require their TTL index. The server initializes the index during startup.
- The short-window IP rate limiter and development CAPTCHA challenge store are process-local. Deployments with multiple backend instances should use shared storage for consistent short-window limits; daily email caps are MongoDB-backed.
- When a citizen exhausts the five verification guesses, the pending registration remains blocked until its 24-hour expiry. The citizen must restart registration after that expiry.
- PIN format and Gujarat jurisdiction are validated, but the project has no authoritative postal directory to verify that a PIN belongs to the selected city/taluka.
- Existing production attachments should be tested against the configured Cloudinary authenticated-delivery setup before rollout. Downloads are proxied and rescanned, but this report is not a production Cloudinary/ClamAV certification.

## Verification

Passed: citizen auth (20 checks), staff auth (25), session security (9), CAPTCHA/Turnstile (6), audit hardening (18), workflow (33), grievance scope (27), malware scanning (3), attachment security (10), email templates (3), and the remaining backend regression suites (activity logs, announcements, contacts, reports, departments, officers, manager officers, escalations, and officer performance). The standalone grievance-input test passed. Frontend `npm test` and `npm run build` passed; `git diff --check` passed.

`npm run test:all` does not complete because its first test, the pre-existing `backend/tests/admin-login-utils.test.js`, throws `Error: unsolvable` at line 17. The remaining suites were run separately and passed. The frontend build reports the existing large-chunk warning (723 kB minified JavaScript); it does not fail the build.
