// Public announcements.
//
// Administrator management (every route sits behind authenticate + requireRole("admin") in routes/admin.routes.js):
//   GET    /api/admin/announcements           list (status filter, search, pagination)
//   GET    /api/admin/announcements/history   Notification History, read from the audit trail
//   GET    /api/admin/announcements/:id       one announcement
//   POST   /api/admin/announcements           create as draft or publish
//   PATCH  /api/admin/announcements/:id       edit; { status: "published" } publishes a draft
//   DELETE /api/admin/announcements/:id       soft delete (the record is kept, hidden everywhere)
// Reading what is live now (routes/announcement.routes.js):
//   GET    /api/announcements                 anyone; what you get depends on who you are (see audienceFilterFor)
//
// Role and department always come from the user record the auth middleware loaded, never from the request body.
const mongoose = require("mongoose");
const { Announcement, Department, AuditLog, User, Notification } = require("../models");
const { getPagination, paginationMeta } = require("../utils/pagination");
const { recordAudit, eventLabel } = require("../utils/audit");
const rules = require("../utils/announcement-rules");

const OBJECT_ID = /^[a-f\d]{24}$/i;
const ANNOUNCEMENT_EVENTS = ["announcement_created", "announcement_updated", "announcement_published", "announcement_deleted"];
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const isObjectId = (value) => typeof value === "string" && OBJECT_ID.test(value) && mongoose.isValidObjectId(value);
const notFound = (res) => res.status(404).json({ message: "Announcement not found." });

const POPULATE_ADMIN = [
    { path: "departmentId", select: "name code isActive" },
    { path: "createdBy", select: "name" },
    { path: "updatedBy", select: "name" },
];

const plain = (doc) => (doc && typeof doc.toObject === "function" ? doc.toObject() : doc);
const idOf = (value) => (value && value._id ? String(value._id) : value ? String(value) : undefined);

// Admin view of one announcement.
const serializeAdmin = (doc, now = new Date()) => {
    const a = plain(doc);
    const department = a.departmentId && a.departmentId.name ? { id: idOf(a.departmentId), name: a.departmentId.name } : null;
    return {
        id: String(a._id),
        _id: String(a._id),
        title: a.title,
        description: a.description,
        audience: a.audience,
        audienceLabel: rules.audienceLabel(a),
        departmentId: idOf(a.departmentId),
        department,
        publishDate: rules.toDateOnly(a.publishDate),
        expiryDate: rules.toDateOnly(a.expiryDate),
        status: a.status,
        state: rules.stateOf(a, now),
        publishedAt: a.publishedAt,
        createdBy: a.createdBy && a.createdBy.name ? { id: idOf(a.createdBy), name: a.createdBy.name } : undefined,
        updatedBy: a.updatedBy && a.updatedBy.name ? { id: idOf(a.updatedBy), name: a.updatedBy.name } : undefined,
        createdAt: a.createdAt,
        updatedAt: a.updatedAt,
    };
};

// What the public feed shows: no author, no status internals.
const serializePublic = (doc) => {
    const a = plain(doc);
    return {
        id: String(a._id),
        title: a.title,
        description: a.description,
        audience: a.audience,
        audienceLabel: rules.audienceLabel(a),
        publishDate: rules.toDateOnly(a.publishDate),
        expiryDate: rules.toDateOnly(a.expiryDate),
    };
};

const loadForAdmin = (id) => Announcement.findOne({ _id: id, isDeleted: { $ne: true } }).populate(POPULATE_ADMIN);

const recipientFilter = (announcement) => {
    const filter = { role: "citizen", isActive: { $ne: false } };
    if (announcement.audience === "department") {
        filter.departmentId = idOf(announcement.departmentId);
    }
    return filter;
};

const deliverPublishedAnnouncement = async (announcement, now = new Date()) => {
    if (!announcement || announcement.status !== "published") return 0;
    if (new Date(announcement.publishDate).getTime() > now.getTime()) return 0;
    const filter = recipientFilter(announcement);
    if (!User || typeof User.find !== "function" || !Notification || typeof Notification.insertMany !== "function") return 0;
    const users = await User.find(filter).select("_id").lean();
    if (!users.length) return 0;
    await Notification.insertMany(users.map((user) => ({
        userId: user._id,
        message: `New announcement: ${announcement.title}`,
    })), { ordered: false });
    return users.length;
};

const countRecipients = async (announcement) => {
    if (!User || typeof User.countDocuments !== "function") return 0;
    return User.countDocuments(recipientFilter(announcement));
};

const sameDay = (a, b) => rules.toDateOnly(a) === rules.toDateOnly(b);

