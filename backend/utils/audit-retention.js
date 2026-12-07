// Retention is intentionally indefinite until the organisation approves a duration.
// Set AUDIT_LOG_RETENTION_DAYS to a positive integer only after that approval.
const getAuditRetentionPolicy = (env = process.env) => {
    const raw = env.AUDIT_LOG_RETENTION_DAYS;
    if (raw === undefined || raw === "") return { mode: "indefinite", days: null, automaticDeletion: false };
    if (!/^\d+$/.test(String(raw)) || Number(raw) < 1) throw new Error("AUDIT_LOG_RETENTION_DAYS must be a positive integer; unset it to retain logs indefinitely.");
    return { mode: "configured", days: Number(raw), automaticDeletion: false };
};
module.exports = { getAuditRetentionPolicy };
