// Department Manager > Escalation Management (wireframe page 8).
//
// What this does: a manager records an escalation (mandatory remarks) against ONE grievance of THEIR OWN department,
// and reads the escalated grievances and the escalation history of their department.
// What this does NOT do (no approved business rule yet - see utils/escalation-rules.js): it does not change the
// grievance (status, priority, officer, department), write to the citizen-visible status history, notify anyone, pick a
// recipient or level, or calculate "overdue" / "critical". Those parts are returned as "pending approval".
//
// Security: the department always comes from the signed-in manager's account (req.user.departmentId). A departmentId
// or user id sent in the query string or body is never read. A grievance of another department answers 404, exactly
// like a grievance that does not exist, so nothing about it leaks.
const mongoose = require("mongoose");
const { Grievance, Officer, OfficerAssignment, Escalation, User, Department } = require("../models");
const { getPagination, paginationMeta } = require("../utils/pagination");
const { recordAudit } = require("../utils/audit");
const { canAccessGrievance } = require("../utils/grievance-rules");
const { REMARKS_MAX, ESCALATABLE_STATUSES, PENDING_APPROVAL } = require("../utils/escalation-rules");

const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;
const SEARCH_MAX = 100;
const PRIORITY_FILTERS = ["low", "medium", "high", "urgent"];
const ELIGIBLE_LIMIT = 50;
const safeSearch = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const cleanText = (value) => (typeof value === "string" ? value.trim() : "");
const isObjectId = (value) => typeof value === "string" && OBJECT_ID_PATTERN.test(value);
const idOf = (value) => String(value?._id || value || "");
const toObjectId = (value) => new mongoose.Types.ObjectId(String(value));

const departmentOf = (req, res) => {
    const departmentId = idOf(req.user?.departmentId);
    if (!departmentId) {
        res.status(403).json({ message: "Your account is not assigned to a department. Contact an administrator." });
        return null;
    }
    return departmentId;
};

// ?search= (max 100 characters) -> { search } or { error }.
const readSearch = (req) => {
    const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
    if (search.length > SEARCH_MAX) return { error: `Search text must be ${SEARCH_MAX} characters or fewer.` };
    return { search };
};

const grievanceSearchFilter = (search) => {
    const pattern = { $regex: safeSearch(search), $options: "i" };
    return { $or: [{ referenceNumber: pattern }, { title: pattern }] };
};

const publicOfficer = (officer) => (officer ? { id: officer._id, officerId: officer.officerId, name: officer.name } : null);

// Current officer of each grievance (OfficerAssignment is the source of truth). Returns Map(grievanceId -> officer).
const loadCurrentOfficers = async (grievanceIds, departmentId) => {
    if (!grievanceIds.length) return new Map();
    const assignments = await OfficerAssignment.find({ grievanceId: { $in: grievanceIds }, departmentId, isCurrent: true })
        .select("grievanceId officerId")
        .lean();
    const officers = assignments.length
        ? await Officer.find({ _id: { $in: assignments.map((item) => item.officerId) } }).select("officerId name").lean()
        : [];
    const officerById = new Map(officers.map((officer) => [idOf(officer), officer]));
    return new Map(assignments.map((item) => [idOf(item.grievanceId), publicOfficer(officerById.get(idOf(item.officerId)))]));
};

/** GET /api/manager/escalations/summary - the three cards. Overdue and Critical are "pending approval", never a number. */
const getEscalationSummary = async (req, res, next) => {
    try {
        const departmentId = departmentOf(req, res);
        if (!departmentId) return undefined;
        const [escalatedIds, totalEscalations] = await Promise.all([
            Escalation.distinct("grievanceId", { departmentId }),
            Escalation.countDocuments({ departmentId }),
        ]);
        return res.json({
            totalEscalated: escalatedIds.length,
            totalEscalations,
            overdue: { available: false, reason: PENDING_APPROVAL.overdue },
            critical: { available: false, reason: PENDING_APPROVAL.critical },
            pending: PENDING_APPROVAL,
        });
    } catch (error) {
        return next(error);
    }
};

