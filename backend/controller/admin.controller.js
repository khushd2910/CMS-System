const bcrypt = require("../utils/bcrypt");
const { User, Department, Grievance, StatusHistory } = require("../models");
const { getPagination, paginationMeta } = require("../utils/pagination");
const { recordAudit } = require("../utils/audit");
const { passwordPolicyError } = require("../utils/password");

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CONTACT_NUMBER_PATTERN = /^\+?[0-9][0-9\s().-]{6,19}$/;
const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;
const configuredOverdueDays = Number.parseInt(process.env.OVERDUE_DAYS, 10);
const OVERDUE_DAYS = Number.isInteger(configuredOverdueDays) && configuredOverdueDays >= 1
    ? configuredOverdueDays
    : 7;
const OPEN_STATUSES = ["submitted", "under_review", "assigned", "in_progress"];
const safeSearch = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const publicUser = (user) => ({
    id: user._id,
    role: user.role,
    name: user.name,
    email: user.email,
    contactNumber: user.contactNumber,
    isActive: user.isActive !== false,
    departmentId: user.departmentId,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
});

const listUsers = async (req, res, next) => {
    try {
        const filter = {};
        if (req.query.role) {
            if (!["citizen", "manager", "admin"].includes(req.query.role)) {
                return res.status(400).json({ message: "Invalid user role." });
            }
            filter.role = req.query.role;
        }
        if (req.query.search) {
            const escapedSearch = safeSearch(req.query.search);
            filter.$or = [
                { name: { $regex: escapedSearch, $options: "i" } },
                { email: { $regex: escapedSearch, $options: "i" } },
            ];
        }
        const pagination = getPagination(req.query);
        const total = await User.countDocuments(filter);
        const users = await User.find(filter)
            .select("-password")
            .populate("departmentId", "name isActive")
            .sort({ createdAt: -1 })
            .skip(pagination.skip)
            .limit(pagination.limit);
        return res.json({ users, pagination: paginationMeta(pagination, total) });
    } catch (error) {
        return next(error);
    }
};

const getDepartmentSummary = async () => {
    const departments = await Department.find({}).sort({ name: 1 }).lean();
    if (!departments.length) return [];
    const ids = departments.map((department) => department._id);
    const [managerRows, grievanceRows] = await Promise.all([
        User.aggregate([
            { $match: { role: "manager", departmentId: { $in: ids } } },
            { $group: { _id: "$departmentId", count: { $sum: 1 } } },
        ]),
        Grievance.aggregate([
            { $match: { departmentId: { $in: ids } } },
            { $group: { _id: "$departmentId", count: { $sum: 1 } } },
        ]),
    ]);
    const managerCounts = new Map(managerRows.map((row) => [String(row._id), row.count]));
    const grievanceCounts = new Map(grievanceRows.map((row) => [String(row._id), row.count]));
    return departments.map((department) => ({
        ...department,
        managerCount: managerCounts.get(String(department._id)) || 0,
        grievanceCount: grievanceCounts.get(String(department._id)) || 0,
    }));
};

