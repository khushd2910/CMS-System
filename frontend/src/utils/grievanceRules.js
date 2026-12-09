// Grievance values shared by the admin screens.
// These mirror backend/utils/grievance-rules.js. The BACKEND is still the one that enforces them
// on every request; having them here only lets the screen show the right choices and messages.

export const STATUSES = ["submitted", "under_review", "assigned", "in_progress", "resolved", "rejected", "closed"];
// The statuses a department manager can actually meet. A grievance only reaches a manager once an admin has assigned
// it ("assigned"); submitted / under review / rejected happen before that, so they would always be empty here.
// (A citizen reopening a resolved grievance sends it back to "in_progress".)
export const MANAGER_STATUSES = ["assigned", "in_progress", "resolved", "closed"];
export const PRIORITIES = ["low", "medium", "high", "urgent"];

// Statuses in which an admin may still (re)assign a department.
export const ASSIGNABLE_STATUSES = ["submitted", "under_review", "assigned", "in_progress"];

// Statuses in which a file can still be attached (and in which a manager can still remove one).
// Same list as ATTACHMENT_MUTABLE_STATUSES in backend/utils/grievance-rules.js: resolved, rejected and closed are refused by the server.
export const ATTACHMENT_MUTABLE_STATUSES = ["submitted", "under_review", "assigned", "in_progress"];
export const canAttachFiles = (status) => ATTACHMENT_MUTABLE_STATUSES.includes(status);

// Statuses in which the priority can still be changed.
export const PRIORITY_EDITABLE_STATUSES = ["submitted", "under_review", "assigned", "in_progress", "resolved"];

// One display label per stored priority value. The stored values (low/medium/high/urgent) are NOT renamed.
// The wireframe says "Critical" for the top level; it is shown as "Urgent" until the project manager decides
// whether to rename it (see REVIEW_REPORT.md, Issue 3).
const PRIORITY_LABELS = { low: "Low", medium: "Medium", high: "High", urgent: "Urgent" };
export const priorityLabel = (priority) => PRIORITY_LABELS[priority] || String(priority || "");

export const statusLabel = (status) => String(status || "").replaceAll("_", " ");
export const statusSlug = (status) => String(status || "").replaceAll("_", "-");

// A withdrawn grievance is stored as status "closed" (plus withdrawnAt), but a person reading a list must not mistake
// it for one that staff closed. Use displayStatus() wherever a status badge is shown, then statusLabel/statusSlug on it.
export const isWithdrawn = (grievance) => Boolean(grievance?.withdrawnAt);
export const displayStatus = (grievance) => (isWithdrawn(grievance) ? "withdrawn" : grievance?.status);

// Rejecting, resolving, or sending a resolved grievance back for more work needs a written reason.
export const remarksRequired = (from, to) =>
  to === "rejected" || to === "resolved" || (from === "resolved" && to === "in_progress");
