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

module.exports = { getPublicStats, RESOLVED_STATUSES, PENDING_STATUSES };