const getDashboard = async (req, res, next) => {
    try {
        const overdueBefore = new Date(Date.now() - OVERDUE_DAYS * 24 * 60 * 60 * 1000);
        const [
            grievanceStatusSummary,
            citizens,
            departments,
            managers,
            departmentSummary,
            recentActivity,
            escalationAlerts,
            overdueCases,
        ] = await Promise.all([
            Grievance.aggregate([
                {
                    $facet: {
                        total: [{ $count: "count" }],
                        pending: [{ $match: { status: { $in: ["submitted", "assigned"] } } }, { $count: "count" }],
                        inReview: [{ $match: { status: "under_review" } }, { $count: "count" }],
                        inProgress: [{ $match: { status: "in_progress" } }, { $count: "count" }],
                        resolved: [{ $match: { status: { $in: ["resolved", "closed"] } } }, { $count: "count" }],
                        overdue: [{ $match: { status: { $in: OPEN_STATUSES }, createdAt: { $lt: overdueBefore } } }, { $count: "count" }],
                        urgent: [{ $match: { status: { $in: OPEN_STATUSES }, priority: "urgent" } }, { $count: "count" }],
                    },
                },
            ]),
            User.countDocuments({ role: "citizen" }),
            Department.countDocuments(),
            User.countDocuments({ role: "manager" }),
            getDepartmentSummary(),
            StatusHistory.find({})
                .populate("grievanceId", "referenceNumber title")
                .populate("changedBy", "name role")
                .sort({ createdAt: -1 })
                .limit(6)
                .lean(),
            Grievance.find({ status: { $in: OPEN_STATUSES }, priority: "urgent" })
                .select("referenceNumber title status createdAt")
                .populate("departmentId", "name")
                .sort({ createdAt: 1 })
                .limit(5)
                .lean(),
            // The oldest open grievances past the overdue threshold (the count above had no list behind it).
            Grievance.find({ status: { $in: OPEN_STATUSES }, createdAt: { $lt: overdueBefore } })
                .select("referenceNumber title status priority createdAt")
                .populate("departmentId", "name")
                .sort({ createdAt: 1 })
                .limit(5)
                .lean(),
        ]);

        const summary = grievanceStatusSummary[0] || {};
        const firstCount = (rows) => rows?.[0]?.count || 0;
        const totalGrievances = firstCount(summary.total);
        const pendingGrievances = firstCount(summary.pending);
        const inReviewGrievances = firstCount(summary.inReview);
        const inProgressGrievances = firstCount(summary.inProgress);
        const resolvedGrievances = firstCount(summary.resolved);
        const overdueGrievances = firstCount(summary.overdue);
        const escalationAlertCount = firstCount(summary.urgent);

        return res.json({
            stats: {
                totalGrievances,
                pendingGrievances,
                inReviewGrievances,
                inProgressGrievances,
                resolvedGrievances,
                overdueGrievances,
                citizens,
                departments,
                managers,
                escalationAlerts: escalationAlertCount,
            },
            overdueThresholdDays: OVERDUE_DAYS,
            departmentSummary,
            recentActivity,
            escalationAlerts,
            overdueCases,
        });
    } catch (error) {
        return next(error);
    }
};

// Adds manager and grievance figures to a page of departments using two aggregations (no per-department queries).
// - grievanceCount: grievances whose assigned departmentId is this department (requestedDepartmentId is NOT counted).
// - managers / head: manager accounts linked to the department through User.departmentId (the existing relationship).
const attachDepartmentFigures = async (departments) => {
    if (!departments.length) return [];
    const ids = departments.map((department) => department._id);
    const [grievanceRows, managerRows] = await Promise.all([
        Grievance.aggregate([
            { $match: { departmentId: { $in: ids } } },
            { $group: { _id: "$departmentId", count: { $sum: 1 } } },
        ]),
        User.aggregate([
            { $match: { role: "manager", departmentId: { $in: ids } } },
            { $sort: { name: 1 } },
            {
                $group: {
                    _id: "$departmentId",
                    managers: { $push: { id: "$_id", name: "$name", email: "$email", isActive: { $ne: ["$isActive", false] } } },
                },
            },
        ]),
    ]);
    const grievanceCounts = new Map(grievanceRows.map((row) => [String(row._id), row.count]));
    const managersByDepartment = new Map(managerRows.map((row) => [String(row._id), row.managers]));
    return departments.map((department) => {
        const managers = managersByDepartment.get(String(department._id)) || [];
        const activeManagers = managers.filter((manager) => manager.isActive);
        return {
            ...department,
            id: String(department._id),
            managerCount: managers.length,
            managers,
            // The department head is shown from the manager accounts already linked to the department.
            // The system has no separate "head" field; see the report for the approval question.
            head: activeManagers.length ? activeManagers.map((manager) => manager.name).join(", ") : "",
            grievanceCount: grievanceCounts.get(String(department._id)) || 0,
        };
    });
};

