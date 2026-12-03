// Admin "Reports & Analytics": date handling, the aggregation queries and the CSV builder.
// Everything is calculated from the grievances collection; nothing here is a fixed or sample value.
//
// Definitions (same as the Department Manager report, so the two screens agree):
//   resolved = status "resolved" or "closed"
//   pending  = status "submitted", "under_review", "assigned" or "in_progress"
//   rejected = status "rejected" (counted in Total, but neither resolved nor pending)
// A date range filters on the grievance's SUBMISSION date (createdAt). Dates are whole days in Indian time (IST).
const { Grievance, Department } = require("../models");

const RESOLVED_STATUSES = ["resolved", "closed"];
const PENDING_STATUSES = ["submitted", "under_review", "assigned", "in_progress"];
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const IST = "Asia/Kolkata";
const MAX_FILLED_MONTHS = 240;
const CSV_ROW_LIMIT = 5000;

const DAY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

// "2025-11-30" -> true only for a real calendar day (rejects 2025-02-31).
const isRealDay = (text) => {
    const match = DAY_PATTERN.exec(text);
    if (!match) return false;
    const [, y, m, d] = match.map(Number);
    const probe = new Date(Date.UTC(y, m - 1, d));
    return probe.getUTCFullYear() === y && probe.getUTCMonth() === m - 1 && probe.getUTCDate() === d;
};

/**
 * Reads ?fromDate=YYYY-MM-DD&toDate=YYYY-MM-DD. Either may be left out.
 * Returns { range, fromDate, toDate } or { error }.  range is null when neither date is given (all time).
 */
const parseReportRange = (query = {}) => {
    const read = (name) => {
        const raw = query[name];
        if (raw === undefined || raw === "") return { value: null };
        if (typeof raw !== "string") return { error: `Invalid ${name}.` };
        const text = raw.trim();
        if (!isRealDay(text)) return { error: `${name} must be a valid date in YYYY-MM-DD format.` };
        return { value: text };
    };
    const from = read("fromDate");
    if (from.error) return { error: from.error };
    const to = read("toDate");
    if (to.error) return { error: to.error };
    if (from.value && to.value && to.value < from.value) {
        return { error: "End date cannot be earlier than the start date." };
    }
    if (!from.value && !to.value) return { range: null, fromDate: null, toDate: null };
    const range = {};
    if (from.value) range.$gte = new Date(`${from.value}T00:00:00.000+05:30`);
    if (to.value) range.$lte = new Date(`${to.value}T23:59:59.999+05:30`);
    return { range, fromDate: from.value, toDate: to.value };
};

const monthKeyOf = (date) => new Date(date.getTime() + IST_OFFSET_MS).toISOString().slice(0, 7);
const dayKeyOf = (date) => (date ? new Date(date.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10) : "");

const nextMonthKey = (key) => {
    const [y, m] = key.split("-").map(Number);
    return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
};

// Every month from the first to the last one, so a month with no grievances shows 0 instead of vanishing.
// The year is part of the key ("2025-11"), so November 2024 and November 2025 are never combined.
const monthsBetween = (first, last) => {
    const keys = [];
    for (let key = first; key <= last && keys.length <= MAX_FILLED_MONTHS; key = nextMonthKey(key)) keys.push(key);
    return keys.length > MAX_FILLED_MONTHS ? null : keys;
};

const buildMonthly = ({ receivedRows, resolvedRows, range }) => {
    const received = Object.fromEntries(receivedRows.map(({ _id, count }) => [_id, count]));
    const resolved = Object.fromEntries(resolvedRows.map(({ _id, count }) => [_id, count]));
    const dataKeys = [...new Set([...Object.keys(received), ...Object.keys(resolved)])].sort();
    const edges = [...dataKeys];
    if (range?.$gte) edges.push(monthKeyOf(range.$gte));
    if (range?.$lte) edges.push(monthKeyOf(range.$lte));
    edges.sort();
    const months = edges.length ? monthsBetween(edges[0], edges[edges.length - 1]) || dataKeys : [];
    return months.map((month) => ({ month, received: received[month] || 0, resolved: resolved[month] || 0 }));
};