/** GET /api/manager/escalations - escalated grievances of the department (one row per grievance, newest escalation first). */
const listEscalations = async (req, res, next) => {
    try {
        const departmentId = departmentOf(req, res);
        if (!departmentId) return undefined;
        const { search, error } = readSearch(req);
        if (error) return res.status(400).json({ message: error });
        const priority = typeof req.query.priority === "string" ? req.query.priority.trim() : "";
        if (priority && !PRIORITY_FILTERS.includes(priority)) {
            return res.status(400).json({ message: "Invalid priority filter." });
        }
        const paging = getPagination(req.query);

        // Search / priority belong to the grievance, so find the matching grievances first, then match their escalations.
        const match = { departmentId: toObjectId(departmentId) };
        if (search || priority) {
            const grievanceFilter = { departmentId };
            if (priority) grievanceFilter.priority = priority;
            if (search) Object.assign(grievanceFilter, grievanceSearchFilter(search));
            const matching = await Grievance.find(grievanceFilter).select("_id").lean();
            match.grievanceId = { $in: matching.map((item) => toObjectId(idOf(item))) };
        }

        const [result] = await Escalation.aggregate([
            { $match: match },
            { $group: { _id: "$grievanceId", lastEscalatedAt: { $max: "$createdAt" }, escalationCount: { $sum: 1 } } },
            { $sort: { lastEscalatedAt: -1, _id: 1 } },
            { $facet: { rows: [{ $skip: paging.skip }, { $limit: paging.limit }], total: [{ $count: "n" }] } },
        ]);
        const groups = result?.rows || [];
        const total = result?.total?.[0]?.n || 0;

        const grievanceIds = groups.map((group) => group._id);
        const [department, grievances, officerByGrievance] = await Promise.all([
            Department.findById(departmentId).select("name").lean(),
            grievanceIds.length
                ? Grievance.find({ _id: { $in: grievanceIds }, departmentId })
                      .select("referenceNumber title priority status createdAt")
                      .lean()
                : [],
            loadCurrentOfficers(grievanceIds, departmentId),
        ]);
        const grievanceById = new Map(grievances.map((item) => [idOf(item), item]));

        const items = groups
            .map((group) => {
                const grievance = grievanceById.get(idOf(group._id));
                if (!grievance) return null;
                return {
                    id: grievance._id,
                    referenceNumber: grievance.referenceNumber,
                    title: grievance.title,
                    priority: grievance.priority,
                    status: grievance.status,
                    submittedAt: grievance.createdAt,
                    lastEscalatedAt: group.lastEscalatedAt,
                    escalationCount: group.escalationCount,
                    assignedOfficer: officerByGrievance.get(idOf(group._id)) || null,
                };
            })
            .filter(Boolean);
        // The department is always the manager's own, so one name serves every row.
        return res.json({ items, department: department?.name || "", pagination: paginationMeta(paging, total) });
    } catch (error) {
        return next(error);
    }
};

/** GET /api/manager/escalations/history[?grievanceId=] - escalation timeline of the department, newest first. */
const listEscalationHistory = async (req, res, next) => {
    try {
        const departmentId = departmentOf(req, res);
        if (!departmentId) return undefined;
        const filter = { departmentId };
        if (req.query.grievanceId !== undefined) {
            if (!isObjectId(req.query.grievanceId)) return res.status(400).json({ message: "Invalid grievance id." });
            filter.grievanceId = req.query.grievanceId;
        }
        const paging = getPagination(req.query);
        const [records, total] = await Promise.all([
            Escalation.find(filter).sort({ createdAt: -1, _id: -1 }).skip(paging.skip).limit(paging.limit).lean(),
            Escalation.countDocuments(filter),
        ]);

        const [grievances, users, officers] = await Promise.all([
            records.length
                ? Grievance.find({ _id: { $in: records.map((item) => item.grievanceId) }, departmentId }).select("referenceNumber title").lean()
                : [],
            records.length ? User.find({ _id: { $in: records.map((item) => item.escalatedBy) } }).select("name role").lean() : [],
            records.some((item) => item.officerAtEscalationId)
                ? Officer.find({ _id: { $in: records.map((item) => item.officerAtEscalationId).filter(Boolean) } }).select("officerId name").lean()
                : [],
        ]);
        const grievanceById = new Map(grievances.map((item) => [idOf(item), item]));
        const userById = new Map(users.map((item) => [idOf(item), item]));
        const officerById = new Map(officers.map((item) => [idOf(item), item]));

        const items = records.map((record) => {
            const grievance = grievanceById.get(idOf(record.grievanceId));
            const user = userById.get(idOf(record.escalatedBy));
            return {
                id: record._id,
                grievanceId: record.grievanceId,
                referenceNumber: grievance?.referenceNumber || "",
                title: grievance?.title || "",
                remarks: record.remarks,
                escalatedAt: record.createdAt,
                escalatedBy: user ? { name: user.name, role: user.role } : null,
                statusAtEscalation: record.statusAtEscalation || "",
                priorityAtEscalation: record.priorityAtEscalation || "",
                officerAtEscalation: publicOfficer(officerById.get(idOf(record.officerAtEscalationId))),
                // No level or recipient exists in the approved rules, so none is ever shown.
                escalatedTo: null,
            };
        });
        return res.json({ items, pagination: paginationMeta(paging, total), pending: { recipient: PENDING_APPROVAL.recipient } });
    } catch (error) {
        return next(error);
    }
};