const listAdminDepartments = async (req, res, next) => {
    try {
        const filter = {};
        if (typeof req.query.search === "string" && req.query.search.trim()) {
            const expression = new RegExp(safeSearch(req.query.search.trim()), "i");
            filter.$or = [{ name: expression }, { code: expression }, { contactEmail: expression }];
        }
        if (req.query.active === "true") filter.isActive = { $ne: false };
        if (req.query.active === "false") filter.isActive = false;

        const pagination = getPagination(req.query);
        const [total, departments, totalDepartments, activeDepartments] = await Promise.all([
            Department.countDocuments(filter),
            Department.find(filter)
                .sort({ code: 1, name: 1 })
                .skip(pagination.skip)
                .limit(pagination.limit)
                .lean(),
            // Summary: every department record, active and inactive, whatever the search or page.
            Department.countDocuments({}),
            Department.countDocuments({ isActive: { $ne: false } }),
        ]);
        return res.json({
            departments: await attachDepartmentFigures(departments),
            summary: {
                totalDepartments,
                activeDepartments,
                inactiveDepartments: totalDepartments - activeDepartments,
            },
            pagination: paginationMeta(pagination, total),
        });
    } catch (error) {
        return next(error);
    }
};

const getAdminDepartment = async (req, res, next) => {
    try {
        if (!OBJECT_ID_PATTERN.test(req.params.id)) return res.status(404).json({ message: "Department not found." });
        const department = await Department.findById(req.params.id).lean();
        if (!department) return res.status(404).json({ message: "Department not found." });
        const [withFigures] = await attachDepartmentFigures([department]);
        return res.json({ department: withFigures });
    } catch (error) {
        return next(error);
    }
};

const listManagers = async (req, res, next) => {
    try {
        const filter = { role: "manager" };
        if (typeof req.query.search === "string" && req.query.search.trim()) {
            const expression = new RegExp(safeSearch(req.query.search.trim()), "i");
            filter.$or = [{ name: expression }, { email: expression }];
        }
        if (typeof req.query.departmentId === "string" && req.query.departmentId) {
            if (!OBJECT_ID_PATTERN.test(req.query.departmentId)) {
                return res.status(400).json({ message: "Invalid department ID." });
            }
            filter.departmentId = req.query.departmentId;
        }
        if (req.query.active === "true") filter.isActive = { $ne: false };
        if (req.query.active === "false") filter.isActive = false;

        const pagination = getPagination(req.query);
        const [total, managers] = await Promise.all([
            User.countDocuments(filter),
            User.find(filter)
                .select("-password")
                .populate("departmentId", "name code isActive")
                .sort({ createdAt: -1 })
                .skip(pagination.skip)
                .limit(pagination.limit),
        ]);
        return res.json({
            managers: managers.map(publicUser),
            pagination: paginationMeta(pagination, total),
        });
    } catch (error) {
        return next(error);
    }
};

const createUser = async (req, res, next) => {
    try {
        const { name, email, password, role, departmentId, contactNumber, isActive } = req.body || {};
        const normalizedName = typeof name === "string" ? name.trim() : "";
        const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
        if (!normalizedName || !normalizedEmail || typeof password !== "string") {
            return res.status(400).json({ message: "name, email, and password are required." });
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
            return res.status(400).json({ message: "A valid email address is required." });
        }
        const passwordError = passwordPolicyError(password);
        if (passwordError) {
            return res.status(400).json({ message: passwordError });
        }
        if (!["admin", "manager"].includes(role)) {
            return res.status(400).json({ message: "Admin-created users must have the admin or manager role." });
        }
        if (role === "manager" && (!departmentId || !(await Department.exists({ _id: departmentId, isActive: true })))) {
            return res.status(400).json({ message: "An active department is required for a manager." });
        }
        if (contactNumber && !CONTACT_NUMBER_PATTERN.test(contactNumber.trim())) {
            return res.status(400).json({ message: "Enter a valid work contact number." });
        }
        if (isActive !== undefined && typeof isActive !== "boolean") {
            return res.status(400).json({ message: "Account status must be active or inactive." });
        }

        const user = await User.create({
            name: normalizedName,
            email: normalizedEmail,
            password: await bcrypt.hash(password, 12),
            role,
            contactNumber: typeof contactNumber === "string" && contactNumber.trim() ? contactNumber.trim() : undefined,
            isActive: isActive !== false,
            departmentId: role === "manager" ? departmentId : undefined,
        });
        await recordAudit(req, {
            event: "user_created",
            targetType: "User",
            targetId: user._id,
            details: `Created ${role} account ${user.email}`,
        });
        return res.status(201).json({ user: publicUser(user) });
    } catch (error) {
        return next(error);
    }
};