const buildReport = async (range) => {
    const cohort = range ? { createdAt: range } : {};
    const resolvedCohort = { ...cohort, status: { $in: RESOLVED_STATUSES }, resolvedAt: { $ne: null } };

    const [departments, statusRows, departmentRows, avgRows, receivedRows, resolvedRows] = await Promise.all([
        Department.find({}).select("name code isActive").sort({ name: 1 }).lean(),
        Grievance.aggregate([{ $match: cohort }, { $group: { _id: "$status", count: { $sum: 1 } } }]),
        Grievance.aggregate([
            { $match: { ...cohort, departmentId: { $ne: null } } },
            {
                $group: {
                    _id: "$departmentId",
                    total: { $sum: 1 },
                    resolved: { $sum: { $cond: [{ $in: ["$status", RESOLVED_STATUSES] }, 1, 0] } },
                    pending: { $sum: { $cond: [{ $in: ["$status", PENDING_STATUSES] }, 1, 0] } },
                },
            },
        ]),
        Grievance.aggregate([
            { $match: { ...resolvedCohort, $expr: { $gte: ["$resolvedAt", "$createdAt"] } } },
            { $group: { _id: null, avgMs: { $avg: { $subtract: ["$resolvedAt", "$createdAt"] } }, count: { $sum: 1 } } },
        ]),
        Grievance.aggregate([
            { $match: cohort },
            { $group: { _id: { $dateToString: { format: "%Y-%m", date: "$createdAt", timezone: IST } }, count: { $sum: 1 } } },
        ]),
        Grievance.aggregate([
            { $match: resolvedCohort },
            { $group: { _id: { $dateToString: { format: "%Y-%m", date: "$resolvedAt", timezone: IST } }, count: { $sum: 1 } } },
        ]),
    ]);

    const byStatus = Object.fromEntries(statusRows.map(({ _id, count }) => [_id, count]));
    const total = statusRows.reduce((sum, { count }) => sum + count, 0);
    const resolved = RESOLVED_STATUSES.reduce((sum, s) => sum + (byStatus[s] || 0), 0);
    const pending = PENDING_STATUSES.reduce((sum, s) => sum + (byStatus[s] || 0), 0);
    const avgMs = avgRows[0]?.avgMs;
    const avgResolutionDays =
        typeof avgMs === "number" && Number.isFinite(avgMs) && avgMs >= 0
            ? Number((avgMs / (24 * 60 * 60 * 1000)).toFixed(1))
            : null;

    // Only real department records. An inactive department is listed only if it actually has grievances in range.
    const counts = new Map(departmentRows.map((row) => [String(row._id), row]));
    const departmentPerformance = departments
        .map((department) => {
            const row = counts.get(String(department._id));
            return {
                departmentId: String(department._id),
                name: department.name,
                isActive: department.isActive !== false,
                total: row?.total || 0,
                resolved: row?.resolved || 0,
                pending: row?.pending || 0,
            };
        })
        .filter((row) => row.isActive || row.total > 0);
    const assignedToListed = departmentPerformance.reduce((sum, row) => sum + row.total, 0);

    return {
        summary: {
            total,
            resolved,
            pending,
            rejected: byStatus.rejected || 0,
            avgResolutionDays,
            resolvedWithDates: avgRows[0]?.count || 0,
            // Grievances that are not yet with a department (or point to a department that no longer exists).
            notInChart: total - assignedToListed,
        },
        departments: departmentPerformance,
        monthly: buildMonthly({ receivedRows, resolvedRows, range }),
        // The wireframe's "Officer-wise Performance" table is NOT built: there is no officer role or per-officer
        // assignment in the data, so there is nothing real to report. Pending project manager approval.
        officerSummary: { available: false, reason: "Pending project manager approval (the Officer role was removed)." },
        generatedAt: new Date().toISOString(),
    };
};

// Same formula-injection guard as the other CSV exports in this project.
const csvCell = (value) => {
    const str = String(value ?? "");
    const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
    return `"${safe.replace(/"/g, '""')}"`;
};

// Reporting columns only: no citizen name, e-mail, address or description is exported.
const buildCsv = async (range) => {
    const found = await Grievance.find(range ? { createdAt: range } : {})
        .select("referenceNumber departmentId createdAt status priority resolvedAt")
        .populate("departmentId", "name")
        .sort({ createdAt: -1 })
        .limit(CSV_ROW_LIMIT + 1)
        .lean();
    const truncated = found.length > CSV_ROW_LIMIT;
    const rows = truncated ? found.slice(0, CSV_ROW_LIMIT) : found;
    const header = ["Reference Number", "Department", "Submission Date", "Status", "Priority", "Resolution Date"];
    const lines = [
        header.map(csvCell).join(","),
        ...rows.map((item) =>
            [
                item.referenceNumber,
                item.departmentId?.name || "Not assigned",
                dayKeyOf(item.createdAt),
                item.status,
                item.priority || "medium",
                dayKeyOf(item.resolvedAt),
            ].map(csvCell).join(",")
        ),
    ];
    // A byte-order mark makes Excel read the file as UTF-8.
    return { csv: `\uFEFF${lines.join("\r\n")}`, rowCount: rows.length, truncated };
};

module.exports = {
    RESOLVED_STATUSES,
    PENDING_STATUSES,
    CSV_ROW_LIMIT,
    parseReportRange,
    monthKeyOf,
    dayKeyOf,
    monthsBetween,
    buildMonthly,
    buildReport,
    buildCsv,
    csvCell,
};
