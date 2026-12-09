const { Department } = require("../models");
const { getPagination, paginationMeta } = require("../utils/pagination");
const { recordAudit } = require("../utils/audit");

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CONTACT_NUMBER_PATTERN = /^\+?[0-9][0-9\s().-]{6,19}$/;

const normalizeDepartmentInput = (body, partial = false) => {
    if (!body || typeof body !== "object" || Array.isArray(body)) {
        return { error: "Department details are required." };
    }
    const values = {};
    if (!partial || body.name !== undefined) {
        if (typeof body.name !== "string" || body.name.trim().length < 2) {
            return { error: "Department name must be at least 2 characters." };
        }
        if (body.name.trim().length > 100) return { error: "Department name must be 100 characters or fewer." };
        values.name = body.name.trim();
    }
    if (!partial || body.code !== undefined) {
        const code = typeof body.code === "string" ? body.code.trim().toUpperCase() : "";
        // On create a blank code is allowed: the server generates the next readable ID (DPT-001, DPT-002, ...).
        // On update a blank code is refused so an existing Department ID can never be wiped by mistake.
        if (partial && !code) return { error: "Department ID cannot be empty." };
        if (code && !/^[A-Z0-9][A-Z0-9_-]{1,19}$/.test(code)) {
            return { error: "Department ID must be 2–20 letters, numbers, hyphens, or underscores." };
        }
        if (code) values.code = code;
    }
    for (const field of ["description", "contactEmail", "contactNumber"]) {
        if (!partial || body[field] !== undefined) {
            const value = typeof body[field] === "string" ? body[field].trim() : "";
            if (field === "contactEmail" && value && !EMAIL_PATTERN.test(value)) {
                return { error: "Enter a valid department contact email." };
            }
            if (field === "contactNumber" && value && !CONTACT_NUMBER_PATTERN.test(value)) {
                return { error: "Enter a valid department work contact number." };
            }
            if (field === "description" && value.length > 1000) {
                return { error: "Department description must be 1000 characters or fewer." };
            }
            values[field] = field === "contactEmail" ? value.toLowerCase() || undefined : value || undefined;
        }
    }
    if (!partial || body.isActive !== undefined) {
        if (body.isActive !== undefined && typeof body.isActive !== "boolean") {
            return { error: "Department status must be active or inactive." };
        }
        if (!partial || body.isActive !== undefined) values.isActive = body.isActive !== false;
    }
    if (partial && !Object.keys(values).length) return { error: "Provide at least one department field to update." };
    return { values };
};

const hasDuplicateDepartment = async (values, excludedId) => {
    const conditions = [];
    if (values.name) {
        const escaped = values.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        conditions.push({ name: { $regex: `^${escaped}$`, $options: "i" } });
    }
    if (values.code) conditions.push({ code: values.code });
    if (!conditions.length) return false;
    return Boolean(await Department.exists({
        $or: conditions,
        ...(excludedId ? { _id: { $ne: excludedId } } : {}),
    }));
};

// Next readable ID: DPT-001, DPT-002 ... (one above the highest DPT-number already used).
const nextDepartmentCode = async () => {
    const used = await Department.find({ code: /^DPT-\d+$/ }).select("code").lean();
    const highest = used.reduce((max, item) => Math.max(max, Number.parseInt(item.code.slice(4), 10) || 0), 0);
    return `DPT-${String(highest + 1).padStart(3, "0")}`;
};

// The public department list is read on every citizen form and changes rarely. Plain (unsearched) lists are kept
// in memory for a short time and dropped whenever an admin creates or edits a department on THIS instance;
// other instances catch up when the entry expires.
const LIST_CACHE_TTL_MS = 30 * 1000;
const LIST_CACHE_MAX_ENTRIES = 50;
const listCache = new Map();
const clearListCache = () => listCache.clear();

