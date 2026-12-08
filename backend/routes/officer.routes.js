const express = require("express");
const { authenticate, requireRole } = require("../middleware/auth");
const {
    getOfficerDashboard,
    getAssignedGrievance,
    updateAssignedGrievanceStatus,
} = require("../controller/officer-work.controller");

const router = express.Router();
router.use(authenticate, requireRole("officer"));
router.get("/dashboard", getOfficerDashboard);
router.get("/grievances/:id", getAssignedGrievance);
router.patch("/grievances/:id/status", updateAssignedGrievanceStatus);

module.exports = router;
