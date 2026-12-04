# Officer Management module (wireframe page 6) - staff directory

Officers are **administrative staff records managed by Admin. They are NOT login accounts.**
No password, token, role or authentication exists for them. The User role enum is unchanged (`citizen`, `admin`, `manager`).

## What it does
Admin sidebar -> **Officer Management** (separate from Department Managers).
- Summary cards: Total / Active / Inactive officers (counted in MongoDB, always the whole directory).
- Add New Officer, Edit, View (dialogs). Fields: full name, email, contact number (optional), department, designation, status.
- Search by Officer ID, name, email. Department filter (departments loaded from MongoDB). Status filter. Filters combine; "Reset filters"; pagination (10 per page).
- Activate / deactivate through the Edit dialog, with a confirmation first. Records are never deleted.
- Loading, empty, error (with "Try again") states. Responsive; the table scrolls inside its own box on small screens.
- **Assigned Grievances** column shows "Not enabled" (never a fake 0).
- **Officer Workload Overview** shows: "Officer-level grievance assignment is not enabled in the current workflow." No percentage.

## API (all Admin-only: `router.use(authenticate, requireRole("admin"))`)
| Method | Path | Purpose |
|---|---|---|
| GET | /api/admin/officers?search=&departmentId=&status=&page=&limit= | list + `summary` + `pagination` |
| GET | /api/admin/officers/summary | `{ total, active, inactive }` |
| GET | /api/admin/officers/:id | one officer |
| POST | /api/admin/officers | create |
| PATCH | /api/admin/officers/:id | edit (officerId can never change) |
| PATCH | /api/admin/officers/:id/status | `{ status: "active" \| "inactive" }` |

Rules: name 2-100, designation 2-100, valid email (unique, case-insensitive, 409 `EMAIL_EXISTS`), contact number optional but validated, department must exist and be **active** when chosen. When editing, the department is only re-checked if it was changed, so an officer whose department was deactivated later can still be edited (same convention as Department Managers).

## Database changes (new collections only)
- `officers`: `officerId` (unique, OFF-001...), `name`, `email` (unique), `contactNumber`, `departmentId` (ref Department), `designation`, `status` (`active`/`inactive`), timestamps.
- `counters`: `{ _id: "officer", seq }`, used to generate OFF-xxx with one atomic increment (safe when two admins create officers at once; numbers are never reused).
- Existing collections are not changed. No migration is needed.

## Audit trail
New events `officer_created`, `officer_updated`, `officer_status_changed` and target type `Officer` (shown in Activity Logs). Only field names are logged, never values.

## Files
New: `backend/models/officer.model.js`, `backend/models/counter.model.js`, `backend/controller/officer.controller.js`, `backend/tests/officers.test.js`, `frontend/src/pages/admin/AdminOfficers.jsx`, `frontend/src/utils/officerForm.js`, `frontend/src/styles/admin-officers.css`, `frontend/tests/officer-form.test.js`, this document.
Modified (small additions only): `backend/models/index.js`, `backend/routes/admin.routes.js`, `backend/utils/audit.js`, `backend/package.json` (test script), `frontend/src/pages/AdminDashboard.jsx` (sidebar entry + section), `frontend/src/services/adminService.js`, `frontend/src/main.jsx` (css import), `frontend/src/utils/auditLogs.js` (label), `frontend/package.json` (test script).

## Not changed
User model and role enum, authentication, Manager module and APIs, departments, grievance model / statuses / history, `PATCH /api/grievances/:id/assign-department`.

## Not supported (needs future approval)
Officer-level grievance assignment, per-officer counts, workload percentage, officer login.

## Tests
    # MongoDB must be running; the database name must contain "test"
    cd backend && MONGO_DB_NAME=cms_test JWT_SECRET=test node tests/officers.test.js    # or: npm run test:officers
    cd frontend && node tests/officer-form.test.js                                       # also part of npm test
