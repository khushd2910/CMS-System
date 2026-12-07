// Department Manager > Reports > Officer-wise performance (also the data behind the workload chart and its CSV).
// Belongs to the Department Manager module only (never Admin). The department always comes from the signed-in manager's
// account (req.user.departmentId); a departmentId in the query string is never read.
// Figures come from the real officer assignment records - see utils/officer-performance.js for every definition.
const { Grievance, Officer, OfficerAssignment, Department } = require("../models");
const { parseDateRangeQuery } = require("./grievance.controller");
const { ACTIVE_CASE_STATUSES } = require("../utils/officer-assignment");
const {
    ASSIGNMENT_STATUS_FILTERS,
    DEFINITIONS,
    buildOfficerPerformance,
    filterByAssignmentStatus,
} = require("../utils/officer-performance");

const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;
const idOf = (value) => String(value?._id || value || "");

// Same formula-injection guard as the other CSV exports (officer names are typed by an administrator).
const csvCell = (value) => {
    const str = String(value ?? "");
    const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
    return `"${safe.replace(/"/g, '""')}"`;
};

// Reads and checks ?fromDate &toDate &officerId &assignmentStatus. Returns { error: {status, message} } or the clean values.
const readFilters = async (req, departmentId) => {
    const dateParsed = parseDateRangeQuery(req.query);
    if (dateParsed.errorStatus) return { error: { status: dateParsed.errorStatus, message: dateParsed.errorMessage } };

    const assignmentStatus = typeof req.query.assignmentStatus === "string" ? req.query.assignmentStatus.trim() : "";
    if (assignmentStatus && !ASSIGNMENT_STATUS_FILTERS.includes(assignmentStatus)) {
        return { error: { status: 400, message: "Invalid assignment status filter." } };
    }

    let officerId = "";
    if (req.query.officerId !== undefined && req.query.officerId !== "") {
        if (typeof req.query.officerId !== "string" || !OBJECT_ID_PATTERN.test(req.query.officerId)) {
            return { error: { status: 400, message: "Invalid officer filter." } };
        }
        // An officer of another department looks exactly like a missing one.
        const officer = await Officer.findOne({ _id: req.query.officerId, departmentId }).select("_id").lean();
        if (!officer) return { error: { status: 404, message: "Officer not found in your department." } };
        officerId = req.query.officerId;
    }
    return { range: dateParsed.range, assignmentStatus, officerId };
};

const departmentOf = (req, res) => {
    const departmentId = idOf(req.user?.departmentId);
    if (!departmentId) {
        res.status(403).json({ message: "Your account is not assigned to a department. Contact an administrator." });
        return null;
    }
    return departmentId;
};

// Builds the report for one department from the real records.
const loadReport = async (departmentId, filters) => {
    const officerFilter = { departmentId };
    if (filters.officerId) officerFilter._id = filters.officerId;
    const assignmentFilter = { departmentId, isCurrent: true };
    if (filters.officerId) assignmentFilter.officerId = filters.officerId;

    const [officers, assignments] = await Promise.all([
        Officer.find(officerFilter).select("officerId name status").lean(),
        OfficerAssignment.find(assignmentFilter).select("grievanceId officerId").lean(),
    ]);
    const grievanceFilter = { departmentId };
    if (filters.range) grievanceFilter.createdAt = filters.range;
    const grievances = assignments.length
        ? await Grievance.find({ ...grievanceFilter, _id: { $in: assignments.map((item) => item.grievanceId) } }).select("status").lean()
        : [];

    const built = buildOfficerPerformance({ officers, assignments, grievances });
    const rows = filterByAssignmentStatus(built.rows, filters.assignmentStatus);
    return { rows, summary: built.summary };
};

/** GET /api/manager/officers/performance?fromDate=&toDate=&officerId=&assignmentStatus=active|completed */
const getOfficerPerformance = async (req, res, next) => {
    try {
        const departmentId = departmentOf(req, res);
        if (!departmentId) return undefined;
        const filters = await readFilters(req, departmentId);
        if (filters.error) return res.status(filters.error.status).json({ message: filters.error.message });

        const [report, department, departmentOfficers] = await Promise.all([
            loadReport(departmentId, filters),
            Department.findById(departmentId).select("name").lean(),
            // For the "Officer" filter drop-down: every officer of the department, not only the filtered one.
            Officer.find({ departmentId }).select("officerId name status").lean(),
        ]);

        // Open grievances of the department (same date range) that have no officer yet - a real count, shown beside the chart.
        const openFilter = { departmentId, status: { $in: ACTIVE_CASE_STATUSES } };
        if (filters.range) openFilter.createdAt = filters.range;
        const [openGrievances, currentAssignments] = await Promise.all([
            Grievance.find(openFilter).select("_id").lean(),
            OfficerAssignment.find({ departmentId, isCurrent: true }).select("grievanceId").lean(),
        ]);
        const withOfficer = new Set(currentAssignments.map((item) => idOf(item.grievanceId)));
        const unassignedOpen = openGrievances.filter((item) => !withOfficer.has(idOf(item._id))).length;

        res.setHeader("Cache-Control", "no-store");
        return res.json({
            department: department ? { id: department._id, name: department.name } : null,
            filters: { fromDate: req.query.fromDate || "", toDate: req.query.toDate || "", officerId: filters.officerId, assignmentStatus: filters.assignmentStatus },
            officerOptions: departmentOfficers
                .map((officer) => ({ id: officer._id, officerId: officer.officerId, name: officer.name, status: officer.status }))
                .sort((a, b) => String(a.officerId).localeCompare(String(b.officerId), undefined, { numeric: true })),
            summary: { ...report.summary, unassignedOpen },
            officers: report.rows,
            definitions: DEFINITIONS,
            generatedAt: new Date().toISOString(),
        });
    } catch (error) {
        return next(error);
    }
};

/** GET /api/manager/officers/performance/export - the same figures and filters as a CSV file. */
const exportOfficerPerformance = async (req, res, next) => {
    try {
        const departmentId = departmentOf(req, res);
        if (!departmentId) return undefined;
        const filters = await readFilters(req, departmentId);
        if (filters.error) return res.status(filters.error.status).json({ message: filters.error.message });

        const { rows } = await loadReport(departmentId, filters);
        const header = ["Officer ID", "Officer", "Officer Status", "Total Assigned", "Active Cases", "Completed Cases", "Resolution Rate (%)"];
        const lines = [
            header.map(csvCell).join(","),
            ...rows.map((row) =>
                [
                    row.officerId,
                    row.name,
                    row.status,
                    row.totalAssigned,
                    row.activeCases,
                    row.completedCases,
                    row.resolutionRate === null ? "N/A" : row.resolutionRate,
                ].map(csvCell).join(",")
            ),
        ];
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader("Content-Disposition", 'attachment; filename="officer-performance.csv"');
        return res.send(`\uFEFF${lines.join("\r\n")}`);
    } catch (error) {
        return next(error);
    }
};

module.exports = { getOfficerPerformance, exportOfficerPerformance };
