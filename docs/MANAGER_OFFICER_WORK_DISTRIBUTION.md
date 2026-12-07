# Department Manager > Officer Management & Work Distribution (wireframe page 5)

Belongs to the **Department Manager** dashboard only. Nothing was added to the Admin dashboard, and Officer is still **not** a login role
(roles stay `citizen`, `admin`, `manager`). Officers remain staff records created/edited by Admin (Officer Management, page 6).

## Existing architecture found (before this change)
- `Officer` model + Admin-only CRUD (`/api/admin/officers`) already existed: `officerId` (OFF-001), name, email, contactNumber, departmentId, designation, status active/inactive.
- Grievances were assigned to a **department only** (`PATCH /api/grievances/:id/assign-department`, admin). The `assignedOfficerId` mentioned in older notes does **not** exist in the Grievance schema or code: nothing could assign an officer.
- Manager access = `requireRole("manager")` + `canAccessGrievance` (grievance.departmentId == manager.departmentId). Statuses/transitions in `utils/grievance-rules.js` (unchanged).
- The manager dashboard "View Officer Workload" button was a "pending PM approval" notice. It now opens this page.

## Database change (one new collection, nothing migrated)
`officerassignments` (`models/officer-assignment.model.js`): one document per officer-period on a grievance.
`grievanceId, officerId, departmentId, assignedBy, type (assigned|reassigned), remarks, previousAssignmentId, previousOfficerId, assignedAt, isCurrent, endedAt, endedBy, endReason (reassigned|department_changed)`.
- Partial unique index `{grievanceId}` where `isCurrent: true` -> the database refuses a second current officer for one grievance.
- Reassigning closes the old record (`isCurrent:false`, `endedAt/endedBy/endReason`) and creates a new one pointing back at it. Nothing is deleted or overwritten. Grievance, status history, reference numbers and department assignment are **not changed** by an officer assignment (no status change, no new status).
- Existing collections are untouched. Run once on deployment so the index is built: start the server (Mongoose `autoIndex`) or `OfficerAssignment.init()`.

## API (all `authenticate` + `requireRole("manager")`; department always = the manager's own `departmentId`, any `departmentId` in query/body is ignored)
| Method | Path | Purpose |
|---|---|---|
| GET | /api/manager/officers?search=&page=&limit= | own officers + counts + `summary {totalOfficers, activeOfficers, handlingCases}` |
| GET | /api/manager/officers/active | active officers (for the picker) with workload |
| GET | /api/manager/officers/workload | department workload: open / with officer / unassigned / assignedPercent / per-officer |
| GET | /api/manager/officers/:id | one officer (404 if another department's) |
| GET | /api/manager/assignments/eligible | open grievances of the department without an officer |
| GET | /api/manager/assignments/assigned | open grievances with their current officer |
| GET | /api/manager/assignments/history?officerId=&grievanceId= | history, newest first (404 for another department's officer/grievance) |
| POST | /api/manager/assignments | `{grievanceId, officerId, remarks?}` first assignment |
| POST | /api/manager/assignments/reassign | `{grievanceId, officerId, remarks}` remarks mandatory |
Reused: `GET /api/grievances/manager-dashboard` (department name only). Modified: `assignDepartment` (admin) now also closes the old officer assignment when a grievance moves to a different department (`endReason: department_changed`).

## Rules
- Eligible = grievance of the manager's department, status `assigned` or `in_progress`, no current officer. Officer must be in the same department and `active`. Reassign needs a current officer, a different officer, and remarks (<= 500).
- Errors: 404 for another department's grievance/officer (indistinguishable from missing), 400 validation / inactive officer / wrong status, 409 already assigned or changed concurrently.
- Audit: new events `officer_assigned`, `officer_reassigned` (target = the grievance; officer IDs only, remarks never logged).
- Counts: **Active** = current assignments on grievances in `assigned`/`in_progress`; **Completed** = current assignments on `resolved`/`closed` (a resolved grievance sent back to `in_progress` becomes active again). `rejected` counts as neither. Handling Cases = sum of Active over the department's officers.
- Availability: only **Available** (active) / **Inactive**. There is no "Busy" (no approved threshold).
- "% Assigned" formula (needs PM approval): open grievances that have an officer / all open grievances of the department x 100 (open = assigned, in_progress). Shown as e.g. "50% Assigned - 2 of 4 open grievances have an officer"; if there are no open grievances no percentage is shown. Per-officer bars show each officer's share of the department's active officer work.

## Notifications
Officers have no accounts, so none are notified. No citizen/manager notification is sent for officer assignment (changes only the staff-level owner, not the status). Recorded instead in assignment history + audit log. See PM decisions.

## Tests
- `cd backend && node tests/manager-officers.test.js` (offline, 45 checks, fake in-memory DB; also `npm run test:manager-officers`).
- `cd frontend && node tests/officer-work.test.js` (9 checks; part of `npm test`).
- Not run in the build environment: real MongoDB (no server, no npm registry access). Please run the scenarios below on a database whose name contains "test": two managers/departments, assign, duplicate assign (409), two parallel assigns, reassign, inactive officer, cross-department 404s, admin department move, existing `npm run test:all`.

## Known limits
- Counts are computed in application code from two queries per request (fine for a department's volume); switch to an aggregation if one department holds tens of thousands of assigned grievances.
- Reassign is not a database transaction (standalone MongoDB): the old record is closed with a conditional update, the new one inserted, and the old one restored if the insert fails.
- An officer moved to another department by Admin keeps their old assignments; those grievances show a warning in Reassign Work and are not counted in either department's officer figures until reassigned.
- Deactivating an officer does not move their open grievances; the manager reassigns them.
- `ManagerGrievanceDetail.jsx` / `ManagerReports.jsx` still carry older "pending PM approval (Officer role removed)" text; not touched (unrelated modules). Admin Officer Management still shows "Not enabled" for its Assigned Grievances column (Admin must not hold this feature).

## Needs project manager approval
Officer-level assignment itself as the final workflow; the % Assigned formula; whether to show "Busy" and on what rule; notifying citizens/managers (and how staff are told) on assignment; eligible statuses (currently assigned/in_progress); whether remarks on first assignment should be mandatory; behaviour when an officer is deactivated or moved department; per-officer figures in Manager Reports.
