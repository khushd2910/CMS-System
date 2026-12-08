// Department Manager > Officer Management & Work Distribution.
// Officers are staff RECORDS (no login). A manager can only see and use the officers and grievances of THEIR OWN
// department. The department always comes from the signed-in manager's account (req.user.departmentId); a
// departmentId sent in the query string or body is never read.
const { Grievance, Officer, OfficerAssignment, Notification, User } = require("../models");
const { sendOfficerAccountEmail, isEmailConfigured } = require("../utils/email");
const { getPagination, paginationMeta } = require("../utils/pagination");
const { recordAudit } = require("../utils/audit");
const {
    ACTIVE_CASE_STATUSES,
    ASSIGNABLE_TO_OFFICER_STATUSES,
    REMARKS_MAX,
    availabilityOf,
    buildWorkload,
    assignedPercent,
    shareOfHandling,
    endCurrentAssignments,
} = require("../utils/officer-assignment");

const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;
const SEARCH_MAX = 100;
const safeSearch = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const cleanText = (value) => (typeof value === "string" ? value.trim() : "");
const isObjectId = (value) => typeof value === "string" && OBJECT_ID_PATTERN.test(value);
const idOf = (value) => String(value?._id || value || "");

// The manager's own department id, or an answer of 403 (and null) when the account has none.
const departmentOf = (req, res) => {
    const departmentId = idOf(req.user?.departmentId);
    if (!departmentId) {
        res.status(403).json({ message: "Your account is not assigned to a department. Contact an administrator." });
        return null;
    }
    return departmentId;
};

// Reads ?search= (max 100 characters). Returns { search } or { error }.
const readSearch = (req) => {
    const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
    if (search.length > SEARCH_MAX) return { error: `Search text must be ${SEARCH_MAX} characters or fewer.` };
    return { search };
};

// Officer search: Officer ID, name or contact number. A typed phone number also matches a stored one that has
// spaces / dashes in it ("9876543210" finds "+91 98765 43210").
const officerSearchFilter = (search) => {
    const pattern = { $regex: safeSearch(search), $options: "i" };
    const conditions = [{ officerId: pattern }, { name: pattern }, { contactNumber: pattern }];
    const digits = search.replace(/\D/g, "");
    if (digits.length >= 3 && /^[\d\s+().-]+$/.test(search)) {
        conditions.push({ contactNumber: { $regex: digits.split("").join("[\\s().-]*"), $options: "i" } });
    }
    return { $or: conditions };
};

// Current cases per officer of this department, from the real assignment and grievance records.
const loadWorkload = async (departmentId) => {
    const [officers, assignments] = await Promise.all([
        Officer.find({ departmentId }).select("_id").lean(),
        OfficerAssignment.find({ departmentId, isCurrent: true }).select("grievanceId officerId").lean(),
    ]);
    const grievances = assignments.length
        ? await Grievance.find({ _id: { $in: assignments.map((item) => item.grievanceId) }, departmentId })
              .select("status")
              .lean()
        : [];
    return buildWorkload({ officerIds: officers.map((officer) => idOf(officer)), assignments, grievances });
};

const publicOfficer = (officer, counts) => ({
    id: officer._id,
    officerId: officer.officerId,
    name: officer.name,
    email: officer.email,
    contactNumber: officer.contactNumber || "",
    designation: officer.designation,
    status: officer.status,
    availability: availabilityOf(officer.status),
    activeCases: counts?.active ?? 0,
    completedCases: counts?.completed ?? 0,
});

const publicOfficerRef = (officer) =>
    officer && typeof officer === "object" && officer.officerId
        ? { id: officer._id, officerId: officer.officerId, name: officer.name, status: officer.status }
        : null;

const publicAssignment = (record) => ({
    id: record._id,
    type: record.type,
    grievance: record.grievanceId?.referenceNumber
        ? {
              id: record.grievanceId._id,
              referenceNumber: record.grievanceId.referenceNumber,
              title: record.grievanceId.title,
              status: record.grievanceId.status,
          }
        : { id: idOf(record.grievanceId) },
    officer: publicOfficerRef(record.officerId),
    previousOfficer: publicOfficerRef(record.previousOfficerId),
    assignedBy: record.assignedBy?.name ? { name: record.assignedBy.name } : null,
    remarks: record.remarks || "",
    assignedAt: record.assignedAt,
    isCurrent: record.isCurrent,
    endedAt: record.endedAt || null,
    endedBy: record.endedBy?.name ? { name: record.endedBy.name } : null,
    endReason: record.endReason || null,
});

