const crypto = require("crypto");
const { Grievance, StatusHistory, Department, User, Notification } = require("../models");
const { sendGrievanceStatusEmail, sendGrievanceCreatedEmail } = require("../utils/email");
const { recordAudit } = require("../utils/audit");
const { statusLabel } = require("../utils/status-label");
const { getPagination, paginationMeta } = require("../utils/pagination");
const { validateGrievanceInput } = require("../utils/grievance-input");
const {
    STATUSES,
    PRIORITIES,
    TRANSITIONS,
    OPEN_STATUSES,
    ASSIGNABLE_STATUSES,
    PRIORITY_EDITABLE_STATUSES,
    getId,
    canAccessGrievance,
    getGrievanceListScope,
    getAllowedTransitions,
    remarksRequired,
} = require("../utils/grievance-rules");

const makeReferenceNumber = () => {
    const parts = Object.fromEntries(
        new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" })
            .formatToParts(new Date())
            .filter(({ type }) => ["year", "month", "day"].includes(type))
            .map(({ type, value }) => [type, value])
    );
    return `GRV-${parts.year}${parts.month}${parts.day}-${crypto.randomBytes(4).toString("hex").slice(0, 6).toUpperCase()}`;
};

// MongoDB here is a single server (no multi-document transactions), so a grievance and its history entry cannot be
// saved atomically. The rule instead: the grievance write is the one that decides success. The HISTORY entry is retried
// once and, if it still fails, is logged loudly and repaired later (see ensureCreatedHistory); notifications, audit
// and e-mail are best-effort. A late failure therefore never turns an already-saved change into a 500 that makes the
// person retry (a retry would be refused or would duplicate the change).
const retryWrite = async (task, label) => {
    for (let attempt = 1; attempt <= 2; attempt += 1) {
        try {
            await task();
            return true;
        } catch (error) {
            console.error(`[partial-write] ${label} failed (attempt ${attempt}): ${error.message}`);
        }
    }
    return false;
};
const bestEffort = async (task, label) => {
    try {
        await task();
    } catch (error) {
        console.error(`[partial-write] ${label} failed: ${error.message}`);
    }
};

// A grievance that exists must have a "created" history entry. Called when a retry finds the grievance already saved.
const ensureCreatedHistory = async (grievance, userId) => {
    if (await StatusHistory.exists({ grievanceId: grievance._id, action: "created" })) return;
    await retryWrite(() => StatusHistory.create({
        grievanceId: grievance._id,
        oldStatus: "new",
        newStatus: grievance.status,
        changedBy: userId,
        action: "created",
        details: "Grievance submitted",
    }), `created-history for ${grievance.referenceNumber}`);
};

const cleanText = (value) => (typeof value === "string" ? value.trim() : "");

const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;
const { OVERDUE_DAYS } = require("../utils/overdue");
// Reference numbers look like GRV-20260101-ABC123; text that starts like one is searched as a reference prefix.
const REFERENCE_PREFIX_PATTERN = /^GRV-[A-Za-z0-9-]*$/i;

// Only the admin screen needs the citizen's phone number and saved address; everyone else keeps name + email.
const CITIZEN_FIELDS_FOR_ADMIN = "name email contactNumber address";
const CITIZEN_VISIBLE_HISTORY_ACTIONS = new Set([
    "created", "status_changed", "department_assigned",
    "withdrawn", "edited", "reopened", "information_requested", "review_requested", "feedback_given",
]);

const withRelations = (query, citizenFields = "name email") =>
    query
        .populate("citizenId", citizenFields)
        .populate("departmentId", "name")
        .populate("requestedDepartmentId", "name");

// What a citizen may read in a history entry's "remarks":
//   - the reason or note staff wrote when they CHANGED THE STATUS (rejection reason, resolution note, why a resolved
//     case was sent back). The citizen already receives these by e-mail, so the portal must show them too.
//   - the citizen's own messages (withdraw reason, reopen reason, requests, feedback comment).
// Remarks on other staff actions (for example the reason for a department reassignment) stay internal.
const citizenCanReadRemarks = (entry) =>
    Boolean(entry.remarks) && (entry.action === "status_changed" || entry.changedBy?.role === "citizen");

const citizenSafeHistory = (history) =>
    history
        .filter((entry) => CITIZEN_VISIBLE_HISTORY_ACTIONS.has(entry.action))
        .map((entry) => ({
            _id: entry._id,
            action: entry.action,
            oldStatus: entry.oldStatus,
            newStatus: entry.newStatus,
            createdAt: entry.createdAt,
            ...(citizenCanReadRemarks(entry) ? { remarks: entry.remarks } : {}),
            changedBy: { name: entry.changedBy?.role === "citizen" ? "You" : "Portal staff" },
        }));

