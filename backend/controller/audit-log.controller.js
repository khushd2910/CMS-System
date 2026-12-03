// Admin "Activity Logs": read-only views of the audit trail (collection "auditlogs").
//   GET /api/admin/audit-logs          list, filters + pagination (this route already existed; response shape kept)
//   GET /api/admin/audit-logs/summary  the four dashboard numbers + the lists the filter drop-downs need
//   GET /api/admin/audit-logs/export   the same filters as the list, as a CSV download
//   GET /api/admin/audit-logs/:id      one record in full
// All of them are mounted behind authenticate + requireRole("admin") in routes/admin.routes.js.
// There is deliberately NO create / update / delete handler here: audit records are append-only.
const { AuditLog, Grievance, User } = require("../models");
const { getPagination, paginationMeta } = require("../utils/pagination");
const { EVENTS, OUTCOMES, TARGET_TYPES, eventLabel, reasonLabel, recordAudit, scrubSensitive } = require("../utils/audit");
const { buildAuditFilter, ROLES } = require("../utils/audit-query");

const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;
const RECENT_WINDOW_HOURS = 24;
// A CSV export stops here (and says so). Keeps one request from reading the whole collection into memory.
const MAX_EXPORT_ROWS = 10000;

const cleanText = (value) => (typeof value === "string" && value ? scrubSensitive(value) : value);

// Looks up the reference number of the grievances mentioned in a set of log rows: { "<id>": "GRV-..." }.
const grievanceLabels = async (rows) => {
    const ids = [...new Set(rows
        .filter((row) => row.targetType === "Grievance" && OBJECT_ID_PATTERN.test(String(row.targetId || "")))
        .map((row) => String(row.targetId)))];
    if (!ids.length) return {};
    const grievances = await Grievance.find({ _id: { $in: ids } }).select("referenceNumber").lean();
    return Object.fromEntries(grievances.map((grievance) => [String(grievance._id), grievance.referenceNumber]));
};

// What the API returns for one row: the stored fields (free text scrubbed once more, in case an older row
// was written before the scrubber existed) plus readable labels. userId stays the populated { name, email, role }.
const serialize = (row, labels = {}) => {
    const plain = typeof row.toObject === "function" ? row.toObject() : { ...row };
    delete plain.__v;
    return {
        ...plain,
        reason: cleanText(plain.reason),
        details: cleanText(plain.details),
        userAgent: cleanText(plain.userAgent),
        eventLabel: eventLabel(plain.event),
        reasonLabel: reasonLabel(plain.reason),
        targetLabel: plain.targetType === "Grievance" ? labels[String(plain.targetId)] : undefined,
    };
};

const listAuditLogs = async (req, res, next) => {
    try {
        const { filter, error } = await buildAuditFilter(req.query, { User });
        if (error) return res.status(400).json({ message: error });

        const pagination = getPagination(req.query);
        const total = await AuditLog.countDocuments(filter);
        const rows = await AuditLog.find(filter)
            .populate("userId", "name email role")
            .sort({ createdAt: -1 })
            .skip(pagination.skip)
            .limit(pagination.limit)
            .lean();
        const labels = await grievanceLabels(rows);
        return res.json({ logs: rows.map((row) => serialize(row, labels)), pagination: paginationMeta(pagination, total) });
    } catch (error) {
        return next(error);
    }
};

const getAuditLogSummary = async (req, res, next) => {
    try {
        const since = new Date(Date.now() - RECENT_WINDOW_HOURS * 60 * 60 * 1000);
        const [total, successful, failed, blocked, recent, latest] = await Promise.all([
            AuditLog.countDocuments({}),
            AuditLog.countDocuments({ outcome: "success" }),
            AuditLog.countDocuments({ outcome: "failure" }),
            AuditLog.countDocuments({ outcome: "blocked" }),
            AuditLog.countDocuments({ createdAt: { $gte: since } }),
            AuditLog.find({}).sort({ createdAt: -1 }).limit(1).select("createdAt").lean(),
        ]);
        return res.json({
            total,
            successful,
            failed,
            blocked,
            recent,
            recentWindowHours: RECENT_WINDOW_HOURS,
            lastActivityAt: latest[0]?.createdAt || null,
            // Values for the filter drop-downs, so the screen never hard-codes the event list.
            filters: {
                events: EVENTS.map((value) => ({ value, label: eventLabel(value) })),
                outcomes: OUTCOMES,
                roles: ROLES,
                targetTypes: TARGET_TYPES,
            },
        });
    } catch (error) {
        return next(error);
    }
};

