const express = require("express");
const { authenticate, requireRole } = require("../middleware/auth");
const { grievanceCreateLimiter } = require("../middleware/rate-limit");
const {
    createGrievance,
    listGrievances,
    exportGrievances,
    getCitizenDashboard,
    getManagerDashboard,
    getManagerReports,
    getGrievance,
    getGrievanceHistory,
    updateGrievanceStatus,
    assignDepartment,
    updateGrievancePriority,
} = require("../controller/grievance.controller");

const router = express.Router();

router.post("/", authenticate, requireRole("citizen"), grievanceCreateLimiter, createGrievance);
router.get("/dashboard", authenticate, requireRole("citizen"), getCitizenDashboard);
router.get("/manager-dashboard", authenticate, requireRole("manager"), getManagerDashboard);
router.get("/manager-reports", authenticate, requireRole("manager"), getManagerReports);
router.get("/export", authenticate, requireRole("admin", "manager"), exportGrievances);
// Only the roles that exist and have a list scope may call this; the controller applies the per-role scope as well.
router.get("/", authenticate, requireRole("admin", "manager", "citizen"), listGrievances);
router.get("/:id/history", authenticate, getGrievanceHistory);
router.get("/:id", authenticate, getGrievance);
router.patch("/:id/status", authenticate, requireRole("admin", "manager"), updateGrievanceStatus);
router.patch("/:id/assign-department", authenticate, requireRole("admin"), assignDepartment);
router.patch("/:id/priority", authenticate, requireRole("admin", "manager"), updateGrievancePriority);

module.exports = router;