const createGrievance = async (req, res, next) => {
    try {
        // The browser form also checks these, but anyone can call the API directly, so the server checks too.
        const { values, error } = validateGrievanceInput(req.body, {
            canSetPriority: req.user.role === "admin",
        });
        if (error) {
            return res.status(400).json({ message: error });
        }
        if (
            values.requestedDepartmentId &&
            !(await Department.exists({ _id: values.requestedDepartmentId, isActive: true }))
        ) {
            return res.status(400).json({ message: "Selected department is not active or does not exist." });
        }
        // What this submission contains, as a fingerprint stored beside the idempotency key. A retry of the SAME
        // submission matches it; a retry carrying different details under the same key does not (answered below).
        // The number of files is left out: it can legitimately differ on a retry (the citizen dropped a file that
        // failed to upload), and the same grievance must still be returned then.
        const { expectedAttachmentCount: ignoredFileCount, ...fingerprintValues } = values;
        const submissionHash = values.idempotencyKey
            ? crypto.createHash("sha256").update(JSON.stringify(fingerprintValues)).digest("hex")
            : undefined;
        const address = req.user.address || {};
        const profileAddress = [
            address.line,
            address.villageOrWard,
            address.cityOrTaluka,
            address.district,
            address.state,
            address.pinCode,
        ].filter(Boolean).join(", ");
        values.citizenSnapshot = {
            name: req.user.name,
            email: req.user.email,
            // The address confirmed in Step 1 of the form wins; the saved profile address is the fallback.
            address: values.citizenAddress || profileAddress,
        };
        delete values.citizenAddress; // not a grievance field of its own

        // The reference number is random, so two grievances could (very rarely) get the same one.
        // The database refuses the second, and we simply try again with a new number.
        let grievance;
        for (let attempt = 1; !grievance; attempt += 1) {
            try {
                grievance = await Grievance.create({
                    ...values, // title, description, category, location, requestedDepartmentId (+ priority for admins)
                    idempotencyHash: submissionHash,
                    referenceNumber: makeReferenceNumber(),
                    citizenId: req.user._id,
                });
            } catch (createError) {
                const isDuplicateSubmission = createError.code === 11000 && (
                    (createError.keyPattern?.citizenId && createError.keyPattern?.idempotencyKey) ||
                    /idempotencyKey/.test(createError.message || "")
                );
                if (isDuplicateSubmission && values.idempotencyKey) {
                    // A second copy of the same submission (double click, retry, two tabs) gets the first one's answer.
                    // The first request may still be writing, so look a few times before giving up.
                    for (let look = 0; look < 5 && !grievance; look += 1) {
                        grievance = await Grievance.findOne({ citizenId: req.user._id, idempotencyKey: values.idempotencyKey }).select("+idempotencyHash");
                        if (!grievance) await new Promise((resolve) => setTimeout(resolve, 100));
                    }
                    if (grievance) {
                        // Same key but different details (the form was edited after an earlier attempt): do not hand back
                        // the old grievance as if it held the new text. Older grievances without a fingerprint pass.
                        if (grievance.idempotencyHash && grievance.idempotencyHash !== submissionHash) {
                            return res.status(409).json({
                                message: "Your details changed since your earlier attempt. Please press Submit again to file the updated grievance.",
                                code: "SUBMISSION_CHANGED",
                            });
                        }
                        grievance.idempotencyHash = undefined; // internal; not part of the reply
                        await ensureCreatedHistory(grievance, req.user._id);
                        return res.status(200).json({ grievance, duplicate: true });
                    }
                }
                const isReferenceClash = createError.code === 11000 && createError.keyPattern?.referenceNumber;
                if (!isReferenceClash || attempt >= 3) throw createError;
            }
        }
        await ensureCreatedHistory(grievance, req.user._id);
        await bestEffort(() => Notification.create({
            userId: req.user._id,
            grievanceId: grievance._id,
            message: `Your grievance ${grievance.referenceNumber} has been submitted successfully.`,
        }), `submit notification for ${grievance.referenceNumber}`);
        await bestEffort(() => recordAudit(req, {
            event: "grievance_created",
            targetType: "Grievance",
            targetId: grievance._id,
            details: `${grievance.referenceNumber}: submitted`,
        }), `submit audit for ${grievance.referenceNumber}`);
        if (req.user.role === "citizen" && process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS && req.user.email) {
            sendGrievanceCreatedEmail({
                citizenEmail: req.user.email,
                citizenName: req.user.name,
                referenceNumber: grievance.referenceNumber,
            }).catch((error) => console.error(`Grievance creation email failed: ${error.message}`));
        }
        return res.status(201).json({ grievance });
    } catch (error) {
        return next(error);
    }
};

const parseDateBound = (raw, endOfDay) => {
    if (typeof raw !== "string" || !raw.trim()) return null;
    const text = raw.trim();
    const ymd = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
    const date = ymd
        ? new Date(
              Number(ymd[1]),
              Number(ymd[2]) - 1,
              Number(ymd[3]),
              endOfDay ? 23 : 0,
              endOfDay ? 59 : 0,
              endOfDay ? 59 : 0,
              endOfDay ? 999 : 0
          )
        : new Date(text);
    return Number.isNaN(date.getTime()) ? "INVALID" : date;
};

const parseDateRangeQuery = (query) => {
    const range = {};
    if (query.fromDate !== undefined && query.fromDate !== "") {
        const from = parseDateBound(query.fromDate, false);
        if (from === "INVALID") return { errorStatus: 400, errorMessage: "Invalid fromDate filter." };
        if (from) range.$gte = from;
    }
    if (query.toDate !== undefined && query.toDate !== "") {
        const to = parseDateBound(query.toDate, true);
        if (to === "INVALID") return { errorStatus: 400, errorMessage: "Invalid toDate filter." };
        if (to) range.$lte = to;
    }
    if (range.$gte && range.$lte && range.$gte > range.$lte) {
        return { errorStatus: 400, errorMessage: "From date cannot be after To date." };
    }
    return { range: Object.keys(range).length > 0 ? range : null };
};

