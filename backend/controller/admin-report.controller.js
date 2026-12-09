const { parseReportRange, buildReport, buildCsv } = require("../utils/admin-report");
const { buildReportPdf } = require("../utils/admin-report-pdf");
const { recordAudit } = require("../utils/audit");

// These handlers sit behind authenticate + requireRole("admin") in routes/admin.routes.js. The role is read from
// the database user, never from anything the browser sends.
const rangeOrReject = (req, res) => {
    const parsed = parseReportRange(req.query);
    if (parsed.error) {
        res.status(400).json({ message: parsed.error });
        return null;
    }
    return parsed;
};

const stamp = (parsed) => `${parsed.fromDate || "start"}_to_${parsed.toDate || "today"}`;

const getReport = async (req, res, next) => {
    try {
        const parsed = rangeOrReject(req, res);
        if (!parsed) return undefined;
        const report = await buildReport(parsed.range);
        return res.json({ ...report, range: { fromDate: parsed.fromDate, toDate: parsed.toDate } });
    } catch (error) {
        return next(error);
    }
};

const exportReportCsv = async (req, res, next) => {
    try {
        const parsed = rangeOrReject(req, res);
        if (!parsed) return undefined;
        const { csv, rowCount, truncated } = await buildCsv(parsed.range);
        await recordAudit(req, {
            event: "report_exported",
            targetType: "Report",
            details: `CSV report exported: ${rowCount} row(s)${truncated ? " (limit reached)" : ""}; range ${stamp(parsed)}`,
        });
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="grievance-report_${stamp(parsed)}.csv"`);
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("X-Export-Row-Count", String(rowCount));
        res.setHeader("X-Export-Truncated", String(truncated));
        res.setHeader("Access-Control-Expose-Headers", "X-Export-Row-Count, X-Export-Truncated");
        return res.send(csv);
    } catch (error) {
        return next(error);
    }
};

const exportReportPdf = async (req, res, next) => {
    try {
        const parsed = rangeOrReject(req, res);
        if (!parsed) return undefined;
        const report = await buildReport(parsed.range);
        const pdf = buildReportPdf({ report, fromDate: parsed.fromDate, toDate: parsed.toDate, adminName: req.user.name });
        await recordAudit(req, { event: "report_exported", targetType: "Report", details: `PDF report exported; range ${stamp(parsed)}` });
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("Content-Disposition", `attachment; filename="grievance-report_${stamp(parsed)}.pdf"`);
        return res.send(pdf);
    } catch (error) {
        return next(error);
    }
};

module.exports = { getReport, exportReportCsv, exportReportPdf };