/** GET /api/manager/escalations/eligible - open grievances of the department the manager may escalate (for the form). */
const listEscalatableGrievances = async (req, res, next) => {
    try {
        const departmentId = departmentOf(req, res);
        if (!departmentId) return undefined;
        const { search, error } = readSearch(req);
        if (error) return res.status(400).json({ message: error });
        const filter = { departmentId, status: { $in: ESCALATABLE_STATUSES } };
        if (search) Object.assign(filter, grievanceSearchFilter(search));
        const grievances = await Grievance.find(filter)
            .select("referenceNumber title priority status createdAt")
            .sort({ createdAt: 1 })
            .limit(ELIGIBLE_LIMIT)
            .lean();
        const earlier = grievances.length
            ? await Escalation.find({ departmentId, grievanceId: { $in: grievances.map((item) => item._id) } }).select("grievanceId").lean()
            : [];
        const countById = new Map();
        earlier.forEach((item) => countById.set(idOf(item.grievanceId), (countById.get(idOf(item.grievanceId)) || 0) + 1));
        return res.json({
            items: grievances.map((item) => ({
                id: item._id,
                referenceNumber: item.referenceNumber,
                title: item.title,
                priority: item.priority,
                status: item.status,
                submittedAt: item.createdAt,
                escalationCount: countById.get(idOf(item)) || 0,
            })),
            limit: ELIGIBLE_LIMIT,
        });
    } catch (error) {
        return next(error);
    }
};

/** POST /api/manager/escalations  { grievanceId, remarks } - records one escalation. Changes nothing else. */
const createEscalation = async (req, res, next) => {
    try {
        const departmentId = departmentOf(req, res);
        if (!departmentId) return undefined;
        const grievanceId = typeof req.body?.grievanceId === "string" ? req.body.grievanceId.trim() : "";
        if (!isObjectId(grievanceId)) return res.status(400).json({ message: "Choose a valid grievance to escalate." });
        const remarks = cleanText(req.body?.remarks);
        if (!remarks) return res.status(400).json({ message: "Escalation remarks are required." });
        if (remarks.length > REMARKS_MAX) {
            return res.status(400).json({ message: `Escalation remarks must be ${REMARKS_MAX} characters or fewer.` });
        }

        const grievance = await Grievance.findById(grievanceId).select("referenceNumber title status priority departmentId").lean();
        // Same answer for "does not exist" and "belongs to another department": nothing leaks.
        if (!grievance || !canAccessGrievance(grievance, req.user) || idOf(grievance.departmentId) !== departmentId) {
            return res.status(404).json({ message: "Grievance not found in your department." });
        }
        if (!ESCALATABLE_STATUSES.includes(grievance.status)) {
            return res.status(400).json({ message: `A grievance with status "${String(grievance.status).replace(/_/g, " ")}" cannot be escalated.` });
        }

        const current = await OfficerAssignment.findOne({ grievanceId: grievance._id, departmentId, isCurrent: true }).select("officerId").lean();
        const record = await Escalation.create({
            grievanceId: grievance._id,
            departmentId,
            escalatedBy: req.user._id,
            remarks,
            statusAtEscalation: grievance.status,
            priorityAtEscalation: grievance.priority,
            officerAtEscalationId: current?.officerId,
        });
        await recordAudit(req, {
            event: "grievance_escalated",
            targetType: "Grievance",
            targetId: grievance._id,
            details: `${grievance.referenceNumber}: escalation recorded by manager (status ${grievance.status}, priority ${grievance.priority})`,
        });
        return res.status(201).json({
            escalation: {
                id: record._id,
                grievanceId: grievance._id,
                referenceNumber: grievance.referenceNumber,
                remarks: record.remarks,
                escalatedAt: record.createdAt,
            },
            pending: { recipient: PENDING_APPROVAL.recipient, notification: PENDING_APPROVAL.notification },
        });
    } catch (error) {
        return next(error);
    }
};

module.exports = {
    getEscalationSummary,
    listEscalations,
    listEscalationHistory,
    listEscalatableGrievances,
    createEscalation,
};
