const express = require("express");
const { authenticate, requireRole } = require("../middleware/auth");
const {
    listOfficers,
    listAssignableOfficers,
    getWorkloadSummary,
    getOfficer,
    listEligibleGrievances,
    listAssignedGrievances,
    listAssignmentHistory,
    assignGrievance,
    reassignGrievance,
} = require("../controller/manager-officer.controller");
const { getOfficerPerformance, exportOfficerPerformance } = require("../controller/manager-officer-report.controller");
const { reportExportLimiter } = require("../middleware/rate-limit");
const {
    getEscalationSummary,
    listEscalations,
    listEscalationHistory,
    listEscalatableGrievances,
    createEscalation,
} = require("../controller/manager-escalation.controller");

// Department Manager only. The controller limits every query to the manager's own department.
const router = express.Router();

router.use(authenticate, requireRole("manager"));
// Officers. Fixed paths come before "/:id".
router.get("/officers/active", listAssignableOfficers);
router.get("/officers/workload", getWorkloadSummary);
router.get("/officers/performance/export", reportExportLimiter, exportOfficerPerformance);
router.get("/officers/performance", getOfficerPerformance);
router.get("/officers", listOfficers);
router.get("/officers/:id", getOfficer);
// Officer-level assignment of the department's grievances.
router.get("/assignments/eligible", listEligibleGrievances);
router.get("/assignments/assigned", listAssignedGrievances);
router.get("/assignments/history", listAssignmentHistory);
router.post("/assignments/reassign", reassignGrievance);
router.post("/assignments", assignGrievance);
// Escalation Management (records only: no level, recipient, SLA or status change is defined yet). Fixed paths first.
router.get("/escalations/summary", getEscalationSummary);
router.get("/escalations/history", listEscalationHistory);
router.get("/escalations/eligible", listEscalatableGrievances);
router.get("/escalations", listEscalations);
router.post("/escalations", createEscalation);

module.exports = router;
