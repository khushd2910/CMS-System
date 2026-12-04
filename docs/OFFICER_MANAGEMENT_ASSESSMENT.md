# Officer Management (wireframe page 6) - architecture assessment

Status: **BLOCKED - requires project manager approval.** No code was changed.

## What was inspected
- `backend/models/user.model.js`: role enum is `citizen | admin | manager`. No officer role or designation field.
- `backend/models/department.model.js`: no officer relationship.
- `backend/models/grievance.model.js`: assignment is by `departmentId` only. `assignedOfficerId` is a leftover, unused field (see `backend/CHANGES.md`).
- `backend/controller/grievance.controller.js` (`assignDepartment`): assigns to a department, never to a person.
- `backend/routes/admin.routes.js`: managers, users, departments, reports, audit logs, announcements. Nothing for officers.
- Frontend: `AdminDashboard.jsx` sidebar has no officer entry. `AdminReports.jsx`, `ManagerDashboard.jsx`, `ManagerGrievanceDetail.jsx` already show "pending PM approval (Officer role removed)".

## Feature-by-feature
| Wireframe feature | Supported today? | Notes |
|---|---|---|
| Total / Active / Inactive Officers | No | No officer records exist. Managers must not be counted as officers. |
| Search, department and status filters, pagination | No | Nothing to filter. The pattern in `AdminManagers.jsx` / `listManagers` can be reused. |
| Officer ID (OFF-001), designation | No | No such fields. |
| Assigned Grievances column | **Blocked** | Grievances have no officer-level assignment. |
| Add / Edit / View / Activate / Deactivate | No | Needs a new entity. |
| Officer Workload Overview (79% Assigned) | **Blocked** | No assignment data and no approved denominator. |

## Decisions needed from the project manager
1. Are Officers wanted at all, given the Officer role was removed?
2. If yes: **staff records only (no login)**, or login accounts (new role, permissions, auth flow)?
3. Is officer-level grievance assignment wanted? Who assigns (admin or manager), which statuses allow it, and what happens to a grievance when its officer is deactivated?
4. What does "% Assigned" mean (assigned grievances / all grievances? / capacity)?

## Proposed design once approved (staff-record option, no login)
- New `Officer` model: `officerId` (unique, generated OFF-001...), `fullName`, `email` (unique), `contactNumber`, `departmentId` (ref Department), `designation`, `isActive`, timestamps.
- Admin-only routes under the existing `router.use(authenticate, requireRole("admin"))`: `GET/POST /api/admin/officers`, `GET/PATCH /api/admin/officers/:id`, plus summary counts in the list response.
- Deactivation only flips `isActive`; no grievance is deleted or silently reassigned.
- Workload and the Assigned Grievances column only if approved: add optional `assignedOfficerId` (ref Officer) to Grievance plus a status-history action.
- New `AdminOfficers.jsx` section and sidebar entry, reusing `AdminManagers.jsx` styling. Department Managers stays separate and untouched.
- Tests on a database whose name contains "test".

## Not touched
Manager model/auth, grievance and department relationships, all existing modules.
