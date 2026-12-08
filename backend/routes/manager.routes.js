const express = require("express");
const { authenticate, requireRole } = require("../middleware/auth");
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
// Escalation Management (records only: no level, recipient, SLA or status change is defined yet). Fixed paths first.
router.get("/escalations/summary", getEscalationSummary);
router.get("/escalations/history", listEscalationHistory);
router.get("/escalations/eligible", listEscalatableGrievances);
router.get("/escalations", listEscalations);
router.post("/escalations", createEscalation);

module.exports = router;
