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
const { Grievance, StatusHistory, User, Notification, Department } = require("../models");
const { recordAudit } = require("../utils/audit");
const { statusLabel } = require("../utils/status-label");
const { LIMITS } = require("../utils/grievance-input");
const { SimplePdf } = require("../utils/simple-pdf");

const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;
const text = (value) => (typeof value === "string" ? value.trim() : "");
const WITHDRAWABLE = ["submitted", "under_review"];
const REOPEN_REASON_MIN = 10;
const REQUEST_MIN = 10;
const REQUEST_MAX = 1000;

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
        grievance.title = title;
        grievance.description = description;
        grievance.editedAt = new Date();
        await grievance.save();
        await log(grievance, req, "edited", null, null, "Citizen edited the title or description");
        await recordAudit(req, { event: "grievance_edited_by_citizen", targetType: "Grievance", targetId: grievance._id, details: grievance.referenceNumber });
        return res.json({ grievance });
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
        const oldStatus = grievance.status;
        grievance.status = "closed";
        grievance.withdrawnAt = new Date();
        await grievance.save();
        await StatusHistory.create({
            grievanceId: grievance._id, oldStatus, newStatus: "closed", changedBy: req.user._id,
            action: "withdrawn", remarks: reason || undefined, details: "Withdrawn by the citizen",
        });
        await Notification.create({ userId: req.user._id, grievanceId: grievance._id, message: `You withdrew grievance ${grievance.referenceNumber}.` });
        await recordAudit(req, { event: "grievance_withdrawn", targetType: "Grievance", targetId: grievance._id, details: grievance.referenceNumber });
        return res.json({ grievance });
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
        const oldStatus = grievance.status;
        grievance.status = "in_progress";
        grievance.resolvedAt = undefined;
        await grievance.save();
        await StatusHistory.create({
            grievanceId: grievance._id, oldStatus, newStatus: "in_progress", changedBy: req.user._id,
            action: "reopened", remarks: reason, details: "Reopened by the citizen",
        });
        await Notification.create({ userId: req.user._id, grievanceId: grievance._id, message: `Grievance ${grievance.referenceNumber} was reopened and is in progress again.` });
        await notifyStaff(grievance, `The citizen reopened grievance ${grievance.referenceNumber}: it moved from ${statusLabel(oldStatus)} to in progress.`);
        await recordAudit(req, { event: "grievance_reopened_by_citizen", targetType: "Grievance", targetId: grievance._id, details: grievance.referenceNumber });
        return res.json({ grievance });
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
        grievance.feedback = { rating, comment: comment || undefined, submittedAt: new Date() };
        await grievance.save();
        await log(grievance, req, "feedback_given", null, comment, `Citizen rated the handling ${rating}/5`);
        return res.json({ feedback: grievance.feedback });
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
        const action = type === "information" ? "information_requested" : "review_requested";
        const label = type === "information" ? "Citizen message / request for information" : "Citizen requested a review of this case";
        await log(grievance, req, action, null, message, label);
        await notifyStaff(grievance, `${label} on ${grievance.referenceNumber}.`);
        await Notification.create({ userId: req.user._id, grievanceId: grievance._id, message: `Your request on ${grievance.referenceNumber} was sent to the staff.` });
        return res.status(201).json({ message: "Your request was sent." });
    } catch (error) {
        return next(error);
    }
};

const downloadReceipt = async (req, res, next) => {
    try {
        const grievance = await loadOwn(req, res);
        if (!grievance) return undefined;
        const department = grievance.departmentId ? await Department.findById(grievance.departmentId).select("name") : null;
        const submitted = new Date(grievance.createdAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });
        const pdf = new SimplePdf();
        pdf.rect(0, 0, 595, 70, [18, 58, 102]);
        pdf.text(40, 38, "Grievance Redressal Portal", { size: 18, bold: true, color: [255, 255, 255] });
        pdf.text(40, 58, "Acknowledgement receipt", { size: 11, color: [255, 255, 255] });
        let y = 110;
        const row = (label, value) => {
            pdf.text(40, y, label, { size: 10, bold: true });
            pdf.text(190, y, String(value || "-").slice(0, 80), { size: 10 });
            y += 22;
        };
        row("Reference number", grievance.referenceNumber);
        row("Submitted on", submitted);
        row("Submitted by", grievance.citizenSnapshot?.name || req.user.name);
        row("Title", grievance.title);
        row("Category", grievance.category);
        row("Current status", statusLabel(grievance.status));
        row("Department", department?.name || "Not assigned yet");
        y += 8;
        pdf.line(40, y, 555, y);
        y += 24;
        pdf.text(40, y, "Description", { size: 10, bold: true });
        y += 18;
        const words = grievance.description.split(/\s+/);
        let current = "";
        for (const word of words) {
            if ((current + " " + word).length > 95) {
                pdf.text(40, y, current, { size: 10 });
                y += 15;
                current = word;
                if (y > 780) { pdf.addPage(); y = 60; }
            } else current = current ? `${current} ${word}` : word;
        }
        if (current) pdf.text(40, y, current, { size: 10 });
        pdf.text(40, 815, "Keep this reference number to track your grievance. This receipt is not a decision on your complaint.", { size: 8, color: [90, 90, 90] });
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader("Content-Disposition", `attachment; filename="receipt-${grievance.referenceNumber}.pdf"`);
        return res.send(pdf.toBuffer());
    } catch (error) {
        return next(error);
    }
};

// Delete = anonymise. Grievances are official records and stay (the retention period is for the organisation to
// decide), but the person's login, name, address, contact data and notifications are removed.
const deleteAccount = async (req, res, next) => {
    try {
        const password = typeof req.body?.password === "string" ? req.body.password : "";
        if (!password) return res.status(400).json({ message: "Enter your password to delete your account." });
        if (req.body?.confirm !== "DELETE") return res.status(400).json({ message: "Type DELETE to confirm." });
        const user = await User.findOne({ _id: req.user._id, role: "citizen" }).select("+password");
        if (!user) return res.status(404).json({ message: "Citizen account not found." });
        if (!(await bcrypt.compare(password, user.password))) {
            return res.status(400).json({ message: "Password is incorrect.", code: "INVALID_PASSWORD" });
        }
        const open = await Grievance.countDocuments({ citizenId: user._id, status: { $in: ["submitted", "under_review", "assigned", "in_progress"] } });
        if (open > 0) {
            return res.status(409).json({ message: `You still have ${open} open grievance(s). Withdraw them or wait until they are resolved before deleting your account.` });
        }
        await recordAudit(req, { event: "citizen_account_deleted", user, details: "Citizen deleted their account (anonymised)." });
        await Grievance.updateMany({ citizenId: user._id }, { $set: { "citizenSnapshot.name": "Deleted citizen", "citizenSnapshot.email": `deleted-${user._id}@deleted.invalid`, "citizenSnapshot.address": "" } });
        await Notification.deleteMany({ userId: user._id });
        user.name = "Deleted citizen";
        user.email = `deleted-${user._id}@deleted.invalid`;
        user.password = await bcrypt.hash(require("crypto").randomBytes(32).toString("hex"), 12);
        user.isActive = false;
        user.contactNumber = undefined;
        user.dateOfBirth = undefined;
        user.gender = undefined;
        user.address = undefined;
        user.tokenVersion = (user.tokenVersion || 0) + 1;
        await user.save();
        return res.json({ message: "Your account has been deleted." });
    } catch (error) {
        return next(error);
    }
};

module.exports = { editGrievance, withdrawGrievance, reopenGrievance, submitFeedback, sendRequest, downloadReceipt, deleteAccount };