const populateAssignment = (query) =>
    query
        .populate("grievanceId", "referenceNumber title status")
        .populate("officerId", "officerId name status")
        .populate("previousOfficerId", "officerId name status")
        .populate("assignedBy", "name")
        .populate("endedBy", "name");

// An officer of THIS department, or null. A foreign officer looks exactly like a missing one.
const findDepartmentOfficer = async (id, departmentId) => {
    if (!isObjectId(id)) return null;
    return Officer.findOne({ _id: id, departmentId });
};

// A grievance of THIS department, or null.
const findDepartmentGrievance = async (id, departmentId) => {
    if (!isObjectId(id)) return null;
    return Grievance.findOne({ _id: id, departmentId });
};

// ---------- officers ----------

// GET /api/manager/officers?search=&page=&limit=
const listOfficers = async (req, res, next) => {
    try {
        const departmentId = departmentOf(req, res);
        if (!departmentId) return undefined;
        const { search, error } = readSearch(req);
        if (error) return res.status(400).json({ message: error });

        const filter = { departmentId };
        if (search) Object.assign(filter, officerSearchFilter(search));
        const pagination = getPagination(req.query);

        const [total, officers, totalOfficers, activeOfficers, workload] = await Promise.all([
            Officer.countDocuments(filter),
            Officer.find(filter)
                .sort({ officerId: 1 })
                .collation({ locale: "en", numericOrdering: true })
                .skip(pagination.skip)
                .limit(pagination.limit),
            Officer.countDocuments({ departmentId }),
            Officer.countDocuments({ departmentId, status: "active" }),
            loadWorkload(departmentId),
        ]);
        return res.json({
            officers: officers.map((officer) => publicOfficer(officer, workload.perOfficer.get(idOf(officer)))),
            // Whole department, never the filtered page.
            summary: { totalOfficers, activeOfficers, handlingCases: workload.handlingCases },
            pagination: paginationMeta(pagination, total),
        });
    } catch (error) {
        return next(error);
    }
};

// GET /api/manager/officers/active   (officers a grievance can be given to: this department, status active)
const listAssignableOfficers = async (req, res, next) => {
    try {
        const departmentId = departmentOf(req, res);
        if (!departmentId) return undefined;
        const [officers, workload] = await Promise.all([
            Officer.find({ departmentId, status: "active" })
                .sort({ officerId: 1 })
                .collation({ locale: "en", numericOrdering: true })
                .limit(500),
            loadWorkload(departmentId),
        ]);
        return res.json({ officers: officers.map((officer) => publicOfficer(officer, workload.perOfficer.get(idOf(officer)))) });
    } catch (error) {
        return next(error);
    }
};

// GET /api/manager/officers/workload
// Department-level view. assignedPercent = open grievances that have an officer / all open grievances (see utils).
const getWorkloadSummary = async (req, res, next) => {
    try {
        const departmentId = departmentOf(req, res);
        if (!departmentId) return undefined;
        const [officers, workload, openGrievances] = await Promise.all([
            Officer.find({ departmentId })
                .sort({ officerId: 1 })
                .collation({ locale: "en", numericOrdering: true }),
            loadWorkload(departmentId),
            Grievance.countDocuments({ departmentId, status: { $in: ACTIVE_CASE_STATUSES } }),
        ]);
        const assignedOpen = workload.handlingCases;
        return res.json({
            workload: {
                openGrievances,
                assignedToOfficers: assignedOpen,
                unassigned: Math.max(0, openGrievances - assignedOpen),
                assignedPercent: assignedPercent(assignedOpen, openGrievances),
                completedCases: workload.completedCases,
                officers: officers.map((officer) => {
                    const counts = workload.perOfficer.get(idOf(officer)) || { active: 0, completed: 0 };
                    return {
                        id: officer._id,
                        officerId: officer.officerId,
                        name: officer.name,
                        status: officer.status,
                        activeCases: counts.active,
                        completedCases: counts.completed,
                        shareOfHandling: shareOfHandling(counts.active, workload.handlingCases),
                    };
                }),
            },
        });
    } catch (error) {
        return next(error);
    }
};

