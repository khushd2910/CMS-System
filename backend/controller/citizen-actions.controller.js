// Things a signed-in CITIZEN can do with their own grievances and account, beyond filing one:
//   PATCH  /api/grievances/:id/edit          change title / description (only while still "submitted")
//   POST   /api/grievances/:id/withdraw      withdraw (only before a department is assigned)
//   POST   /api/grievances/:id/reopen        ask for more work on a "resolved" grievance
//   POST   /api/grievances/:id/feedback      rate the handling (once, after resolved / closed)
//   POST   /api/grievances/:id/request       ask the staff for a review (escalation request) or send more information
//   GET    /api/grievances/:id/receipt       PDF receipt
//   DELETE /api/auth/me                      delete (anonymise) the citizen account
// None of these invents a status: withdrawing uses the existing final status "closed" (withdrawnAt marks it),
// reopening uses the existing resolved -> in_progress move, and requests only add a history entry + notifications.
const bcrypt = require("../utils/bcrypt");
const { Grievance, StatusHistory, User, Notification, Department, Attachment } = require("../models");
const cloudinary = require("../config/cloudinary");
const { recordAudit } = require("../utils/audit");
const { statusLabel } = require("../utils/status-label");
const { LIMITS } = require("../utils/grievance-input");
const { SimplePdf } = require("../utils/simple-pdf");
const { REOPEN_LIMITS, getReopenBlock } = require("../utils/grievance-rules");

const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;
const text = (value) => (typeof value === "string" ? value.trim() : "");
const WITHDRAWABLE = ["submitted", "under_review"];
const REOPEN_REASON_MIN = 10;
const REQUEST_MIN = 10;
const REQUEST_MAX = 1000;
const WITHDRAW_REASON_MAX = 500; // same limit as the box on the page
// "Send a message / ask for a review" goes to the staff as a notification, so it is limited: at most MAX per grievance
// per window, and the exact same text is not accepted twice in a row. Counted from the history, so a restart or a
// second server instance does not reset it.
const REQUEST_LIMITS = { max: 5, windowMs: 60 * 60 * 1000 };
const REQUEST_ACTIONS = ["information_requested", "review_requested"];

// A notification is a courtesy: once the citizen's change is saved it must never turn the answer into an error
// (the citizen would retry something that already happened). Failures are logged instead.
const bestEffort = async (work, what) => {
    try {
        await work();
    } catch (error) {
        console.error(`[notify] ${what} failed: ${error.message}`);
    }
};

// Loads a grievance that belongs to the signed-in citizen, or answers 404/403 itself.
const loadOwn = async (req, res) => {
    if (!OBJECT_ID_PATTERN.test(String(req.params.id))) {
        res.status(404).json({ message: "Grievance not found." });
        return null;
    }
    const grievance = await Grievance.findById(req.params.id);
    if (!grievance) {
        res.status(404).json({ message: "Grievance not found." });
        return null;
    }
    if (String(grievance.citizenId) !== String(req.user._id)) {
        res.status(403).json({ message: "You can only do this on your own grievances." });
        return null;
    }
    return grievance;
};

// Tells the managers of the grievance's department in the portal. If the grievance has no department yet, or its
// department has no ACTIVE manager (vacant post, all deactivated), every active admin is told instead, so a citizen's
// message, review request or reopen is never silently dropped.
const notifyStaff = async (grievance, message) => {
    const activeOnly = { isActive: { $ne: false } };
    let staff = [];
    if (grievance.departmentId) {
        staff = await User.find({ role: "manager", departmentId: grievance.departmentId, ...activeOnly }).select("_id");
    }
    let fellBackToAdmins = false;
    if (!staff.length) {
        staff = await User.find({ role: "admin", ...activeOnly }).select("_id");
        fellBackToAdmins = Boolean(grievance.departmentId);
    }
    if (!staff.length) {
        console.warn(`[notify] No active manager or admin to notify about ${grievance.referenceNumber}.`);
        return;
    }
    const text = fellBackToAdmins
        ? `${message} (The department has no active manager, so this was sent to the administrators.)`
        : message;
    await Notification.insertMany(staff.map((member) => ({ userId: member._id, grievanceId: grievance._id, message: text })));
};

const log = (grievance, req, action, newStatus, remarks, details) =>
    StatusHistory.create({
        grievanceId: grievance._id,
        oldStatus: grievance.status,
        newStatus: newStatus || grievance.status,
        changedBy: req.user._id,
        action,
        remarks: remarks || undefined,
        details,
    });