const buildGrievanceListFilter = async (req) => {
    const access = getGrievanceListScope(req.user);
    if (!access.allowed) {
        return { errorStatus: 403, errorMessage: "You are not authorized to view grievances." };
    }
    if (access.empty) {
        return { empty: true };
    }

    const narrowing = {};
    if (req.query.status) {
        if (req.user.role === "citizen" && req.query.status === "withdrawn") {
            narrowing.status = "closed";
            narrowing.withdrawnAt = { $ne: null };
        } else if (req.user.role === "citizen" && req.query.status === "closed") {
            narrowing.status = "closed";
            narrowing.withdrawnAt = null;
        } else {
            // One status ("resolved") or a comma-separated group ("resolved,closed"), so a dashboard card that counts
            // several statuses can open a list with exactly the same cases.
            const requested = typeof req.query.status === "string"
                ? [...new Set(req.query.status.split(",").map((item) => item.trim()).filter(Boolean))]
                : [];
            if (!requested.length || !requested.every((item) => STATUSES.includes(item))) {
                return { errorStatus: 400, errorMessage: "Invalid grievance status filter." };
            }
            narrowing.status = requested.length === 1 ? requested[0] : { $in: requested };
        }
    }
    if (req.query.priority) {
        if (!PRIORITIES.includes(req.query.priority)) {
            return { errorStatus: 400, errorMessage: "Invalid grievance priority filter." };
        }
        narrowing.priority = req.query.priority;
    }
    if (typeof req.query.category === "string" && req.query.category.trim()) {
        narrowing.category = req.query.category.trim();
    }

    const dateParsed = parseDateRangeQuery(req.query);
    if (dateParsed.errorStatus) {
        return dateParsed;
    }
    const createdAtFilter = { ...(dateParsed.range || {}) };
    // open=true: every grievance that is still being worked on (used by the dashboard's "urgent cases" link).
    if (req.query.open === "true" && !narrowing.status) {
        narrowing.status = { $in: OPEN_STATUSES };
    }
    if (req.query.overdue === "true") {
        const overdueBefore = new Date(Date.now() - OVERDUE_DAYS * 24 * 60 * 60 * 1000);
        if (!narrowing.status) {
            narrowing.status = { $in: OPEN_STATUSES };
        }
        createdAtFilter.$lt = overdueBefore;
    }
    if (Object.keys(createdAtFilter).length > 0) {
        narrowing.createdAt = createdAtFilter;
    }

    // Only an admin may choose a department to look at; for everyone else the scope below decides.
    if (req.user.role === "admin" && req.query.departmentId !== undefined && req.query.departmentId !== "") {
        if (typeof req.query.departmentId !== "string" || !OBJECT_ID_PATTERN.test(req.query.departmentId)) {
            return { errorStatus: 400, errorMessage: "Invalid department filter." };
        }
        narrowing.departmentId = req.query.departmentId;
    }
    // Exact lookup by reference number (the citizen Track page). Case-insensitive, whole value, no substring match.
    if (typeof req.query.referenceNumber === "string" && req.query.referenceNumber.trim()) {
        narrowing.referenceNumber = req.query.referenceNumber.trim().toUpperCase();
    }
    if (typeof req.query.search === "string" && req.query.search.trim()) {
        const trimmedSearch = req.query.search.trim();
        const escapedSearch = trimmedSearch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        if (REFERENCE_PREFIX_PATTERN.test(trimmedSearch)) {
            // Looks like a reference number ("GRV-2026..."): an anchored, case-sensitive prefix match can use the
            // referenceNumber index, so this stays fast however many grievances exist. (References are stored in
            // capitals.) Title and description are not searched for this kind of input.
            narrowing.referenceNumber = narrowing.referenceNumber || { $regex: `^${escapedSearch.toUpperCase()}` };
        } else {
            // Free text: a "contains, ignore case" match on title and description cannot use an index, so MongoDB
            // reads the documents that are left after the access scope and the other filters above. Those filters
            // (a citizen's own grievances, a manager's department, status, dates) are what keep this affordable.
            const orClauses = [
                // Still matches a piece from the middle or end of a reference (for example just "ABC123").
                { referenceNumber: { $regex: escapedSearch, $options: "i" } },
                { title: { $regex: escapedSearch, $options: "i" } },
                { description: { $regex: escapedSearch, $options: "i" } },
            ];
            // Staff may also search by citizen name or e-mail. A citizen is already scoped to their own grievances,
            // so looking through the users collection for them would be wasted work. Very short text would match
            // far too many people, so it is not used for the citizen lookup.
            if (req.user.role !== "citizen" && trimmedSearch.length >= 3 && typeof User.find === "function") {
                const matchingCitizens = await User.find({
                    role: "citizen",
                    $or: [
                        { name: { $regex: escapedSearch, $options: "i" } },
                        // E-mails are stored in lower case, so a case-sensitive anchored prefix can use the email index.
                        { email: { $regex: `^${escapedSearch.toLowerCase()}` } },
                    ],
                })
                    .select("_id")
                    .limit(200)
                    .lean();
                if (matchingCitizens.length > 0) {
                    orClauses.push({ citizenId: { $in: matchingCitizens.map((c) => c._id) } });
                }
            }
            narrowing.$and = [{ $or: orClauses }];
        }
    }

    // The scope is applied LAST so that nothing in the query string can replace or widen it.
    return { filter: { ...narrowing, ...access.scope } };
};