// GET /api/manager/officers/:id
const getOfficer = async (req, res, next) => {
    try {
        const departmentId = departmentOf(req, res);
        if (!departmentId) return undefined;
        const officer = await findDepartmentOfficer(req.params.id, departmentId);
        if (!officer) return res.status(404).json({ message: "Officer not found in your department." });
        await officer.populate("departmentId", "name code");
        const workload = await loadWorkload(departmentId);
        return res.json({
            officer: {
                ...publicOfficer(officer, workload.perOfficer.get(idOf(officer))),
                department: officer.departmentId?.name
                    ? { name: officer.departmentId.name, code: officer.departmentId.code || "" }
                    : null,
            },
        });
    } catch (error) {
        return next(error);
    }
};

// ---------- grievances for the two actions ----------

const grievanceSearchFilter = (search) => {
    const pattern = { $regex: safeSearch(search), $options: "i" };
    return { $or: [{ referenceNumber: pattern }, { title: pattern }] };
};

const publicGrievance = (grievance) => ({
    id: grievance._id,
    referenceNumber: grievance.referenceNumber,
    title: grievance.title,
    category: grievance.category,
    priority: grievance.priority,
    status: grievance.status,
    createdAt: grievance.createdAt,
    description: cleanText(grievance.description).slice(0, 300),
    citizenName: grievance.citizenId?.name || "",
});

// GET /api/manager/assignments/eligible?search=&page=&limit=
// Open grievances of this department that have no officer yet.
const listEligibleGrievances = async (req, res, next) => {
    try {
        const departmentId = departmentOf(req, res);
        if (!departmentId) return undefined;
        const { search, error } = readSearch(req);
        if (error) return res.status(400).json({ message: error });

        const current = await OfficerAssignment.find({ departmentId, isCurrent: true }).select("grievanceId").lean();
        const filter = { departmentId, status: { $in: ASSIGNABLE_TO_OFFICER_STATUSES } };
        if (current.length) filter._id = { $nin: current.map((item) => item.grievanceId) };
        if (search) Object.assign(filter, grievanceSearchFilter(search));

        const pagination = getPagination(req.query);
        const [total, grievances] = await Promise.all([
            Grievance.countDocuments(filter),
            Grievance.find(filter)
                .populate("citizenId", "name")
                .sort({ createdAt: 1 })
                .skip(pagination.skip)
                .limit(pagination.limit),
        ]);
        return res.json({ grievances: grievances.map(publicGrievance), pagination: paginationMeta(pagination, total) });
    } catch (error) {
        return next(error);
    }
};

// GET /api/manager/assignments/assigned?search=&page=&limit=
// Open grievances of this department that currently have an officer (what Reassign Work can move).
const listAssignedGrievances = async (req, res, next) => {
    try {
        const departmentId = departmentOf(req, res);
        if (!departmentId) return undefined;
        const { search, error } = readSearch(req);
        if (error) return res.status(400).json({ message: error });

        const current = await OfficerAssignment.find({ departmentId, isCurrent: true })
            .populate("officerId", "officerId name status departmentId")
            .lean();
        const byGrievance = new Map(current.map((item) => [idOf(item.grievanceId), item]));
        const filter = {
            departmentId,
            status: { $in: ASSIGNABLE_TO_OFFICER_STATUSES },
            _id: { $in: current.map((item) => item.grievanceId) },
        };
        if (search) Object.assign(filter, grievanceSearchFilter(search));

        const pagination = getPagination(req.query);
        const [total, grievances] = await Promise.all([
            Grievance.countDocuments(filter),
            Grievance.find(filter)
                .populate("citizenId", "name")
                .sort({ createdAt: 1 })
                .skip(pagination.skip)
                .limit(pagination.limit),
        ]);
        return res.json({
            grievances: grievances.map((grievance) => {
                const assignment = byGrievance.get(idOf(grievance));
                return {
                    ...publicGrievance(grievance),
                    currentOfficer: publicOfficerRef(assignment?.officerId),
                    // True when the officer was moved to another department after being given this grievance.
                    officerLeftDepartment: Boolean(assignment) && idOf(assignment.officerId?.departmentId) !== departmentId,
                    assignedAt: assignment?.assignedAt || null,
                };
            }),
            pagination: paginationMeta(pagination, total),
        });
    } catch (error) {
        return next(error);
    }
};