// Every change below is a compare-and-swap: the update only applies if the grievance is STILL in the state we just
// checked (same status, no feedback yet, ...). If a manager/admin (or a second click) changed it in between, the
// update matches nothing and the citizen gets this 409 instead of silently overwriting the newer state.
const changedMessage = (res) =>
    res.status(409).json({ message: "This grievance was just updated by someone else. Please refresh the page and try again.", code: "GRIEVANCE_CHANGED" });

const editGrievance = async (req, res, next) => {
    try {
        const grievance = await loadOwn(req, res);
        if (!grievance) return undefined;
        if (grievance.status !== "submitted") {
            return res.status(409).json({ message: "A grievance can only be edited before staff start reviewing it." });
        }
        const title = text(req.body?.title) || grievance.title;
        const description = text(req.body?.description) || grievance.description;
        if (title.length < LIMITS.titleMin || title.length > LIMITS.titleMax) {
            return res.status(400).json({ message: `The title must be ${LIMITS.titleMin}-${LIMITS.titleMax} characters.` });
        }
        if (description.length < LIMITS.descriptionMin || description.length > LIMITS.descriptionMax) {
            return res.status(400).json({ message: `The description must be ${LIMITS.descriptionMin}-${LIMITS.descriptionMax} characters.` });
        }
        if (title === grievance.title && description === grievance.description) {
            return res.status(400).json({ message: "Nothing was changed." });
        }
        const updated = await Grievance.findOneAndUpdate(
            { _id: grievance._id, citizenId: req.user._id, status: "submitted" },
            { $set: { title, description, editedAt: new Date() } },
            { new: true, runValidators: true }
        );
        if (!updated) return changedMessage(res);
        await log(updated, req, "edited", null, null, "Citizen edited the title or description");
        await recordAudit(req, { event: "grievance_edited_by_citizen", targetType: "Grievance", targetId: updated._id, details: updated.referenceNumber });
        return res.json({ grievance: updated });
    } catch (error) {
        return next(error);
    }
};

const withdrawGrievance = async (req, res, next) => {
    try {
        const grievance = await loadOwn(req, res);
        if (!grievance) return undefined;
        if (!WITHDRAWABLE.includes(grievance.status)) {
            return res.status(409).json({ message: "A grievance can only be withdrawn before it is assigned to a department." });
        }
        const reason = text(req.body?.reason);
        if (reason.length > WITHDRAW_REASON_MAX) {
            return res.status(400).json({ message: `Use ${WITHDRAW_REASON_MAX} characters or fewer for the reason.` });
        }
        const oldStatus = grievance.status;
        const updated = await Grievance.findOneAndUpdate(
            { _id: grievance._id, citizenId: req.user._id, status: oldStatus },
            { $set: { status: "closed", withdrawnAt: new Date() } },
            { new: true }
        );
        if (!updated) return changedMessage(res);
        await StatusHistory.create({
            grievanceId: updated._id, oldStatus, newStatus: "closed", changedBy: req.user._id,
            action: "withdrawn", remarks: reason || undefined, details: "Withdrawn by the citizen",
        });
        // A grievance already sitting with a department's manager: tell them it is no longer theirs to work on.
        // (One that has no department yet is not sent to every administrator, that would only be noise.)
        if (updated.departmentId) {
            await bestEffort(() => notifyStaff(updated, `The citizen withdrew grievance ${updated.referenceNumber}. No further action is needed.`), `withdraw notice for ${updated.referenceNumber}`);
        }
        await recordAudit(req, { event: "grievance_withdrawn", targetType: "Grievance", targetId: updated._id, details: updated.referenceNumber });
        return res.json({ grievance: updated });
    } catch (error) {
        return next(error);
    }
};

