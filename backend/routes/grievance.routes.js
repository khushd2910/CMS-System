const express = require("express");
const { authenticate, requireRole } = require("../middleware/auth");
const { grievanceCreateLimiter, reportExportLimiter } = require("../middleware/rate-limit");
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
const {
    editGrievance, withdrawGrievance, reopenGrievance, submitFeedback, sendRequest, downloadReceipt,
} = require("../controller/citizen-actions.controller");

const router = express.Router();

router.post("/", authenticate, requireRole("citizen"), grievanceCreateLimiter, createGrievance);
router.get("/dashboard", authenticate, requireRole("citizen"), getCitizenDashboard);
router.get("/manager-dashboard", authenticate, requireRole("manager"), getManagerDashboard);
router.get("/manager-reports", authenticate, requireRole("manager"), getManagerReports);
router.get("/export", authenticate, requireRole("admin", "manager"), reportExportLimiter, exportGrievances);
// Only the roles that exist and have a list scope may call this; the controller applies the per-role scope as well.
router.get("/", authenticate, requireRole("admin", "manager", "citizen"), listGrievances);
// Citizen self-service on their OWN grievances (ownership is checked again in the controller).
router.patch("/:id/edit", authenticate, requireRole("citizen"), editGrievance);
router.post("/:id/withdraw", authenticate, requireRole("citizen"), withdrawGrievance);
router.post("/:id/reopen", authenticate, requireRole("citizen"), reopenGrievance);
router.post("/:id/feedback", authenticate, requireRole("citizen"), submitFeedback);
router.post("/:id/request", authenticate, requireRole("citizen"), grievanceCreateLimiter, sendRequest);
router.get("/:id/receipt", authenticate, requireRole("citizen"), downloadReceipt);
router.get("/:id/history", authenticate, getGrievanceHistory);
router.get("/:id", authenticate, getGrievance);
router.patch("/:id/status", authenticate, requireRole("admin", "manager"), updateGrievanceStatus);
router.patch("/:id/assign-department", authenticate, requireRole("admin"), assignDepartment);
router.patch("/:id/priority", authenticate, requireRole("admin", "manager"), updateGrievancePriority);

module.exports = router;
