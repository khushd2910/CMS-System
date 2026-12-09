const express = require("express");
const { authenticate } = require("../middleware/auth");
const { attachmentUploadLimiter } = require("../middleware/rate-limit");
const { uploadConcurrencyGate } = require("../middleware/upload-gate");
const {
    listAttachments,
    uploadAttachment,
    downloadAttachment,
    deleteAttachment,
    authorizeAttachmentUpload,
    upload,
} = require("../controller/attachment.controller");

const router = express.Router();

router.get("/grievances/:id/attachments", authenticate, listAttachments);
router.get("/attachments/:id/file", authenticate, downloadAttachment);
router.post(
    "/grievances/:id/attachments",
    authenticate,
    authorizeAttachmentUpload,
    attachmentUploadLimiter,
    uploadConcurrencyGate,
    upload.single("file"),
    uploadAttachment
);
router.delete("/attachments/:id", authenticate, deleteAttachment);

module.exports = router;
