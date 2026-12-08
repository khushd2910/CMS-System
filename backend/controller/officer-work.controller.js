const { Grievance, Officer, OfficerAssignment, StatusHistory, Notification } = require("../models");
const { recordAudit } = require("../utils/audit");
const { statusLabel } = require("../utils/status-label");

const cleanText = (value) => (typeof value === "string" ? value.trim() : "");
const idOf = (value) => String(value?._id || value || "");

const officerIdOf = (req) => idOf(req.user?.officerId);

const publicGrievance = (assignment) => {
    const grievance = assignment.grievanceId;
    if (!grievance || typeof grievance !== "object") return null;
    return {
        id: grievance._id,
        referenceNumber: grievance.referenceNumber,
        title: grievance.title,
        category: grievance.category,
        priority: grievance.priority,
        status: grievance.status,
        createdAt: grievance.createdAt,
        assignedAt: assignment.assignedAt,
        remarks: assignment.remarks || "",
    };
};

const getOfficerDashboard = async (req, res, next) => {
    try {
        const officerId = officerIdOf(req);
        if (!officerId) return res.status(403).json({ message: "This account is not linked to an officer record." });
        const officer = await Officer.findById(officerId).populate("departmentId", "name code").lean();
        if (!officer) return res.status(403).json({ message: "This account is not linked to an active officer record." });
        if (officer.status !== "active") return res.status(403).json({ message: "This officer record is inactive." });

        const assignments = await OfficerAssignment.find({ officerId, isCurrent: true })
            .populate("grievanceId")
            .sort({ assignedAt: -1 });
        const items = assignments.map(publicGrievance).filter(Boolean);
        const activeStatuses = new Set(["assigned", "in_progress"]);
        const stats = {
            active: items.filter((item) => activeStatuses.has(item.status)).length,
            inProgress: items.filter((item) => item.status === "in_progress").length,
            resolved: items.filter((item) => item.status === "resolved").length,
        };
        return res.json({
            officer: { id: officer._id, officerId: officer.officerId, name: officer.name, department: officer.departmentId },
            stats,
            grievances: items,
        });
    } catch (error) {
        return next(error);
    }
};

const getAssignedGrievance = async (req, res, next) => {
    try {
        const officerId = officerIdOf(req);
        if (!officerId) return res.status(403).json({ message: "This account is not linked to an officer record." });
        if (!/^[a-f\d]{24}$/i.test(req.params.id)) return res.status(404).json({ message: "Grievance not found." });
        const assignment = await OfficerAssignment.findOne({ officerId, grievanceId: req.params.id, isCurrent: true })
            .populate("grievanceId")
            .populate("grievanceId.citizenId", "name email");
        if (!assignment?.grievanceId) return res.status(404).json({ message: "Grievance not found in your assignments." });
        return res.json({ grievance: assignment.grievanceId, assignment: { remarks: assignment.remarks || "", assignedAt: assignment.assignedAt } });
    } catch (error) {
        return next(error);
    }
};

const updateAssignedGrievanceStatus = async (req, res, next) => {
    try {
        const officerId = officerIdOf(req);
        if (!officerId) return res.status(403).json({ message: "This account is not linked to an officer record." });
        const status = req.body?.status;
        const remarks = cleanText(req.body?.remarks);
        const assignment = await OfficerAssignment.findOne({ officerId, grievanceId: req.params.id, isCurrent: true });
        if (!assignment) return res.status(404).json({ message: "Grievance not found in your assignments." });
        const grievance = await Grievance.findById(req.params.id).populate("citizenId", "name email");
        if (!grievance) return res.status(404).json({ message: "Grievance not found." });

        const allowed = (grievance.status === "assigned" && status === "in_progress") ||
            (grievance.status === "in_progress" && status === "resolved");
        if (!allowed) {
            return res.status(400).json({
                message: `Officers can move assigned work to in progress, or in-progress work to resolved. ${statusLabel(grievance.status)} cannot be changed to ${statusLabel(status)}.`,
            });
        }
        if (status === "resolved" && !remarks) {
            return res.status(400).json({ message: "Remarks are required when resolving a grievance." });
        }

        const oldStatus = grievance.status;
        grievance.status = status;
        if (status === "resolved") grievance.resolvedAt = new Date();
        await grievance.save();
        await StatusHistory.create({
            grievanceId: grievance._id,
            oldStatus,
            newStatus: status,
            changedBy: req.user._id,
            remarks: remarks || undefined,
            action: "status_changed",
        }).catch((historyError) => console.error(`[officer-work] history write failed: ${historyError.message}`));
        await recordAudit(req, {
            event: "grievance_status_changed",
            targetType: "Grievance",
            targetId: grievance._id,
            details: `${grievance.referenceNumber}: officer changed ${oldStatus} -> ${status}`,
        }).catch((auditError) => console.error(`[officer-work] audit write failed: ${auditError.message}`));
        await Notification.create({
            userId: grievance.citizenId?._id,
            grievanceId: grievance._id,
            message: `Your grievance ${grievance.referenceNumber} changed from ${statusLabel(oldStatus)} to ${statusLabel(status)}.`,
        }).catch((noticeError) => console.error(`[officer-work] citizen notification failed: ${noticeError.message}`));
        return res.json({ grievance });
    } catch (error) {
        return next(error);
    }
};

module.exports = { getOfficerDashboard, getAssignedGrievance, updateAssignedGrievanceStatus };
