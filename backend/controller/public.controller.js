// Public portal statistics for the landing page (no login needed).
// Only whole-portal COUNTS are returned: no grievance text, citizen, department-level or personal data.
//   totalGrievances    every grievance in the system
//   resolvedGrievances status resolved or closed        (same meaning as the Admin / Manager reports)
//   pendingGrievances  status submitted, under_review, assigned or in_progress  (same meaning as the Manager report)
//   departments        departments that are active (an inactive department is not offered to citizens)
// "rejected" grievances count in the total only.
const { Grievance, Department } = require("../models");

const RESOLVED_STATUSES = ["resolved", "closed"];
const PENDING_STATUSES = ["submitted", "under_review", "assigned", "in_progress"];

const getPublicStats = async (req, res, next) => {
    try {
        const [totalGrievances, resolvedGrievances, pendingGrievances, departments] = await Promise.all([
            Grievance.countDocuments({}),
            Grievance.countDocuments({ status: { $in: RESOLVED_STATUSES } }),
            Grievance.countDocuments({ status: { $in: PENDING_STATUSES } }),
            Department.countDocuments({ isActive: true }),
        ]);
        res.setHeader("Cache-Control", "public, max-age=60");
        return res.json({
            totalGrievances,
            resolvedGrievances,
            pendingGrievances,
            departments,
            generatedAt: new Date().toISOString(),
        });
    } catch (error) {
        return next(error);
    }
};

// Public tracking without login. The visitor must give BOTH the reference number and the e-mail address the
// grievance was filed with, so a reference number alone (or a guess) reveals nothing. A wrong pair always gets
// the same 404. Only status information is returned: no description, remarks, staff names or attachments.
const REFERENCE_PATTERN = /^GRV-\d{8}-[A-Z0-9]{6}$/;
const trackGrievance = async (req, res, next) => {
    try {
        const { Grievance: GrievanceModel, StatusHistory } = require("../models");
        const referenceNumber = typeof req.body?.referenceNumber === "string" ? req.body.referenceNumber.trim().toUpperCase() : "";
        const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
        if (!REFERENCE_PATTERN.test(referenceNumber) || !email || email.length > 254) {
            return res.status(400).json({ message: "Enter the reference number (like GRV-20260101-ABC123) and the e-mail address used for the grievance." });
        }
        const grievance = await GrievanceModel.findOne({ referenceNumber, "citizenSnapshot.email": email })
            .populate("departmentId", "name");
        if (!grievance) {
            return res.status(404).json({ message: "No grievance matches that reference number and e-mail address." });
        }
        const history = await StatusHistory.find({
            grievanceId: grievance._id,
            action: { $in: ["created", "status_changed", "department_assigned", "withdrawn", "reopened"] },
        }).sort({ createdAt: 1 }).select("oldStatus newStatus action createdAt");
        res.setHeader("Cache-Control", "no-store");
        return res.json({
            referenceNumber: grievance.referenceNumber,
            title: grievance.title,
            category: grievance.category,
            status: grievance.status,
            withdrawn: Boolean(grievance.withdrawnAt),
            department: grievance.departmentId?.name || null,
            submittedAt: grievance.createdAt,
            updatedAt: grievance.updatedAt,
            history: history.map((entry) => ({ action: entry.action, oldStatus: entry.oldStatus, newStatus: entry.newStatus, at: entry.createdAt })),
        });
    } catch (error) {
        return next(error);
    }
};

module.exports = { getPublicStats, trackGrievance, RESOLVED_STATUSES, PENDING_STATUSES };