const listDepartments = async (req, res, next) => {
    try {
        const cacheable = !(typeof req.query.search === "string" && req.query.search.trim());
        const cacheKey = cacheable ? JSON.stringify([req.query.active, req.query.page, req.query.limit]) : null;
        if (cacheable) {
            const hit = listCache.get(cacheKey);
            if (hit && hit.expiresAt > Date.now()) return res.json(hit.body);
        }
        const isAdmin = req.user?.role === "admin";
        const filter = isAdmin ? {} : { isActive: true };
        if (req.query.active === "true") filter.isActive = true;
        if (req.query.active === "false") filter.isActive = false;
        if (typeof req.query.search === "string" && req.query.search.trim()) {
            const escapedSearch = req.query.search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            filter.$or = [
                { name: { $regex: escapedSearch, $options: "i" } },
                { code: { $regex: escapedSearch, $options: "i" } },
            ];
        }
        const pagination = getPagination(req.query);
        const total = await Department.countDocuments(filter);
        const fields = isAdmin ? undefined : "name code description isActive";
        const departments = await Department.find(filter).select(fields)
            .sort({ name: 1 })
            .skip(pagination.skip)
            .limit(pagination.limit);
        const body = { departments, pagination: paginationMeta(pagination, total) };
        if (cacheable) {
            if (listCache.size >= LIST_CACHE_MAX_ENTRIES) listCache.clear();
            // Stored as plain JSON so a later hit never serves a live Mongoose document.
            listCache.set(cacheKey, { body: JSON.parse(JSON.stringify(body)), expiresAt: Date.now() + LIST_CACHE_TTL_MS });
        }
        return res.json(body);
    } catch (error) {
        return next(error);
    }
};

const createDepartment = async (req, res, next) => {
    try {
        const { values, error } = normalizeDepartmentInput(req.body);
        if (error) return res.status(400).json({ message: error });
        if (await hasDuplicateDepartment(values)) {
            return res.status(409).json({ message: "A department with this name or code already exists.", code: "DEPARTMENT_EXISTS" });
        }
        const generated = !values.code;
        let department;
        // A generated ID can collide if two admins register at the same moment; retry with the next number.
        for (let attempt = 0; attempt < 5 && !department; attempt += 1) {
            if (generated) values.code = await nextDepartmentCode();
            try {
                department = await Department.create(values);
            } catch (error) {
                const codeClash = error.code === 11000 && error.keyPattern && error.keyPattern.code;
                if (!(generated && codeClash)) throw error;
            }
        }
        if (!department) return res.status(503).json({ message: "Could not generate a department ID. Please try again." });
        await recordAudit(req, {
            event: "department_created",
            targetType: "Department",
            targetId: department._id,
            details: `Created department ${department.name} (${department.code})`,
        });
        clearListCache();
        return res.status(201).json({ department });
    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({ message: "A department with this name or code already exists.", code: "DEPARTMENT_EXISTS" });
        }
        return next(error);
    }
};

const updateDepartment = async (req, res, next) => {
    try {
        if (!/^[a-f\d]{24}$/i.test(req.params.id)) return res.status(404).json({ message: "Department not found." });
        const department = await Department.findById(req.params.id);
        if (!department) {
            return res.status(404).json({ message: "Department not found." });
        }
        const { values, error } = normalizeDepartmentInput(req.body, true);
        if (error) return res.status(400).json({ message: error });
        if (await hasDuplicateDepartment(values, department._id)) {
            return res.status(409).json({ message: "A department with this name or code already exists.", code: "DEPARTMENT_EXISTS" });
        }
        const wasActive = department.isActive !== false;
        Object.assign(department, values);
        await department.save();
        const statusChanged = values.isActive !== undefined && values.isActive !== wasActive;
        await recordAudit(req, {
            event: "department_updated",
            targetType: "Department",
            targetId: department._id,
            details: `Updated ${department.name}: ${Object.keys(values).join(", ") || "no fields"}`,
        });
        if (statusChanged) {
            await recordAudit(req, {
                event: values.isActive ? "department_activated" : "department_deactivated",
                targetType: "Department",
                targetId: department._id,
                details: `${values.isActive ? "Activated" : "Deactivated"} department ${department.name}`,
            });
        }
        clearListCache();
        return res.json({ department });
    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({ message: "A department with this name or code already exists.", code: "DEPARTMENT_EXISTS" });
        }
        return next(error);
    }
};

module.exports = { listDepartments, createDepartment, updateDepartment };