const reopenGrievance = async (req, res, next) => {
    try {
        const grievance = await loadOwn(req, res);
        if (!grievance) return undefined;
        if (grievance.status !== "resolved") {
            return res.status(409).json({ message: "Only a resolved grievance can be reopened." });
        }
        const reason = text(req.body?.reason);
        if (reason.length < REOPEN_REASON_MIN) {
            return res.status(400).json({ message: `Tell us why you are reopening it (at least ${REOPEN_REASON_MIN} characters).` });
        }
        if (reason.length > REQUEST_MAX) return res.status(400).json({ message: `Use ${REQUEST_MAX} characters or fewer.` });
        const now = new Date();
        const block = getReopenBlock(grievance, now);
        if (block) {
            return res.status(409).json({ message: block.message, code: block.code, retryAfterSeconds: block.retryAfterSeconds });
        }
        const oldStatus = grievance.status;
        // Same limits again inside the update filter ($not/$gte also matches a grievance that has no counter yet),
        // so two quick clicks, or a click racing a staff change, cannot slip past the cap or the cooldown.
        const updated = await Grievance.findOneAndUpdate(
            {
                _id: grievance._id,
                citizenId: req.user._id,
                status: "resolved",
                reopenCount: { $not: { $gte: REOPEN_LIMITS.maxReopens } },
                lastReopenedAt: { $not: { $gt: new Date(now.getTime() - REOPEN_LIMITS.cooldownMs) } },
            },
            {
                $set: { status: "in_progress", lastReopenedAt: now },
                $inc: { reopenCount: 1 },
                // The rating was for the earlier resolution; the citizen can rate again once it is resolved again.
                // (The old rating stays visible in the history as a "feedback_given" entry.)
                $unset: { resolvedAt: 1, feedback: 1 },
            },
            { new: true }
        );
        if (!updated) return changedMessage(res);
        await StatusHistory.create({
            grievanceId: updated._id, oldStatus, newStatus: "in_progress", changedBy: req.user._id,
            action: "reopened", remarks: reason, details: `Reopened by the citizen (${updated.reopenCount} of ${REOPEN_LIMITS.maxReopens})`,
        });
        await bestEffort(() => notifyStaff(updated, `The citizen reopened grievance ${updated.referenceNumber}: it moved from ${statusLabel(oldStatus)} to in progress.`), `reopen notice for ${updated.referenceNumber}`);
        await recordAudit(req, { event: "grievance_reopened_by_citizen", targetType: "Grievance", targetId: updated._id, details: updated.referenceNumber });
        return res.json({ grievance: updated });
    } catch (error) {
        return next(error);
    }
};

const submitFeedback = async (req, res, next) => {
    try {
        const grievance = await loadOwn(req, res);
        if (!grievance) return undefined;
        if (grievance.withdrawnAt || !["resolved", "closed"].includes(grievance.status)) {
            return res.status(409).json({ message: "You can rate a grievance once it has been resolved or closed." });
        }
        if (grievance.feedback?.rating) {
            return res.status(409).json({ message: "You have already given feedback on this grievance." });
        }
        const rating = Number(req.body?.rating);
        if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
            return res.status(400).json({ message: "Choose a rating from 1 to 5." });
        }
        const comment = text(req.body?.comment);
        if (comment.length > 1000) return res.status(400).json({ message: "Use 1000 characters or fewer." });
        // Only one rating can ever win: the filter requires "no rating yet" and a resolved/closed, non-withdrawn grievance.
        const updated = await Grievance.findOneAndUpdate(
            {
                _id: grievance._id,
                citizenId: req.user._id,
                status: { $in: ["resolved", "closed"] },
                withdrawnAt: null,
                "feedback.rating": null,
            },
            { $set: { feedback: { rating, comment: comment || undefined, submittedAt: new Date() } } },
            { new: true, runValidators: true }
        );
        if (!updated) {
            // Tell a double submit apart from a status change, so the message is accurate.
            const current = await Grievance.findById(grievance._id).select("feedback status withdrawnAt");
            if (current?.feedback?.rating) return res.status(409).json({ message: "You have already given feedback on this grievance." });
            return changedMessage(res);
        }
        await log(updated, req, "feedback_given", null, comment, `Citizen rated the handling ${rating}/5`);
        return res.json({ feedback: updated.feedback });
    } catch (error) {
        return next(error);
    }
};

// type "information": the citizen sends extra details or asks a question. type "review": asks staff to review
// the case again (a REQUEST: the citizen cannot escalate, and no escalation level or recipient is invented).
const sendRequest = async (req, res, next) => {
    try {
        const grievance = await loadOwn(req, res);
        if (!grievance) return undefined;
        const type = req.body?.type;
        if (!["information", "review"].includes(type)) {
            return res.status(400).json({ message: "Choose a request type: information or review." });
        }
        if (!["submitted", "under_review", "assigned", "in_progress"].includes(grievance.status)) {
            return res.status(409).json({ message: "Requests can only be sent while the grievance is still open." });
        }
        const message = text(req.body?.message);
        if (message.length < REQUEST_MIN || message.length > REQUEST_MAX) {
            return res.status(400).json({ message: `Write ${REQUEST_MIN}-${REQUEST_MAX} characters.` });
        }

        // Not a flood and not the same message twice: look at what this citizen already sent on this grievance lately.
        const now = Date.now();
        const recent = await StatusHistory.find({
            grievanceId: grievance._id,
            changedBy: req.user._id,
            action: { $in: REQUEST_ACTIONS },
            createdAt: { $gt: new Date(now - REQUEST_LIMITS.windowMs) },
        }).sort({ createdAt: 1 }).select("createdAt remarks").lean();
        if (recent.some((entry) => entry.remarks === message)) {
            return res.status(409).json({ message: "You already sent this exact message. The staff have it; please wait for their reply.", code: "REQUEST_DUPLICATE" });
        }
        if (recent.length >= REQUEST_LIMITS.max) {
            const retryAfterSeconds = Math.max(1, Math.ceil((new Date(recent[0].createdAt).getTime() + REQUEST_LIMITS.windowMs - now) / 1000));
            res.set("Retry-After", String(retryAfterSeconds));
            return res.status(429).json({
                message: `You have sent ${REQUEST_LIMITS.max} messages on this grievance in the last hour. Please wait before sending another.`,
                code: "REQUEST_RATE_LIMITED",
                retryAfterSeconds,
            });
        }

        const action = type === "information" ? "information_requested" : "review_requested";
        const label = type === "information" ? "Citizen message / request for information" : "Citizen requested a review of this case";
        await log(grievance, req, action, null, message, label);
        await bestEffort(() => notifyStaff(grievance, `${label} on ${grievance.referenceNumber}.`), `request notice for ${grievance.referenceNumber}`);
        return res.status(201).json({ message: "Your request was sent." });
    } catch (error) {
        return next(error);
    }
};