const updateUser = async (req, res, next) => {
    try {
        const user = await User.findById(req.params.id);
        if (!user) {
            return res.status(404).json({ message: "User not found." });
        }
        if (String(user._id) === String(req.user._id)) {
            if (req.body?.role !== undefined || req.body?.isActive !== undefined) {
                return res.status(400).json({ message: "You cannot change your own role or account status." });
            }
        }
        const updates = req.body || {};
        let invalidateSessions = false;
        let accountStatusChange = null; // "activated" | "deactivated" when isActive really changes
        if (updates.email !== undefined) {
            if (typeof updates.email !== "string" || !EMAIL_PATTERN.test(updates.email.trim())) {
                return res.status(400).json({ message: "Enter a valid account email address." });
            }
            const normalizedEmail = updates.email.trim().toLowerCase();
            if (await User.exists({ email: normalizedEmail, _id: { $ne: user._id } })) {
                return res.status(409).json({ message: "An account with this email already exists.", code: "EMAIL_EXISTS" });
            }
            user.email = normalizedEmail;
        }
        if (updates.password !== undefined) {
            if (typeof updates.password !== "string") {
                return res.status(400).json({ message: "Password must be text." });
            }
            const passwordError = passwordPolicyError(updates.password);
            if (passwordError) return res.status(400).json({ message: passwordError });
            user.password = await bcrypt.hash(updates.password, 12);
            invalidateSessions = true;
        }
        if (updates.role !== undefined) {
            if (!["citizen", "manager", "admin"].includes(updates.role)) {
                return res.status(400).json({ message: "Invalid user role." });
            }
            if (user.role !== updates.role) invalidateSessions = true;
            user.role = updates.role;
        }
        if (updates.name !== undefined) user.name = updates.name;
        if (updates.contactNumber !== undefined) {
            if (typeof updates.contactNumber !== "string" && updates.contactNumber !== null) {
                return res.status(400).json({ message: "Work contact number must be text." });
            }
            const contactNumber = typeof updates.contactNumber === "string" ? updates.contactNumber.trim() : "";
            if (contactNumber && !CONTACT_NUMBER_PATTERN.test(contactNumber)) {
                return res.status(400).json({ message: "Enter a valid work contact number." });
            }
            user.contactNumber = contactNumber || undefined;
        }
        if (updates.isActive !== undefined) {
            if (typeof updates.isActive !== "boolean") {
                return res.status(400).json({ message: "Account status must be active or inactive." });
            }
            if ((user.isActive !== false) !== updates.isActive) {
                invalidateSessions = true;
                accountStatusChange = updates.isActive ? "activated" : "deactivated";
            }
            user.isActive = updates.isActive;
        }
        if (updates.departmentId !== undefined) {
            if (updates.departmentId && !(await Department.exists({ _id: updates.departmentId, isActive: true }))) {
                return res.status(400).json({ message: "Department is not active or does not exist." });
            }
            user.departmentId = updates.departmentId || undefined;
        }
        if (user.role === "manager" && !user.departmentId) {
            return res.status(400).json({ message: "A manager must be assigned to an active department." });
        }
        if (user.role !== "manager") user.departmentId = undefined;
        if (invalidateSessions) user.tokenVersion = (user.tokenVersion || 0) + 1;
        await user.save();
        // Field NAMES only: values (and passwords) never go into the log.
        const changed = ["role", "name", "email", "password", "contactNumber", "isActive", "departmentId"].filter((field) => updates[field] !== undefined);
        await recordAudit(req, {
            event: "user_updated",
            targetType: "User",
            targetId: user._id,
            details: `Updated ${user.email}: ${changed.join(", ") || "no fields"}`,
        });
        if (accountStatusChange) {
            await recordAudit(req, {
                event: "user_status_changed",
                targetType: "User",
                targetId: user._id,
                details: `Account ${accountStatusChange}: ${user.email} (${user.role})`,
            });
        }
        return res.json({ user: publicUser(user) });
    } catch (error) {
        return next(error);
    }
};

