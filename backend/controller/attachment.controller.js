const multer = require("multer");
const { Readable, Transform } = require("node:stream");
const { pipeline } = require("node:stream/promises");
const cloudinary = require("../config/cloudinary");
const { Attachment, Grievance } = require("../models");
const { canAccessGrievance, ATTACHMENT_MUTABLE_STATUSES } = require("../utils/grievance-rules");
const { getPagination, paginationMeta } = require("../utils/pagination");
const { recordAudit } = require("../utils/audit");
const { scanBuffer } = require("../utils/malware-scan");

const extensionTypes = {
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
    pdf: "application/pdf",
    doc: "application/msword",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    mp4: "video/mp4",
    webm: "video/webm",
    mov: "video/quicktime",
};
const ALLOWED_ATTACHMENT_TYPES = Object.values(extensionTypes).filter((type, index, all) => all.indexOf(type) === index);
const REJECTED_TYPE_MESSAGE = "Only JPG, PNG, WEBP, PDF, DOC, DOCX, MP4, WEBM, and MOV attachments are allowed.";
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

const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

// A file that passed the malware scan recently (on upload, or on an earlier download) is streamed straight through.
// Older ones (and files uploaded before scannedAt existed) are scanned again first, because ClamAV signatures keep
// being updated. ATTACHMENT_RESCAN_AFTER_HOURS=0 scans on every download, like before.
const rescanAfterMs = () => {
    const hours = Number.parseFloat(process.env.ATTACHMENT_RESCAN_AFTER_HOURS ?? "24");
    return (Number.isFinite(hours) && hours >= 0 ? hours : 24) * 60 * 60 * 1000;
};
const scanIsFresh = (attachment) =>
    Boolean(attachment.scannedAt) && Date.now() - new Date(attachment.scannedAt).getTime() < rescanAfterMs();

// Fails the stream if more than MAX_ATTACHMENT_BYTES pass through (covers a storage reply with no Content-Length).
const sizeGuard = () => {
    let seen = 0;
    return new Transform({
        transform(chunk, encoding, callback) {
            seen += chunk.length;
            if (seen > MAX_ATTACHMENT_BYTES) return callback(new Error("Stored attachment exceeds the permitted size."));
            return callback(null, chunk);
        },
    });
};

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_ATTACHMENT_BYTES },
    fileFilter: (req, file, callback) => {
        const extension = fileExtension(file);
        const type = declaredOrExtensionType(file);
        if (!Object.prototype.hasOwnProperty.call(extensionTypes, extension) || !ALLOWED_ATTACHMENT_TYPES.includes(type)) {
            return callback(new Error(REJECTED_TYPE_MESSAGE));
        }
        if (file.mimetype && file.mimetype !== "application/octet-stream" && extensionTypes[extension] !== type) {
            return callback(new Error("The file extension does not match its declared type."));
        }
        file.mimetype = type;
        return callback(null, true);
    },
});

const startsWith = (buffer, bytes) => buffer.length >= bytes.length && buffer.subarray(0, bytes.length).equals(Buffer.from(bytes));
const hasFtyp = (buffer) => buffer.length >= 12 && buffer.subarray(4, 8).toString("ascii") === "ftyp";

const hasValidSignature = (buffer, mimetype) => {
    if (!Buffer.isBuffer(buffer) || buffer.length < 4) return false;
    if (mimetype === "image/jpeg") return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    if (mimetype === "image/png") return startsWith(buffer, [137, 80, 78, 71, 13, 10, 26, 10]);
    if (mimetype === "image/webp") return buffer.subarray(0, 4).toString("ascii") === "RIFF" && buffer.subarray(8, 12).toString("ascii") === "WEBP";
    if (mimetype === "application/pdf") return buffer.subarray(0, 5).toString("ascii") === "%PDF-";
    if (mimetype === "video/mp4" || mimetype === "video/quicktime") return hasFtyp(buffer);
    if (mimetype === "video/webm") return startsWith(buffer, [0x1a, 0x45, 0xdf, 0xa3]);
    if (mimetype === "application/msword") {
        return startsWith(buffer, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])
            && buffer.includes(Buffer.from("WordDocument", "utf16le"));
    }
    if (mimetype === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") {
        return (startsWith(buffer, [0x50, 0x4b, 0x03, 0x04]) || startsWith(buffer, [0x50, 0x4b, 0x05, 0x06]) || startsWith(buffer, [0x50, 0x4b, 0x07, 0x08]))
            && buffer.includes(Buffer.from("word/"));
    }
    return false;
};

const signedDeliveryUrl = (attachment) => {
    if (!attachment.publicId) return attachment.fileUrl;
    return cloudinary.url(attachment.publicId, {
        secure: true,
        type: "authenticated",
        resource_type: attachment.resourceType || "image",
        sign_url: true,
    });
};

const publicDownloadPath = (attachment) => `/api/attachments/${attachment._id}/file`;

const attachmentSourceUrl = (attachment) => {
    if (attachment.publicId) return signedDeliveryUrl(attachment);
    if (!attachment.fileUrl) return null;
    let legacy;
    try {
        legacy = new URL(attachment.fileUrl);
    } catch {
        return null;
    }
    const cloudName = cloudinary.config().cloud_name;
    if (
        legacy.protocol !== "https:" ||
        legacy.hostname !== "res.cloudinary.com" ||
        !cloudName ||
        !legacy.pathname.startsWith(`/${cloudName}/`)
    ) return null;
    return legacy.toString();
};

