const express = require("express");
const { authenticate, requireRole } = require("../middleware/auth");
const {
    listUsers,
    createUser,
    updateUser,
    listManagers,
    createManager,
    updateManager,
    listAdminDepartments,
    getDashboard,
} = require("../controller/admin.controller");
const {
    listAuditLogs,
    getAuditLogSummary,
    getAuditLog,
    exportAuditLogsCsv,
} = require("../controller/audit-log.controller");
const { auditExportLimiter } = require("../middleware/rate-limit");

const router = express.Router();

router.use(authenticate, requireRole("admin"));
router.get("/dashboard", getDashboard);
router.get("/departments", listAdminDepartments);
router.get("/managers", listManagers);
router.post("/managers", createManager);
router.patch("/managers/:id", updateManager);
router.get("/users", listUsers);
router.post("/users", createUser);
router.patch("/users/:id", updateUser);
// Activity Logs: read-only. Fixed paths come before "/:id". There is no POST / PATCH / PUT / DELETE here on purpose.
router.get("/audit-logs", listAuditLogs);
router.get("/audit-logs/summary", getAuditLogSummary);
router.get("/audit-logs/export", auditExportLimiter, exportAuditLogsCsv);
router.get("/audit-logs/:id", getAuditLog);

module.exports = router;