const getAuditLog = async (req, res, next) => {
    try {
        if (!OBJECT_ID_PATTERN.test(String(req.params.id || ""))) {
            return res.status(400).json({ message: "Invalid activity log ID." });
        }
        const row = await AuditLog.findById(req.params.id).populate("userId", "name email role").lean();
        if (!row) return res.status(404).json({ message: "Activity log not found." });
        const labels = await grievanceLabels([row]);
        return res.json({ log: serialize(row, labels) });
    } catch (error) {
        return next(error);
    }
};

// ---- CSV ----
// A cell that starts with = + - @ (or a tab / carriage return) can be run as a formula by Excel. Failed sign-ins store
// whatever a stranger typed, so such cells get a leading apostrophe. Then normal CSV quoting.
const csvCell = (value) => {
    let text = value === undefined || value === null ? "" : String(value);
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return /[",\r\n]/.test(text) || /^\s|\s$/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};
const CSV_COLUMNS = [
    ["Date and time (UTC)", (row) => (row.createdAt ? new Date(row.createdAt).toISOString() : "")],
    ["User identifier", (row) => row.userId?.email || row.identifier || ""],
    ["User name", (row) => row.userId?.name || ""],
    ["Role", (row) => row.role || ""],
    ["Activity", (row) => row.eventLabel],
    ["Event code", (row) => row.event],
    ["Target type", (row) => row.targetType || ""],
    ["Target ID", (row) => row.targetId || ""],
    ["Target reference", (row) => row.targetLabel || ""],
    ["Outcome", (row) => row.outcome || ""],
    ["Reason", (row) => row.reasonLabel || ""],
    ["Details", (row) => row.details || ""],
    ["IP address", (row) => row.ip || ""],
];
const toCsv = (rows) =>
    // The BOM makes Excel read the file as UTF-8.
    `\uFEFF${[CSV_COLUMNS.map(([title]) => csvCell(title)).join(",")]
        .concat(rows.map((row) => CSV_COLUMNS.map(([, read]) => csvCell(read(row))).join(",")))
        .join("\r\n")}\r\n`;

const exportAuditLogsCsv = async (req, res, next) => {
    try {
        const { filter, error } = await buildAuditFilter(req.query, { User });
        if (error) return res.status(400).json({ message: error });

        // One extra row tells us whether the export was cut short.
        const found = await AuditLog.find(filter)
            .populate("userId", "name email role")
            .sort({ createdAt: -1 })
            .limit(MAX_EXPORT_ROWS + 1)
            .lean();
        const truncated = found.length > MAX_EXPORT_ROWS;
        const rows = truncated ? found.slice(0, MAX_EXPORT_ROWS) : found;
        const labels = await grievanceLabels(rows);
        const csv = toCsv(rows.map((row) => serialize(row, labels)));

        // Reading the whole trail out is itself worth a record. Only the NAMES of the filters used are stored.
        const usedFilters = Object.keys(req.query).filter((key) => req.query[key] !== "" && !["tzOffset", "page", "limit"].includes(key));
        await recordAudit(req, {
            event: "audit_log_exported",
            targetType: "AuditLog",
            details: `Exported ${rows.length} activity log row(s)${truncated ? ` (limit of ${MAX_EXPORT_ROWS} reached)` : ""}; filters: ${usedFilters.join(", ") || "none"}`,
        });

        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="activity-logs-${new Date().toISOString().slice(0, 10)}.csv"`);
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("X-Export-Row-Count", String(rows.length));
        res.setHeader("X-Export-Truncated", truncated ? "true" : "false");
        res.setHeader("Access-Control-Expose-Headers", "X-Export-Row-Count, X-Export-Truncated");
        return res.send(csv);
    } catch (error) {
        return next(error);
    }
};

module.exports = { listAuditLogs, getAuditLogSummary, getAuditLog, exportAuditLogsCsv, MAX_EXPORT_ROWS, csvCell, toCsv };