// Reads and checks the request body.
// existing = null -> creating (everything is required). existing = a document -> editing: fields that are not sent
// keep their current value, and the dates are checked together as a pair.
// Returns { error } (HTTP 400) or { values, resultStatus, transition } where values is ready to assign to the document.
const validateInput = async (body, { existing = null, now = new Date() } = {}) => {
    if (!body || typeof body !== "object" || Array.isArray(body)) return { error: "Announcement details are required." };
    const has = (key) => body[key] !== undefined;
    const values = {};

    if (!existing || has("title")) {
        if (typeof body.title !== "string" || !body.title.trim()) return { error: "Announcement title is required." };
        const title = rules.cleanText(body.title).replace(/\s*\n\s*/g, " ");
        if (title.length < rules.TITLE_MIN) return { error: `Title must be at least ${rules.TITLE_MIN} characters.` };
        if (title.length > rules.TITLE_MAX) return { error: `Title must be ${rules.TITLE_MAX} characters or fewer.` };
        values.title = title;
    }
    if (!existing || has("description")) {
        if (typeof body.description !== "string" || !body.description.trim()) return { error: "Description is required." };
        const description = rules.cleanText(body.description);
        if (description.length < rules.DESCRIPTION_MIN) return { error: `Description must be at least ${rules.DESCRIPTION_MIN} characters.` };
        if (description.length > rules.DESCRIPTION_MAX) return { error: `Description must be ${rules.DESCRIPTION_MAX} characters or fewer.` };
        values.description = description;
    }

    // ----- audience / department -----
    const audience = has("audience") ? body.audience : existing?.audience;
    if (!rules.AUDIENCES.includes(audience)) return { error: "Choose All Citizens or Specific Department as the target audience." };
    values.audience = audience;
    if (audience === "all_citizens") {
        values.departmentId = undefined; // whatever the browser sent is ignored
    } else {
        const requested = has("departmentId") ? body.departmentId : existing?.departmentId && idOf(existing.departmentId);
        if (!isObjectId(requested)) return { error: "Select a department for this announcement." };
        const unchanged = existing && existing.audience === "department" && idOf(existing.departmentId) === requested;
        if (!unchanged) {
            const department = await Department.findById(requested).select("name isActive").lean();
            if (!department) return { error: "The selected department does not exist." };
            if (department.isActive === false) return { error: "The selected department is not active." };
        }
        values.departmentId = requested;
    }

    // ----- dates -----
    const publishText = has("publishDate") ? body.publishDate : existing ? rules.toDateOnly(existing.publishDate) : undefined;
    const expiryText = has("expiryDate") ? body.expiryDate : existing ? rules.toDateOnly(existing.expiryDate) : undefined;
    if (publishText === undefined || publishText === "") return { error: "Publication date is required." };
    if (expiryText === undefined || expiryText === "") return { error: "Expiry date is required." };
    const publishParts = rules.parseDateOnly(publishText);
    const expiryParts = rules.parseDateOnly(expiryText);
    if (!publishParts) return { error: "Publication date is not a valid date (use YYYY-MM-DD)." };
    if (!expiryParts) return { error: "Expiry date is not a valid date (use YYYY-MM-DD)." };
    const publishDay = rules.toDateOnly(rules.startOfDay(publishParts));
    const expiryDay = rules.toDateOnly(rules.startOfDay(expiryParts));
    if (expiryDay <= publishDay) return { error: "Expiry date must be later than the publication date." };
    if (rules.startOfDay(expiryParts).getTime() - now.getTime() > rules.MAX_FUTURE_DAYS * 24 * 60 * 60 * 1000) {
        return { error: "Expiry date is too far in the future." };
    }
    values.publishDate = rules.startOfDay(publishParts);
    values.expiryDate = rules.endOfDay(expiryParts);

    // ----- status -----
    let resultStatus;
    let transition = false;
    if (!existing) {
        const requested = body.status === undefined ? "draft" : body.status;
        if (!rules.STATUSES.includes(requested)) return { error: "Status must be draft or published." };
        resultStatus = requested;
    } else if (!has("status") || body.status === existing.status) {
        resultStatus = existing.status;
    } else if (body.status === "published" && existing.status !== "published") {
        resultStatus = "published";
        transition = true;
    } else if (body.status === "draft") {
        return { error: "A published announcement cannot be moved back to draft. Edit its dates or delete it instead." };
    } else {
        return { error: "Status must be draft or published." };
    }

    // A published announcement must not start in the past or already be over - but only when this request
    // is the one that publishes it or moves its dates (an untouched, already-live announcement can be re-saved).
    if (resultStatus === "published") {
        const creating = !existing;
        const publishMoved = existing ? !sameDay(existing.publishDate, values.publishDate) : true;
        const expiryMoved = existing ? !sameDay(existing.expiryDate, values.expiryDate) : true;
        const today = rules.todayDateOnly(now);
        if ((creating || transition || publishMoved) && publishDay < today) {
            return { error: "Publication date cannot be in the past. Choose today or a later date." };
        }
        if ((creating || transition || expiryMoved) && expiryDay < today) {
            return { error: "Expiry date cannot be in the past." };
        }
    }
    return { values, resultStatus, transition };
};

