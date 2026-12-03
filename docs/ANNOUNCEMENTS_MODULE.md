# Notifications & Announcements module (wireframe page 9)

Admin screen: **Admin Dashboard → Announcements**. Public view: **Public Announcements** panel on the Citizen and Manager dashboards.

## What was reused / what is new
| Area | Reused | New |
|---|---|---|
| Departments for the drop-down | existing `GET /api/departments?active=true` | – |
| Auth / roles | `authenticate`, `requireRole("admin")`, admin router | – |
| Notification History | existing audit trail (`AuditLog`, `recordAudit`) | 4 event names (below) |
| Per-user notifications (`Notification`) | **not touched** | – |
| Storage of announcements | – | `Announcement` collection (`models/announcement.model.js`) |

Why a new collection: `Notification` is one document per user (`userId` required, tied to grievances). An announcement is one document for a whole audience.

## Database changes
New collection `announcements`: title, description, audience (`all_citizens` \| `department`), departmentId, publishDate, expiryDate, status (`draft` \| `published`), publishedAt, createdBy, updatedBy, isDeleted/deletedAt/deletedBy, timestamps.
No migration needed. New audit events: `announcement_created` (draft), `announcement_published`, `announcement_updated`, `announcement_deleted`; new audit target type `Announcement`.

* `status` stores only the admin's decision (draft/published). *Scheduled / Active / Expired* are **calculated from the dates on every request**, so nothing has to run in the background to expire an announcement.
* Dates are calendar days in India time: visible from 00:00 on the publication day until 23:59:59 on the expiry day.
* Delete is a **soft delete** (record kept, hidden everywhere, history entry kept) to match the project's audit approach.

## APIs
Admin only (inside the existing admin router): `GET /api/admin/announcements` (page, limit, status, search) · `GET /api/admin/announcements/history` · `GET /api/admin/announcements/:id` · `POST /api/admin/announcements` · `PATCH /api/admin/announcements/:id` · `DELETE /api/admin/announcements/:id`
Public: `GET /api/announcements` – anonymous/citizen: live "All Citizens" only; manager: plus own department (from the database record, never from the request); admin: all live.

## Business rules enforced on the server
Title 3–150, description 10–3000 (plain text; control characters removed; React escapes on display) · both dates required and real · expiry strictly later than publication · publishing needs publication date ≥ today and expiry ≥ today (a draft may keep older dates until published) · department must exist and be active · All Citizens ignores any department sent · a draft is published only by an explicit `status: "published"` · a published announcement cannot go back to draft · same title+audience+publication date = 409 (double submit) · unknown fields (createdBy, isDeleted …) are ignored.

## Notification delivery – needs project-manager decision
Saving/publishing an announcement does **not** create a `Notification` for each user. Delivery is by the live feed above. If bell-style per-user notifications are wanted, a fan-out (a job writing one `Notification` per citizen/manager, plus a way to show notifications without a grievance) is needed – not built, to avoid a second notification system.

## Files
Backend – new: `models/announcement.model.js`, `controller/announcement.controller.js`, `routes/announcement.routes.js`, `utils/announcement-rules.js`, `tests/announcements.test.js`. Modified: `models/index.js`, `routes/admin.routes.js`, `index.js`, `utils/audit.js`, `package.json` (test script).
Frontend – new: `pages/admin/AdminAnnouncements.jsx`, `components/public/AnnouncementsPanel.jsx`, `services/announcementService.js`, `utils/announcements.js`, `styles/announcements.css`, `tests/announcements.test.js`. Modified: `pages/AdminDashboard.jsx` (menu item + section), `pages/CitizenDashboard.jsx` and `pages/ManagerDashboard.jsx` (one `<AnnouncementsPanel />` line each), `services/adminService.js`, `utils/auditLogs.js` (one label), `main.jsx` (css import), `package.json`.

## Tests
`cd backend && npm run test:announcements` (42 checks) · `cd frontend && npm test` (30 checks incl. 12 new).
Backend checks use the real routers, auth middleware, controller, rules and Mongoose schema, but an **in-memory stand-in for MongoDB** (like the project's other offline tests). They have **not** been run against a real MongoDB `…test…` database, and the screen has not been checked in a real browser. Do both before release.

## Known limits
* No expiry/publish event is written to history when a date passes (no background job); History shows admin actions only.
* "Sent To" in History is the audience at the time you look, read from the announcement.
* Editing a published announcement cannot unpublish it; delete it instead (unsupported rule avoided).
* The Citizen *Notifications* page is unchanged; announcements appear on the dashboards.
