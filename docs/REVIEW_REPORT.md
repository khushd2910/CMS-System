# Grievance Management System – review, fixes and recommendations

Scope: the full project ZIP (`CMS-System-master`). Everything below was checked by reading the code; items marked **Verified** were also run.
Test environment: MongoDB 7.0 started locally and used only through a database named `cms_test` (see section 9).

---

## 1. Summary of issues identified

| # | Area | Finding | Category |
|---|------|---------|----------|
| 1 | Roles | Three login roles remain consistent. The Department Manager dashboard and grievance, officer-work, escalation-record and reporting screens are implemented. Officer records can be assigned work but Officers do not log in. | Implemented; separate Officer login remains policy-dependent |
| 1b | Statuses | The 7-status workflow (`submitted`, `under_review`, `assigned`, `in_progress`, `resolved`, `rejected`, `closed`) is explicitly retained over the 5-status summary so Admin rejection (`rejected`) and post-resolution closure (`closed`) continue working without breaking the lifecycle. | Decision recorded |
| 2 | Escalation | The system records manager escalations and shows oldest open cases at the 7-day age threshold. This is an attention indicator, not an approved SLA. Escalations still have no recipient or response workflow. | A fixed (list / wording) / B (recipient and escalation policy) |
| 3 | Priority | Stored values are `low/medium/high/urgent`; labels now render consistently. The wireframe's "Critical" wording still needs product approval. | A fixed / B (rename) |
| 4 | Public pages | About, Services, Policies and Contact are implemented. The contact form is now connected to a rate-limited endpoint and administrator inbox. Official organisation details and policy text are still placeholders. | A fixed / C (official text) |
| 5 | Audit | Citizen sign-in/registration, account activation changes, append-only protection and record-level search are implemented. Retention remains indefinite unless an approved period is configured; no automatic deletion is performed. | A fixed / B (retention duration) |
| 6 | Security | Deactivated citizens cannot receive a token. Production HTTPS HSTS and weak production `JWT_SECRET` warnings are implemented. | A fixed |
| 7 | Security (open) | See section 10. |  |

## 2. Issues fixed (Category A)

* Public pages built (About, Services, Policies, Contact) with real, existing links and facts taken from the code (upload rules, limits, security measures). No invented official data.
* Public contact messages now have server-side field validation, a per-visitor rate limit, administrator-only list/detail/update routes, an administrator inbox and audit logging when a message is updated.
* Demo helpline, support email and postal address values were removed; public pages now clearly indicate that official details must be supplied.
* Consistent priority display label (`priorityLabel`) used in the admin list, filter, detail badge, selector and confirmation dialogs. Stored values unchanged.
* Admin dashboard now lists older open grievances. The seven-day indicator is labelled as attention/age, not as an approved SLA.
* Audit trail: new events `citizen_login` (success / failure / blocked), `citizen_registered`, `user_status_changed` (activated / deactivated); append-only guard on the model; extra indexes; filters `targetType` and `targetId`; defensive scrubbing of secrets in log text.
* Deactivated citizens no longer receive a session token at sign-in (same generic "Invalid email or password." answer as staff).
* HSTS header (production + HTTPS requests only) and a start-up warning for a short or placeholder `JWT_SECRET` in production.
* Tests added: `backend/tests/audit-hardening.test.js` (18 checks).

## 3. Issue 1 – Roles and permissions (current state)

| Role | Backend | Frontend |
|------|---------|----------|
| citizen | own grievances only (`canAccessGrievance`, list scope `{citizenId}`); can create grievances, upload evidence, read own notifications | `/citizen/*` routes wrapped in `ProtectedRoute roles=["citizen"]` |
| admin | every grievance; assign/reassign department; reject; review; priority; users, managers, departments, dashboard, audit log (`/api/admin/*` is `requireRole("admin")`) | `/admin/dashboard` wrapped with `ADMIN_PORTAL_ROLES` |
| manager | only grievances whose `departmentId` equals their own; no department ⇒ empty list and no access | `/manager/dashboard` wrapped with `MANAGER_PORTAL_ROLES` |

Checks performed (code + **Verified** by `npm test` (33) and `test:scope` (27)):

* Citizens cannot reach admin APIs (403) or other citizens' grievances; frontend sends wrong-role visitors to the correct login page.
* A manager cannot open, list, change or attach files to another department's grievance; `?departmentId=` cannot widen the list; a manager without a department sees nothing.
* Backend authorization is applied on every protected route; the frontend guard is only a convenience and matches the backend roles.
* The JWT role is **not** trusted: `middleware/auth.js` reloads the user from the database on each request and also checks `isActive` and `tokenVersion`.
* A separate admin sign-in (CAPTCHA + email OTP) and manager sign-in (CAPTCHA) exist; `/api/auth/login` accepts citizens only.

**What Department Managers do today (backend):** accept a case (`assigned → in_progress`), resolve with remarks, close, send a resolved case back to `in_progress`, change priority, add/remove evidence while the case is open, receive assignment notifications. **Admins** triage (`submitted → under_review`, reject with remarks) and assign/reassign departments.