const createManager = async (req, res, next) => {
    try {
        const { name, email, password, departmentId, contactNumber, isActive } = req.body || {};
        const normalizedName = typeof name === "string" ? name.trim() : "";
        const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
        if (normalizedName.length < 2 || !EMAIL_PATTERN.test(normalizedEmail) || typeof password !== "string") {
            return res.status(400).json({ message: "A valid name, email, and password are required." });
        }
        const passwordError = passwordPolicyError(password);
        if (passwordError) return res.status(400).json({ message: passwordError });
        if (!OBJECT_ID_PATTERN.test(String(departmentId || "")) ||
            !(await Department.exists({ _id: departmentId, isActive: true }))) {
            return res.status(400).json({ message: "Select an active department." });
        }
        if (contactNumber && (typeof contactNumber !== "string" || !CONTACT_NUMBER_PATTERN.test(contactNumber.trim()))) {
            return res.status(400).json({ message: "Enter a valid work contact number." });
        }
        if (isActive !== undefined && typeof isActive !== "boolean") {
            return res.status(400).json({ message: "Account status must be active or inactive." });
        }
        if (await User.exists({ email: normalizedEmail })) {
            return res.status(409).json({ message: "An account with this email already exists.", code: "EMAIL_EXISTS" });
        }

        const manager = await User.create({
            name: normalizedName,
            email: normalizedEmail,
            password: await bcrypt.hash(password, 12),
            role: "manager",
            departmentId,
            contactNumber: contactNumber?.trim() || undefined,
            isActive: isActive !== false,
        });
        await recordAudit(req, {
            event: "user_created",
            targetType: "User",
            targetId: manager._id,
            details: `Created manager account ${manager.email}`,
        });
        await manager.populate("departmentId", "name code isActive");
        return res.status(201).json({ manager: publicUser(manager) });
    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({ message: "An account with this email already exists.", code: "EMAIL_EXISTS" });
        }
        return next(error);
    }
};

const updateManager = async (req, res, next) => {
    try {
        const manager = await User.findOne({ _id: req.params.id, role: "manager" });
        if (!manager) return res.status(404).json({ message: "Department manager not found." });
        const updates = req.body || {};
        let invalidateSessions = false;
        let accountStatusChange = null; // "activated" | "deactivated" when isActive really changes
        const allowed = ["name", "email", "contactNumber", "departmentId", "isActive", "password"];
        if (!allowed.some((field) => updates[field] !== undefined)) {
            return res.status(400).json({ message: "Provide at least one manager field to update." });
        }

        if (updates.name !== undefined) {
            if (typeof updates.name !== "string" || updates.name.trim().length < 2) {
                return res.status(400).json({ message: "Manager name must be at least 2 characters." });
            }
            manager.name = updates.name.trim();
        }
        if (updates.email !== undefined) {
            if (typeof updates.email !== "string" || !EMAIL_PATTERN.test(updates.email.trim())) {
                return res.status(400).json({ message: "Enter a valid manager email address." });
            }
            const normalizedEmail = updates.email.trim().toLowerCase();
            if (await User.exists({ email: normalizedEmail, _id: { $ne: manager._id } })) {
                return res.status(409).json({ message: "An account with this email already exists.", code: "EMAIL_EXISTS" });
            }
            manager.email = normalizedEmail;
        }
        if (updates.contactNumber !== undefined) {
            if (typeof updates.contactNumber !== "string" && updates.contactNumber !== null) {
                return res.status(400).json({ message: "Work contact number must be text." });
            }
            const contactNumber = typeof updates.contactNumber === "string" ? updates.contactNumber.trim() : "";
            if (contactNumber && !CONTACT_NUMBER_PATTERN.test(contactNumber)) {
                return res.status(400).json({ message: "Enter a valid work contact number." });
            }
            manager.contactNumber = contactNumber || undefined;
        }
        if (updates.departmentId !== undefined) {
            const requestedDepartmentId = String(updates.departmentId);
            // Only a CHANGE of department must point to an active one. Keeping the manager in the
            // department they already have is always allowed, even if that department was deactivated
            // later, so the admin can still fix a name, phone number or password.
            const isUnchanged = String(manager.departmentId || "") === requestedDepartmentId;
            if (!isUnchanged) {
                if (
                    !OBJECT_ID_PATTERN.test(requestedDepartmentId) ||
                    !(await Department.exists({ _id: requestedDepartmentId, isActive: true }))
                ) {
                    return res.status(400).json({ message: "Select an active department." });
                }
                manager.departmentId = requestedDepartmentId;
            }
        }
        if (updates.isActive !== undefined) {
            if (typeof updates.isActive !== "boolean") {
                return res.status(400).json({ message: "Account status must be active or inactive." });
            }
            if ((manager.isActive !== false) !== updates.isActive) {
                invalidateSessions = true;
                accountStatusChange = updates.isActive ? "activated" : "deactivated";
            }
            manager.isActive = updates.isActive;
        }
        if (updates.password !== undefined) {
            if (typeof updates.password !== "string") {
                return res.status(400).json({ message: "Password must be text." });
            }
            const passwordError = passwordPolicyError(updates.password);
            if (passwordError) return res.status(400).json({ message: passwordError });
            manager.password = await bcrypt.hash(updates.password, 12);
            invalidateSessions = true;
        }

        if (invalidateSessions) manager.tokenVersion = (manager.tokenVersion || 0) + 1;
        await manager.save();
        await manager.populate("departmentId", "name code isActive");
        const changed = allowed.filter((field) => updates[field] !== undefined);
        await recordAudit(req, {
            event: "user_updated",
            targetType: "User",
            targetId: manager._id,
            details: `Updated manager ${manager.email}: ${changed.join(", ")}`,
        });
        if (accountStatusChange) {
            await recordAudit(req, {
                event: "user_status_changed",
                targetType: "User",
                targetId: manager._id,
                details: `Account ${accountStatusChange}: ${manager.email} (manager)`,
            });
        }
        return res.json({ manager: publicUser(manager) });
    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({ message: "An account with this email already exists.", code: "EMAIL_EXISTS" });
        }
        return next(error);
    }
};