const listGrievances = async (req, res, next) => {
    try {
        const pagination = getPagination(req.query);
        const result = await buildGrievanceListFilter(req);
        if (result.errorStatus) {
            return res.status(result.errorStatus).json({ message: result.errorMessage });
        }
        if (result.empty) {
            return res.json({ grievances: [], pagination: paginationMeta(pagination, 0) });
        }

        const total = await Grievance.countDocuments(result.filter);
        // .lean(): plain objects straight from MongoDB (no Mongoose document wrappers), which is faster and lighter
        // for a read-only list. The JSON sent to the browser is the same.
        const grievances = await withRelations(Grievance.find(result.filter))
            .sort({ createdAt: -1 })
            .skip(pagination.skip)
            .limit(pagination.limit)
            .lean();
        return res.json({
            grievances,
            pagination: paginationMeta(pagination, total),
        });
    } catch (error) {
        return next(error);
    }
};

const csvCell = (value) => {
    const str = String(value ?? "");
    const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
    return `"${safe.replace(/"/g, '""')}"`;
};

const MAX_EXPORT_ROWS = 2000;

const exportGrievances = async (req, res, next) => {
    try {
        const result = await buildGrievanceListFilter(req);
        if (result.errorStatus) {
            return res.status(result.errorStatus).json({ message: result.errorMessage });
        }

        // One extra row tells us whether the export was cut short.
        const found = result.empty
            ? []
            : await Grievance.find(result.filter)
                  .populate("citizenId", "name")
                  .populate("departmentId", "name")
                  .sort({ createdAt: -1 })
                  .limit(MAX_EXPORT_ROWS + 1)
                  .lean();
        const truncated = found.length > MAX_EXPORT_ROWS;
        const rows = truncated ? found.slice(0, MAX_EXPORT_ROWS) : found;

        const header = [
            "Reference Number",
            "Grievance Title",
            "Category",
            "Citizen",
            "Submission Date",
            "Priority",
            "Status",
            "Resolution Date",
        ];
        const lines = [
            header.map(csvCell).join(","),
            ...rows.map((item) =>
                [
                    item.referenceNumber,
                    item.title,
                    item.category,
                    item.citizenId?.name || item.citizenSnapshot?.name || "—",
                    item.createdAt ? new Date(item.createdAt).toISOString().slice(0, 10) : "",
                    item.priority || "medium",
                    item.status || "submitted",
                    item.resolvedAt ? new Date(item.resolvedAt).toISOString().slice(0, 10) : "",
                ]
                    .map(csvCell)
                    .join(",")
            ),
        ];

        // Reading citizen names out in bulk is worth a record. Only the NAMES of the filters used are stored.
        const usedFilters = Object.keys(req.query || {}).filter((key) => req.query[key] !== "" && !["page", "limit"].includes(key));
        await bestEffort(() => recordAudit(req, {
            event: "grievance_exported",
            targetType: "Grievance",
            details: `Exported ${rows.length} grievance(s)${truncated ? ` (limit of ${MAX_EXPORT_ROWS} reached)` : ""}; filters: ${usedFilters.join(", ") || "none"}`,
        }), "grievance export audit");

        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader("Content-Disposition", 'attachment; filename="grievances.csv"');
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("X-Export-Row-Count", String(rows.length));
        res.setHeader("X-Export-Truncated", truncated ? "true" : "false");
        return res.send(`\uFEFF${lines.join("\r\n")}`);
    } catch (error) {
        return next(error);
    }
};

const getCitizenDashboard = async (req, res, next) => {
    try {
        const citizenId = req.user._id;
        const [statusCounts, recentGrievances, recentNotifications, unreadCount] = await Promise.all([
            Grievance.aggregate([
                { $match: { citizenId } },
                { $group: { _id: { $cond: [{ $ifNull: ["$withdrawnAt", false] }, "withdrawn", "$status"] }, count: { $sum: 1 } } },
            ]),
            // Only the fields the dashboard table shows, as plain objects.
            Grievance.find({ citizenId })
                .select("referenceNumber title status departmentId withdrawnAt createdAt updatedAt")
                .populate("departmentId", "name")
                .sort({ createdAt: -1 })
                .limit(3)
                .lean(),
            Notification.find({ userId: citizenId })
                .populate("grievanceId", "referenceNumber title status")
                .sort({ createdAt: -1 })
                .limit(3)
                .lean(),
            Notification.countDocuments({ userId: citizenId, readAt: null }),
        ]);
        const counts = Object.fromEntries(statusCounts.map(({ _id, count }) => [_id, count]));
        const pending = (counts.submitted || 0) + (counts.under_review || 0) + (counts.assigned || 0);
        const inProgress = counts.in_progress || 0;
        const resolved = (counts.resolved || 0) + (counts.closed || 0);
        const rejected = counts.rejected || 0;
        // Grievances the citizen withdrew are "closed" in the database but are not "resolved": own bucket.
        const withdrawn = counts.withdrawn || 0;
        // Every grievance lands in exactly one bucket, so pending + inProgress + resolved + rejected + withdrawn === total.
        const total = pending + inProgress + resolved + rejected + withdrawn;

        return res.json({
            stats: { total, pending, inProgress, resolved, rejected, withdrawn },
            recentGrievances,
            // lean() skips the model's toJSON, which is what adds isRead, so add it here.
            recentNotifications: recentNotifications.map((item) => ({ ...item, isRead: Boolean(item.readAt) })),
            unreadCount,
        });
    } catch (error) {
        return next(error);
    }
};