**Separate Officer login?** Not supported by the current login design. Officer directory records, assignments, work distribution and manager performance reporting are implemented, but Officer is not a login role. I did **not** add an Officer sign-in or dashboard.

**If Officer logins are approved, expected changes:**

* Add an Officer login role and account provisioning, then define department/grievance access boundaries and allowed actions.
* Add the corresponding authentication routes, protected UI and migration; reuse existing Officer directory and assignment records where possible.
* Update authorization, audit coverage and tests before exposing Officer work screens.

## 4. Issue 2 – Escalation

**Exists today:** managers can create append-only escalation records for eligible grievances; records include remarks and snapshots, and are listed in the manager escalation screens. The admin/manager dashboards show open cases at the seven-day age threshold, explicitly as an attention indicator rather than an approved SLA.
**Missing:** recipient/authority, escalation levels, notifications to a receiving authority, and an admin response/return workflow. Escalation records do not change grievance status, and there is no `escalated` status.

**Recommended design (needs approval – nothing implemented):**

| Question | Recommendation |
|----------|----------------|
| Who can escalate | Manager of the department (to admin) and admin (to a higher authority). Citizens may *request* a review, not escalate. |
| Eligibility | Open case and (overdue by the approved SLA, or priority urgent with no progress for N days). Manual escalation allowed earlier with a reason. |
| Reason | Required free text plus a short reason code list (SLA breached, needs another department, citizen complaint, other). |
| Level / authority | Level 1 admin, Level 2 designated senior authority. Needs the organisation's chain of command. |
| Notification | In-portal notification and email to the receiving authority; citizen notified that the case was escalated. |
| History / audit | Separate `Escalation` records (grievance, from, to, level, reason, by, at) + `StatusHistory` action `escalated` + audit event `grievance_escalated`. |
| Return to normal | Receiving authority de-escalates with remarks; case returns to the previous status. Terminal cases cannot be escalated. |
| Implementation choice | Prefer an `escalationLevel` flag on the grievance **without** a new status so the existing transition table stays intact. |

**Requires manager approval:** SLA length (7 days is an existing constant, not an approved SLA), whether overdue is measured from creation or last action, escalation levels and who they are, whether automatic escalation is allowed, whether an `escalated` status is wanted, citizen visibility of escalations.

## 5. Issue 3 – Priority consistency

| Place | Value / label found |
|-------|---------------------|
| Backend enum (`grievance-rules.js`, model, input validation, list filter, priority endpoint) | `low, medium, high, urgent` – consistent everywhere; invalid values return 400 |
| Citizen submission form | no priority field (backend ignores it, defaults to `medium`) |
| Admin list / filter / detail / selector | previously raw lowercase value; now `Low, Medium, High, Urgent` |
| Dashboard | "Escalation Alerts" / "Urgent open cases" use `urgent` |
| Manager dashboard | implemented: department grievances, progress monitoring, officer work distribution, escalation records and department reports |
| Reports | no priority breakdown |
| Wireframe | "Critical" |

`urgent` and wireframe `Critical` represent the same top level. **Recommendation:** keep stored `urgent`; display "Urgent" everywhere (done), or if the project manager prefers the wireframe wording change **only** the label map in `frontend/src/utils/grievanceRules.js` (`PRIORITY_LABELS`) to show "Critical" – one line, no data migration. Renaming the enum would need a database migration (`updateMany`), new validation lists and test updates, so it waits for approval.

## 6. Issue 4 – Public pages

New files: `pages/public/AboutUs.jsx`, `Services.jsx`, `Policies.jsx`, `ContactUs.jsx`, `components/public/InfoBlocks.jsx`, `config/portalInfo.js`, `styles/public-pages.css`; routes updated in `App.jsx`.
Responsive (auto-fit grids, single column ≤ 600 px), same navy/cream theme, skip-link/headings/landmarks via the shared layout.
**Contact form:** implemented as `POST /api/contact`, limited to five submissions per visitor per 15 minutes. Administrators can list, open and update contact messages in the Contact Messages dashboard section. No email response is sent because an official support mailbox has not been supplied.

## 7. Issue 5 – Audit log

Checked (code + tests):

| Requirement | Status |
|-------------|--------|
| Staff logins, failures, blocks, logout, password reset | recorded (existing) |
| Citizen sign-in, failures, blocks, registration | **now recorded** |
| Grievance create / assign / reassign / status / priority | recorded (existing, with grievance reference in details) |
| Account activation / deactivation | **now recorded** as `user_status_changed` (plus the existing `user_updated`) |
| Passwords, OTPs, tokens never stored | none are passed to the logger; **now also scrubbed** defensively |
| Not editable by the app | **now enforced** at model level (update/delete/replace/save-existing throw); no API route exists |
| Not logged (unchanged, deliberate in `CHANGES.md`) | forgot-password requests, reads/searches, citizen grievance views |

**Retention state (duration/deletion approval still needed):**

