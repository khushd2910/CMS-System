// Audit trail: one document per security-relevant event, kept in the "auditlogs" collection.
//
// What is recorded: who (user id / the email that was typed), role, what happened, the result,
// the client IP and browser, the record it affected, and when.
// What is NEVER recorded: passwords, tokens, CAPTCHA answers, request bodies.
//
// recordAudit() never throws: a logging problem must not stop a citizen's grievance from being
// processed. Failures are printed to the server console instead.

// Single list shared by the model, the filters on GET /api/admin/audit-logs and the code below.
const EVENTS = [
    "citizen_login",
    "citizen_registered",
    "user_status_changed",
    "staff_login",
    "staff_logout",
    "password_reset",
    "citizen_email_changed",
    "citizen_password_changed",
    "grievance_assigned",
    "grievance_created",
    "grievance_status_changed",
    "grievance_priority_changed",
    "user_created",
    "user_updated",
    "department_created",
    "department_updated",
    "department_activated",
    "department_deactivated",
    "attachment_uploaded",
    "attachment_deleted",
    "audit_log_exported",
    "announcement_created",
    "announcement_updated",
    "announcement_published",
    "announcement_deleted",
    "officer_created",
    "officer_updated",
    "officer_status_changed",
    "officer_assigned",
    "officer_reassigned",
    "grievance_escalated",
    "grievance_edited_by_citizen",
    "grievance_withdrawn",
    "grievance_reopened_by_citizen",
    "citizen_account_deleted",
];
const OUTCOMES = ["success", "failure", "blocked"];

// Readable names for the Activity Logs screen and its CSV export (one list, so both always agree).
const EVENT_LABELS = {
    citizen_login: "Citizen sign-in",
    citizen_registered: "Citizen registration",
    user_status_changed: "Account activated / deactivated",
    staff_login: "Staff sign-in",
    staff_logout: "Staff sign-out",
    password_reset: "Password reset",
    citizen_email_changed: "Citizen email changed",
    citizen_password_changed: "Citizen password changed",
    grievance_assigned: "Grievance assigned to department",
    grievance_created: "Grievance submitted",
    grievance_edited_by_citizen: "Grievance edited by citizen",
    grievance_withdrawn: "Grievance withdrawn by citizen",
    grievance_reopened_by_citizen: "Grievance reopened by citizen",
    citizen_account_deleted: "Citizen account deleted",
    grievance_status_changed: "Grievance status changed",
    grievance_priority_changed: "Grievance priority changed",
    user_created: "User account created",
    user_updated: "User account updated",
    department_created: "Department created",
    department_updated: "Department updated",
    department_activated: "Department activated",
    department_deactivated: "Department deactivated",
    attachment_uploaded: "Attachment uploaded",
    attachment_deleted: "Attachment deleted",
    audit_log_exported: "Activity logs exported",
    announcement_created: "Announcement saved as draft",
    announcement_updated: "Announcement updated",
    announcement_published: "Announcement published",
    announcement_deleted: "Announcement deleted",
    officer_created: "Officer record created",
    officer_updated: "Officer record updated",
    officer_status_changed: "Officer activated / deactivated",
    officer_assigned: "Grievance assigned to officer",
    officer_reassigned: "Grievance reassigned to another officer",
    grievance_escalated: "Grievance escalated",
};
// The kinds of record the application writes into targetType today.
const TARGET_TYPES = ["Grievance", "User", "Department", "AuditLog", "Announcement", "Officer"];

const eventLabel = (event) => EVENT_LABELS[event] || String(event || "").replace(/_/g, " ");
// "invalid_credentials" -> "Invalid credentials"
const reasonLabel = (reason) => {
    const text = String(reason || "").replace(/_/g, " ").trim();
    return text ? text.charAt(0).toUpperCase() + text.slice(1) : "";
};

// Last line of defence: even if a caller passes something sensitive by mistake, it never reaches the log.
// Removes JWT-looking strings, long hex/base64 secrets (reset tokens, hashes), and "password=..." style pairs.
const scrubSensitive = (text) =>
    text
        .replace(/eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}/g, "[removed]")
        .replace(/\b[a-f0-9]{40,}\b/gi, "[removed]")
        .replace(/\b(password|passwd|otp|token|secret|captcha\w*)\s*[:=]\s*\S+/gi, "$1=[removed]");

const clip = (value, max) => (typeof value === "string" && value ? scrubSensitive(value).slice(0, max) : undefined);

// The e-mail (or ID) typed on a login form, in one canonical form so counting works.
const normalizeIdentifier = (value) => (typeof value === "string" ? value.trim().toLowerCase().slice(0, 254) : "");

const clientIp = (req) => req.ip || req.socket?.remoteAddress || "unknown";

const recordAudit = async (req, entry) => {
    try {
        // Required lazily so this file can be loaded before Mongoose models exist.
        const { AuditLog } = require("../models");
        const actor = entry.user || req.user;
        await AuditLog.create({
            event: entry.event,
            outcome: entry.outcome || "success",
            reason: clip(entry.reason, 60),
            userId: actor?._id,
            role: clip(entry.role || actor?.role, 20),
            identifier: entry.identifier ? normalizeIdentifier(entry.identifier) : undefined,
            targetType: clip(entry.targetType, 40),
            targetId: entry.targetId ? String(entry.targetId).slice(0, 60) : undefined,
            details: clip(entry.details, 500),
            ip: clientIp(req),
            userAgent: clip(req.get?.("user-agent"), 300),
        });
    } catch (error) {
        console.error(`[audit] could not write ${entry.event}: ${error.message}`);
    }
};

module.exports = { EVENTS, OUTCOMES, EVENT_LABELS, TARGET_TYPES, eventLabel, reasonLabel, recordAudit, normalizeIdentifier, clientIp, scrubSensitive };