// The 5 newest history entries of this department's grievances. The department's grievance ids are found first
// (indexed on departmentId), then only those grievances' history is read (indexed on grievanceId + createdAt), so
// the cost follows the department's size and not the size of the whole history collection.
const recentActivityFor = async (departmentId) => {
    const grievanceIds = await Grievance.distinct("_id", { departmentId });
    if (!grievanceIds.length) return [];
    return StatusHistory.find({ grievanceId: { $in: grievanceIds } })
        .sort({ createdAt: -1 })
        .limit(5)
        .populate("grievanceId", "referenceNumber title status priority")
        .populate("changedBy", "name role")
        .lean();
};

const getManagerDashboard = async (req, res, next) => {
    try {
        const departmentId = req.user.departmentId;
        if (!departmentId) {
            return res.json({
                hasDepartment: false,
                department: null,
                stats: {
                    totalAssigned: 0,
                    pending: 0,
                    underReview: 0,
                    inProgress: 0,
                    resolved: 0,
                    overdue: 0,
                    urgent: 0,
                },
                overdueThresholdDays: OVERDUE_DAYS,
                recentActivity: [],
                generatedAt: new Date().toISOString(),
            });
        }

        const overdueBefore = new Date(Date.now() - OVERDUE_DAYS * 24 * 60 * 60 * 1000);
        const [department, statusCounts, overdue, urgent, recentActivity] = await Promise.all([
            Department.findById(departmentId).select("name code description isActive").lean(),
            Grievance.aggregate([
                { $match: { departmentId } },
                { $group: { _id: "$status", count: { $sum: 1 } } },
            ]),
            Grievance.countDocuments({
                departmentId,
                status: { $in: OPEN_STATUSES },
                createdAt: { $lt: overdueBefore },
            }),
            Grievance.countDocuments({
                departmentId,
                status: { $in: OPEN_STATUSES },
                priority: "urgent",
            }),
            recentActivityFor(departmentId),
        ]);

        const counts = Object.fromEntries(statusCounts.map(({ _id, count }) => [_id, count]));
        const totalAssigned = Object.values(counts).reduce((sum, count) => sum + count, 0);
        const pending = (counts.submitted || 0) + (counts.assigned || 0);
        const underReview = counts.under_review || 0;
        const inProgress = counts.in_progress || 0;
        const resolved = (counts.resolved || 0) + (counts.closed || 0);

        return res.json({
            hasDepartment: true,
            department: department || null,
            stats: {
                totalAssigned,
                pending,
                underReview,
                inProgress,
                resolved,
                overdue,
                urgent,
            },
            overdueThresholdDays: OVERDUE_DAYS,
            recentActivity,
            generatedAt: new Date().toISOString(),
        });
    } catch (error) {
        return next(error);
    }
};

