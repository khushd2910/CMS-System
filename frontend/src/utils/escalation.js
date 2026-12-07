// Escalation Management rules for the browser. The server checks every one of them again.
// Keep REMARKS_MAX equal to backend/utils/escalation-rules.js.
export const REMARKS_MAX = 500;

/** Returns an error message for the remarks text, or "" when it is fine. Remarks are mandatory. */
export function validateRemarks(value) {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) return "Enter escalation remarks.";
  if (text.length > REMARKS_MAX) return `Remarks must be ${REMARKS_MAX} characters or fewer.`;
  return "";
}

/** Returns an object of field errors; an empty object means the form can be sent. */
export function validateEscalationForm({ grievanceId, remarks }) {
  const errors = {};
  if (!grievanceId) errors.grievanceId = "Choose the grievance to escalate.";
  const remarksError = validateRemarks(remarks);
  if (remarksError) errors.remarks = remarksError;
  return errors;
}

// The wording for parts that have no approved business rule. Used when the server gives no reason of its own.
export const PENDING_TEXT = {
  overdue: "Pending approval: no SLA / due-date rule has been approved, so overdue cases are not calculated.",
  critical: "Pending approval: \"Critical\" is not an approved priority (low, medium, high, urgent).",
  recipient: "Pending approval: escalation levels and the higher authority who receives an escalation are not defined.",
};