// GET /api/manager/assignments/history?officerId=&grievanceId=&page=&limit=
// Newest first. Always limited to this department's records.
const listAssignmentHistory = async (req, res, next) => {
    try {
        const departmentId = departmentOf(req, res);
        if (!departmentId) return undefined;
        const filter = { departmentId };
        if (req.query.officerId !== undefined && req.query.officerId !== "") {
            if (!(await findDepartmentOfficer(String(req.query.officerId), departmentId))) {
                return res.status(404).json({ message: "Officer not found in your department." });
            }
            filter.officerId = String(req.query.officerId);
        }
        if (req.query.grievanceId !== undefined && req.query.grievanceId !== "") {
            if (!(await findDepartmentGrievance(String(req.query.grievanceId), departmentId))) {
                return res.status(404).json({ message: "Grievance not found in your department." });
            }
            filter.grievanceId = String(req.query.grievanceId);
        }
        const pagination = getPagination(req.query);
        const [total, records] = await Promise.all([
            OfficerAssignment.countDocuments(filter),
            populateAssignment(OfficerAssignment.find(filter))
                .sort({ assignedAt: -1, _id: -1 })
                .skip(pagination.skip)
                .limit(pagination.limit),
        ]);
        return res.json({ history: records.map(publicAssignment), pagination: paginationMeta(pagination, total) });
    } catch (error) {
        return next(error);
    }
};

// ---------- assign / reassign ----------

// Checks grievance, officer and remarks for an assign / reassign request. Returns { error: { status, message } } or the records.
const loadAssignmentTargets = async (req, departmentId, { remarksRequired }) => {
    const body = req.body || {};
    const grievanceId = typeof body.grievanceId === "string" ? body.grievanceId : "";
    const officerId = typeof body.officerId === "string" ? body.officerId : "";
    if (!isObjectId(grievanceId)) return { error: { status: 400, message: "Select a grievance." } };
    if (!isObjectId(officerId)) return { error: { status: 400, message: "Select an officer." } };
    if (body.remarks !== undefined && body.remarks !== null && typeof body.remarks !== "string") {
        return { error: { status: 400, message: "Remarks must be text." } };
    }
    const remarks = cleanText(body.remarks);
    if (remarks.length > REMARKS_MAX) {
        return { error: { status: 400, message: `Remarks must be ${REMARKS_MAX} characters or fewer.` } };
    }
    if (remarksRequired && !remarks) {
        return { error: { status: 400, message: "Remarks are required to reassign a grievance." } };
    }

    // Both lookups carry the manager's departmentId, so another department's records answer 404, as if absent.
    const [grievance, officer] = await Promise.all([
        findDepartmentGrievance(grievanceId, departmentId),
        findDepartmentOfficer(officerId, departmentId),
    ]);
    if (!grievance) return { error: { status: 404, message: "Grievance not found in your department." } };
    if (!officer) return { error: { status: 404, message: "Officer not found in your department." } };
    if (!ASSIGNABLE_TO_OFFICER_STATUSES.includes(grievance.status)) {
        return {
            error: {
                status: 400,
                message: `A grievance that is ${String(grievance.status).replace(/_/g, " ")} can no longer be assigned to an officer.`,
            },
        };
    }
    if (officer.status !== "active") {
        return { error: { status: 400, message: "This officer is inactive and cannot receive new assignments." } };
    }
    return { grievance, officer, remarks };
};

// POST /api/manager/assignments   { grievanceId, officerId, remarks? }
// Gives an open grievance of this department its FIRST officer. The grievance's status does not change.
const assignGrievance = async (req, res, next) => {
    try {
        const departmentId = departmentOf(req, res);
        if (!departmentId) return undefined;
        const targets = await loadAssignmentTargets(req, departmentId, { remarksRequired: false });
        if (targets.error) return res.status(targets.error.status).json({ message: targets.error.message });
        const { grievance, officer, remarks } = targets;

        const existing = await OfficerAssignment.findOne({ grievanceId: grievance._id, isCurrent: true });
        if (existing) {
            if (idOf(existing.departmentId) === departmentId) {
                return res.status(409).json({
                    message: "This grievance already has an officer. Use Reassign Work to change it.",
                    code: "ALREADY_ASSIGNED",
                });
            }
            // Left over from before an admin moved the grievance into this department: close it, keep it as history.
            await endCurrentAssignments(grievance._id, req.user._id, "department_changed");
        }

        let assignment;
        try {
            assignment = await OfficerAssignment.create({
                grievanceId: grievance._id,
                officerId: officer._id,
                departmentId,
                assignedBy: req.user._id,
                type: "assigned",
                remarks: remarks || undefined,
            });
        } catch (createError) {
            if (createError.code === 11000) {
                return res.status(409).json({
                    message: "This grievance was just assigned by someone else. Refresh and check the current officer.",
                    code: "ALREADY_ASSIGNED",
                });
            }
            throw createError;
        }
        await recordAudit(req, {
            event: "officer_assigned",
            targetType: "Grievance",
            targetId: grievance._id,
            details: `${grievance.referenceNumber}: assigned to officer ${officer.officerId}`,
        });
        const saved = await populateAssignment(OfficerAssignment.findById(assignment._id));
        return res.status(201).json({
            message: `${grievance.referenceNumber} was assigned to ${officer.name} (${officer.officerId}).`,
            assignment: publicAssignment(saved),
        });
    } catch (error) {
        return next(error);
    }
};