const getManagerReports = async (req, res, next) => {
    try {
        const dateParsed = parseDateRangeQuery(req.query);
        if (dateParsed.errorStatus) {
            return res.status(dateParsed.errorStatus).json({ message: dateParsed.errorMessage });
        }

        const emptyDistribution = Object.fromEntries(STATUSES.map((s) => [s, 0]));
        const departmentId = req.user.departmentId;
        if (!departmentId) {
            return res.json({
                hasDepartment: false,
                department: null,
                summary: {
                    totalReceived: 0,
                    totalResolved: 0,
                    totalPending: 0,
                    resolutionRate: 0,
                    avgResolutionDays: null,
                },
                statusDistribution: emptyDistribution,
                monthlyTrend: [],
                generatedAt: new Date().toISOString(),
            });
        }

        const matchFilter = {
            departmentId,
            ...(dateParsed.range ? { createdAt: dateParsed.range } : {}),
        };

        const [department, statusCounts, avgResolutionAgg, monthlyReceived, monthlyResolved] = await Promise.all([
            Department.findById(departmentId).select("name code description isActive").lean(),
            Grievance.aggregate([
                { $match: matchFilter },
                { $group: { _id: "$status", count: { $sum: 1 } } },
            ]),
            Grievance.aggregate([
                {
                    $match: {
                        ...matchFilter,
                        status: { $in: ["resolved", "closed"] },
                        resolvedAt: { $ne: null },
                    },
                },
                {
                    $group: {
                        _id: null,
                        avgMs: { $avg: { $subtract: ["$resolvedAt", "$createdAt"] } },
                    },
                },
            ]),
            Grievance.aggregate([
                { $match: matchFilter },
                {
                    $group: {
                        _id: { $dateToString: { format: "%Y-%m", date: "$createdAt", timezone: "Asia/Kolkata" } },
                        count: { $sum: 1 },
                    },
                },
                { $sort: { _id: 1 } },
            ]),
            Grievance.aggregate([
                {
                    // "Resolved per month" is counted by WHEN it was resolved (resolvedAt in the chosen dates), whenever
                    // the grievance was submitted. The other figures count grievances submitted in the chosen dates.
                    $match: {
                        departmentId,
                        status: { $in: ["resolved", "closed"] },
                        resolvedAt: dateParsed.range ? dateParsed.range : { $ne: null },
                    },
                },
                {
                    $group: {
                        _id: { $dateToString: { format: "%Y-%m", date: "$resolvedAt", timezone: "Asia/Kolkata" } },
                        count: { $sum: 1 },
                    },
                },
                { $sort: { _id: 1 } },
            ]),
        ]);

        const statusDistribution = { ...emptyDistribution };
        statusCounts.forEach(({ _id, count }) => {
            if (_id in statusDistribution) statusDistribution[_id] = count;
        });

        const totalReceived = Object.values(statusDistribution).reduce((sum, count) => sum + count, 0);
        const totalResolved = (statusDistribution.resolved || 0) + (statusDistribution.closed || 0);
        const totalPending =
            (statusDistribution.submitted || 0) +
            (statusDistribution.under_review || 0) +
            (statusDistribution.assigned || 0) +
            (statusDistribution.in_progress || 0);
        const resolutionRate = totalReceived > 0 ? Math.round((totalResolved / totalReceived) * 100) : 0;
        const avgMs = avgResolutionAgg?.[0]?.avgMs;
        const avgResolutionDays =
            typeof avgMs === "number" && Number.isFinite(avgMs) && avgMs >= 0
                ? Number((avgMs / (1000 * 60 * 60 * 24)).toFixed(1))
                : null;

        const receivedMap = Object.fromEntries(monthlyReceived.map(({ _id, count }) => [_id, count]));
        const resolvedMap = Object.fromEntries(monthlyResolved.map(({ _id, count }) => [_id, count]));
        const months = Array.from(new Set([...Object.keys(receivedMap), ...Object.keys(resolvedMap)])).sort();
        const monthlyTrend = months.map((month) => ({
            month,
            received: receivedMap[month] || 0,
            resolved: resolvedMap[month] || 0,
        }));

        return res.json({
            hasDepartment: true,
            department: department || null,
            summary: {
                totalReceived,
                totalResolved,
                totalPending,
                resolutionRate,
                avgResolutionDays,
            },
            statusDistribution,
            monthlyTrend,
            generatedAt: new Date().toISOString(),
        });
    } catch (error) {
        return next(error);
    }
};

const getGrievance = async (req, res, next) => {
    try {
        const grievance = await withRelations(
            Grievance.findById(req.params.id),
            req.user.role === "admin" ? CITIZEN_FIELDS_FOR_ADMIN : "name email"
        );
        if (!grievance) {
            return res.status(404).json({ message: "Grievance not found." });
        }
        if (!canAccessGrievance(grievance, req.user)) {
            return res.status(403).json({ message: "You are not authorized to view this grievance." });
        }
        const history = await StatusHistory.find({ grievanceId: grievance._id })
            .populate("changedBy", "name role")
            .sort({ createdAt: -1 });
        return res.json({
            grievance,
            history: req.user.role === "citizen" ? citizenSafeHistory(history) : history,
            // The statuses THIS user may move the grievance to right now (drives the UI buttons).
            allowedTransitions: getAllowedTransitions(grievance, req.user),
        });
    } catch (error) {
        return next(error);
    }
};

const getGrievanceHistory = async (req, res, next) => {
    try {
        const grievance = await Grievance.findById(req.params.id);
        if (!grievance) {
            return res.status(404).json({ message: "Grievance not found." });
        }
        if (!canAccessGrievance(grievance, req.user)) {
            return res.status(403).json({ message: "You are not authorized to view this grievance audit." });
        }
        const history = await StatusHistory.find({ grievanceId: grievance._id })
            .populate("changedBy", "name role")
            .sort({ createdAt: -1 });
        return res.json({
            referenceNumber: grievance.referenceNumber,
            history: req.user.role === "citizen" ? citizenSafeHistory(history) : history,
        });
    } catch (error) {
        return next(error);
    }
};

// Tells the citizen (in-app + email) that their grievance changed status.
// `grievance.citizenId` must be populated with name and email.
const notifyCitizen = async (grievance, { oldStatus, newStatus, message, remarks }) => {
    await Notification.create({
        userId: grievance.citizenId._id,
        grievanceId: grievance._id,
        message,
    });
    if (process.env.SMTP_HOST && grievance.citizenId.email) {
        sendGrievanceStatusEmail({
            citizenEmail: grievance.citizenId.email,
            citizenName: grievance.citizenId.name,
            referenceNumber: grievance.referenceNumber,
            oldStatus,
            newStatus,
            remarks,
        }).catch((error) => console.error(`Grievance status email failed: ${error.message}`));
    }
};

