const express = require("express");
const { authenticate, requireRole } = require("../middleware/auth");
const {
    listUsers,
    createUser,
    updateUser,
    listManagers,
    createManager,
    updateManager,
    bulkUpdateManagerStatus,
    bulkUpdateUserStatus,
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
const {
    listOfficers,
    getOfficerSummary,
    getOfficer,
    createOfficer,
    updateOfficer,
    updateOfficerStatus,
    bulkUpdateOfficerStatus,
} = require("../controller/officer.controller");
const { getReport, exportReportCsv, exportReportPdf } = require("../controller/admin-report.controller");
const { listContactMessages, getContactMessage, updateContactMessage } = require("../controller/contact.controller");
const { auditExportLimiter, reportExportLimiter } = require("../middleware/rate-limit");
const { getAuditRetentionPolicy } = require("../utils/audit-retention");

const router = express.Router();

router.use(authenticate, requireRole("admin"));
router.get("/dashboard", getDashboard);
router.get("/audit-retention", (req, res) => res.json(getAuditRetentionPolicy()));
router.get("/departments", listAdminDepartments);
router.get("/departments/:id", getAdminDepartment);
router.get("/managers", listManagers);
router.post("/managers", createManager);
router.patch("/managers/bulk-status", bulkUpdateManagerStatus);
router.patch("/managers/:id", updateManager);
router.get("/users", listUsers);
router.post("/users", createUser);
router.patch("/users/bulk-status", bulkUpdateUserStatus);
router.patch("/users/:id", updateUser);
// Officer Management: staff directory records (not login accounts). Fixed paths come before "/:id".
router.get("/officers/summary", getOfficerSummary);
router.get("/officers", listOfficers);
router.post("/officers", createOfficer);
router.get("/officers/:id", getOfficer);
router.patch("/officers/bulk-status", bulkUpdateOfficerStatus);
router.patch("/officers/:id/status", updateOfficerStatus);
router.patch("/officers/:id", updateOfficer);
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