// Receipt layout (A4, points; y counts from the top). Text is measured with the real Helvetica widths and wrapped, so
// nothing is cut off, and every line is checked against the bottom limit so the footer can never be overlapped.
const RECEIPT = { left: 40, right: 555, valueX: 190, bottom: 780, footerY: 806, topAfterBreak: 60 };
const FOOTER_NOTE = "Keep this reference number to track your grievance. This receipt is not a decision on your complaint.";

const buildReceipt = ({ grievance, submittedBy, departmentName }) => {
    const pdf = new SimplePdf();
    const submitted = new Date(grievance.createdAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });
    pdf.rect(0, 0, 595, 70, [18, 58, 102]);
    pdf.text(RECEIPT.left, 38, "Grievance Redressal Portal", { size: 18, bold: true, color: [255, 255, 255] });
    pdf.text(RECEIPT.left, 58, "Acknowledgement receipt", { size: 11, color: [255, 255, 255] });
    let y = 110;
    // Starts a new page when `needed` more points of height would run into the footer area.
    const ensureSpace = (needed) => {
        if (y + needed <= RECEIPT.bottom) return;
        pdf.addPage();
        y = RECEIPT.topAfterBreak;
    };
    const LINE = 15;
    const row = (label, value) => {
        const lines = pdf.wrap(String(value || "-"), RECEIPT.right - RECEIPT.valueX, 10);
        ensureSpace(LINE);
        pdf.text(RECEIPT.left, y, label, { size: 10, bold: true });
        lines.forEach((line, index) => {
            if (index > 0) ensureSpace(LINE);
            pdf.text(RECEIPT.valueX, y, line, { size: 10 });
            y += LINE;
        });
        y += 7;
    };
    row("Reference number", grievance.referenceNumber);
    row("Submitted on", submitted);
    row("Submitted by", submittedBy);
    row("Title", grievance.title);
    row("Category", grievance.category);
    row("Current status", grievance.withdrawnAt ? "withdrawn" : statusLabel(grievance.status));
    row("Department", departmentName || "Not assigned yet");
    y += 1;
    pdf.line(RECEIPT.left, y, RECEIPT.right, y);
    y += 24;
    ensureSpace(LINE * 2);
    pdf.text(RECEIPT.left, y, "Description", { size: 10, bold: true });
    y += 18;
    for (const line of pdf.wrap(grievance.description, RECEIPT.right - RECEIPT.left, 10)) {
        ensureSpace(LINE);
        pdf.text(RECEIPT.left, y, line, { size: 10 });
        y += LINE;
    }
    // Footer note and page number on every page, below the content limit.
    const footerLines = pdf.wrap(FOOTER_NOTE, RECEIPT.right - RECEIPT.left, 8);
    const total = pdf.pageCount;
    for (let index = 0; index < total; index += 1) {
        pdf.setPage(index);
        footerLines.forEach((line, n) => pdf.text(RECEIPT.left, RECEIPT.footerY + n * 11, line, { size: 8, color: [90, 90, 90] }));
        pdf.text(RECEIPT.right, RECEIPT.footerY + footerLines.length * 11, `Page ${index + 1} of ${total}`, { size: 8, color: [90, 90, 90], align: "right" });
    }
    return pdf;
};