const updateGrievanceStatus = async (req, res, next) => {
    try {
        const status = req.body?.status;
        const remarks = cleanText(req.body?.remarks);
        if (!STATUSES.includes(status)) {
            return res.status(400).json({ message: "Invalid grievance status." });
        }
        let grievance = await Grievance.findById(req.params.id).populate("citizenId", "name email");
        if (!grievance) {
            return res.status(404).json({ message: "Grievance not found." });
        }
        // Managers only reach grievances of their own department.
        if (!canAccessGrievance(grievance, req.user)) {
            return res.status(403).json({ message: "You are not authorized to update this grievance." });
        }

        const oldStatus = grievance.status;
        const permittedRoles = TRANSITIONS[oldStatus]?.[status];
        if (!permittedRoles) {
            const options = Object.keys(TRANSITIONS[oldStatus] || {});
            return res.status(400).json({
                message: `A grievance that is ${statusLabel(oldStatus)} cannot be changed to ${statusLabel(status)}.`,
                allowedStatuses: options,
            });
        }
        if (!permittedRoles.includes(req.user.role)) {
            return res.status(403).json({
                message: `Your role cannot change a grievance from ${statusLabel(oldStatus)} to ${statusLabel(status)}.`,
            });
        }
        if (remarksRequired(oldStatus, status) && !remarks) {
            return res.status(400).json({ message: `Remarks are required to change status to ${statusLabel(status)}.` });
        }

        // Compare-and-swap on the status we just checked: if the citizen withdrew/reopened (or another staff member
        // moved it) in the meantime, nothing is written and this request gets a 409 instead of overwriting that change.
        const change = { $set: { status } };
        if (status === "resolved") {
            change.$set.resolvedAt = new Date();
        } else if (oldStatus === "resolved" && status === "in_progress") {
            // Sent back for more work: the old resolution date and the rating given for it no longer apply.
            change.$unset = { resolvedAt: 1, feedback: 1 };
        } // resolved -> closed keeps the original resolution date
        const updated = await Grievance.findOneAndUpdate({ _id: grievance._id, status: oldStatus }, change, { new: true })
            .populate("citizenId", "name email");
        if (!updated) {
            return res.status(409).json({
                message: "This grievance was just updated by someone else. Please refresh the page and try again.",
                code: "GRIEVANCE_CHANGED",
            });
        }
        grievance = updated;

        await retryWrite(() => StatusHistory.create({
            grievanceId: grievance._id,
            oldStatus,
            newStatus: status,
            changedBy: req.user._id,
            remarks: remarks || undefined,
            action: "status_changed",
        }), `status history for ${grievance.referenceNumber}`);
        await bestEffort(() => recordAudit(req, {
            event: "grievance_status_changed",
            targetType: "Grievance",
            targetId: grievance._id,
            details: `${grievance.referenceNumber}: ${oldStatus} -> ${status}`,
        }), `status audit for ${grievance.referenceNumber}`);
        await bestEffort(() => notifyCitizen(grievance, {
            oldStatus,
            newStatus: status,
            remarks,
            message: `Your grievance ${grievance.referenceNumber} changed from ${statusLabel(oldStatus)} to ${statusLabel(status)}.`,
        }), `status notification for ${grievance.referenceNumber}`);
        return res.json({
            grievance,
            allowedTransitions: getAllowedTransitions(grievance, req.user),
        });
    } catch (error) {
        return next(error);
    }
};

