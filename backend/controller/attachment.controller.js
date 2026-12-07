const multer = require("multer");
const cloudinary = require("../config/cloudinary");
const { Attachment, Grievance } = require("../models");
const { canAccessGrievance, ATTACHMENT_MUTABLE_STATUSES } = require("../utils/grievance-rules");
const { getPagination, paginationMeta } = require("../utils/pagination");
const { recordAudit } = require("../utils/audit");

const extensionTypes = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", pdf: "application/pdf" };
const fileExtension = (file) => String(file.originalname || "").split(".").pop().toLowerCase();
const declaredOrExtensionType = (file) => {
    const declared = String(file.mimetype || "").toLowerCase();
    return declared && declared !== "application/octet-stream" ? declared : extensionTypes[fileExtension(file)];
};
const safeFileName = (fileName) => {
    const cleaned = String(fileName || "")
        .replace(/[\\/]/g, "_")
        .replace(/[\u0000-\u001f\u007f]/g, "_")
        .replace(/[^a-zA-Z0-9._() -]/g, "_")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 180);
    return cleaned || "attachment";
};

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024 },
    fileFilter: (req, file, callback) => {
        const allowed = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
        const extension = fileExtension(file);
        const type = declaredOrExtensionType(file);
        if (!Object.prototype.hasOwnProperty.call(extensionTypes, extension) || !allowed.includes(type)) {
            return callback(new Error("Only JPG, PNG, WEBP, and PDF attachments are allowed."));
        }
        if (file.mimetype && file.mimetype !== "application/octet-stream" && extensionTypes[extension] !== type) {
            return callback(new Error("The file extension does not match its declared type."));
        }
        file.mimetype = type;
        return callback(null, true);
    },
});

const hasValidSignature = (buffer, mimetype) => {
    if (!Buffer.isBuffer(buffer) || buffer.length < 4) return false;
    if (mimetype === "image/jpeg") return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    if (mimetype === "image/png") return buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    if (mimetype === "image/webp") return buffer.subarray(0, 4).toString("ascii") === "RIFF" && buffer.subarray(8, 12).toString("ascii") === "WEBP";
    if (mimetype === "application/pdf") return buffer.subarray(0, 5).toString("ascii") === "%PDF-";
    return false;
};

const signedDeliveryUrl = (attachment) => {
    if (!attachment.publicId) return attachment.fileUrl;
    return cloudinary.url(attachment.publicId, {
        secure: true,
        type: "authenticated",
        resource_type: attachment.resourceType || "image",
        sign_url: true,
        expires_at: Math.floor(Date.now() / 1000) + 10 * 60,
    });
};

const uploadToCloudinary = (file) =>
    new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
            {
                folder: "grievance-attachments",
                resource_type: "auto",
                type: "authenticated",
            },
            (error, result) => (error ? reject(error) : resolve(result))
        );
        stream.end(file.buffer);
    });

// Route preflight intentionally runs before Multer, so unauthorized clients never cause
// file buffers to be allocated. The upload handler reuses this trusted record.
const authorizeAttachmentUpload = async (req, res, next) => {
    try {
        if (!/^[a-f\d]{24}$/i.test(String(req.params.id || ""))) {
            return res.status(400).json({ message: "Invalid grievance id." });
        }
        const grievance = await Grievance.findById(req.params.id);
        if (!grievance) return res.status(404).json({ message: "Grievance not found." });
        if (!canAccessGrievance(grievance, req.user)) {
            return res.status(403).json({ message: "You are not authorized to upload attachments." });
        }
        if (!ATTACHMENT_MUTABLE_STATUSES.includes(grievance.status)) {
            return res.status(409).json({ message: "Attachments cannot be added after this grievance is closed or rejected." });
        }
        if (await Attachment.countDocuments({ grievanceId: grievance._id }) >= 5) {
            return res.status(400).json({ message: "A grievance can have at most 5 attachments." });
        }
        req.attachmentGrievance = grievance;
        return next();
    } catch (error) {
        return next(error);
    }
};