const bulkUpdateManagerStatus = async (req, res, next) => {
    try {
        const ids = Array.isArray(req.body?.ids) ? req.body.ids : [];
        const isActive = req.body?.isActive;
        if (!ids.length) return res.status(400).json({ message: "Select at least one manager." });
        if (typeof isActive !== "boolean") return res.status(400).json({ message: "Account status must be active or inactive." });
        if (ids.length > 100 || ids.some((id) => !OBJECT_ID_PATTERN.test(String(id)))) {
            return res.status(400).json({ message: "Invalid manager selection." });
        }
        const managers = await User.find({ _id: { $in: ids }, role: "manager" });
        for (const manager of managers) {
            const changed = (manager.isActive !== false) !== isActive;
            if (!changed) continue;
            manager.isActive = isActive;
            manager.tokenVersion = (manager.tokenVersion || 0) + 1;
            await manager.save();
        }
        await recordAudit(req, {
            event: "user_status_changed",
            targetType: "User",
            details: `Bulk ${isActive ? "activated" : "deactivated"} ${managers.length} manager account(s)`,
        });
        return res.json({ updated: managers.length });
    } catch (error) {
        return next(error);
    }
};

const bulkUpdateUserStatus = async (req, res, next) => {
    try {
        const ids = Array.isArray(req.body?.ids) ? req.body.ids : [];
        const isActive = req.body?.isActive;
        if (!ids.length) return res.status(400).json({ message: "Select at least one account." });
        if (typeof isActive !== "boolean") return res.status(400).json({ message: "Account status must be active or inactive." });
        if (ids.length > 100 || ids.some((id) => !OBJECT_ID_PATTERN.test(String(id)))) {
            return res.status(400).json({ message: "Invalid account selection." });
        }
        // An administrator cannot deactivate or reactivate their own account through a bulk operation.
        const accounts = await User.find({ _id: { $in: ids, $ne: req.user._id } });
        for (const account of accounts) {
            if ((account.isActive !== false) === isActive) continue;
            account.isActive = isActive;
            account.tokenVersion = (account.tokenVersion || 0) + 1;
            await account.save();
        }
        await recordAudit(req, {
            event: "user_status_changed",
            targetType: "User",
            details: `Bulk ${isActive ? "activated" : "deactivated"} ${accounts.length} account(s)`,
        });
        return res.json({ updated: accounts.length });
    } catch (error) {
        return next(error);
    }
};

module.exports = {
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
};
