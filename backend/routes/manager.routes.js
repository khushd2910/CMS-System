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

// Department Manager only. The controller limits every query to the manager's own department.
const router = express.Router();

router.use(authenticate, requireRole("manager"));
// Officers. Fixed paths come before "/:id".
router.get("/officers/active", listAssignableOfficers);
router.get("/officers/workload", getWorkloadSummary);
router.get("/officers", listOfficers);
router.get("/officers/:id", getOfficer);
// Officer-level assignment of the department's grievances.
router.get("/assignments/eligible", listEligibleGrievances);
router.get("/assignments/assigned", listAssignedGrievances);
router.get("/assignments/history", listAssignmentHistory);
router.post("/assignments/reassign", reassignGrievance);
router.post("/assignments", assignGrievance);

module.exports = router;