const createAttachmentWithinLimit = async (data) => {
    for (let attempt = 0; attempt < 6; attempt += 1) {
        const existing = await Attachment.find({ grievanceId: data.grievanceId }).select("+slot").lean();
        if (existing.length >= 5) return null;

        const occupied = new Set(existing.filter((item) => Number.isInteger(item.slot)).map((item) => item.slot));
        let legacySlots = existing.filter((item) => !Number.isInteger(item.slot)).length;
        for (let slot = 0; slot < 5; slot += 1) {
            if (occupied.has(slot)) continue;
            if (legacySlots > 0) {
                legacySlots -= 1;
                continue;
            }
            try {
                return await Attachment.create({ ...data, slot });
            } catch (error) {
                if (error.code !== 11000 || !error.keyPattern?.slot) throw error;
                break;
            }
        }
    }
    return null;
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
            .limit(pagination.limit)
            .lean();
        return res.json({
            attachments: attachments.map(({ scannedAt, ...attachment }) => {
                const item = {
                    ...attachment,
                    fileUrl: publicDownloadPath(attachment),
                };
                if (req.user.role === "citizen" && attachment.uploadedBy?.role !== "citizen") {
                    item.uploadedBy = { role: "staff" };
                }
                return item;
            }),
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
        await scanBuffer(req.file.buffer);
        const grievance = await Grievance.findById(req.params.id);
        if (!grievance) return res.status(404).json({ message: "Grievance not found." });
        if (!canAccessGrievance(grievance, req.user)) {
            return res.status(403).json({ message: "You are not authorized to upload attachments." });
        }
        if (!ATTACHMENT_MUTABLE_STATUSES.includes(grievance.status)) {
            return res.status(409).json({ message: "Attachments cannot be added after this grievance is closed or rejected." });
        }
        const result = await uploadToCloudinary(req.file);
        let attachment;
        try {
            attachment = await createAttachmentWithinLimit({
                grievanceId: grievance._id,
                uploadedBy: req.user._id,
                fileName: safeFileName(req.file.originalname),
                publicId: result.public_id,
                fileType: req.file.mimetype,
                resourceType: result.resource_type,
                scannedAt: new Date(), // scanBuffer above passed for exactly these bytes
            });
            if (!attachment) {
                await cloudinary.uploader.destroy(result.public_id, {
                    resource_type: result.resource_type || "image",
                    type: "authenticated",
                });
                return res.status(400).json({ message: "A grievance can have at most 5 attachments." });
            }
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
        return res.status(201).json({
            attachment: { ...attachment.toObject(), scannedAt: undefined, fileUrl: publicDownloadPath(attachment) },
        });
    } catch (error) {
        return next(error);
    }
};

const downloadAttachment = async (req, res, next) => {
    try {
        const attachment = await Attachment.findById(req.params.id);
        if (!attachment) return res.status(404).json({ message: "Attachment not found." });
        const grievance = await Grievance.findById(attachment.grievanceId);
        if (!grievance || !canAccessGrievance(grievance, req.user)) {
            return res.status(403).json({ message: "You are not authorized to download this attachment." });
        }
        const source = attachmentSourceUrl(attachment);
        if (!source) return res.status(404).json({ message: "Attachment storage is unavailable." });
        const upstream = await fetch(source, { redirect: "error" });
        if (!upstream.ok || !upstream.body) {
            return res.status(502).json({ message: "Attachment storage is unavailable." });
        }
        const contentLength = Number(upstream.headers.get("content-length"));
        if (Number.isFinite(contentLength) && contentLength > MAX_ATTACHMENT_BYTES) {
            return res.status(502).json({ message: "Stored attachment exceeds the permitted size." });
        }
        const headers = {
            "Content-Type": attachment.fileType || "application/octet-stream",
            "Content-Disposition": `attachment; filename="${safeFileName(attachment.fileName)}"`,
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
        };

        // Recently scanned: stream it to the browser without holding the whole file in memory.
        if (scanIsFresh(attachment)) {
            if (Number.isFinite(contentLength) && contentLength > 0) headers["Content-Length"] = String(contentLength);
            res.set(headers);
            try {
                await pipeline(Readable.fromWeb(upstream.body), sizeGuard(), res);
            } catch (streamError) {
                // Once bytes have gone out a JSON error is impossible: cut the connection so the download visibly fails.
                if (res.headersSent) {
                    res.destroy();
                    if (streamError.code !== "ERR_STREAM_PREMATURE_CLOSE") console.error(`[storage] download stream failed: ${streamError.message}`);
                    return undefined;
                }
                throw streamError;
            }
            return undefined;
        }

        // Not scanned recently: the whole file is needed to scan it, so buffer it, scan it, then remember the result.
        const buffer = Buffer.from(await upstream.arrayBuffer());
        if (buffer.length > MAX_ATTACHMENT_BYTES) {
            return res.status(502).json({ message: "Stored attachment exceeds the permitted size." });
        }
        await scanBuffer(buffer);
        Attachment.updateOne({ _id: attachment._id }, { $set: { scannedAt: new Date() } })
            .catch((error) => console.error(`[storage] could not record scan time: ${error.message}`));
        res.set(headers);
        return res.send(buffer);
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

module.exports = { upload, listAttachments, uploadAttachment, downloadAttachment, deleteAttachment, authorizeAttachmentUpload };
