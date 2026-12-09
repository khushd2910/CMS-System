/**
 * Grievance business rules - the ONE place to change them.
 *
 * Roles in the system: "citizen", "admin", "manager" (department manager).
 */

const STATUSES = [
    "submitted",
    "under_review",
    "assigned",
    "in_progress",
    "resolved",
    "rejected",
    "closed",
];

const PRIORITIES = ["low", "medium", "high", "urgent"];

/**
 * Categories a grievance can be filed under. The citizen form's list
 * (frontend/src/config/grievanceCategories.js) must match this one.
 */
const CATEGORIES = [
    "Roads and Infrastructure",
    "Water Supply",
    "Electricity",
    "Sanitation and Waste Management",
    "Public Health",
    "Education",
    "Transportation",
    "Municipal Services",
    "Revenue and Land Administration",
    "Social Welfare",
    "Agriculture",
    "Police and Public Safety",
    "Government Employee Services",
    "Other Government Services",
    "Other",
    // Legacy value retained for existing records and API compatibility.
    "Sanitation",
];

/**
 * Status transitions allowed through PATCH /api/grievances/:id/status.
 *
 *   TRANSITIONS[currentStatus][newStatus] = roles that may make the move
 *
 * A move that is not listed here is rejected. Two moves are NOT here on
 * purpose, because they happen through the assign-department endpoint:
 *   submitted / under_review / assigned / in_progress  ->  assigned
 *
 * A manager can only move grievances that belong to their own department
 * (that check lives in canAccessGrievance, not in this table).
 */
const TRANSITIONS = {
    submitted: {
        under_review: ["admin"],
        rejected: ["admin"],
    },
    under_review: {
        rejected: ["admin"],
    },
    assigned: {
        in_progress: ["manager"],
    },
    in_progress: {
        resolved: ["manager"],
    },
    resolved: {
        closed: ["admin", "manager"],
        // Sends the work back, e.g. when the resolution was not good enough.
        in_progress: ["admin", "manager"],
    },
    rejected: {}, // final
    closed: {}, // final
};

/** Grievances still being worked on. Used by every "open" count (dashboards, overdue age indicator, list filters). */
const OPEN_STATUSES = ["submitted", "under_review", "assigned", "in_progress"];

/** Statuses from which admin may (re)assign a grievance to a department. */
const ASSIGNABLE_STATUSES = ["submitted", "under_review", "assigned", "in_progress"];
// Attachments can only be added (or deleted by a manager) in these statuses. resolved, rejected and closed are refused.
// frontend/src/utils/grievanceRules.js mirrors this list so the upload box is only shown when the server will accept it.
const ATTACHMENT_MUTABLE_STATUSES = ASSIGNABLE_STATUSES;

/**
 * How often a citizen may reopen the same resolved grievance.
 *  - maxReopens:  total reopens allowed over the life of one grievance.
 *  - cooldownMs:  minimum wait after a reopen before the citizen can reopen again.
 */
const REOPEN_LIMITS = {
    maxReopens: 3,
    cooldownMs: 24 * 60 * 60 * 1000,
};

/**
 * Why a citizen cannot reopen this grievance right now, or null if they can.
 * Pure function (no database) so the server check and the tests share the same rule.
 * Returns { code, message, retryAfterSeconds? }.
 */
const getReopenBlock = (grievance, now = new Date()) => {
    const count = Number(grievance?.reopenCount) || 0;
    if (count >= REOPEN_LIMITS.maxReopens) {
        return {
            code: "REOPEN_LIMIT_REACHED",
            message: `This grievance has already been reopened ${REOPEN_LIMITS.maxReopens} times and cannot be reopened again. Please contact the department or file a new grievance.`,
        };
    }
    const last = grievance?.lastReopenedAt ? new Date(grievance.lastReopenedAt).getTime() : 0;
    const waitMs = last ? last + REOPEN_LIMITS.cooldownMs - now.getTime() : 0;
    if (waitMs > 0) {
        const hours = Math.ceil(waitMs / (60 * 60 * 1000));
        return {
            code: "REOPEN_COOLDOWN",
            message: `This grievance was reopened recently. You can reopen it again in about ${hours} hour${hours === 1 ? "" : "s"}.`,
            retryAfterSeconds: Math.ceil(waitMs / 1000),
        };
    }
    return null;
};

/** Statuses in which the priority can still be changed. */
const PRIORITY_EDITABLE_STATUSES = [
    "submitted",
    "under_review",
    "assigned",
    "in_progress",
    "resolved",
];

const getId = (value) => String(value?._id || value || "");

/**
 * Who may open a grievance (and its attachments / history)?
 *  - admin:   every grievance
 *  - citizen: only their own
 *  - manager: only grievances assigned to THEIR department
 */
const canAccessGrievance = (grievance, user) => {
    if (!grievance || !user) return false;
    if (user.role === "admin") return true;
    if (user.role === "citizen") return getId(grievance.citizenId) === String(user._id);
    if (user.role === "manager") {
        const managerDepartment = getId(user.departmentId);
        return Boolean(managerDepartment) && getId(grievance.departmentId) === managerDepartment;
    }
    return false;
};

/**
 * What may this user see on GET /api/grievances (the list)?
 * Returns one of:
 *   { allowed: false }                     -> answer 403 (any role not listed below)
 *   { allowed: true, empty: true }         -> answer an empty list (a manager with no department)
 *   { allowed: true, scope: { ... } }      -> the Mongo filter this user is ALWAYS restricted to
 *
 * Every role is listed explicitly. There is deliberately no "else" that returns everything: a role that is
 * not named here gets nothing. Unknown roles are rejected.
 */
const getGrievanceListScope = (user) => {
    if (!user) return { allowed: false };
    switch (user.role) {
        case "admin":
            return { allowed: true, scope: {} };
        case "citizen":
            return { allowed: true, scope: { citizenId: user._id } };
        case "manager":
            return getId(user.departmentId)
                ? { allowed: true, scope: { departmentId: user.departmentId } }
                : { allowed: true, empty: true };
        default:
            return { allowed: false };
    }
};

/** Statuses the given user may move this grievance to right now. */
const getAllowedTransitions = (grievance, user) => {
    if (!canAccessGrievance(grievance, user)) return [];
    const fromCurrent = TRANSITIONS[grievance.status] || {};
    return Object.keys(fromCurrent).filter((next) => fromCurrent[next].includes(user.role));
};

/** Moving to rejected/resolved, or sending a resolved grievance back, needs a reason. */
const remarksRequired = (from, to) =>
    to === "rejected" || to === "resolved" || (from === "resolved" && to === "in_progress");

module.exports = {
    STATUSES,
    PRIORITIES,
    CATEGORIES,
    TRANSITIONS,
    OPEN_STATUSES,
    ASSIGNABLE_STATUSES,
    PRIORITY_EDITABLE_STATUSES,
    ATTACHMENT_MUTABLE_STATUSES,
    REOPEN_LIMITS,
    getReopenBlock,
    getId,
    canAccessGrievance,
    getGrievanceListScope,
    getAllowedTransitions,
    remarksRequired,
};