const listAttachments = async (req, res, next) => {
    try {
        const grievance = req.attachmentGrievance || await Grievance.findById(req.params.id);
        if (!grievance) return res.status(404).json({ message: "Grievance not found." });
        if (!canAccessGrievance(grievance, req.user)) {
            return res.status(403).json({ message: "You are not authorized to view these attachments." });
        }
        const pagination = getPagination(req.query);
        const filter = { grievanceId: grievance._id };
        const total = await Attachment.countDocuments(filter);
        const attachments = await Attachment.find({ grievanceId: grievance._id })
            .populate("uploadedBy", "name role")
            .sort({ uploadedAt: -1 })
            .skip(pagination.skip)
            .limit(pagination.limit);
        return res.json({
            attachments: attachments.map((attachment) => ({ ...attachment.toObject(), fileUrl: signedDeliveryUrl(attachment) })),
            pagination: paginationMeta(pagination, total),
        });
    } catch (error) {
        return next(error);
    }
};

const uploadAttachment = async (req, res, next) => {
    try {
        if (!req.file) return res.status(400).json({ message: "An attachment file is required." });
        if (!hasValidSignature(req.file.buffer, req.file.mimetype)) {
            return res.status(400).json({ message: "The file content does not match its declared type." });
        }
        const grievance = await Grievance.findById(req.params.id);
        if (!grievance) return res.status(404).json({ message: "Grievance not found." });
        if (!canAccessGrievance(grievance, req.user)) {
            return res.status(403).json({ message: "You are not authorized to upload attachments." });
        }
        if (!ATTACHMENT_MUTABLE_STATUSES.includes(grievance.status)) {
            return res.status(409).json({ message: "Attachments cannot be added after this grievance is closed or rejected." });
        }
        if (await Attachment.countDocuments({ grievanceId: grievance._id }) >= 5) {
            return res.status(400).json({ message: "A grievance can have at most 5 attachments." });
        }

        const result = await uploadToCloudinary(req.file);
        let attachment;
        try {
            attachment = await Attachment.create({
                grievanceId: grievance._id,
                uploadedBy: req.user._id,
                fileName: safeFileName(req.file.originalname),
                publicId: result.public_id,
                fileType: req.file.mimetype,
                resourceType: result.resource_type,
            });
        } catch (error) {
            await cloudinary.uploader.destroy(result.public_id, {
                resource_type: result.resource_type || "image",
                type: "authenticated",
            }).catch((cleanupError) => console.error(`[storage] orphan cleanup failed: ${cleanupError.message}`));
            throw error;
        }
        await recordAudit(req, {
            event: "attachment_uploaded",
            targetType: "Grievance",
            targetId: grievance._id,
            details: `${grievance.referenceNumber}: ${safeFileName(req.file.originalname)}`,
        });
        return res.status(201).json({ attachment: { ...attachment.toObject(), fileUrl: signedDeliveryUrl(attachment) } });
    } catch (error) {
        return next(error);
    }
};

const deleteAttachment = async (req, res, next) => {
    try {
        const attachment = await Attachment.findById(req.params.id);
        if (!attachment) return res.status(404).json({ message: "Attachment not found." });
        const grievance = await Grievance.findById(attachment.grievanceId);
        // Admin may delete any attachment. Managers can delete while the case is active.
        // Citizens can delete their own upload only before staff begin processing it.
        const isUploader = String(attachment.uploadedBy) === String(req.user._id);
        if (!grievance || !canAccessGrievance(grievance, req.user) || (req.user.role !== "admin" && !isUploader)) {
            return res.status(403).json({ message: "You are not authorized to delete this attachment." });
        }
        if (req.user.role === "citizen" && grievance.status !== "submitted") {
            return res.status(409).json({ message: "Evidence cannot be deleted after processing begins." });
        }
        if (req.user.role === "manager" && !ATTACHMENT_MUTABLE_STATUSES.includes(grievance.status)) {
            return res.status(409).json({ message: "Evidence cannot be deleted after this grievance is closed or rejected." });
        }

        await cloudinary.uploader.destroy(attachment.publicId, { resource_type: attachment.resourceType || "image", type: "authenticated" });
        await attachment.deleteOne();
        await recordAudit(req, {
            event: "attachment_deleted",
            targetType: "Grievance",
            targetId: grievance._id,
            details: `${grievance.referenceNumber}: ${attachment.fileName}`,
        });
        return res.json({ message: "Attachment deleted successfully." });
    } catch (error) {
        return next(error);
    }
};

module.exports = { upload, listAttachments, uploadAttachment, deleteAttachment, authorizeAttachmentUpload };
