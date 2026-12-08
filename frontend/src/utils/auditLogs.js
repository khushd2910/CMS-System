import { formatDateTime } from "./dateTime.js";
// Small, framework-free helpers for the admin Activity Logs screen (so they can be tested without a browser).

export const ROLE_LABELS = { admin: "Administrator", manager: "Department Manager", citizen: "Citizen" };
export const OUTCOME_LABELS = { success: "Success", failure: "Failed", blocked: "Blocked" };
export const TARGET_TYPE_LABELS = { Grievance: "Grievance", User: "User account", Department: "Department", AuditLog: "Activity log", Announcement: "Announcement", Officer: "Officer record" };

export const roleLabel = (role) => ROLE_LABELS[role] || (role ? String(role) : "—");
export const outcomeLabel = (outcome) => OUTCOME_LABELS[outcome] || (outcome ? String(outcome) : "—");
export const targetTypeLabel = (type) => TARGET_TYPE_LABELS[type] || (type ? String(type) : "—");

export const EMPTY_FILTERS = { search: "", role: "", event: "", outcome: "", targetType: "", from: "", to: "" };

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

// Returns a message for the first problem in the filter form, or "" when it can be sent.
export function validateFilters(filters) {
  if (filters.search && filters.search.trim().length > 100) return "Search text must be 100 characters or fewer.";
  for (const [key, label] of [["from", "From date"], ["to", "To date"]]) {
    if (filters[key] && !DATE_ONLY.test(filters[key])) return `${label} is not a valid date.`;
  }
  if (filters.from && filters.to && filters.from > filters.to) return "From date must not be later than To date.";
  return "";
}

// The query-string values for the API. Empty filters are left out. "tzOffset" lets the server treat the chosen
// dates as days in THIS browser's time zone (India = -330).
export function toQuery(filters, now = new Date()) {
  const query = {};
  for (const [key, value] of Object.entries(filters)) {
    const text = typeof value === "string" ? value.trim() : "";
    if (text) query[key] = text;
  }
  if (query.from || query.to) query.tzOffset = now.getTimezoneOffset();
  return query;
}

export const hasActiveFilters = (filters) => Object.values(filters).some((value) => typeof value === "string" && value.trim() !== "");

export const formatWhen = formatDateTime;

// Who did it: the signed-in user's e-mail, or the e-mail that was typed on a sign-in form.
export function userIdentifier(log) {
  return log?.userId?.email || log?.identifier || "—";
}

// What was touched: the grievance reference number when we have one, otherwise the plain id.
export function targetText(log) {
  if (!log?.targetType && !log?.targetId) return "—";
  return log.targetLabel || log.targetId || "—";
}

// A file name that says what is inside, e.g. activity-logs-2026-12-03.csv
export const exportFileName = (now = new Date()) => `activity-logs-${now.toISOString().slice(0, 10)}.csv`;
