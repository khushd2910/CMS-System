# Admin Reports & Analytics (Page 7)

Admin sidebar -> **Reports**. Not the same as the Department Manager "Reports & Performance" screen.

## API (all admin only: `authenticate` + `requireRole("admin")` on the whole admin router)
| Method & path | Purpose |
|---|---|
| `GET /api/admin/reports?fromDate=&toDate=` | Summary cards, department chart data, monthly data |
| `GET /api/admin/reports/export?fromDate=&toDate=` | CSV download |
| `GET /api/admin/reports/export-pdf?fromDate=&toDate=` | PDF download |

Dates are `YYYY-MM-DD`, both optional (empty = all dates). Real calendar dates only; end date may not be before the
start date (400). A range filters on the **submission date** (`createdAt`) using whole days in Indian time (IST).

## Definitions (same as the manager report)
- Resolved = `resolved` + `closed`. Pending = `submitted`, `under_review`, `assigned`, `in_progress`.
- Rejected counts in Total only (shown as a note under the cards).
- Average resolution time = mean(`resolvedAt` - `createdAt`) over resolved/closed grievances that have a resolution date
  not earlier than the submission date. No data -> "N/A".
- Department chart: every active department (zero shown as 0) plus inactive ones only if they have grievances in range.
  Grievances with no department (or a deleted one) are not in the chart; the count is shown under it.
- Monthly: Received by submission month, Resolved by resolution month, every month filled (zeros), year kept in the key.

## Exports
- CSV columns: Reference Number, Department, Submission Date, Status, Priority, Resolution Date. No citizen data.
  Max 5,000 newest rows (the screen says so when cut). Excel-safe (UTF-8 BOM, formula characters neutralised).
- PDF: built in `utils/simple-pdf.js` (no new package). Period, summary, department bars + table, monthly line chart + table.

## Officer-wise Performance Summary
Not built. The Officer role and per-officer assignment were removed, so there is no real data. The page and PDF say
"Pending project manager approval". No database changes were made.

## Files
New: `backend/controller/admin-report.controller.js`, `backend/utils/admin-report.js`, `backend/utils/admin-report-pdf.js`,
`backend/utils/simple-pdf.js`, `backend/tests/admin-reports.test.js`, `frontend/src/pages/admin/AdminReports.jsx`,
`frontend/src/styles/admin-reports.css`.
Changed: `backend/routes/admin.routes.js`, `backend/middleware/rate-limit.js`, `backend/package.json` (script `test:reports`),
`frontend/src/pages/AdminDashboard.jsx`, `frontend/src/services/adminService.js`, `frontend/src/main.jsx`.

Run the tests: `MONGO_DB_NAME=cms_test npm run test:reports` (wipes that database; refuses names without "test").
