// Turns the query string of the Activity Logs screen into a MongoDB filter, and validates every value on the way.
// One place for: GET /api/admin/audit-logs, GET /api/admin/audit-logs/export (so both always see the same records).
//
// Nothing in the query string can reach the database unchecked: every value must be plain text of a known shape
// (known event / outcome / role names, an ObjectId, a real calendar date ...). Anything else -> { error } -> HTTP 400.
// Search text is escaped before it becomes a regular expression.
const { EVENTS, OUTCOMES } = require("./audit");

const ROLES = ["citizen", "manager", "admin"];
const OBJECT_ID = /^[a-f\d]{24}$/i;
const TARGET_TYPE = /^[A-Za-z][A-Za-z0-9_-]{0,39}$/;
const TARGET_ID = /^[\w.:-]{1,60}$/;
const BARE_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MAX_SEARCH_LENGTH = 100;
const MAX_MATCHED_USERS = 200;

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// -> { value } (value may be undefined when the parameter is absent or empty) or { error }
const readText = (query, name) => {
    const raw = query[name];
    if (raw === undefined || raw === "") return { value: undefined };
    if (typeof raw !== "string") return { error: `"${name}" must be plain text.` };
    return { value: raw.trim() || undefined };
};

// A bare date (2026-11-30) means the whole day in the viewer's own time zone. The browser sends its offset
// (minutes, the value of Date.getTimezoneOffset(), e.g. -330 for India) as "tzOffset"; without it the day is UTC.
const parseDate = (text, name, endOfDay, tzOffsetMinutes) => {
    const bare = BARE_DATE.exec(text);
    if (!bare) {
        const date = new Date(text);
        return Number.isNaN(date.getTime()) ? { error: `"${name}" is not a valid date.` } : { value: date };
    }
    const [year, month, day] = [Number(bare[1]), Number(bare[2]), Number(bare[3])];
    const check = new Date(Date.UTC(year, month - 1, day));
    if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
        return { error: `"${name}" is not a valid date.` };
    }
    const utcMoment = endOfDay ? Date.UTC(year, month - 1, day, 23, 59, 59, 999) : Date.UTC(year, month - 1, day);
    return { value: new Date(utcMoment + tzOffsetMinutes * 60 * 1000) };
};

// -> { filter } or { error }.   deps.User is only needed for the free-text "search".
const buildAuditFilter = async (query = {}, deps = {}) => {
    const filter = {};

    const event = readText(query, "event");
    if (event.error) return { error: event.error };
    if (event.value) {
        if (!EVENTS.includes(event.value)) return { error: "Invalid audit event." };
        filter.event = event.value;
    }

    const outcome = readText(query, "outcome");
    if (outcome.error) return { error: outcome.error };
    if (outcome.value) {
        if (!OUTCOMES.includes(outcome.value)) return { error: "Invalid audit outcome." };
        filter.outcome = outcome.value;
    }

    const role = readText(query, "role");
    if (role.error) return { error: role.error };
    if (role.value) {
        if (!ROLES.includes(role.value)) return { error: "Invalid role filter." };
        filter.role = role.value;
    }

    const userId = readText(query, "userId");
    if (userId.error) return { error: userId.error };
    if (userId.value) {
        if (!OBJECT_ID.test(userId.value)) return { error: "Invalid user ID." };
        filter.userId = userId.value;
    }

    // Everything that happened to one record, e.g. targetType=Grievance&targetId=<id>.
    const targetType = readText(query, "targetType");
    if (targetType.error) return { error: targetType.error };
    if (targetType.value) {
        if (!TARGET_TYPE.test(targetType.value)) return { error: "Invalid target type." };
        filter.targetType = targetType.value;
    }
    const targetId = readText(query, "targetId");
    if (targetId.error) return { error: targetId.error };
    if (targetId.value) {
        if (!TARGET_ID.test(targetId.value)) return { error: "Invalid target ID." };
        filter.targetId = targetId.value;
    }

    // "identifier": partial match on the e-mail typed on a sign-in form (kept as it was).
    const identifier = readText(query, "identifier");
    if (identifier.error) return { error: identifier.error };
    if (identifier.value) {
        if (identifier.value.length > 254) return { error: "Identifier is too long." };
        filter.identifier = { $regex: escapeRegex(identifier.value.toLowerCase()) };
    }

    // "search": the Activity Logs search box. Matches the typed identifier OR the name / e-mail of the signed-in
    // user, because most entries (grievance changes, account changes ...) are stored by user id, not by identifier.
    const search = readText(query, "search");
    if (search.error) return { error: search.error };
    if (search.value) {
        if (search.value.length > MAX_SEARCH_LENGTH) return { error: `Search text must be ${MAX_SEARCH_LENGTH} characters or fewer.` };
        const pattern = escapeRegex(search.value);
        const clauses = [{ identifier: { $regex: pattern.toLowerCase() } }];
        if (deps.User) {
            const users = await deps.User.find({ $or: [{ email: { $regex: pattern, $options: "i" } }, { name: { $regex: pattern, $options: "i" } }] })
                .select("_id")
                .limit(MAX_MATCHED_USERS)
                .lean();
            if (users.length) clauses.push({ userId: { $in: users.map((user) => user._id) } });
        }
        filter.$or = clauses;
    }

    // Date range.
    const offsetText = readText(query, "tzOffset");
    if (offsetText.error) return { error: offsetText.error };
    let tzOffset = 0;
    if (offsetText.value !== undefined) {
        tzOffset = Number(offsetText.value);
        if (!Number.isInteger(tzOffset) || Math.abs(tzOffset) > 840) return { error: "Invalid time zone offset." };
    }
    const range = {};
    for (const [name, operator, endOfDay] of [["from", "$gte", false], ["to", "$lte", true]]) {
        const text = readText(query, name);
        if (text.error) return { error: text.error };
        if (!text.value) continue;
        const parsed = parseDate(text.value, name, endOfDay, tzOffset);
        if (parsed.error) return { error: parsed.error };
        range[operator] = parsed.value;
    }
    if (range.$gte && range.$lte && range.$gte > range.$lte) return { error: "\"from\" must not be later than \"to\"." };
    if (Object.keys(range).length) filter.createdAt = range;

    return { filter };
};

module.exports = { buildAuditFilter, escapeRegex, ROLES, MAX_SEARCH_LENGTH };