// Same title (any capitalisation), same audience and same publication day, not deleted = almost certainly a double submit.
const findDuplicate = (values, excludedId) => Announcement.exists({
    isDeleted: { $ne: true },
    title: { $regex: `^${escapeRegex(values.title)}$`, $options: "i" },
    audience: values.audience,
    ...(values.audience === "department" ? { departmentId: values.departmentId } : {}),
    publishDate: values.publishDate,
    ...(excludedId ? { _id: { $ne: excludedId } } : {}),
});

const DUPLICATE_RESPONSE = { message: "An announcement with this title, audience and publication date already exists.", code: "ANNOUNCEMENT_EXISTS" };

const describe = (announcement, department) =>
    `"${announcement.title}" for ${announcement.audience === "all_citizens" ? "All Citizens" : department?.name || "a department"}`;

// ---------------------------------------------------------------------------------------------------------
// Administrator handlers
// ---------------------------------------------------------------------------------------------------------
const listAnnouncements = async (req, res, next) => {
    try {
        const now = new Date();
        const filter = { isDeleted: { $ne: true } };
        const state = typeof req.query.status === "string" ? req.query.status.trim() : "";
        if (state && state !== "all") {
            if (!rules.STATES.includes(state)) return res.status(400).json({ message: "Status filter must be all, draft, scheduled, active or expired." });
            Object.assign(filter, rules.stateFilter(state, now));
        }
        if (req.query.search !== undefined && typeof req.query.search !== "string") {
            return res.status(400).json({ message: "Search must be plain text." });
        }
        const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
        if (search.length > 100) return res.status(400).json({ message: "Search text must be 100 characters or fewer." });
        if (search) filter.title = { $regex: escapeRegex(search), $options: "i" };

        const pagination = getPagination(req.query);
        const total = await Announcement.countDocuments(filter);
        const rows = await Announcement.find(filter)
            .populate(POPULATE_ADMIN)
            .sort({ createdAt: -1 })
            .skip(pagination.skip)
            .limit(pagination.limit);
        const announcements = await Promise.all(rows.map(async (row) => ({
            ...serializeAdmin(row, now),
            recipientCount: await countRecipients(row),
        })));
        return res.json({ announcements, pagination: paginationMeta(pagination, total) });
    } catch (error) {
        return next(error);
    }
};

const getAnnouncement = async (req, res, next) => {
    try {
        if (!isObjectId(req.params.id)) return notFound(res);
        const announcement = await loadForAdmin(req.params.id);
        if (!announcement) return notFound(res);
        return res.json({ announcement: serializeAdmin(announcement) });
    } catch (error) {
        return next(error);
    }
};

const createAnnouncement = async (req, res, next) => {
    try {
        const now = new Date();
        const { values, resultStatus, error } = await validateInput(req.body, { now });
        if (error) return res.status(400).json({ message: error });
        if (await findDuplicate(values)) return res.status(409).json(DUPLICATE_RESPONSE);

        const created = await Announcement.create({
            ...values,
            status: resultStatus,
            publishedAt: resultStatus === "published" ? now : undefined,
            createdBy: req.user._id,
            updatedBy: req.user._id,
        });
        const announcement = await loadForAdmin(created._id);
        await recordAudit(req, {
            event: resultStatus === "published" ? "announcement_published" : "announcement_created",
            targetType: "Announcement",
            targetId: created._id,
            details: `${resultStatus === "published" ? "Published" : "Saved draft"} ${describe(created, announcement.departmentId)}`,
        });
        const recipientCount = await deliverPublishedAnnouncement(created, now);
        return res.status(201).json({ announcement: { ...serializeAdmin(announcement, now), recipientCount } });
    } catch (error) {
        if (error && error.name === "ValidationError") return res.status(400).json({ message: "Announcement details are not valid." });
        return next(error);
    }
};