// POST /api/manager/assignments/reassign   { grievanceId, officerId, remarks }   (remarks mandatory)
// Replaces the grievance's current officer. The old record is closed and kept; a new record points back at it.
const reassignGrievance = async (req, res, next) => {
    try {
        const departmentId = departmentOf(req, res);
        if (!departmentId) return undefined;
        const targets = await loadAssignmentTargets(req, departmentId, { remarksRequired: true });
        if (targets.error) return res.status(targets.error.status).json({ message: targets.error.message });
        const { grievance, officer, remarks } = targets;

        const current = await OfficerAssignment.findOne({ grievanceId: grievance._id, isCurrent: true });
        if (!current || idOf(current.departmentId) !== departmentId) {
            return res.status(409).json({
                message: "This grievance has no officer yet. Use Assign Grievance to Officer first.",
                code: "NOT_ASSIGNED",
            });
        }
        if (idOf(current.officerId) === idOf(officer)) {
            return res.status(400).json({ message: "Select a different officer. This grievance is already with that officer." });
        }

        // Close the current record only if nobody changed it in the meantime.
        const endedAt = new Date();
        const closed = await OfficerAssignment.findOneAndUpdate(
            { _id: current._id, isCurrent: true },
            { $set: { isCurrent: false, endedAt, endedBy: req.user._id, endReason: "reassigned" } }
        );
        if (!closed) {
            return res.status(409).json({
                message: "This grievance was just changed by someone else. Refresh and try again.",
                code: "CHANGED",
            });
        }

        let assignment;
        try {
            assignment = await OfficerAssignment.create({
                grievanceId: grievance._id,
                officerId: officer._id,
                departmentId,
                assignedBy: req.user._id,
                type: "reassigned",
                remarks,
                previousAssignmentId: current._id,
                previousOfficerId: current.officerId,
                assignedAt: endedAt,
            });
        } catch (createError) {
            // Put the old assignment back, so the grievance is never left without its officer.
            await OfficerAssignment.updateOne(
                { _id: current._id },
                { $set: { isCurrent: true }, $unset: { endedAt: 1, endedBy: 1, endReason: 1 } }
            ).catch((restoreError) => console.error(`[officer-assignment] could not restore ${current._id}: ${restoreError.message}`));
            if (createError.code === 11000) {
                return res.status(409).json({ message: "This grievance was just changed by someone else. Refresh and try again.", code: "CHANGED" });
            }
            throw createError;
        }

        const previous = await Officer.findById(current.officerId).select("officerId");
        await recordAudit(req, {
            event: "officer_reassigned",
            targetType: "Grievance",
            targetId: grievance._id,
            details: `${grievance.referenceNumber}: reassigned from officer ${previous?.officerId || "unknown"} to ${officer.officerId}`,
        });
        const saved = await populateAssignment(OfficerAssignment.findById(assignment._id));
        return res.json({
            message: `${grievance.referenceNumber} was reassigned to ${officer.name} (${officer.officerId}).`,
            assignment: publicAssignment(saved),
        });
    } catch (error) {
        return next(error);
    }
};

module.exports = {
    listOfficers,
    listAssignableOfficers,
    getWorkloadSummary,
    getOfficer,
    listEligibleGrievances,
    listAssignedGrievances,
    listAssignmentHistory,
    assignGrievance,
    reassignGrievance,
};
