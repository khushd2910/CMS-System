// Officer Management (Admin only). Officers are administrative staff records, NOT login accounts:
// no password, no token, no role. Nothing here touches users, managers or grievance assignment.
const { Officer, Department, Counter } = require("../models");
const { getPagination, paginationMeta } = require("../utils/pagination");
const { recordAudit } = require("../utils/audit");

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CONTACT_NUMBER_PATTERN = /^\+?[0-9][0-9\s().-]{6,19}$/;
const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;
const STATUSES = ["active", "inactive"];
const LIMITS = { nameMin: 2, nameMax: 100, designationMin: 2, designationMax: 100, emailMax: 254, searchMax: 100 };
const safeSearch = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const formatOfficerId = (seq) => `OFF-${String(seq).padStart(3, "0")}`;

// Atomically takes the next number (1, 2, 3 ...). Numbers are never reused, even after an error.
const nextOfficerId = async () => {
    const counter = await Counter.findOneAndUpdate(
        { _id: "officer" },
        { $inc: { seq: 1 } },
        { upsert: true, returnDocument: "after" }
    );
    return formatOfficerId(counter.seq);
};

const publicOfficer = (officer) => ({
    id: officer._id,
    officerId: officer.officerId,
    name: officer.name,
    email: officer.email,
    contactNumber: officer.contactNumber || "",
    departmentId: officer.departmentId,
    designation: officer.designation,
    status: officer.status,
    createdAt: officer.createdAt,
    updatedAt: officer.updatedAt,
});

const populateDepartment = (query) => query.populate("departmentId", "name code isActive");

// Totals for the three summary cards. Always the whole directory, not the filtered list.
const buildSummary = async () => {
    const [active, inactive] = await Promise.all([
        Officer.countDocuments({ status: "active" }),
        Officer.countDocuments({ status: "inactive" }),
    ]);
    return { total: active + inactive, active, inactive };
};

// Checks the fields of a create / update body. Returns { error } or { values } (only the fields that were sent).
// partial = true for PATCH: missing fields are left alone, but any field that IS sent is fully validated.
const validateBody = (body, { partial }) => {
    const values = {};
    const has = (field) => body[field] !== undefined;

    if (!partial || has("name")) {
        const name = typeof body.name === "string" ? body.name.trim() : "";
        if (name.length < LIMITS.nameMin || name.length > LIMITS.nameMax) {
            return { error: `Full name must be ${LIMITS.nameMin}-${LIMITS.nameMax} characters.` };
        }
        values.name = name;
    }
    if (!partial || has("email")) {
        const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
        if (!email || email.length > LIMITS.emailMax || !EMAIL_PATTERN.test(email)) {
            return { error: "Enter a valid email address." };
        }
        values.email = email;
    }
    if (has("contactNumber")) {
        if (body.contactNumber !== null && typeof body.contactNumber !== "string") {
            return { error: "Contact number must be text." };
        }
        const contact = (body.contactNumber || "").trim();
        if (contact && !CONTACT_NUMBER_PATTERN.test(contact)) {
            return { error: "Enter a valid contact number." };
        }
        values.contactNumber = contact;
    }
    if (!partial || has("designation")) {
        const designation = typeof body.designation === "string" ? body.designation.trim() : "";
        if (designation.length < LIMITS.designationMin || designation.length > LIMITS.designationMax) {
            return { error: `Designation must be ${LIMITS.designationMin}-${LIMITS.designationMax} characters.` };
        }
        values.designation = designation;
    }
    if (!partial || has("departmentId")) {
        if (!OBJECT_ID_PATTERN.test(String(body.departmentId || ""))) {
            return { error: "Select a department." };
        }
        values.departmentId = String(body.departmentId);
    }
    if (has("status")) {
        if (!STATUSES.includes(body.status)) {
            return { error: "Status must be active or inactive." };
        }
        values.status = body.status;
    }
    return { values };
};

const findOfficerById = async (id) => {
    if (!OBJECT_ID_PATTERN.test(String(id))) return null;
    return Officer.findById(id);
};

const duplicateEmailResponse = (res) =>
    res.status(409).json({ message: "An officer with this email already exists.", code: "EMAIL_EXISTS" });

// GET /api/admin/officers?search=&departmentId=&status=&page=&limit=
const listOfficers = async (req, res, next) => {
    try {
        const filter = {};
        const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
        if (search.length > LIMITS.searchMax) {
            return res.status(400).json({ message: `Search text must be ${LIMITS.searchMax} characters or fewer.` });
        }
        if (search) {
            const pattern = { $regex: safeSearch(search), $options: "i" };
            filter.$or = [{ officerId: pattern }, { name: pattern }, { email: pattern }];
        }
        if (req.query.departmentId) {
            if (!OBJECT_ID_PATTERN.test(String(req.query.departmentId))) {
                return res.status(400).json({ message: "Invalid department filter." });
            }
            filter.departmentId = req.query.departmentId;
        }
        if (req.query.status) {
            if (!STATUSES.includes(req.query.status)) {
                return res.status(400).json({ message: "Status filter must be active or inactive." });
            }
            filter.status = req.query.status;
        }

        const pagination = getPagination(req.query);
        const [total, officers, summary] = await Promise.all([
            Officer.countDocuments(filter),
            populateDepartment(Officer.find(filter))
                .sort({ officerId: 1 })
                .collation({ locale: "en", numericOrdering: true })
                .skip(pagination.skip)
                .limit(pagination.limit),
            buildSummary(),
        ]);
        return res.json({
            officers: officers.map(publicOfficer),
            summary,
            pagination: paginationMeta(pagination, total),
        });
    } catch (error) {
        return next(error);
    }
};