* `GET /api/admin/audit-retention` reports whether retention is indefinite or a positive `AUDIT_LOG_RETENTION_DAYS` value is configured. The default is indefinite.
* Automatic deletion is disabled; the duration must come from the organisation's legal/records policy.
* Archiving: scheduled export of rows older than the online period to compressed, hashed files in write-once storage; delete from the live collection only after export is verified. Alternatively a MongoDB TTL index on `createdAt` once the period is approved (deletes without archive – only if the policy allows).
* Access: admins read-only (existing); consider a distinct "auditor" capability later; no role can edit.
* Search: filters by event, outcome, role, user, identifier, target type/id, date range (all available).
* Tamper protection: model guard (done) **plus** a MongoDB user for the app without update/delete rights on `auditlogs`, and restricted direct DB access; optionally hash-chain rows.
* Indexing: added `{event, createdAt}` and `{targetType, targetId, createdAt}`; existing `{createdAt}`, `{userId, createdAt}` and the lock-out index remain. Review index size against expected volume.
* Limitation: the guard stops accidental or application-level changes; someone with direct database access or the raw driver can still alter data.

## 8. Issue 6 – Production-readiness review

**Backend – OK:** bcrypt (cost 12) password hashing; JWT with `tokenVersion` revocation and expiry (`JWT_EXPIRES_IN`, default 1 day); DB re-check of role/active state; CAPTCHA; database-backed login lock-out; OTP/verification codes hashed with expiry and attempt limits; input validation with enum checks; magic-byte check, 10 MB and 5-file limits for uploads; authenticated Cloudinary delivery with 10-minute signed URLs and the same access rule as grievances; security headers, CORS allow-list; SMTP failures return 503 and never create half accounts; ObjectId/validation/duplicate errors map to 400/409.
**Frontend – partly reviewed:** I read `App.jsx`, `ProtectedRoute`, the token storage / API client, the admin dashboard and grievance screens, `VerifyEmail` and the new public pages. Route guards, expired-session handling, return-to-page and duplicate-submit guards (button loading state, idempotency key) look correct in those files. I did **not** review every page's loading, empty and error states, and I did not exercise the login, registration, OTP, reset or wizard screens in a browser (their backend endpoints are covered by the backend tests). The project builds, and the four public pages were server-rendered in a smoke test.
**Not testable here:** real SMTP delivery, real Cloudinary upload/delete, browser/visual responsive checks (no browser session), the frontend ESLint run (lint dev-dependencies are not installed in this environment).

## 9. Tests

All run against a local MongoDB 7.0 and database `cms_test`; nothing touched any development or production database.

| Command | Result |
|---------|--------|
| `npm run test:unit` | passed |
| `npm run test:scope` (grievance-list-scope) | 27 checks passed |
| `npm test` (workflow) | 33 checks passed |
| `npm run test:citizen` | 13 checks passed |
| `npm run test:staff` | 25 checks passed |
| `npm run test:session` | 9 checks passed |
| `npm run test:audit` (new) | 18 checks passed |
| `npm run test:contacts` | passed (contact validation, response rules and rate limit) |
| `backend: npm run test:all` | passed, including database-backed suites |
| `frontend: npm test` | 67 checks passed |
| `frontend: vite build` | built successfully; reports a 714 kB JS chunk and an ineffective dynamic import |
| frontend ESLint | **not run** (dependencies missing) |

`test:all` includes the contact-message checks. No browser/E2E tests exist.

## 10. Remaining security and reliability risks

1. **Logout does not revoke the token** (stateless JWT, 1-day default). Option: bump `tokenVersion` on logout or add a denylist.
2. CAPTCHA store, resend limits and the request rate limiters are **in memory** (single process only; reset on restart).
3. No global API rate limit (only login, grievance create, upload, resend and password-reset limits).
4. JWT stored in browser storage (XSS exposure risk if XSS ever occurs); an httpOnly-cookie design would be stronger.
5. The audit guard is application-level only (section 7).
6. No backup/restore procedure or scripts in the repository; MongoDB connection has no retry/reconnect handling at start-up (server exits if the first connection fails).
7. Forgot-password requests and citizen read actions are not audited (deliberate, unchanged).
8. No automated browser tests. SMTP and Cloudinary integrations still need deployment-environment checks.
9. Email-change does not sign out existing sessions.

## 11. Approval needed / missing information

**Category B (approval required):** adding a separate Officer login; escalation recipient/levels and response workflow; automatic escalation and SLA length; renaming `urgent` to `critical` (or showing "Critical"); audit retention period and deletion/archiving; session revocation on logout.

**Category C (organisation must supply):** organisation name; support email, telephone and postal address; office hours; grievance/nodal officer details; official privacy policy; official terms and conditions; data retention statement. These appear as dashed "To be provided by the organisation" boxes; fill them in `frontend/src/config/portalInfo.js` (text for the policy/terms sections must be added to `Policies.jsx`).

## 12. Recommended next steps

1. Get decisions for section 11 (Category B) and fill the Category C data.
2. Add token revocation on logout; move shared in-memory CAPTCHA and rate-limit stores to MongoDB or Redis before running several servers.
3. Add backup/restore documentation and scheduled backups; add DB-level permissions for `auditlogs`.
4. Add browser-based end-to-end tests for login, submission and dashboards, and install/run ESLint in CI.