// Admin only: send a grievance to a department (or move it to another one).
const assignDepartment = async (req, res, next) => {
    try {
        const departmentId = req.body?.departmentId;
        const remarks = cleanText(req.body?.remarks);
        const priority = req.body?.priority;
        if (!departmentId || typeof departmentId !== "string") {
            return res.status(400).json({ message: "departmentId is required." });
        }
        if (priority !== undefined && !PRIORITIES.includes(priority)) {
            return res.status(400).json({ message: "Invalid grievance priority." });
        }
        const department = await Department.findOne({ _id: departmentId, isActive: true });
        if (!department) {
            return res.status(400).json({ message: "Department is not active or does not exist." });
        }
        let grievance = await Grievance.findById(req.params.id).populate("citizenId", "name email");
        if (!grievance) {
            return res.status(404).json({ message: "Grievance not found." });
        }
        if (!ASSIGNABLE_STATUSES.includes(grievance.status)) {
            return res.status(400).json({
                message: `A grievance that is ${statusLabel(grievance.status)} can no longer be assigned to a department.`,
            });
        }

        const isReassignment = Boolean(grievance.departmentId);
        if (isReassignment && getId(grievance.departmentId) === String(department._id)) {
            return res.status(400).json({ message: "Grievance is already assigned to this department." });
        }
        if (isReassignment && !remarks) {
            return res.status(400).json({ message: "Remarks are required to reassign a grievance." });
        }

        const previousDepartment = isReassignment
            ? await Department.findById(grievance.departmentId).select("name")
            : null;
        const oldStatus = grievance.status;
        const oldPriority = grievance.priority;

        // Compare-and-swap on the status and department we just checked, so an assignment cannot overwrite a citizen's
        // withdrawal (or another admin's assignment) that happened after we loaded the grievance.
        const assignment = { status: "assigned", departmentId: department._id };
        if (priority !== undefined) assignment.priority = priority;
        const updated = await Grievance.findOneAndUpdate(
            { _id: grievance._id, status: oldStatus, departmentId: grievance.departmentId || null },
            { $set: assignment },
            { new: true }
        ).populate("citizenId", "name email");
        if (!updated) {
            return res.status(409).json({
                message: "This grievance was just updated by someone else. Please refresh the page and try again.",
                code: "GRIEVANCE_CHANGED",
            });
        }
        grievance = updated;

        const details = [
            previousDepartment
                ? `Department changed from ${previousDepartment.name} to ${department.name}`
                : `Assigned to department ${department.name}`,
            priority !== undefined && priority !== oldPriority
                ? `Priority changed from ${oldPriority} to ${priority}`
                : null,
        ]
            .filter(Boolean)
            .join(". ");
        await retryWrite(() => StatusHistory.create({
            grievanceId: grievance._id,
            oldStatus,
            newStatus: "assigned",
            changedBy: req.user._id,
            remarks: remarks || undefined,
            action: "department_assigned",
            details,
        }), `assignment history for ${grievance.referenceNumber}`);
        await bestEffort(() => recordAudit(req, {
            event: "grievance_assigned",
            targetType: "Grievance",
            targetId: grievance._id,
            details: `${grievance.referenceNumber}: ${details}`,
        }), `assignment audit for ${grievance.referenceNumber}`);

        await bestEffort(() => notifyCitizen(grievance, {
            oldStatus,
            newStatus: "assigned",
            remarks,
            message: `Your grievance ${grievance.referenceNumber} has been assigned to the ${department.name} department.`,
        }), `assignment notification for ${grievance.referenceNumber}`);
        await bestEffort(async () => {
            const managers = await User.find({ role: "manager", departmentId: department._id }).select("_id");
            if (managers.length) {
                await Notification.insertMany(
                    managers.map((manager) => ({
                        userId: manager._id,
                        grievanceId: grievance._id,
                        message: `Grievance ${grievance.referenceNumber} has been assigned to your department.`,
                    }))
                );
            }
        }, `manager notifications for ${grievance.referenceNumber}`);

        await grievance.populate([
            { path: "departmentId", select: "name" },
            { path: "requestedDepartmentId", select: "name" },
        ]);
        return res.json({ grievance });
    } catch (error) {
        return next(error);
    }
};

// Admin (any grievance) or manager (own department): change priority.
const updateGrievancePriority = async (req, res, next) => {
    try {
        const priority = req.body?.priority;
        const remarks = cleanText(req.body?.remarks);
        if (!PRIORITIES.includes(priority)) {
            return res.status(400).json({ message: "Invalid grievance priority." });
        }
        const grievance = await Grievance.findById(req.params.id);
        if (!grievance) {
            return res.status(404).json({ message: "Grievance not found." });
        }
        if (!canAccessGrievance(grievance, req.user)) {
            return res.status(403).json({ message: "You are not authorized to update this grievance." });
        }
        if (!PRIORITY_EDITABLE_STATUSES.includes(grievance.status)) {
            return res.status(400).json({
                message: `Priority cannot be changed on a ${statusLabel(grievance.status)} grievance.`,
            });
        }
        if (grievance.priority === priority) {
            return res.status(400).json({ message: `Priority is already ${priority}.` });
        }

        // Compare-and-swap, like the status change: the write only happens if the priority AND status are still what
        // we just checked. If another staff member changed either one in the meantime, nothing is written and this
        // request gets a 409 instead of silently overwriting their change.
        const oldPriority = grievance.priority;
        const updated = await Grievance.findOneAndUpdate(
            { _id: grievance._id, priority: oldPriority, status: { $in: PRIORITY_EDITABLE_STATUSES } },
            { $set: { priority } },
            { new: true }
        );
        if (!updated) {
            return res.status(409).json({
                message: "This grievance was just updated by someone else. Please refresh the page and try again.",
                code: "GRIEVANCE_CHANGED",
            });
        }
        grievance.priority = updated.priority;
        grievance.status = updated.status;
        await retryWrite(() => StatusHistory.create({
            grievanceId: grievance._id,
            oldStatus: grievance.status,
            newStatus: grievance.status,
            changedBy: req.user._id,
            remarks: remarks || undefined,
            action: "priority_changed",
            details: `Priority changed from ${oldPriority} to ${priority}`,
        }), `priority history for ${grievance.referenceNumber}`);
        await bestEffort(() => recordAudit(req, {
            event: "grievance_priority_changed",
            targetType: "Grievance",
            targetId: grievance._id,
            details: `${grievance.referenceNumber}: priority ${oldPriority} -> ${priority}`,
        }), `priority audit for ${grievance.referenceNumber}`);
        return res.json({ grievance });
    } catch (error) {
        return next(error);
    }
};

module.exports = {
    createGrievance,
    listGrievances,
    exportGrievances,
    getCitizenDashboard,
    getManagerDashboard,
    getManagerReports,
    getGrievance,
    getGrievanceHistory,
    updateGrievanceStatus,
    assignDepartment,
    updateGrievancePriority,
    parseDateRangeQuery,
};