const downloadReceipt = async (req, res, next) => {
    try {
        const grievance = await loadOwn(req, res);
        if (!grievance) return undefined;
        const department = grievance.departmentId ? await Department.findById(grievance.departmentId).select("name") : null;
        const pdf = buildReceipt({
            grievance,
            submittedBy: grievance.citizenSnapshot?.name || req.user.name,
            departmentName: department?.name,
        });
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader("Content-Disposition", `attachment; filename="receipt-${grievance.referenceNumber}.pdf"`);
        return res.send(pdf.toBuffer());
    } catch (error) {
        return next(error);
    }
};

// Delete = anonymise. Grievances are official records and stay (the retention period is for the organisation to
// decide), but the person's login, name, address, contact data and notifications are removed.
// OPTIONAL (off unless DELETE_ATTACHMENTS_ON_ACCOUNT_DELETE=true): also remove the files THIS citizen uploaded, from
// Cloudinary and the database. Off by default because it removes evidence from grievance records, which is a retention
// decision for the organisation. Staff uploads are never touched. Safe to repeat: a file already gone is skipped.
const removeCitizenUploads = async (userId) => {
    const uploads = await Attachment.find({ uploadedBy: userId }).select("publicId resourceType").lean();
    for (const upload of uploads) {
        await cloudinary.uploader.destroy(upload.publicId, { resource_type: upload.resourceType || "image", type: "authenticated" });
        await Attachment.deleteOne({ _id: upload._id });
    }
};

const deleteAccount = async (req, res, next) => {
    try {
        const password = typeof req.body?.password === "string" ? req.body.password : "";
        if (!password) return res.status(400).json({ message: "Enter your password to delete your account." });
        if (req.body?.confirm !== "DELETE") return res.status(400).json({ message: "Type DELETE to confirm." });
        const user = await User.findOne({ _id: req.user._id, role: "citizen" })
            .select("+password +pendingEmail +emailChangeTokenHash +emailChangeExpires +passwordResetTokenHash +passwordResetExpires +emailVerificationTokenHash +emailVerificationExpires");
        if (!user) return res.status(404).json({ message: "Citizen account not found." });
        if (!(await bcrypt.compare(password, user.password))) {
            return res.status(400).json({ message: "Password is incorrect.", code: "INVALID_PASSWORD" });
        }
        const open = await Grievance.countDocuments({ citizenId: user._id, status: { $in: ["submitted", "under_review", "assigned", "in_progress"] } });
        if (open > 0) {
            return res.status(409).json({ message: `You still have ${open} open grievance(s). Withdraw them or wait until they are resolved before deleting your account.` });
        }

        // The steps are ordered so that a failure part-way can simply be tried again by the citizen: everything that
        // depends on the account is cleaned first (each step is safe to repeat), and the account itself is changed LAST
        // in one save. Until that final save the citizen can still sign in and retry; after it nothing is left half-done.
        // (A database transaction would need a replica-set MongoDB, which local setups do not have.)
        const anonymisedEmail = `deleted-${user._id}@deleted.invalid`;
        if (process.env.DELETE_ATTACHMENTS_ON_ACCOUNT_DELETE === "true") await removeCitizenUploads(user._id);
        await Grievance.updateMany({ citizenId: user._id }, { $set: { "citizenSnapshot.name": "Deleted citizen", "citizenSnapshot.email": anonymisedEmail, "citizenSnapshot.address": "" } });
        await Notification.deleteMany({ userId: user._id });

        user.name = "Deleted citizen";
        user.email = anonymisedEmail;
        user.password = await bcrypt.hash(require("crypto").randomBytes(32).toString("hex"), 12);
        user.isActive = false;
        user.contactNumber = undefined;
        user.dateOfBirth = undefined;
        user.gender = undefined;
        user.address = undefined;
        // Pending e-mail change and one-time link data also hold personal data (a second e-mail address, token hashes).
        user.pendingEmail = undefined;
        user.emailChangeTokenHash = undefined;
        user.emailChangeExpires = undefined;
        user.passwordResetTokenHash = undefined;
        user.passwordResetExpires = undefined;
        user.emailVerificationTokenHash = undefined;
        user.emailVerificationExpires = undefined;
        user.tokenVersion = (user.tokenVersion || 0) + 1;
        await user.save();
        // Written only now that the deletion really happened (before, a failure could leave a "deleted" log entry).
        await recordAudit(req, { event: "citizen_account_deleted", user, details: "Citizen deleted their account (anonymised)." });
        return res.json({ message: "Your account has been deleted." });
    } catch (error) {
        return next(error);
    }
};

module.exports = { editGrievance, withdrawGrievance, reopenGrievance, submitFeedback, sendRequest, downloadReceipt, deleteAccount, buildReceipt };
