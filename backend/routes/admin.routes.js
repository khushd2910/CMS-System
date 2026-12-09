const express = require("express");
const { authenticate, requireRole } = require("../middleware/auth");
const {
    listManagers,
    createManager,
    updateManager,
    bulkUpdateManagerStatus,
    listAdminDepartments,
    getAdminDepartment,
    getDashboard,
} = require("../controller/admin.controller");
const {
    listAuditLogs,
    getAuditLogSummary,
    getAuditLog,
    exportAuditLogsCsv,
} = require("../controller/audit-log.controller");
const {
    listAnnouncements,
    getAnnouncement,
    createAnnouncement,
    updateAnnouncement,
    deleteAnnouncement,
    listAnnouncementHistory,
} = require("../controller/announcement.controller");
const { getReport, exportReportCsv, exportReportPdf } = require("../controller/admin-report.controller");
const { listAdminEscalations } = require("../controller/admin-escalation.controller");
const { listContactMessages, getContactMessage, updateContactMessage } = require("../controller/contact.controller");
const { auditExportLimiter, reportExportLimiter } = require("../middleware/rate-limit");
const { getAuditRetentionPolicy } = require("../utils/audit-retention");

const router = express.Router();

router.use(authenticate, requireRole("admin"));
router.get("/dashboard", getDashboard);
router.get("/escalations", listAdminEscalations);
router.get("/audit-retention", (req, res) => res.json(getAuditRetentionPolicy()));
router.get("/departments", listAdminDepartments);
router.get("/departments/:id", getAdminDepartment);
router.get("/managers", listManagers);
router.post("/managers", createManager);
router.patch("/managers/bulk-status", bulkUpdateManagerStatus);
router.patch("/managers/:id", updateManager);
// Activity Logs: read-only. Fixed paths come before "/:id". There is no POST / PATCH / PUT / DELETE here on purpose.
router.get("/audit-logs", listAuditLogs);
router.get("/audit-logs/summary", getAuditLogSummary);
router.get("/audit-logs/export", auditExportLimiter, exportAuditLogsCsv);
router.get("/audit-logs/:id", getAuditLog);
// Reports & Analytics (admin only: the router-level guard above applies). Exports are rate limited.
router.get("/reports", getReport);
router.get("/reports/export", reportExportLimiter, exportReportCsv);
router.get("/reports/export-pdf", reportExportLimiter, exportReportPdf);
// Public announcements (Notifications & Announcements screen). "/history" comes before "/:id".
router.get("/announcements/history", listAnnouncementHistory);
router.get("/announcements", listAnnouncements);
router.post("/announcements", createAnnouncement);
router.get("/announcements/:id", getAnnouncement);
router.patch("/announcements/:id", updateAnnouncement);
router.delete("/announcements/:id", deleteAnnouncement);
// Contact inbox is private to administrators; message bodies are fetched only when a row is opened.
router.get("/contact-messages", listContactMessages);
router.get("/contact-messages/:id", getContactMessage);
router.patch("/contact-messages/:id", updateContactMessage);

module.exports = router;
