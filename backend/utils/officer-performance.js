// Officer-wise performance for the Department Manager's Reports page. The ONE place that defines the figures.
//
// Source of truth: the officer assignment records (collection officerassignments, isCurrent = true) written by
// Department Manager > Officer Management & Work Distribution. The unused Grievance.assignedOfficerId field is NOT used.
//
// Definitions (the same words are sent to the screen and printed in the CSV):
//   Total Assigned   = grievances of this department that currently have this officer as their assigned officer
//   Active Cases     = of those, grievances with status Assigned or In Progress
//   Completed Cases  = of those, grievances with status Resolved or Closed
//   Resolution Rate  = Completed Cases / Total Assigned x 100, rounded to a whole percent (N/A when Total Assigned is 0)
// A grievance that was moved to another officer counts only for the officer who holds it now (history stays in the
// assignment records). Date range = grievance submission date (the same date the other report figures use).
// No weighting, score, target or time limit is applied: nothing here is invented.
const { ACTIVE_CASE_STATUSES, COMPLETED_CASE_STATUSES } = require("./officer-assignment");

const ASSIGNMENT_STATUS_FILTERS = ["active", "completed"];

const DEFINITIONS = {
    totalAssigned: "Grievances of your department that currently have this officer assigned.",
    activeCases: "Assigned grievances whose status is Assigned or In Progress.",
    completedCases: "Assigned grievances whose status is Resolved or Closed.",
    resolutionRate: "Completed Cases divided by Total Assigned, as a whole percent. Shown as N/A when nothing is assigned.",
    dateRange: "The date filter uses the grievance submission date.",
    assignmentStatus: "Active shows only officers with at least one active case; Completed shows only officers with at least one completed case. The figures themselves are not changed by this filter.",
    scope: "Only your department's officers and grievances are counted. A grievance moved to another officer counts for its current officer only.",
};

const getId = (value) => String(value?._id || value || "");

const resolutionRateOf = (completed, total) => (total > 0 ? Math.round((completed / total) * 100) : null);

/**
 * officers     the department's officers: { _id, officerId, name, status }
 * assignments  CURRENT assignments of the department: { officerId, grievanceId }
 * grievances   the department's grievances (already limited to the date range): { _id, status }
 * Returns { rows, summary } - one row per officer to show.
 * An assignment whose grievance is not in `grievances` (other department, outside the date range) is ignored.
 */
const buildOfficerPerformance = ({ officers, assignments, grievances }) => {
    const statusById = new Map(grievances.map((grievance) => [getId(grievance._id), grievance.status]));
    const counts = new Map(officers.map((officer) => [getId(officer._id), { total: 0, active: 0, completed: 0 }]));
    for (const assignment of assignments) {
        const entry = counts.get(getId(assignment.officerId));
        const status = statusById.get(getId(assignment.grievanceId));
        if (!entry || !status) continue;
        entry.total += 1;
        if (ACTIVE_CASE_STATUSES.includes(status)) entry.active += 1;
        else if (COMPLETED_CASE_STATUSES.includes(status)) entry.completed += 1;
    }

    const rows = officers
        // An inactive officer with nothing assigned says nothing about the department, so only active officers are always listed.
        .filter((officer) => officer.status === "active" || counts.get(getId(officer._id)).total > 0)
        .map((officer) => {
            const entry = counts.get(getId(officer._id));
            return {
                id: officer._id,
                officerId: officer.officerId,
                name: officer.name,
                status: officer.status,
                totalAssigned: entry.total,
                activeCases: entry.active,
                completedCases: entry.completed,
                resolutionRate: resolutionRateOf(entry.completed, entry.total),
            };
        })
        .sort((a, b) => String(a.officerId).localeCompare(String(b.officerId), undefined, { numeric: true }));

    const totalAssigned = rows.reduce((sum, row) => sum + row.totalAssigned, 0);
    const activeCases = rows.reduce((sum, row) => sum + row.activeCases, 0);
    const completedCases = rows.reduce((sum, row) => sum + row.completedCases, 0);
    return {
        rows,
        summary: { officers: rows.length, totalAssigned, activeCases, completedCases, resolutionRate: resolutionRateOf(completedCases, totalAssigned) },
    };
};

/** Applies the "assignment status" filter to the rows (see DEFINITIONS.assignmentStatus). */
const filterByAssignmentStatus = (rows, assignmentStatus) => {
    if (assignmentStatus === "active") return rows.filter((row) => row.activeCases > 0);
    if (assignmentStatus === "completed") return rows.filter((row) => row.completedCases > 0);
    return rows;
};

module.exports = { ASSIGNMENT_STATUS_FILTERS, DEFINITIONS, buildOfficerPerformance, filterByAssignmentStatus, resolutionRateOf };
