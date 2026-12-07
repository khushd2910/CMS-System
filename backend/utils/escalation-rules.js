// Escalation Management rules - the ONE place to change them (Department Manager > Escalation Management, page 8).
//
// Only the rules below are implemented. Everything under "NOT DECIDED" has no approved business rule, so the code
// does not guess: it is shown as "Pending approval" in the screen and nothing in the backend depends on it.

// Remarks written by the manager are mandatory; this is only the upper size limit (same size as officer remarks).
const REMARKS_MAX = 500;

// PROVISIONAL (needs project-manager approval): a grievance can be escalated only while it is open at department level.
// Terminal cases (resolved / rejected / closed) and cases with no department yet cannot be escalated.
// These are existing statuses; none are added and no status transition is changed by an escalation.
const ESCALATABLE_STATUSES = ["assigned", "in_progress"];

// NOT DECIDED (pending approval) - kept here as plain text so the API and the screen say the same thing:
const PENDING_APPROVAL = {
    overdue: "Pending approval: no SLA / due-date rule has been approved, so overdue cases are not calculated.",
    critical: "Pending approval: \"Critical\" is not an approved priority (low, medium, high, urgent).",
    recipient: "Pending approval: escalation levels and the higher authority who receives an escalation are not defined.",
    notification: "Pending approval: no notification or e-mail is sent for an escalation.",
};

module.exports = { REMARKS_MAX, ESCALATABLE_STATUSES, PENDING_APPROVAL };