const updateAnnouncement = async (req, res, next) => {
    try {
        if (!isObjectId(req.params.id)) return notFound(res);
        const now = new Date();
        const existing = await Announcement.findOne({ _id: req.params.id, isDeleted: { $ne: true } });
        if (!existing) return notFound(res);

        const { values, resultStatus, transition, error } = await validateInput(req.body, { existing, now });
        if (error) return res.status(400).json({ message: error });
        // An edit may not resend every field, so compare the final title / audience / date, not just what was sent.
        const finalValues = { ...values, title: values.title ?? existing.title };
        if (await findDuplicate(finalValues, existing._id)) return res.status(409).json(DUPLICATE_RESPONSE);

        const changed = ["title", "description", "audience", "departmentId", "publishDate", "expiryDate"]
            .filter((key) => key in values && String(values[key] ?? "") !== String(existing[key] ?? ""));
        if (!transition && !changed.length) return res.status(400).json({ message: "Nothing was changed." });

        Object.assign(existing, values);
        if (values.audience === "all_citizens") existing.departmentId = undefined;
        existing.status = resultStatus;
        if (transition) existing.publishedAt = now;
        existing.updatedBy = req.user._id;
        await existing.save();

        const announcement = await loadForAdmin(existing._id);
        await recordAudit(req, {
            event: transition ? "announcement_published" : "announcement_updated",
            targetType: "Announcement",
            targetId: existing._id,
            details: `${transition ? "Published" : "Updated"} ${describe(existing, announcement.departmentId)}${changed.length ? ` (changed: ${changed.join(", ")})` : ""}`,
        });
        const recipientCount = transition
            ? await deliverPublishedAnnouncement(existing, now)
            : await countRecipients(existing);
        return res.json({ announcement: { ...serializeAdmin(announcement, now), recipientCount } });
    } catch (error) {
        if (error && error.name === "ValidationError") return res.status(400).json({ message: "Announcement details are not valid." });
        return next(error);
    }
};

const deleteAnnouncement = async (req, res, next) => {
    try {
        if (!isObjectId(req.params.id)) return notFound(res);
        const existing = await Announcement.findOne({ _id: req.params.id, isDeleted: { $ne: true } }).populate("departmentId", "name");
        if (!existing) return notFound(res);
        existing.isDeleted = true;
        existing.deletedAt = new Date();
        existing.deletedBy = req.user._id;
        existing.updatedBy = req.user._id;
        await existing.save();
        await recordAudit(req, {
            event: "announcement_deleted",
            targetType: "Announcement",
            targetId: existing._id,
            details: `Deleted ${describe(existing, existing.departmentId)}`,
        });
        return res.json({ message: "Announcement deleted." });
    } catch (error) {
        return next(error);
    }
};

// Notification History: genuine events from the audit trail (no second log is kept). "Sent to" is looked up from the
// announcement itself, so it stays right even for announcements deleted later.
const listAnnouncementHistory = async (req, res, next) => {
    try {
        const filter = { event: { $in: ANNOUNCEMENT_EVENTS }, outcome: "success" };
        const pagination = getPagination(req.query);
        const total = await AuditLog.countDocuments(filter);
        const logs = await AuditLog.find(filter)
            .populate("userId", "name")
            .sort({ createdAt: -1 })
            .skip(pagination.skip)
            .limit(pagination.limit)
            .lean();
        const ids = [...new Set(logs.map((log) => String(log.targetId || "")).filter(isObjectId))];
        const announcements = ids.length
            ? await Announcement.find({ _id: { $in: ids } }).populate("departmentId", "name").select("title audience departmentId").lean()
            : [];
        const byId = Object.fromEntries(announcements.map((a) => [String(a._id), a]));
        const history = logs.map((log) => {
            const announcement = byId[String(log.targetId)];
            return {
                id: String(log._id),
                date: log.createdAt,
                event: log.event,
                eventLabel: eventLabel(log.event),
                title: announcement?.title || "Announcement no longer available",
                sentTo: log.event === "announcement_created" ? "Draft (not sent)" : announcement ? rules.audienceLabel(announcement) : "—",
                actor: log.userId?.name,
            };
        });
        return res.json({ history, pagination: paginationMeta(pagination, total) });
    } catch (error) {
        return next(error);
    }
};

// ---------------------------------------------------------------------------------------------------------
// Public feed
// ---------------------------------------------------------------------------------------------------------
const listActiveAnnouncements = async (req, res, next) => {
    try {
        const now = new Date();
        const filter = { ...rules.visibleNowFilter(now), ...rules.audienceFilterFor(req.user) };
        const pagination = getPagination({ page: req.query.page, limit: req.query.limit || 20 });
        const total = await Announcement.countDocuments(filter);
        const rows = await Announcement.find(filter)
            .populate("departmentId", "name")
            .sort({ publishDate: -1, createdAt: -1 })
            .skip(pagination.skip)
            .limit(pagination.limit);
        res.setHeader("Cache-Control", "no-store");
        return res.json({ announcements: rows.map(serializePublic), pagination: paginationMeta(pagination, total) });
    } catch (error) {
        return next(error);
    }
};

module.exports = {
    listAnnouncements, getAnnouncement, createAnnouncement, updateAnnouncement, deleteAnnouncement,
    listAnnouncementHistory, listActiveAnnouncements, validateInput, serializeAdmin, serializePublic,
};
