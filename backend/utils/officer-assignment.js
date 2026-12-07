// Rules and helpers for Officer-level grievance assignment (Department Manager > Officer Management & Work Distribution).
// The ONE place to change what counts as "active" or "completed" work for an officer.

// A grievance is ACTIVE work for its officer while it is open at department level, and COMPLETED work once it is
// resolved or closed. "rejected" counts as neither (it can only happen before a department is assigned).
// These are the existing grievance statuses; none are added and none are changed by an officer assignment.
const ACTIVE_CASE_STATUSES = ["assigned", "in_progress"];
const COMPLETED_CASE_STATUSES = ["resolved", "closed"];
// Statuses in which a manager may give a grievance its first officer, or move it to another officer.
const ASSIGNABLE_TO_OFFICER_STATUSES = ACTIVE_CASE_STATUSES;

const REMARKS_MAX = 500;

// Availability shown to the manager. Only the approved active / inactive staff status exists, so that is all it says:
// there is NO "Busy" (that would need a workload threshold nobody has approved).
const availabilityOf = (officerStatus) => (officerStatus === "active" ? "available" : "inactive");

const getId = (value) => String(value?._id || value || "");

/**
 * Counts each officer's current cases.
 *   officerIds   ids of the officers that belong to the department (only they are counted)
 *   assignments  CURRENT assignments of the department: { officerId, grievanceId }
 *   grievances   the department's grievances behind those assignments: { _id, status }
 * Returns { perOfficer: Map(officerId -> { active, completed }), handlingCases, completedCases }.
 * An assignment whose grievance is missing (moved to another department) or rejected is ignored.
 */
const buildWorkload = ({ officerIds, assignments, grievances }) => {
    const statusById = new Map(grievances.map((grievance) => [getId(grievance._id), grievance.status]));
    const perOfficer = new Map([...officerIds].map((id) => [String(id), { active: 0, completed: 0 }]));
    let handlingCases = 0;
    let completedCases = 0;
    for (const assignment of assignments) {
        const officer = perOfficer.get(getId(assignment.officerId));
        const status = statusById.get(getId(assignment.grievanceId));
        if (!officer || !status) continue;
        if (ACTIVE_CASE_STATUSES.includes(status)) {
            officer.active += 1;
            handlingCases += 1;
        } else if (COMPLETED_CASE_STATUSES.includes(status)) {
            officer.completed += 1;
            completedCases += 1;
        }
    }
    return { perOfficer, handlingCases, completedCases };
};

/**
 * Formula for the "% Assigned" bar (needs project-manager approval before it is treated as final):
 *   assigned % = open grievances that currently have an Officer / all open grievances of the department x 100
 * "Open" = status assigned or in_progress. Returns null (never 0 or 100) when the department has no open grievance.
 */
const assignedPercent = (assignedOpen, openTotal) =>
    openTotal > 0 ? Math.round((assignedOpen / openTotal) * 100) : null;

/** An officer's share of the department's active officer work, in whole percent (null when nobody is handling anything). */
const shareOfHandling = (officerActive, handlingCases) =>
    handlingCases > 0 ? Math.round((officerActive / handlingCases) * 100) : null;

/** Closes the current officer assignment(s) of a grievance. History is kept: nothing is deleted. */
const endCurrentAssignments = async (grievanceId, endedBy, reason) => {
    const { OfficerAssignment } = require("../models"); // lazy: this file is also used by pure unit tests
    return OfficerAssignment.updateMany(
        { grievanceId, isCurrent: true },
        { $set: { isCurrent: false, endedAt: new Date(), endedBy, endReason: reason } }
    );
};

module.exports = {
    ACTIVE_CASE_STATUSES,
    COMPLETED_CASE_STATUSES,
    ASSIGNABLE_TO_OFFICER_STATUSES,
    REMARKS_MAX,
    availabilityOf,
    buildWorkload,
    assignedPercent,
    shareOfHandling,
    endCurrentAssignments,
};