// GET /api/admin/officers/summary
const getOfficerSummary = async (req, res, next) => {
    try {
        return res.json({ summary: await buildSummary() });
    } catch (error) {
        return next(error);
    }
};

// GET /api/admin/officers/:id
const getOfficer = async (req, res, next) => {
    try {
        const officer = await findOfficerById(req.params.id);
        if (!officer) return res.status(404).json({ message: "Officer not found." });
        await officer.populate("departmentId", "name code isActive");
        return res.json({ officer: publicOfficer(officer) });
    } catch (error) {
        return next(error);
    }
};

// POST /api/admin/officers
const createOfficer = async (req, res, next) => {
    try {
        const { error, values } = validateBody(req.body || {}, { partial: false });
        if (error) return res.status(400).json({ message: error });
        if (!(await Department.exists({ _id: values.departmentId, isActive: true }))) {
            return res.status(400).json({ message: "Select an active department." });
        }
        if (await Officer.exists({ email: values.email })) return duplicateEmailResponse(res);

        // The unique index on officerId is the final guard; one retry covers the (very unlikely) clash.
        let officer;
        for (let attempt = 0; attempt < 2 && !officer; attempt += 1) {
            try {
                officer = await Officer.create({
                    ...values,
                    contactNumber: values.contactNumber || undefined,
                    status: values.status || "active",
                    officerId: await nextOfficerId(),
                });
            } catch (createError) {
                const duplicateId = createError.code === 11000 && createError.keyPattern?.officerId;
                if (!duplicateId || attempt === 1) throw createError;
            }
        }
        await recordAudit(req, {
            event: "officer_created",
            targetType: "Officer",
            targetId: officer._id,
            details: `Created officer record ${officer.officerId} (${officer.email})`,
        });
        await officer.populate("departmentId", "name code isActive");
        return res.status(201).json({ officer: publicOfficer(officer) });
    } catch (error) {
        if (error.code === 11000) return duplicateEmailResponse(res);
        return next(error);
    }
};

// PATCH /api/admin/officers/:id  (officerId can never be changed)
const updateOfficer = async (req, res, next) => {
    try {
        const officer = await findOfficerById(req.params.id);
        if (!officer) return res.status(404).json({ message: "Officer not found." });
        const body = req.body || {};
        const editable = ["name", "email", "contactNumber", "departmentId", "designation", "status"];
        if (!editable.some((field) => body[field] !== undefined)) {
            return res.status(400).json({ message: "Provide at least one officer field to update." });
        }
        const { error, values } = validateBody(body, { partial: true });
        if (error) return res.status(400).json({ message: error });

        // A department is only checked when it is really being changed, so an officer whose department
        // was deactivated later can still have other details edited (same rule as Department Managers).
        if (values.departmentId && String(officer.departmentId) !== values.departmentId &&
            !(await Department.exists({ _id: values.departmentId, isActive: true }))) {
            return res.status(400).json({ message: "Select an active department." });
        }
        if (values.email && values.email !== officer.email &&
            (await Officer.exists({ email: values.email, _id: { $ne: officer._id } }))) {
            return duplicateEmailResponse(res);
        }

        const previousStatus = officer.status;
        const changed = Object.keys(values).filter((field) => {
            if (field === "contactNumber") return (values.contactNumber || "") !== (officer.contactNumber || "");
            return String(officer[field]) !== String(values[field]);
        });
        Object.assign(officer, values, { contactNumber: values.contactNumber === undefined ? officer.contactNumber : values.contactNumber || undefined });
        await officer.save();

        // Field NAMES only; values never go into the log.
        await recordAudit(req, {
            event: "officer_updated",
            targetType: "Officer",
            targetId: officer._id,
            details: `Updated officer ${officer.officerId}: ${changed.join(", ") || "no changes"}`,
        });
        if (values.status && values.status !== previousStatus) {
            await recordAudit(req, {
                event: "officer_status_changed",
                targetType: "Officer",
                targetId: officer._id,
                details: `Officer ${officer.officerId} ${values.status === "active" ? "activated" : "deactivated"}`,
            });
        }
        await officer.populate("departmentId", "name code isActive");
        return res.json({ officer: publicOfficer(officer) });
    } catch (error) {
        if (error.code === 11000) return duplicateEmailResponse(res);
        return next(error);
    }
};

// PATCH /api/admin/officers/:id/status   body: { status: "active" | "inactive" }
// Only flips the status. The record is kept (never deleted) and nothing else is changed.
const updateOfficerStatus = async (req, res, next) => {
    try {
        const officer = await findOfficerById(req.params.id);
        if (!officer) return res.status(404).json({ message: "Officer not found." });
        const status = req.body?.status;
        if (!STATUSES.includes(status)) {
            return res.status(400).json({ message: "Status must be active or inactive." });
        }
        if (officer.status !== status) {
            officer.status = status;
            await officer.save();
            await recordAudit(req, {
                event: "officer_status_changed",
                targetType: "Officer",
                targetId: officer._id,
                details: `Officer ${officer.officerId} ${status === "active" ? "activated" : "deactivated"}`,
            });
        }
        await officer.populate("departmentId", "name code isActive");
        return res.json({ officer: publicOfficer(officer) });
    } catch (error) {
        return next(error);
    }
};

module.exports = {
    listOfficers,
    getOfficerSummary,
    getOfficer,
    createOfficer,
    updateOfficer,
    updateOfficerStatus,
    formatOfficerId,
};
